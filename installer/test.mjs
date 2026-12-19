// 安装更新程序的端到端测试：真的编译、真的跑那个 exe，下载站用本机假的（会限流、会断线）。
//   node installer/test.mjs --tools <放着 hdiffz.exe 和 hpatchz.exe 的文件夹>
// 只能在装了 .NET 8 的 Windows 上跑（没装的话安装程序会去下载它）。只写系统临时文件夹，不碰注册表。

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { makeOnline, readHighlights } from '../release/online.mjs';
import { build } from './build.mjs';

const PORT = 18891;
const SOURCE = `http://127.0.0.1:${PORT}/`;
const tools = process.argv[process.argv.indexOf('--tools') + 1];
if (!process.argv.includes('--tools') || !tools) throw new Error('用法：node installer/test.mjs --tools <HDiffPatch 工具文件夹>');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bgi-installer-test-'));
const at = (...p) => path.join(root, ...p);
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 假的新旧两版 ----------
const SUMS = 'SHA256SUMS.txt';
function makePackage(dir, files) {
  const sums = [];
  for (const [rel, data] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), data);
    sums.push(`${sha(data)}  ${rel}\n`);
  }
  fs.writeFileSync(path.join(dir, SUMS), sums.sort().join(''));
  return dir;
}
const big = crypto.randomBytes(6 << 20);
const big2 = Buffer.concat([big.subarray(0, 3 << 20), Buffer.from('新版改了这里'), big.subarray(3 << 20)]);
const model = crypto.randomBytes(40 << 20);
const updater = build({ hpatchz: path.join(tools, 'hpatchz.exe'), version: '0.68.0+mcp.20261220', out: at('updater') });
const oldFiles = {
  'BetterGI.exe': big, 'Assets/Model/a.onnx': model, 'Assets/说明.txt': '旧', 'same.dll': '没变', 'vcruntime140_cor3.dll': '旧运行库', 'gone/old.txt': '旧',
  'BGI_MCP/server/server.mjs': '// 1', 'BGI_MCP/node/node.exe': 'node', 'User/I18n/en.json': '{"a":1}', 'User/AutoFight/a.txt': '旧打法', 'User/old-default.txt': '旧默认',
};
const { 'vcruntime140_cor3.dll': _a, 'gone/old.txt': _b, 'User/old-default.txt': _c, ...rest } = oldFiles;
const newFiles = {
  ...rest, 'BetterGI.exe': big2, 'Assets/说明.txt': '新', 'BGI_MCP/server/server.mjs': '// 2', 'User/I18n/en.json': '{"a":2}', 'User/AutoFight/a.txt': '新打法',
  'BGI_MCP/server/new.mjs': '// new', 'empty.txt': '', 'BetterGI-MCP.update.exe': fs.readFileSync(updater),
};
const oldDir = makePackage(at('old'), oldFiles);
const newDir = makePackage(at('new'), newFiles);

// ---------- 假下载站：按真的规则限流（10 秒 20 次），可以设成断线、传错、关站 ----------
const net = { recent: [], bytes: 0, requests: 0, throttled: 0, cut: 0, corrupt: 0, stopAfter: Infinity };
const server = http.createServer((req, res) => {
  const now = Date.now();
  net.requests++;
  net.recent = net.recent.filter((t) => now - t < 10_000);
  if (net.forceThrottle > 0 || net.recent.length >= 20) {
    net.forceThrottle--;
    net.throttled++;
    return res.writeHead(429, net.retryAfter ? { 'retry-after': net.retryAfter } : {}).end();
  }
  net.recent.push(now);
  const file = path.join(net.dir, decodeURIComponent(req.url));
  if (net.bytes >= net.stopAfter) return res.destroy();
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  const data = fs.readFileSync(file);
  const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
  if (!range) return res.writeHead(200, { 'content-length': data.length }).end(data);
  const [from, to] = [Number(range[1]), Number(range[2])];
  let body = Buffer.from(data.subarray(from, to + 1));
  res.writeHead(206, { 'content-range': `bytes ${from}-${to}/${data.length}`, 'content-length': body.length });
  if (net.corrupt > 0) { net.corrupt--; body[body.length >> 1] ^= 255; }
  if (net.cut > 0 || net.bytes + body.length > net.stopAfter) {
    net.cut--;
    body = body.subarray(0, body.length >> 1);
    net.bytes += net.stopAfter < Infinity ? net.stopAfter : body.length;
    return res.write(body, () => setTimeout(() => res.destroy(), 100));
  }
  net.bytes += body.length;
  return res.end(body);
});
const listen = () => new Promise((resolve, reject) => server.once('error', reject).listen(PORT, '127.0.0.1', resolve));
const close = () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });

function run(exe, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { env: { ...process.env, TEMP: at('temp'), TMP: at('temp') } });
    p.on('error', reject).on('exit', resolve);
  });
}
const update = (dir, ...more) => run(updater, ['--silent', '--portable', '--dir', dir, '--source', SOURCE, ...more]);

function listFiles(dir) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath ?? e.path, e.name)).replaceAll('\\', '/')).sort();
}
const snapshot = (dir) => Object.fromEntries(listFiles(dir).filter((f) => !f.startsWith('.bgimcp-update/')).map((f) => [f, sha(fs.readFileSync(path.join(dir, f)))]));
const expected = (dir, more = {}) => Object.fromEntries(Object.entries({ ...snapshot(dir), ...more }).sort(([a], [b]) => (a < b ? -1 : 1)));

// 用过一阵的旧版：有自己的设置、账号、自己放的文件，还改过一个自带的打法
const MINE = { 'User/config.json': '{"我的":1}', 'User/AutoFight/a.txt': '我改过的打法', 'BGI_MCP/accounts/data/accounts.json': '{"账号":1}', '我的笔记.txt': '别删' };
const mineHashes = Object.fromEntries(Object.entries(MINE).map(([k, v]) => [k, sha(v)]));
function usedOld(name) {
  const dir = at(name);
  fs.cpSync(oldDir, dir, { recursive: true });
  for (const [rel, data] of Object.entries(MINE)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), data);
  }
  return dir;
}
const upgraded = expected(newDir, { ...mineHashes, 'User/old-default.txt': sha('旧默认') });

let passed = 0;
async function test(name, fn) {
  Object.assign(net, { recent: [], bytes: 0, requests: 0, throttled: 0, forceThrottle: 0, retryAfter: '', cut: 0, corrupt: 0, stopAfter: Infinity });
  const start = Date.now();
  try { await fn(); } catch (e) {
    console.error(`✗ ${name}\n${fs.existsSync(at('temp', 'BetterGI-MCP-update.log')) ? fs.readFileSync(at('temp', 'BetterGI-MCP-update.log'), 'utf8').split('\n').slice(-25).join('\n') : ''}`);
    throw e;
  }
  passed++;
  console.log(`✓ ${name}（${((Date.now() - start) / 1000).toFixed(1)} 秒）`);
}

try {
  fs.mkdirSync(at('temp'));
  net.dir = at('online');
  const manifest = await makeOnline({ newDir, olds: [oldDir], version: '0.68.0+mcp.20261220', tools, out: net.dir }, () => {});
  await listen();

  await test('全新安装：和发布包逐个文件一致，临时文件都清掉', async () => {
    assert.equal(await update(at('fresh')), 0);
    assert.deepEqual(expected(at('fresh')), expected(newDir));
    assert.ok(!fs.existsSync(at('fresh', '.bgimcp-update')));
  });

  await test('升级：只下差分，清掉旧文件，用户的东西都在', async () => {
    const dir = usedOld('up');
    assert.equal(await update(dir), 0);
    assert.deepEqual(expected(dir), upgraded);
    assert.ok(!fs.existsSync(path.join(dir, 'gone')) && !fs.existsSync(path.join(dir, '.bgimcp-update')));
    assert.ok(net.bytes < 1 << 20, `下了 ${net.bytes} 字节`);
    net.bytes = 0;
    assert.equal(await update(dir), 0);
    assert.equal(net.bytes, 0);
  });

  await test('旧文件被改过：残留的同名文件不删，坏掉的程序文件换成完整的', async () => {
    const dir = usedOld('dirty');
    fs.writeFileSync(path.join(dir, 'vcruntime140_cor3.dll'), '用户自己放的');
    fs.writeFileSync(path.join(dir, 'BetterGI.exe'), '坏了');
    assert.equal(await update(dir), 0);
    assert.deepEqual(expected(dir), expected(dir, { ...upgraded, 'vcruntime140_cor3.dll': sha('用户自己放的') }));
  });

  await test('限流、断线、内容传错，最后都能装好', async () => {
    Object.assign(net, { forceThrottle: 3, retryAfter: '1', cut: 3, corrupt: 1 });
    assert.equal(await update(at('bad-net')), 0);
    assert.deepEqual(expected(at('bad-net')), expected(newDir));
    assert.equal(net.throttled, 3);
  });

  await test('429 没写等多久：自己等 10 秒以上', async () => {
    net.forceThrottle = 1;
    const start = Date.now();
    assert.equal(await update(at('wait')), 0);
    assert.ok(Date.now() - start > 10_000);
  });

  await test('下到一半断网：旧版原样不动，下次接着下', async () => {
    const dir = at('resume');
    net.stopAfter = 24 << 20;
    const first = update(dir);
    while (net.bytes < net.stopAfter) await sleep(50);
    await close();
    assert.equal(await first, 1);
    assert.ok(!fs.existsSync(path.join(dir, 'BetterGI.exe')));
    Object.assign(net, { bytes: 0, stopAfter: Infinity, recent: [] });
    await listen();
    assert.equal(await update(dir), 0);
    assert.deepEqual(expected(dir), expected(newDir));
    const total = manifest.packs[0].size;
    assert.ok(net.bytes < total - (10 << 20), `又下了 ${net.bytes}，全部是 ${total}`);
  });

  await test('替换到一半被结束：下次打开先退回旧版，再接着升', async () => {
    for (const steps of [0, 1, 4, 7]) {
      const dir = usedOld(`crash${steps}`);
      const before = snapshot(dir);
      net.recent = [];
      assert.equal(await update(dir, '--crash-after', String(steps)), 99);
      await close();
      assert.equal(await update(dir), 1); // 没网，升不了，但要退回旧版
      assert.deepEqual(snapshot(dir), before);
      await listen();
      assert.equal(await update(dir), 0);
      assert.deepEqual(expected(dir), upgraded);
    }
  });

  await test('有文件被占着换不了：全部退回旧版', async () => {
    const dir = usedOld('locked');
    const before = snapshot(dir);
    const file = path.join(dir, 'BGI_MCP', 'server', 'server.mjs');
    const lock = spawn('powershell', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${file}','Open','Read','Read'); 'ok'; [Console]::In.ReadLine()`]);
    await new Promise((r) => lock.stdout.once('data', r));
    const code = await update(dir);
    lock.stdin.end('\n');
    await new Promise((r) => lock.once('exit', r));
    assert.equal(code, 1);
    assert.deepEqual(snapshot(dir), before);
  });

  await test('从安装目录里运行，能把自己也换掉', async () => {
    const dir = usedOld('self');
    const self = path.join(dir, 'BetterGI-MCP.update.exe');
    // 在末尾加点东西，当成旧版的更新程序
    fs.writeFileSync(self, Buffer.concat([fs.readFileSync(updater), Buffer.from('旧')]));
    assert.equal(await run(self, ['--silent', '--portable', '--source', SOURCE]), 0);
    assert.deepEqual(expected(dir), upgraded);
    for (let i = 0; i < 50 && fs.existsSync(path.join(dir, '.bgimcp-update')); i++) await sleep(200);
    assert.ok(!fs.existsSync(path.join(dir, '.bgimcp-update')), '自己退出后没清干净');
  });

  await test('BetterGI 还开着：不动文件，退出码 3', async () => {
    const dir = usedOld('running');
    const exe = path.join(dir, 'BetterGI.exe');
    fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'PING.EXE'), exe);
    const before = snapshot(dir);
    const p = spawn(exe, ['-n', '60', '127.0.0.1'], { stdio: 'ignore' });
    await sleep(500);
    const code = await update(dir);
    p.kill();
    assert.equal(code, 3);
    assert.deepEqual(snapshot(dir), before);
  });

  await test('AI 客户端正用着 node.exe：照样换掉，并提醒重启它', async () => {
    const dir = usedOld('ai');
    const node = path.join(dir, 'BGI_MCP', 'node', 'node.exe');
    fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'PING.EXE'), node);
    const p = spawn(node, ['-n', '60', '127.0.0.1'], { stdio: 'ignore' });
    await new Promise((r) => p.once('spawn', r));
    const log = at('temp', 'BetterGI-MCP-update.log');
    fs.rmSync(log, { force: true });
    const code = await update(dir);
    assert.equal(p.exitCode, null, '不能替用户关掉 AI 客户端');
    const gone = new Promise((r) => p.once('exit', r));
    p.kill();
    await gone;
    assert.equal(code, 0);
    assert.equal(fs.readFileSync(node, 'utf8'), 'node');
    const said = /AI 客户端还连着旧版|AI 用戶端還連著舊版|still using the old version|まだ古いバージョン/;
    assert.match(fs.readFileSync(log, 'utf8'), said);
    fs.rmSync(log, { force: true });
    assert.equal(await update(dir), 0);
    assert.doesNotMatch(fs.readFileSync(log, 'utf8'), said);
  });

  await test('官方版的文件夹不装；别的文件夹在里面另建一个', async () => {
    fs.mkdirSync(at('official'));
    fs.writeFileSync(at('official', 'BetterGI.exe'), '官方');
    assert.equal(await update(at('official')), 1);
    assert.deepEqual(listFiles(at('official')), ['BetterGI.exe']);
    fs.mkdirSync(at('docs'));
    fs.writeFileSync(at('docs', 'a.txt'), 'a');
    assert.equal(await update(at('docs')), 0);
    assert.deepEqual(expected(at('docs', 'BetterGI-MCP')), expected(newDir));
    assert.equal(await run(updater, ['--silent', '--source', 'http://example.com/']), 2);
  });

  await test('亮点：四种语言条数一样，版本号要对得上', () => {
    const file = at('highlights.json');
    const good = { version: '0.68.0+mcp.20261220', 'zh-Hans': ['一'], 'zh-Hant': ['一'], en: ['1'], ja: ['一'] };
    fs.writeFileSync(file, JSON.stringify(good));
    assert.deepEqual(readHighlights(file, good.version).en, ['1']);
    assert.throws(() => readHighlights(file, '0.68.0+mcp.20261221'), /不是这一版/);
    fs.writeFileSync(file, JSON.stringify({ ...good, ja: [] }));
    assert.throws(() => readHighlights(file, good.version), /ja/);
  });

  await test('下一版沿用以前的 pack，只多下变了的', async () => {
    const next = makePackage(at('next'), { ...newFiles, 'BGI_MCP/server/server.mjs': '// 3' });
    const out = at('online2');
    const m = await makeOnline({ newDir: next, prev: path.join(net.dir, 'online.json'), version: '0.68.0+mcp.20261221', tools, out }, () => {});
    assert.equal(m.packs.length, 2);
    assert.ok(m.packs[1].size < 10_000);
    assert.ok(m.obsolete.some((o) => o.path === 'vcruntime140_cor3.dll'));
    fs.copyFileSync(path.join(net.dir, m.packs[0].name), path.join(out, m.packs[0].name));
    net.dir = out;
    assert.equal(await update(at('fresh')), 0);
    assert.ok(net.bytes < 10_000);
    const dir = usedOld('two');
    assert.equal(await update(dir), 0);
    assert.deepEqual(expected(dir), expected(next, { ...mineHashes, 'User/old-default.txt': sha('旧默认') }));
  });

  await test('卸载：只剩用户自己的东西', async () => {
    const dir = at('up');
    assert.equal(await run(updater, ['--silent', '--uninstall', '--dir', dir]), 0);
    assert.deepEqual(listFiles(dir), [...Object.keys(MINE), 'User/I18n/en.json', 'User/old-default.txt'].sort());
    assert.equal(await run(updater, ['--silent', '--uninstall', '--dir', at('docs')]), 1);
    assert.deepEqual(listFiles(at('docs')).length, listFiles(newDir).length + 1);
  });
  console.log(`全部通过：${passed} 项`);
} finally {
  server.close();
  server.closeAllConnections();
  for (let i = 0; i < 20; i++) try { fs.rmSync(root, { recursive: true, force: true }); break; } catch { await sleep(500); }
}
