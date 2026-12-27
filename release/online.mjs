#!/usr/bin/env node
// 生成在线安装和更新要用的两个文件：
//   online.json          这一版的文件清单，格式见 installer/src/Manifest.cs
//   pack-<版本>.bin      这一版新增或变了的文件（压缩过），加上从以前各版升上来的差分
// 用法：
//   node release/online.mjs --new <新版发布包文件夹> --version <版本号> --tools <放着 hdiffz.exe 和 hpatchz.exe 的文件夹>
//     --out <输出目录> [--highlights <亮点文件，默认 release/highlights.json>] [--prev <上一版的 online.json>] [--old <以前公开过的发布包文件夹>] [--old …]
// --prev 里已经有的内容直接引用以前的 pack，不重复上传。老 pack 里还在用的不到一成时，把这点内容搬进新 pack，让它退役。
// 哪些 pack 可以从下载站删，看 r2-audit.mjs：这一版和上一版用到的都要留着。
// 每个差分都当场还原一遍，核对过 SHA-256 才收进去。零依赖。--tools 只有给了 --old 才用得到，那时只能在 Windows 上跑。

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { checkTool } from '../installer/build.mjs';

const SUMS = 'SHA256SUMS.txt';
const VERSION = /^\d+\.\d+\.\d+\+mcp\.\d{8}(\.\d+)?$/;
// 太小的文件直接下完整的；差分省不到三成的也不要
const MIN_DIFF_SIZE = 64 << 10;
const WORTH = 0.7;
// 老 pack 里还在用的内容少于这么多，就不值得为它留着整个 pack
const MIN_LIVE = 0.1;
const deflate = promisify(zlib.deflateRaw);
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const isUser = (rel) => /^user\//i.test(rel);
// 和 installer/src/Manifest.cs 的 Paths 一致
const isProtected = (rel) => isUser(rel) || /^bgi_mcp\/(accounts|share)\/data\//i.test(rel);
// v0.4–v0.6 自带的切号器，新版不带了。不列进要清掉的旧文件：老用户还在用，里面存着他的号
const isSwitcher = (rel) => /^(bgi_mcp\/accounts\/|(切换账号|switch-account)\.cmd$)/i.test(rel);
export const packName = (version) => `pack-${version.replace('+', '-')}.bin`;

function readSums(dir) {
  const text = fs.readFileSync(path.join(dir, SUMS));
  const map = new Map(text.toString('utf8').trim().split('\n').map((l) => [l.slice(66).trim(), l.slice(0, 64)]));
  return map.set(SUMS, sha256(text));
}

/** 更新完给用户看的亮点。每次发版都要重写，所以文件里的版本号要和这一版对得上 */
export function readHighlights(file, version) {
  const { version: written, ...langs } = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (written !== version) throw new Error(`${path.basename(file)} 写的是 ${written}，不是这一版 ${version}：先改成这一版的亮点`);
  const count = langs['zh-Hans']?.length;
  for (const lang of ['zh-Hans', 'en']) {
    if (!count || langs[lang]?.length !== count || langs[lang].some((t) => !t?.trim())) throw new Error(`${path.basename(file)} 简中和英文的条数要一样，不能空着：${lang}`);
  }
  // v0.6 和更早的更新程序在繁中、日文系统上只认这两个名字，没有就什么都不显示。没人再用那些版本时可以去掉
  return { ...langs, 'zh-Hant': langs['zh-Hans'], ja: langs.en };
}

export async function makeOnline({ newDir, olds = [], prev, version, tools, out, highlights }, log = console.log) {
  if (!newDir || !version || !out || (olds.length && !tools)) throw new Error('用法见 release/online.mjs 开头');
  if (!VERSION.test(version)) throw new Error(`版本号要写成 0.68.0+mcp.20261213 这样：${version}`);
  if (fs.existsSync(out)) throw new Error(`输出目录已经存在，请换个名字：${out}`);
  const [hdiffz, hpatchz] = olds.length ? ['hdiffz', 'hpatchz'].map((n) => checkTool(path.join(tools, `${n}.exe`), n)) : [];
  const before = prev ? JSON.parse(fs.readFileSync(prev, 'utf8')) : { packs: [], files: [], obsolete: [] };
  if (before.version === version) throw new Error(`--prev 就是这一版：${version}`);
  const now = readSums(newDir);
  const old = olds.map((dir) => ({ dir, sums: readSums(dir) }));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bgi-online-'));
  fs.mkdirSync(out, { recursive: true });
  const name = packName(version);
  const fd = fs.openSync(path.join(out, name), 'wx');
  const packs = [...before.packs, { name, tag: `v${version}`, size: 0 }];
  const self = packs.length - 1;
  let offset = 0, diffBytes = 0, diffCount = 0, reused = 0;
  const append = (data) => {
    fs.writeSync(fd, data);
    offset += data.length;
    return [self, offset - data.length, data.length];
  };
  const blobs = new Map(before.files.map((f) => [f.sha256, f.blob]));
  // 两个文件内容一样、以前的内容不一样时，差分各有各的，要合在一起
  const oldDiffs = new Map(before.files.map((f) => [f.sha256, []]));
  for (const f of before.files) for (const d of f.diffs ?? []) if (!oldDiffs.get(f.sha256).some((x) => x.from === d.from)) oldDiffs.get(f.sha256).push(d);
  retirePacks({ before, now, blobs, oldDiffs, log });

  function makeDiff(from, was, to, hash) {
    const [a, b, d, r] = ['old', 'new', 'diff', 'back'].map((n) => path.join(tmp, n));
    fs.copyFileSync(from, a);
    // 旧发布包后来被动过的话，做出来的差分在用户那边用不上
    if (sha256(fs.readFileSync(a)) !== was) throw new Error(`${from} 和那一版的 ${SUMS} 对不上，请用当时发布的那一份`);
    fs.writeFileSync(b, to);
    execFileSync(hdiffz, ['-m-6', '-SD', '-d', '-f', '-p-8', '-c-zstd-21-24', a, b, d], { stdio: 'pipe' });
    execFileSync(hpatchz, ['-f', a, d, r], { stdio: 'pipe' });
    if (sha256(fs.readFileSync(r)) !== hash) throw new Error(`差分还原出来的内容不对：${from}`);
    return fs.readFileSync(d);
  }

  const files = [];
  try {
    for (const [rel, hash] of now) {
      const data = fs.readFileSync(path.join(newDir, ...rel.split('/')));
      if (sha256(data) !== hash) throw new Error(`${rel} 和 ${SUMS} 对不上`);
      if (isProtected(rel) && !isUser(rel)) throw new Error(`发布包里不该有账号和订阅源的数据：${rel}`);
      const was = before.files.find((f) => f.path === rel);
      const entry = { path: rel, size: data.length, sha256: hash };
      // 内容一样的文件只存一份。空文件压缩后也有两个字节，不用特别处理
      if (blobs.has(hash)) reused++;
      else blobs.set(hash, append(await deflate(data, { level: 9 })));
      entry.blob = blobs.get(hash);

      const diffs = [...(oldDiffs.get(hash) ?? [])];
      if (data.length >= MIN_DIFF_SIZE && /^[\x20-\x7e]+$/.test(rel)) {
        for (const { dir, sums } of old) {
          const from = sums.get(rel);
          if (!from || from === hash || diffs.some((d) => d.from === from)) continue;
          const diff = makeDiff(path.join(dir, ...rel.split('/')), from, data, hash);
          if (diff.length > entry.blob[2] * WORTH) continue;
          diffs.push({ from, blob: append(diff) });
          diffCount++;
          diffBytes += diff.length;
        }
      }
      if (diffs.length) entry.diffs = diffs;
      if (isUser(rel)) {
        const known = new Set([...(was?.known ?? []), ...(was ? [was.sha256] : []), ...old.map((o) => o.sums.get(rel)).filter(Boolean)]);
        known.delete(hash);
        if (known.size) entry.known = [...known];
      }
      files.push(entry);
    }
  } finally {
    fs.closeSync(fd);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  packs[self].size = offset;

  // 以前有、现在没有的文件。记下以前的哈希，客户端只删内容对得上的，用户自己放的同名文件不动
  // Windows 不分大小写，各版大小写写得不一样的算同一个
  const gone = new Map();
  const paths = new Set([...now.keys()].map((p) => p.toLowerCase()));
  const leave = (rel, hash) => {
    const key = rel.toLowerCase();
    if (paths.has(key) || isProtected(rel) || isSwitcher(rel)) return;
    if (!gone.has(key)) gone.set(key, { path: rel, sha256: new Set() });
    gone.get(key).sha256.add(hash);
  };
  for (const o of before.obsolete) for (const h of o.sha256) leave(o.path, h);
  for (const f of before.files) leave(f.path, f.sha256);
  for (const { sums } of old) for (const [rel, h] of sums) leave(rel, h);
  const obsolete = [...gone.values()].map((o) => ({ path: o.path, sha256: [...o.sha256] }));

  // 只留还用得着的 pack，序号跟着改
  const used = new Set(files.flatMap((f) => [f.blob[0], ...(f.diffs ?? []).map((d) => d.blob[0])]));
  const keep = packs.map((_, i) => i).filter((i) => used.has(i));
  const renumber = (blob) => [keep.indexOf(blob[0]), blob[1], blob[2]];
  const manifest = {
    format: 1, version, ...(highlights && { highlights }), packs: keep.map((i) => packs[i]),
    // 客户端不看这一项。r2-audit.mjs 靠它知道上一版用了哪些 pack：这一版出问题要退回去时，下载站上得还齐全
    ...(before.version && { previous: { version: before.version, packs: before.packs.map((p) => p.name) } }), obsolete,
    files: files.map((f) => ({ ...f, blob: renumber(f.blob), ...(f.diffs && { diffs: f.diffs.map((d) => ({ ...d, blob: renumber(d.blob) })) }) })),
  };
  fs.writeFileSync(path.join(out, 'online.json'), JSON.stringify(manifest));
  const download = manifest.files.reduce((set, f) => set.set(f.sha256, f.blob[2]), new Map());
  log(`已生成：${out}`);
  log(`  ${files.length} 个文件，全新安装要下 ${mb([...download.values()].reduce((a, b) => a + b, 0))}`);
  log(`  ${name} ${mb(offset)}，其中差分 ${diffCount} 个、${mb(diffBytes)}；沿用以前的内容 ${reused} 个`);
  log(`  升级时要清掉的旧文件 ${obsolete.length} 个${obsolete.length ? '：' + obsolete.map((o) => o.path).join('、') : ''}`);
  return manifest;
}

/** 还在用的不到一成的老 pack 退役：完整内容当成没有，后面会重新压缩、写进新 pack；里面的差分丢掉，给了那一版的 --old 会重做 */
function retirePacks({ before, now, blobs, oldDiffs, log }) {
  const live = before.packs.map(() => 0);
  for (const hash of new Set(now.values())) for (const blob of [blobs.get(hash), ...(oldDiffs.get(hash) ?? []).map((d) => d.blob)]) if (blob) live[blob[0]] += blob[2];
  const retired = new Set(live.map((_, i) => i).filter((i) => live[i] < before.packs[i].size * MIN_LIVE));
  for (const [i, p] of before.packs.entries()) log(`以前的 ${p.name}：${mb(p.size)} 里还在用 ${mb(live[i])}${retired.has(i) ? '，不到一成，搬进新 pack，让它退役' : ''}`);
  for (const [hash, blob] of blobs) if (retired.has(blob[0])) blobs.delete(hash);
  for (const [hash, diffs] of oldDiffs) oldDiffs.set(hash, diffs.filter((d) => !retired.has(d.blob[0])));
}

const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const all = (n) => args.flatMap((a, i) => (a === n && args[i + 1] ? [args[i + 1]] : []));
  const one = (n) => all(n)[0];
  try {
    const highlights = readHighlights(one('--highlights') ?? fileURLToPath(new URL('./highlights.json', import.meta.url)), one('--version'));
    await makeOnline({ highlights, newDir: one('--new'), olds: all('--old'), prev: one('--prev'), version: one('--version'), tools: one('--tools'), out: one('--out') });
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exitCode = 1;
  }
}
