// sync-local.mjs 的离线测试：node release/test-sync.mjs
// 全在系统临时目录里造假的发布包和假的安装，不碰真的。Linux、Windows 都能跑。

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { removeTemp } from '../BGI_MCP/server/test-temp.mjs';
import { sync } from './sync-local.mjs';

const SCRIPT = fileURLToPath(new URL('./sync-local.mjs', import.meta.url));
const TMP = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'bgi-sync-')));
process.env.BGI_MCP_TEST_SCOPE = TMP; // 只看得到临时目录里的假程序，电脑上开着真的 BetterGI 也能测
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const put = (root, files) => { for (const [rel, text] of Object.entries(files)) { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); } };
const sums = (files) => Object.entries(files).map(([rel, text]) => `${sha(text)}  ${rel}\n`).join('');
const tree = (root) => Object.fromEntries(fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((d) => d.isFile())
  .map((d) => path.join(d.parentPath ?? d.path, d.name)).map((f) => [path.relative(root, f).split(path.sep).join('/'), fs.readFileSync(f, 'utf8')]).sort());
const sorted = (files) => Object.fromEntries(Object.entries(files).sort());
const idle = { running: async () => [] };

const OLD = { 'BetterGI.exe': '旧', 'same.dll': '一样', 'BGI_MCP/server/server.mjs': '// 1', 'Assets/旧路线/a.json': '旧路线', 'Assets/改过.json': '原样', 'User/I18n/en.json': '旧译文', 'User/AutoFight/a.txt': '旧打法' };
const NEW = { 'BetterGI.exe': '新', 'same.dll': '一样', 'BGI_MCP/server/server.mjs': '// 2', 'BGI_MCP/server/多的.mjs': '// 新增', 'BetterGI-MCP.update.exe': '更新程序', 'User/I18n/en.json': '新译文', 'User/I18n/fr.json': '法文', 'User/AutoFight/a.txt': '新打法' };
// 用户自己的，和程序不该碰的
const MINE = { 'User/config.json': '{"我的":1}', 'User/AutoFight/a.txt': '我改过的打法', 'BGI_MCP/accounts/data/accounts.json': '账号', 'BGI_MCP/share/data/sources.json': '订阅源',
  'WebView2Data/x': '浏览', 'Cache/x': '缓存', 'log/a.log': '日志', '我的笔记.txt': '笔记', 'Assets/改过.json': '我改过' };

let seq = 0;
function fixture() {
  const base = path.join(TMP, `带 空格 ${++seq}`), from = path.join(base, 'pkg'), target = path.join(base, 'BetterGI'), backup = path.join(base, 'bak');
  put(from, { ...NEW, 'SHA256SUMS.txt': sums(NEW) });
  put(target, { ...OLD, ...MINE, 'BetterGI.update.exe': '官方更新程序', 'SHA256SUMS.txt': sums(OLD) });
  const logs = [];
  return { base, from, target, backup, logs, before: tree(target), go: (opts = {}, testing = idle) => sync({ from, target, backup, ...opts }, (s) => logs.push(s), testing) };
}
const same = (t) => { assert.deepEqual(tree(t.target), t.before, '目标一点没变'); assert.ok(!fs.existsSync(t.backup), '没有留下备份'); };

const tests = {
  '全流程：换新、清旧、备份、核对，用户的东西不动': async () => {
    const t = fixture(), r = await t.go();
    const { 'User/I18n/fr.json': _a, 'User/I18n/en.json': _b, 'User/AutoFight/a.txt': _c, ...program } = NEW;
    assert.deepEqual(tree(t.target), sorted({ ...program, ...MINE, 'User/I18n/en.json': '旧译文', 'SHA256SUMS.txt': sums(NEW) }));
    assert.equal(path.dirname(r.backup), t.backup);
    assert.match(path.basename(r.backup), /^BetterGI-\d{8}-\d{6}$/);
    assert.deepEqual(tree(r.backup), sorted({ 'BetterGI.exe': '旧', 'BGI_MCP/server/server.mjs': '// 1', 'Assets/旧路线/a.json': '旧路线', 'BetterGI.update.exe': '官方更新程序', 'SHA256SUMS.txt': sums(OLD) }));
    assert.ok(!fs.existsSync(path.join(t.target, 'Assets', '旧路线')), '清空的文件夹也去掉');
    assert.match(t.logs.join('\n'), /Assets\/改过\.json 被改过，留着没删/);
    const again = await t.go();
    assert.deepEqual([again.backup, fs.readdirSync(t.backup).length], [null, 1], '再跑一次没有要改的，也不多出备份');
  },
  '切号器：新包里没有也不删，有也不盖': async () => {
    const mine = { 'BGI_MCP/accounts/accounts.mjs': '// 旧', 'BGI_MCP/accounts/win.mjs': '// 旧', '切换账号.cmd': '旧', 'Switch-Account.cmd': '旧' };
    for (const pkg of [NEW, { ...NEW, ...Object.fromEntries(Object.keys(mine).map((k) => [k, '新'])) }]) {
      const t = fixture();
      put(t.target, { ...mine, 'SHA256SUMS.txt': sums({ ...OLD, ...mine }) }); // 上一版清单里有它们，内容也没改过
      put(t.from, { ...pkg, 'SHA256SUMS.txt': sums(pkg) });
      const r = await t.go(), after = tree(t.target);
      for (const [rel, text] of Object.entries({ ...mine, 'BGI_MCP/accounts/data/accounts.json': '账号' })) assert.equal(after[rel], text, rel);
      assert.equal(after['BGI_MCP/server/server.mjs'], '// 2', '别的照常换新');
      assert.ok(!Object.keys(tree(r.backup)).some((rel) => /accounts|账号/i.test(rel)), '没动过，所以也不进备份');
    }
  },
  '--sync-i18n：只多动 User/I18n，旧译文先备份': async () => {
    const t = fixture(), r = await t.go({ syncI18n: true }), after = tree(t.target);
    assert.deepEqual([after['User/I18n/en.json'], after['User/I18n/fr.json']], ['新译文', '法文']);
    for (const [rel, text] of Object.entries(MINE)) assert.equal(after[rel], text, rel);
    assert.equal(tree(r.backup)['User/I18n/en.json'], '旧译文');
  },
  '只看不写：说清会改什么，什么都不留下': async () => {
    const t = fixture();
    await t.go({ dryRun: true });
    same(t);
    assert.match(t.logs.join('\n'), /新增 2 个，换掉 3 个，清掉 2 个[\s\S]*清掉 BetterGI\.update\.exe[\s\S]*新增 BetterGI-MCP\.update\.exe/);
  },
  '中途出错：照备份还原': async () => {
    for (const bad of ['BGI_MCP/server/多的.mjs', 'BetterGI.update.exe', 'SHA256SUMS.txt']) {
      const t = fixture();
      await assert.rejects(t.go({}, { ...idle, before: (rel) => { if (rel === bad) throw new Error('假的错误'); } }), /已照备份还原成原来的样子：假的错误/);
      assert.deepEqual(tree(t.target), t.before, bad);
    }
  },
  '不该做的都拦下，目标不变': async () => {
    const t = fixture();
    await assert.rejects(t.go({}, { running: async () => [7] }), /正在运行（PID 7），没有动任何文件/);
    await assert.rejects(t.go({ target: t.base }), /不像装好的 BetterGI/);
    await assert.rejects(t.go({ backup: path.join(t.target, 'bak') }), /备份不能放在目标或发布包里面/);
    await assert.rejects(t.go({ from: t.target }), /不能是同一个文件夹/);
    await assert.rejects(t.go({ from: path.join(t.target, 'Cache') }), /不是打好的发布包/);
    const list = path.join(t.from, 'SHA256SUMS.txt');
    for (const line of [`${sha('x')}  ../外面.txt`, `${sha('x')}  C:/x.txt`, `${sha('x')}  a\\..\\x`, '乱写']) {
      fs.writeFileSync(list, `${sums(NEW)}${line}\n`);
      await assert.rejects(t.go(), /有一行不对/, line);
    }
    fs.writeFileSync(list, sums(NEW));
    fs.writeFileSync(path.join(t.from, 'same.dll'), '坏了');
    await assert.rejects(t.go(), /same\.dll 缺了，或和 SHA256SUMS\.txt 对不上/);
    same(t);
  },
  '路上有链接：不顺着它写到别处': async () => {
    const t = fixture(), away = path.join(t.base, '别处'), dir = path.join(t.target, 'BGI_MCP', 'server');
    put(away, { 'server.mjs': '别人的' });
    fs.rmSync(dir, { recursive: true });
    fs.symlinkSync(away, dir, 'junction');
    await assert.rejects(t.go(), /是链接，不顺着它改/);
    assert.deepEqual(tree(away), { 'server.mjs': '别人的' });
    assert.ok(!fs.existsSync(t.backup));
  },
  '真的有 BetterGI.exe 在目标里运行：命令行直接拒绝，退出后就能做': async () => {
    const t = fixture(), exe = path.join(t.target, 'BetterGI.exe');
    fs.copyFileSync(process.execPath, exe);
    fs.chmodSync(exe, 0o755);
    const child = spawn(exe, ['-e', 'console.log(1); setTimeout(() => {}, 60000)'], { stdio: ['ignore', 'pipe', 'inherit'] });
    try {
      await new Promise((ok, fail) => { child.stdout.once('data', ok); child.once('error', fail); child.once('exit', () => fail(new Error('假程序没起来'))); });
      const run = () => spawnSync(process.execPath, [SCRIPT, '--from', t.from, '--target', t.target, '--backup', t.backup], { encoding: 'utf8', timeout: 60000 });
      const busy = run();
      assert.equal(busy.status, 1, busy.stdout + busy.stderr);
      assert.match(busy.stderr, process.platform === 'win32' ? new RegExp(`正在运行（PID [\\d、]*${child.pid}`) : /正在运行/);
      assert.ok(!fs.existsSync(t.backup) && fs.readFileSync(path.join(t.target, 'BGI_MCP/server/server.mjs'), 'utf8') === '// 1');
      child.removeAllListeners('exit');
      child.kill();
      await new Promise((ok) => child.once('close', ok));
      const done = run();
      assert.equal(done.status, 0, done.stdout + done.stderr);
      assert.equal(fs.readFileSync(exe, 'utf8'), '新');
    } finally { child.kill(); }
    assert.equal(spawnSync(process.execPath, [SCRIPT, '--from', t.from], { encoding: 'utf8' }).status, 2, '少写参数');
  },
};

try {
  // 各用各的文件夹，一起跑
  await Promise.all(Object.entries(tests).map(async ([name, fn]) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { e.message = `${name}：${e.message}`; throw e; } }));
  console.log(`同步到本机：${Object.keys(tests).length} 项全部通过`);
} finally {
  await removeTemp(TMP);
}
