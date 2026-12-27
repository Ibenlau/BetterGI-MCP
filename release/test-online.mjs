// 生成 online.json 和 pack 的离线测试：老 pack 退役、差分合并、旧文件清单。不做差分，所以不用 HDiffPatch，Linux、Windows 都能跑。
// node release/test-online.mjs；test.mjs 开头会先跑它。真的做差分、真的装，在 installer/test.mjs 里测

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { makeOnline, packName } from './online.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bgi-online-test-'));
const at = (...p) => path.join(root, ...p);
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const V = [1, 2, 3, 4].map((n) => `0.68.0+mcp.2027010${n}`);
let count = 0;

/** 造一个发布包，生成它的清单。prev 是上一次的结果 */
async function release(version, files, prev, change = (m) => m) {
  const newDir = at(`new${++count}`), out = at(`out${count}`);
  let sums = '';
  for (const [rel, data] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(newDir, rel)), { recursive: true });
    fs.writeFileSync(path.join(newDir, rel), data);
    sums += `${sha(data)}  ${rel}\n`;
  }
  fs.writeFileSync(path.join(newDir, 'SHA256SUMS.txt'), sums);
  if (prev) fs.writeFileSync(at(`prev${count}.json`), JSON.stringify(change(structuredClone(prev.manifest))));
  const lines = [];
  const manifest = await makeOnline({ newDir, out, version, prev: prev && at(`prev${count}.json`) }, (l) => lines.push(l));
  return { manifest, log: lines.join('\n'), dirs: { ...prev?.dirs, [packName(version)]: out } };
}
/** 从 pack 里把一个文件取出来，要和发布包里的一样 */
function check({ manifest, dirs }, files) {
  for (const [rel, data] of Object.entries(files)) {
    const [pack, start, length] = manifest.files.find((f) => f.path === rel).blob;
    const { name, size } = manifest.packs[pack], bytes = fs.readFileSync(path.join(dirs[name], name));
    assert.equal(bytes.length, size);
    assert.deepEqual(zlib.inflateRawSync(bytes.subarray(start, start + length)), Buffer.from(data), rel);
  }
}
const names = (r) => r.manifest.packs.map((p) => p.name);

try {
  const big = crypto.randomBytes(100_000), big2 = crypto.randomBytes(100_000), small = crypto.randomBytes(5000);
  const first = { 'a.bin': big, 'b.bin': big2, 's.txt': small };
  const v1 = await release(V[0], first);
  assert.deepEqual([names(v1), v1.manifest.previous], [[packName(V[0])], undefined]);

  // 以前带切号器、现在不带：它和两个双击入口都不进清单，别的旧文件照常清
  const switcher = { 'BGI_MCP/accounts/accounts.mjs': '// 旧', 'BGI_MCP/accounts/panel.ps1': '# 旧', '切换账号.cmd': '旧', 'Switch-Account.cmd': '旧' };
  const had = await release(V[0], { ...first, ...switcher, 'BGI_MCP/setup/accounts.mjs': '// 旧' });
  const without = await release(V[1], first, had, (m) => ({ ...m, obsolete: [{ path: 'BGI_MCP/accounts/old.mjs', sha256: [sha('旧')] }] }));
  assert.deepEqual(without.manifest.obsolete.map((o) => o.path), ['BGI_MCP/setup/accounts.mjs']);

  // 还有一半在用：老 pack 留着，没变的不重复存
  const second = { ...first, 'b.bin': crypto.randomBytes(100_000) };
  const v2 = await release(V[1], second, v1);
  check(v2, second);
  assert.deepEqual([names(v2), v2.manifest.previous], [[packName(V[0]), packName(V[1])], { version: V[0], packs: [packName(V[0])] }]);

  // 只剩那个小文件在用：搬进新 pack，老的退役。上一版用过的还记着，下载站上先不删
  const third = { ...second, 'a.bin': 'new' };
  const v3 = await release(V[2], third, v2);
  check(v3, third);
  assert.deepEqual([names(v3), v3.manifest.previous.packs], [[packName(V[1]), packName(V[2])], names(v2)]);
  assert.match(v3.log, /20270101\.bin：0\.2 MB 里还在用 0\.0 MB，不到一成/);
  const v4 = await release(V[3], third, v3);
  assert.deepEqual([names(v4), v4.manifest.previous.packs], [names(v3).slice(0, 2), names(v3)]);
  console.log('✓ 老 pack 里还在用的不到一成就退役，内容搬进新 pack，记下上一版用了哪些');

  // 两个文件现在内容一样、以前不一样：差分合在一起；退役的 pack 里的差分不能再指过去
  const same = { ...second, 'c.bin': second['b.bin'] }, from = ['1', '2', '3'].map((c) => c.repeat(64));
  const merged = await release(V[2], same, v2, (m) => {
    const b = m.files.find((f) => f.path === 'b.bin');
    b.diffs = [{ from: from[0], blob: [1, 0, 10] }, { from: from[1], blob: [0, 5, 10] }];
    m.files.push({ ...b, path: 'c.bin', diffs: [{ from: from[1], blob: [1, 20, 10] }, { from: from[2], blob: [1, 30, 10] }] });
    return m;
  });
  const diffs = (r, rel) => r.manifest.files.find((f) => f.path === rel).diffs;
  for (const rel of ['b.bin', 'c.bin']) assert.deepEqual(diffs(merged, rel).map((d) => d.from), from);
  const dropped = await release(V[3], third, merged);
  assert.deepEqual(diffs(dropped, 'b.bin'), [{ from: from[0], blob: [names(dropped).indexOf(packName(V[1])), 0, 10] }, { from: from[2], blob: [names(dropped).indexOf(packName(V[1])), 30, 10] }]);
  console.log('✓ 内容一样的文件，差分合在一起；指着退役 pack 的差分丢掉');

  // 旧文件清单不分大小写：各版写得不一样的合成一条，现在还有的不算
  const { manifest: gone } = await release(V[1], { 'S.TXT': small }, v1, (m) => ({ ...m, obsolete: [{ path: 'Old/X.dll', sha256: [from[0]] }, { path: 'old/x.dll', sha256: [from[1]] }, { path: 'BGI_MCP/share/data/sources.json', sha256: [from[2]] }] }));
  assert.deepEqual(gone.obsolete, [{ path: 'Old/X.dll', sha256: from.slice(0, 2) }, { path: 'a.bin', sha256: [sha(big)] }, { path: 'b.bin', sha256: [sha(big2)] }]);
  await assert.rejects(release(V[1], { 'BGI_MCP/share/data/sources.json': '{}' }, v1), /不该有/);
  await assert.rejects(makeOnline({ newDir: at('new1'), out: at('x'), version: V[1], olds: [at('new1')] }), /用法/);
  console.log('✓ 旧文件清单不分大小写合并；账号和订阅源的数据不进包也不进清单');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
