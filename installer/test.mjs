// 安装更新程序的端到端测试：真的编译、真的跑那个 exe，下载站用本机假的（会限流、会断线）。
//   node installer/test.mjs --tools <放着 hdiffz.exe 和 hpatchz.exe 的文件夹> [--part main|reuse|safety]
// 不带 --part 就全跑。几部分可以开几个终端同时跑，只是编译共用一个 obj 文件夹，等前一个打出第一行“✓”再开下一个。
// main 是安装、更新、卸载，reuse 是本地复用和限频（test-reuse.mjs），safety 是出岔子时不丢东西（test-safety.mjs）。脱敏等不用安装就能测的在 test-unit.mjs。
// 只能在装了 .NET 8 的 Windows 上跑（没装的话安装程序会去下载它）。只写系统临时文件夹，不碰注册表。
// 要用普通权限的终端跑：用管理员终端时，安装程序会换回普通权限另开一个自己，测试给它的临时文件夹就不管用了。

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { makeOnline as makeUnsigned, readHighlights } from '../release/online.mjs';
import { sign } from '../release/sign.mjs';
import { clearReplaced } from '../BGI_MCP/server/leftovers.mjs';
import { build } from './build.mjs';
import { reuseTests } from './test-reuse.mjs';
import { safetyTests } from './test-safety.mjs';

const part = process.argv.includes('--part') ? process.argv[process.argv.indexOf('--part') + 1] : 'all';
const PORT = { all: 18891, main: 18891, reuse: 18892, safety: 18894 }[part];
if (!PORT) throw new Error('--part 只有 main、reuse 和 safety');
const SOURCE = `http://127.0.0.1:${PORT}/`;
const tools = process.argv[process.argv.indexOf('--tools') + 1];
if (!process.argv.includes('--tools') || !tools) throw new Error('用法：node installer/test.mjs --tools <HDiffPatch 工具文件夹>');
if (process.platform === 'win32' && spawnSync('net', ['session'], { stdio: 'ignore' }).status === 0) throw new Error('这是管理员终端，请换成普通权限的终端再跑');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bgi-installer-test-'));
const at = (...p) => path.join(root, ...p);
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 只在这次测试里用的签名钥匙 ----------
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 3072 });
const jwk = privateKey.export({ format: 'jwk' });
const keys = [{ n: Buffer.from(jwk.n, 'base64url').toString('base64'), e: Buffer.from(jwk.e, 'base64url').toString('base64') }];
fs.writeFileSync(at('keys.json'), JSON.stringify({ keys }));
async function makeOnline(opts, log) {
  const manifest = await makeUnsigned(opts, log);
  const file = path.join(opts.out, 'online.json');
  fs.writeFileSync(file, sign(fs.readFileSync(file, 'utf8'), privateKey, keys));
  return manifest;
}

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
const updater = build({ hpatchz: path.join(tools, 'hpatchz.exe'), version: '0.68.0+mcp.20261220', out: at('updater'), keys: at('keys.json') });
// 旧版自带的切号器：新版不带，更新后要原样留着
const SWITCHER = { 'BGI_MCP/accounts/accounts.mjs': '// 旧切号器', 'BGI_MCP/accounts/panel.ps1': '# 旧窗口', '切换账号.cmd': '旧', 'Switch-Account.cmd': '旧' };
const oldFiles = {
  ...SWITCHER,
  'BetterGI.exe': big, 'Assets/Model/a.onnx': model, 'Assets/说明.txt': '旧', 'same.dll': '没变', 'vcruntime140_cor3.dll': '旧运行库', 'gone/old.txt': '旧',
  'BGI_MCP/server/server.mjs': '// 1', 'BGI_MCP/node/node.exe': 'node', 'BGI_MCP/setup/undo.mjs': `console.log(JSON.stringify({ done: ['假的接入'], failed: [] }))`, 'User/I18n/en.json': '{"a":1}', 'User/AutoFight/a.txt': '旧打法', 'User/old-default.txt': '旧默认',
};
const rest = { ...oldFiles };
for (const gone of ['vcruntime140_cor3.dll', 'gone/old.txt', 'User/old-default.txt', ...Object.keys(SWITCHER)]) delete rest[gone];
const newFiles = {
  ...rest, 'BetterGI.exe': big2, 'Assets/说明.txt': '新', 'BGI_MCP/server/server.mjs': '// 2', 'User/I18n/en.json': '{"a":2}', 'User/AutoFight/a.txt': '新打法', 'User/new-default.txt': '这一版新增',
  'BGI_MCP/server/new.mjs': '// new', 'empty.txt': '', 'BetterGI-MCP.update.exe': fs.readFileSync(updater),
};
const oldDir = makePackage(at('old'), oldFiles);
const newDir = makePackage(at('new'), newFiles);

// ---------- 假下载站：按真的规则限流（10 秒 40 次），可以设成断线、传错、关站 ----------
const net = { recent: [], log: [], throttleAt: 0, bytes: 0, requests: 0, throttled: 0, cut: 0, corrupt: 0, stopAfter: Infinity };
const server = http.createServer((req, res) => {
  const now = Date.now();
  net.requests++;
  net.recent = net.recent.filter((t) => now - t < 10_000);
  const throttle = net.forceThrottle > 0 || net.requests === net.throttleAt || net.recent.length >= 40;
  net.log.push({ time: now, throttle });
  if (throttle) {
    net.forceThrottle--;
    net.throttled++;
    return res.writeHead(429, net.retryAfter ? { 'retry-after': net.retryAfter } : {}).end();
  }
  net.recent.push(now);
  if (req.url.startsWith('/slow/')) return; // 一直不答复
  if (req.url.startsWith('/endless/')) {
    const chunk = Buffer.alloc(1 << 20, ' ');
    const more = () => { while (!res.destroyed && net.endless < 300 << 20) { net.endless += chunk.length; if (!res.write(chunk)) return res.once('drain', more); } return res.end(); };
    return more();
  }
  // /other/ 当成第二个下载来源
  const [, other, name] = /^\/(other\/)?(.*)$/.exec(decodeURIComponent(req.url));
  const file = path.join(other ? net.other : net.dir, name);
  if (net.bytes >= net.stopAfter) return res.destroy();
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  const data = fs.readFileSync(file);
  const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
  if (!range) return res.writeHead(200, { 'content-length': data.length }).end(data);
  if (net.errors > 0) { net.errors--; return res.writeHead(500).end('x'.repeat(5000)); }
  // 第一段没有，别的一直不答复
  if (net.stuck) return net.stuck++ === 1 ? setTimeout(() => res.writeHead(404).end(), 1000) : undefined;
  net.onPack?.();
  net.onPack = null;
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
/** 用 PowerShell 占住一个文件：别的程序能读，不能删、不能改名。返回松开它的办法 */
async function lock(file) {
  const p = spawn('powershell', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${file}','Open','Read','Read'); 'ok'; [Console]::In.ReadLine()`]);
  await new Promise((r) => p.stdout.once('data', r));
  return async () => { p.stdin.end('\n'); await new Promise((r) => p.once('exit', r)); };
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
// 从旧版更新以后，除了新版的文件还该在的
const kept = { ...mineHashes, 'User/old-default.txt': sha('旧默认'), ...Object.fromEntries(Object.entries(SWITCHER).map(([k, v]) => [k, sha(v)])) };
const upgraded = expected(newDir, kept);

let passed = 0;
async function test(name, fn) {
  Object.assign(net, { recent: [], log: [], throttleAt: 0, bytes: 0, requests: 0, throttled: 0, forceThrottle: 0, retryAfter: '', cut: 0, corrupt: 0, stopAfter: Infinity, onPack: null, endless: 0, errors: 0, stuck: 0 });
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

  if (part === 'all' || part === 'reuse') await reuseTests({ at, test, update, net, sha, makePackage, expected, snapshot, listFiles, newDir, newFiles, oldDir, lock, sign: (text) => sign(text, privateKey, keys) });
  if (part === 'all' || part === 'main') await mainTests(manifest);
  if (part === 'all' || part === 'safety') await safetyTests({ at, test, update, run, updater, tools, SOURCE, net, sha, usedOld, snapshot, expected, upgraded, oldDir, newDir });
  console.log(`全部通过：${passed} 项${part === 'all' ? '' : `（只跑了 ${part}）`}`);
} finally {
  server.close();
  server.closeAllConnections();
  for (let i = 0; i < 20; i++) try { fs.rmSync(root, { recursive: true, force: true }); break; } catch { await sleep(500); }
}

async function mainTests(manifest) {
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

  await test('限流、出错、断线、内容传错，最后都能装好', async () => {
    Object.assign(net, { forceThrottle: 3, retryAfter: '1', errors: 2, cut: 3, corrupt: 1 });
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
    net.stopAfter = 40 << 20;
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

  await test('有文件被占着换不了：全部退回旧版；再试时不用重新下载', async () => {
    const dir = usedOld('locked');
    const before = snapshot(dir);
    const file = path.join(dir, 'BGI_MCP', 'server', 'server.mjs');
    const unlock = await lock(file);
    const code = await update(dir);
    await unlock();
    assert.equal(code, 1);
    assert.deepEqual(snapshot(dir), before);
    net.bytes = 0;
    assert.equal(await update(dir), 0);
    assert.deepEqual(expected(dir), upgraded);
    assert.equal(net.bytes, 0);
  });

  await test('退回旧版时也卡住：退出码 4，说明新旧混着；再运行一次就好', async () => {
    const dir = usedOld('mixed');
    const before = snapshot(dir);
    assert.equal(await update(dir, '--crash-after', '4'), 99);
    const stage = path.join(dir, '.bgimcp-update');
    const backup = path.join(stage, fs.readdirSync(stage).find((n) => n.startsWith('backup-')));
    const unlock = await lock(path.join(backup, fs.readdirSync(backup)[0]));
    const code = await update(dir);
    // 卡住的只有一个，其余的都要退回去
    const now = snapshot(dir);
    const wrong = Object.keys(before).filter((f) => now[f] !== before[f]);
    await unlock();
    assert.equal(code, 4);
    assert.equal(wrong.length, 1, wrong.join('、'));
    assert.equal(await update(dir), 0);
    assert.deepEqual(expected(dir), upgraded);
  });

  await test('清单没签名、改过、比安装程序还旧：都不装，原来的文件不动', async () => {
    const dir = usedOld('unsigned');
    const before = snapshot(dir);
    const good = fs.readFileSync(path.join(net.dir, 'online.json'), 'utf8');
    const plain = good.replace(/,"signature":"[^"]*"\}$/, '}');
    const bad = [plain, good.replace('"obsolete":[', '"obsolete": ['), sign(plain.replace('"version":"0.68.0+mcp.20261220"', '"version":"0.68.0+mcp.20261219"'), privateKey, keys)];
    net.other = at('bad-online');
    fs.mkdirSync(net.other);
    for (const text of bad) {
      assert.notEqual(text, good);
      fs.writeFileSync(path.join(net.other, 'online.json'), text);
      net.recent = [];
      assert.equal(await run(updater, ['--silent', '--portable', '--dir', dir, '--source', `${SOURCE}other/`]), 1);
      assert.deepEqual(snapshot(dir), before);
    }
  });

  await test('两个来源：用签名对、版本新的那个，不管排在前面还是后面', async () => {
    const next = makePackage(at('both-new'), { ...newFiles, 'BGI_MCP/server/server.mjs': '// 两边不一样新' });
    const out = at('both-online');
    const m = await makeOnline({ newDir: next, prev: path.join(net.dir, 'online.json'), version: '0.68.0+mcp.20261220.2', tools, out }, () => {});
    fs.copyFileSync(path.join(net.dir, m.packs[0].name), path.join(out, m.packs[0].name));
    net.other = out;
    const want = expected(next, kept);
    for (const [i, sources] of [[SOURCE, `${SOURCE}other/`], [`${SOURCE}other/`, SOURCE]].entries()) {
      const dir = usedOld(`both${i}`);
      net.recent = [];
      assert.equal(await run(updater, ['--silent', '--portable', '--dir', dir, ...sources.flatMap((s) => ['--source', s])]), 0);
      assert.deepEqual(expected(dir), want);
    }
    // 装好以后再查：两边都读到才说已是最新，少一边要说清楚
    const log = at('temp', 'BetterGI-MCP-update.log');
    const oneSided = /两个下载来源这次只读到一个|兩個下載來源這次只讀到一個|Only one of the two download sources|ダウンロード元のうち 1 つしか/;
    for (const [other, said] of [[`${SOURCE}other/`, false], [`${SOURCE}none/`, true], [`${SOURCE}slow/`, true]]) {
      fs.rmSync(log, { force: true });
      net.recent = [];
      assert.equal(await run(updater, ['--silent', '--portable', '--dir', at('both0'), '--source', other, '--source', `${SOURCE}other/`]), 0);
      assert.equal(oneSided.test(fs.readFileSync(log, 'utf8')), said, other);
    }
    // 新的那边签名不对，就用另一边的
    const file = path.join(out, 'online.json');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/,"signature":"[^"]*"\}$/, '}'));
    const dir = usedOld('both2');
    net.recent = [];
    assert.equal(await run(updater, ['--silent', '--portable', '--dir', dir, '--source', `${SOURCE}other/`, '--source', SOURCE]), 0);
    assert.deepEqual(expected(dir), upgraded);
  });

  await test('暂存文件夹里被人放了东西：补丁工具用自己带的，恢复日志不会动到外面的文件', async () => {
    const dir = usedOld('planted');
    const stage = path.join(dir, '.bgimcp-update');
    fs.mkdirSync(path.join(stage, 'backup-1'), { recursive: true });
    fs.writeFileSync(path.join(stage, 'hpatchz.exe'), '不是补丁工具');
    fs.writeFileSync(at('outside.txt'), '外面的文件');
    fs.writeFileSync(path.join(stage, 'journal.txt'), 'backup-1\nA\t7\t../outside.txt\nend');
    assert.equal(await update(dir), 0);
    assert.deepEqual(expected(dir), upgraded);
    assert.equal(fs.readFileSync(at('outside.txt'), 'utf8'), '外面的文件');
    assert.ok(net.bytes < 1 << 20, `差分没用上，下了 ${net.bytes} 字节`);
  });

  await test('自带的 User 文件：用户删掉的不补，新增的照装；User 整个没了就全部补上', async () => {
    const dir = usedOld('deleted');
    fs.rmSync(path.join(dir, 'User', 'I18n', 'en.json'));
    assert.equal(await update(dir), 0);
    const { 'User/I18n/en.json': _gone, ...want } = upgraded;
    assert.deepEqual(expected(dir), want);
    assert.equal(await update(dir), 0);
    assert.deepEqual(expected(dir), want);
    fs.rmSync(path.join(dir, 'User'), { recursive: true });
    assert.equal(await update(dir), 0);
    for (const f of ['User/I18n/en.json', 'User/AutoFight/a.txt', 'User/new-default.txt']) assert.equal(snapshot(dir)[f], sha(newFiles[f]), f);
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

  await test('BetterGI 还开着：不动文件，退出码 3；下载的已经清掉，关了再来不用重新下', async () => {
    const dir = usedOld('running');
    const stage = path.join(dir, '.bgimcp-update');
    fs.mkdirSync(path.join(stage, 'dl'), { recursive: true });
    fs.writeFileSync(path.join(stage, 'dl', 'pack-0.67.0-mcp.20261101.bin.0-9'), '更早一次没下完的');
    const exe = path.join(dir, 'BetterGI.exe');
    fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'PING.EXE'), exe);
    const before = snapshot(dir);
    const p = spawn(exe, ['-n', '60', '127.0.0.1'], { stdio: 'ignore' });
    await sleep(500);
    const code = await update(dir);
    const gone = new Promise((r) => p.once('exit', r));
    p.kill();
    await gone;
    assert.equal(code, 3);
    assert.deepEqual(snapshot(dir), before);
    assert.deepEqual(fs.readdirSync(path.join(stage, 'dl')), []);
    assert.ok(fs.readdirSync(path.join(stage, 'new')).every((n) => /^\d+$/.test(n)), '还原差分的临时文件没删');
    net.bytes = 0;
    assert.equal(await update(dir), 0);
    assert.deepEqual(expected(dir), upgraded);
    assert.equal(net.bytes, 0);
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
    const stage = path.join(dir, '.bgimcp-update');
    clearReplaced(dir); // 别的客户端重启时，这个还在用
    assert.equal(listFiles(stage).length, 1);
    const gone = new Promise((r) => p.once('exit', r));
    p.kill();
    await gone;
    clearReplaced(dir); // 这个也重启了
    assert.ok(!fs.existsSync(stage), '换下来的旧 node.exe 没清掉');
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

  await test('亮点：两种语言条数一样，版本号要对得上，旧程序要的语言也有', () => {
    const file = at('highlights.json');
    const good = { version: '0.68.0+mcp.20261220', 'zh-Hans': ['一'], en: ['1'] };
    fs.writeFileSync(file, JSON.stringify(good));
    // v0.6 和更早的更新程序在繁中、日文系统上按自己的语言取，取不到就不显示
    assert.deepEqual(readHighlights(file, good.version), { 'zh-Hans': ['一'], en: ['1'], 'zh-Hant': ['一'], ja: ['1'] });
    assert.throws(() => readHighlights(file, '0.68.0+mcp.20261221'), /不是这一版/);
    fs.writeFileSync(file, JSON.stringify({ ...good, en: [] }));
    assert.throws(() => readHighlights(file, good.version), /en/);
  });

  await test('下一版沿用以前的 pack，只多下变了的', async () => {
    const next = makePackage(at('next'), { ...newFiles, 'BGI_MCP/server/server.mjs': '// 3' });
    const out = at('online2');
    const m = await makeOnline({ newDir: next, prev: path.join(net.dir, 'online.json'), version: '0.68.0+mcp.20261221', tools, out }, () => {});
    assert.equal(m.packs.length, 2);
    assert.ok(m.packs[1].size < 10_000);
    assert.ok(m.obsolete.some((o) => o.path === 'vcruntime140_cor3.dll'));
    fs.copyFileSync(path.join(net.dir, m.packs[0].name), path.join(out, m.packs[0].name));
    const site = net.dir;
    net.dir = out;
    assert.equal(await update(at('fresh')), 0);
    assert.ok(net.bytes < 10_000);
    const dir = usedOld('two');
    assert.equal(await update(dir), 0);
    assert.deepEqual(expected(dir), expected(next, kept));
    net.dir = site; // 后面的安全组还要用这一版
  });

  const uninstall = (dir) => run(updater, ['--silent', '--uninstall', '--dir', dir]);
  const node = path.join(at('up'), 'BGI_MCP', 'node', 'node.exe');
  await test('卸载：接入没撤掉、AI 客户端开着、有文件被占着，都一个文件也不删', async () => {
    const dir = at('up');
    fs.copyFileSync(process.execPath, node);
    const script = path.join(dir, 'BGI_MCP', 'setup', 'undo.mjs');
    const good = fs.readFileSync(script);
    fs.writeFileSync(script, `console.log(JSON.stringify({ done: [], failed: ['假的：没撤掉'] }))`);
    const before = snapshot(dir);
    assert.equal(await uninstall(dir), 1);
    assert.deepEqual(snapshot(dir), before);
    fs.writeFileSync(script, good);
    const ready = snapshot(dir);

    const p = spawn(node, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
    await sleep(500);
    const code = await uninstall(dir);
    const gone = new Promise((r) => p.once('exit', r));
    p.kill();
    await gone;
    assert.equal(code, 3);
    assert.deepEqual(snapshot(dir), ready);

    const unlock = await lock(path.join(dir, 'same.dll'));
    const locked = await uninstall(dir);
    await unlock();
    assert.equal(locked, 1);
    assert.deepEqual(snapshot(dir), ready);
  });

  await test('卸载：先撤接入，再删文件，只剩用户自己的东西和旧切号器', async () => {
    const dir = at('up');
    const log = at('temp', 'BetterGI-MCP-update.log');
    fs.rmSync(log, { force: true });
    assert.equal(await uninstall(dir), 0);
    assert.match(fs.readFileSync(log, 'utf8'), /假的接入/);
    assert.deepEqual(listFiles(dir), [...Object.keys(MINE), ...Object.keys(SWITCHER), 'User/I18n/en.json', 'User/new-default.txt', 'User/old-default.txt'].sort());
    assert.equal(await uninstall(at('docs')), 1);
    assert.deepEqual(listFiles(at('docs')).length, listFiles(newDir).length + 1);
  });
}
