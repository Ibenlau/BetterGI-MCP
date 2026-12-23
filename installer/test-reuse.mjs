// 本地复用和限频的测试，由 test.mjs 带着跑：编译、假下载站、签名钥匙都用它的。
//   node installer/test.mjs --tools <HDiffPatch 工具文件夹> --part reuse

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export async function reuseTests({ at, test, update, net, sha, makePackage, expected, snapshot, listFiles, newDir, newFiles, oldDir, lock, sign }) {
  const log = at('temp', 'BetterGI-MCP-update.log');
  const REUSED = /本地复用 (\d+) 个文件（省去 (.+?) 下载）|本機沿用 (\d+) 個檔案（省去 (.+?) 下載）|Reused (\d+) local files \((.+?) less to download\)|PC にある (\d+) 個のファイルを再利用しました（ダウンロードを (.+?) 節約）/;
  /** 日志里说复用了几个、省了多少。没说就是 null */
  const said = () => {
    const m = REUSED.exec(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '');
    return m && { count: Number(m.slice(1).filter(Boolean)[0]), size: m.slice(1).filter(Boolean)[1] };
  };
  /** 内容、大小、修改时间、属性都要和原来一样，也不能多出文件 */
  const state = (dir) => listFiles(dir).map((f) => {
    const s = fs.statSync(path.join(dir, f));
    return [f, s.size, s.mtimeMs, s.ctimeMs, s.mode, sha(fs.readFileSync(path.join(dir, f)))];
  });
  const MODEL = 'Assets/Model/a.onnx';
  // 官方版：模型、dll 和这一版一样；BetterGI.exe 不一样；没有 BGI_MCP；还有用户自己的设置
  const official = (dir, more = {}) => makePackage(dir, {
    'BetterGI.exe': fs.readFileSync(path.join(oldDir, 'BetterGI.exe')), [MODEL]: newFiles[MODEL], 'same.dll': newFiles['same.dll'],
    'Assets/说明.txt': newFiles['Assets/说明.txt'], 'User/config.json': '{"官方的":1}', 'User/I18n/en.json': newFiles['User/I18n/en.json'], ...more,
  });
  const install = async (name, ...args) => {
    fs.rmSync(log, { force: true });
    assert.equal(await update(at(name), ...args), 0);
    assert.deepEqual(expected(at(name)), expected(newDir));
    assert.ok(!fs.existsSync(at(name, '.bgimcp-update')));
  };
  const modelSize = newFiles[MODEL].length;

  await test('本地复用：一样的文件直接复制，只下不一样的；官方版一点没变', async () => {
    const seed = official(at('seed', 'BetterGI'));
    // 只读的文件也要能借，借来的不能跟着变成只读
    fs.chmodSync(path.join(seed, 'same.dll'), 0o444);
    const before = state(seed);
    await install('reuse', '--seed-dir', seed);
    assert.deepEqual(state(seed), before);
    assert.ok(net.bytes < modelSize / 2, `又下了 ${net.bytes} 字节`);
    assert.deepEqual(said(), { count: 4, size: '40 MB' });
    fs.accessSync(at('reuse', 'same.dll'), fs.constants.W_OK);
    fs.chmodSync(path.join(seed, 'same.dll'), 0o666);
  });

  await test('本地复用：自己能找到常见位置的官方版；要装到的文件夹不当来源', async () => {
    const before = state(at('seed'));
    await install('auto', '--seed-drive', at('seed'));
    assert.deepEqual(state(at('seed')), before);
    assert.equal(said()?.count, 4);
    // 装坏了再修：目标自己就在常见位置，不能把它当来源
    const inside = path.join('drive', 'BetterGI');
    await install(inside);
    fs.writeFileSync(at(inside, 'same.dll'), '坏了');
    await install(inside, '--seed-drive', at('drive'));
    assert.doesNotMatch(fs.readFileSync(log, 'utf8'), /可以借用的 BetterGI/);
    assert.equal(said(), null);
  });

  await test('本地复用：大小一样、内容不对的不用，照常下载；说的数字不含它', async () => {
    const wrong = Buffer.from(newFiles[MODEL]);
    wrong[wrong.length >> 1] ^= 255;
    const seed = official(at('seed-wrong'), { [MODEL]: wrong });
    const before = state(seed);
    await install('wrong', '--seed-dir', seed);
    assert.deepEqual(state(seed), before);
    assert.ok(net.bytes > modelSize);
    assert.equal(said().count, 3);
    assert.match(said().size, / KB$/);
  });

  await test('本地复用：是链接、读不了、文件夹不存在，都改成下载', async () => {
    const seed = official(at('seed-link'));
    // 联接点不用管理员权限就能建。里面的内容是对的，也不跟过去
    fs.renameSync(path.join(seed, 'Assets'), at('elsewhere'));
    fs.symlinkSync(at('elsewhere'), path.join(seed, 'Assets'), 'junction');
    await install('linked', '--seed-dir', seed);
    assert.ok(net.bytes > modelSize);
    assert.equal(said().count, 2);
    assert.ok(fs.lstatSync(path.join(seed, 'Assets')).isSymbolicLink());
    assert.deepEqual(listFiles(at('elsewhere')), ['Model/a.onnx', '说明.txt']);

    // 整个来源文件夹就是链接
    fs.symlinkSync(at('seed', 'BetterGI'), at('seed-junction'), 'junction');
    net.bytes = 0;
    await install('root-linked', '--seed-dir', at('seed-junction'));
    assert.equal(said(), null);

    const denied = path.join(at('seed', 'BetterGI'), 'same.dll');
    const me = execFileSync('whoami', { encoding: 'utf8' }).trim();
    execFileSync('icacls', [denied, '/deny', `${me}:(RD)`], { stdio: 'pipe' });
    try {
      await install('denied', '--seed-dir', at('seed', 'BetterGI'));
    } finally {
      execFileSync('icacls', [denied, '/remove:d', me], { stdio: 'pipe' });
    }
    assert.equal(said().count, 3);
    await install('missing', '--seed-dir', at('没有这个文件夹'));
    assert.equal(said(), null);
    assert.equal(await update(at('bad-arg'), '--seed-dir'), 2);
  });

  await test('本地复用：官方版的文件正被别的程序打开着，照样能借', async () => {
    const seed = at('seed', 'BetterGI');
    const before = snapshot(seed);
    const unlock = await lock(path.join(seed, ...MODEL.split('/')));
    try {
      await install('opened', '--seed-dir', seed);
    } finally {
      await unlock();
    }
    assert.equal(said().count, 4);
    assert.deepEqual(snapshot(seed), before);
  });

  await test('限频：10 秒最多 30 次、用得满；收到 429 所有线程一起停够时间再接着下', async () => {
    // 45 个小文件，彼此隔得很远，每个都要单独请求一次
    const files = {}, entries = [], chunks = [];
    let offset = 0;
    const base = JSON.parse(fs.readFileSync(path.join(net.dir, 'online.json'), 'utf8'));
    for (let i = 0; i < 45; i++) {
      const data = crypto.randomBytes(1000);
      // deflate 的“不压缩”块：头 5 个字节，后面就是原文
      const blob = Buffer.concat([Buffer.from([1, 0xe8, 0x03, 0x17, 0xfc]), data, Buffer.alloc(300 << 10)]);
      files[`f/${i}.bin`] = data;
      entries.push({ path: `f/${i}.bin`, size: data.length, sha256: sha(data), blob: [0, offset, data.length + 5] });
      chunks.push(blob);
      offset += blob.length;
    }
    const dir = net.dir;
    net.dir = at('many');
    fs.mkdirSync(net.dir);
    fs.writeFileSync(path.join(net.dir, base.packs[0].name), Buffer.concat(chunks));
    fs.writeFileSync(path.join(net.dir, 'online.json'), sign(JSON.stringify({ format: 1, version: base.version, packs: [{ ...base.packs[0], size: offset }], obsolete: [], files: entries })));
    try {
      Object.assign(net, { throttleAt: 12, retryAfter: '3' });
      assert.equal(await update(at('many-files')), 0);
    } finally {
      net.dir = dir;
    }
    assert.deepEqual(snapshot(at('many-files')), Object.fromEntries(Object.entries(files).map(([k, v]) => [k, sha(v)]).sort(([a], [b]) => (a < b ? -1 : 1))));
    // 1 次清单、45 段、被 429 的那一段再来一次
    assert.equal(net.log.length, 47);
    assert.equal(net.throttled, 1);
    const times = net.log.map((r) => r.time);
    // 请求到达假下载站的时刻会有一点抖动，所以按 9.5 秒量
    const busiest = Math.max(...times.map((t) => times.filter((x) => x >= t && x < t + 9500).length));
    assert.equal(busiest, 30, `9.5 秒里最多 ${busiest} 次`);
    const hit = net.log.find((r) => r.throttle).time;
    // 已经发出去的几个不算，之后 3 秒里一个新的也不能有
    assert.deepEqual(times.filter((t) => t > hit + 300 && t < hit + 2900), []);
    assert.ok(times.some((t) => t >= hit + 2900 && t < hit + 5000), '等够了没有马上接着下');
  });
}
