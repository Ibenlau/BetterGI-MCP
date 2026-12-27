// 编译安装更新程序。要 .NET SDK 8（只用来编译，做出来的 exe 不依赖它）。
//   node installer/build.mjs --hpatchz <hpatchz.exe> --version <版本号> --out <输出目录> [--keys <公钥表>]
// hpatchz.exe 取自 HDiffPatch 官方发布包，哈希对不上就停。
// --keys 默认是 installer/update-keys.json，更新程序只认用里面的钥匙签过的清单，所以一把都没有时不编译。测试时给当场生成的。

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HDIFFPATCH = {
  version: 'v5.1.3',
  url: 'https://github.com/sisong/HDiffPatch/releases/download/v5.1.3/hdiffpatch_v5.1.3_bin_windows64.zip',
  hpatchz: '9703c694b5955c576d9f0e26e98b60941f0bbb53b382b1f1988d75d461e580cb',
  hdiffz: 'f5ed7ac622a2daf4a31cc21ffa8ea1717f92323e79ef5ae695c5c9238a282f52',
};
export const UPDATER = 'BetterGI-MCP.update.exe';
const DIR = fileURLToPath(new URL('.', import.meta.url));

export function checkTool(file, name) {
  const got = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if (got !== HDIFFPATCH[name]) throw new Error(`${name}.exe 不是 HDiffPatch ${HDIFFPATCH.version} 的 windows64 版本，去这里下载：${HDIFFPATCH.url}`);
  return path.resolve(file);
}

/** 公钥表至少要有一把，每把都要是 RSA-3072 以上 */
export function checkKeys(file) {
  const { keys } = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!keys?.length) throw new Error('还没有签名用的公钥：先跑 node release/sign.mjs keygen，见 release/README.md“给清单签名”');
  for (const { n, e } of keys) if (Buffer.from(n ?? '', 'base64').length < 384 || !e) throw new Error(`公钥表里有一把不对：${file}`);
  return path.resolve(file);
}

export function build({ hpatchz, version, out, keys = path.join(DIR, 'update-keys.json') }) {
  if (!hpatchz || !version || !out) throw new Error('用法：node installer/build.mjs --hpatchz <hpatchz.exe> --version <版本号> --out <输出目录>');
  const m = /^(\d+\.\d+\.\d+)\+mcp\.\d{8}(\.\d+)?$/.exec(version);
  if (!m) throw new Error(`版本号要写成 0.68.0+mcp.20261213 这样：${version}`);
  if (fs.existsSync(out)) throw new Error(`输出目录已经存在，请换个名字：${out}`);
  // 每次都完整重编：只换了公钥、版本号没变时，增量编译不会重编，上一次的公钥（比如测试用的）会留在里面
  execFileSync('dotnet', ['build', path.join(DIR, 'BetterGI-MCP.Installer.csproj'), '-c', 'Release', '--no-incremental', '-nologo', '-clp:ErrorsOnly',
    `-p:HPatchz=${checkTool(hpatchz, 'hpatchz')}`, `-p:UpdateKeys=${checkKeys(keys)}`, `-p:InformationalVersion=${version}`, `-p:FileVersion=${m[1]}.0`, '-o', path.resolve(out)], { stdio: 'inherit' });
  // 旁边的 .config 只写着要 .NET Framework 4.8，Windows 10 1903 以上自带，不用一起发
  for (const f of fs.readdirSync(out)) if (f !== UPDATER) fs.rmSync(path.join(out, f), { recursive: true });
  const exe = path.join(path.resolve(out), UPDATER);
  // 嵌错公钥的更新程序发出去，用户以后就再也更新不了
  if (!fs.readFileSync(exe).includes(fs.readFileSync(keys))) throw new Error(`编译出来的更新程序里不是这份公钥表：${keys}`);
  return exe;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? undefined : process.argv[i + 1]; };
  try { console.log(`已生成：${build({ hpatchz: arg('hpatchz'), version: arg('version'), out: arg('out'), keys: arg('keys') })}`); } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exitCode = 1;
  }
}
