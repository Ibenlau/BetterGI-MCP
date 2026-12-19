#!/usr/bin/env node
// 打升级包：只装旧版没有或内容变了的文件，用户解压后覆盖旧文件夹就行。
//   node release/upgrade.mjs --new <新版发布包文件夹> --old <旧版 SHA256SUMS.txt> [--old …] --out <升级包.zip>
// 给几个旧版，升级包就能从哪几版直接升。零依赖。

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipDirectory } from './zip.mjs';

const SUMS = 'SHA256SUMS.txt';
const readSums = (file) => new Map(fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => [l.slice(66).trim(), l.slice(0, 64)]));

export function makeUpgrade({ newDir, olds, out }, log = console.log) {
  if (!newDir || !olds?.length || !out) throw new Error('用法：node release/upgrade.mjs --new <文件夹> --old <SHA256SUMS.txt> [--old …] --out <升级包.zip>');
  const staging = `${out}.files`;
  for (const p of [out, staging]) if (fs.existsSync(p)) throw new Error(`已经存在，不覆盖：${p}`);
  const now = readSums(path.join(newDir, SUMS));
  const before = olds.map(readSums);
  const changed = [...now.keys()].filter((rel) => before.some((o) => o.get(rel) !== now.get(rel)));
  if (!changed.length) throw new Error('和旧版一样，没有要升级的文件');
  // 覆盖安装会直接盖掉同名文件，User 里只有译文能盖，其余可能是用户改过的
  const touchy = changed.filter((rel) => /^user\//i.test(rel) && !/^user\/i18n\//i.test(rel));
  if (touchy.length) throw new Error(`会盖掉用户可能改过的文件，这一版只能发完整包：${touchy.join('、')}`);

  try {
    for (const rel of [...changed, SUMS]) {
      const data = fs.readFileSync(path.join(newDir, ...rel.split('/')));
      if (rel !== SUMS && crypto.createHash('sha256').update(data).digest('hex') !== now.get(rel)) throw new Error(`${rel} 和新版的 ${SUMS} 对不上`);
      const dst = path.join(staging, ...rel.split('/'));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, data);
    }
    // 不套一层文件夹，解压时直接选旧文件夹就能覆盖
    const zip = zipDirectory(staging, out, '');
    log(`升级包已生成：${out}（${changed.length + 1} 个文件，${(zip.bytes / 1e6).toFixed(1)} MB）`);
  } finally { fs.rmSync(staging, { recursive: true, force: true }); }
  const left = [...new Set(before.flatMap((o) => [...o.keys()]))].filter((rel) => !now.has(rel));
  if (left.length) log(`⚠ 新版已经没有、覆盖后会留在旧文件夹里的：${left.join('、')}`);
  return { changed, left };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const all = (name) => args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]] : []));
  try { makeUpgrade({ newDir: all('--new')[0], olds: all('--old'), out: all('--out')[0] }); } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exitCode = 1;
  }
}
