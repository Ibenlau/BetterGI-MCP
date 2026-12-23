// 给更新清单 online.json 签名。更新程序只认签过名的清单，见 installer/src/ManifestSignature.cs。
//   node release/sign.mjs keygen --out <仓库外的私钥文件>        生成一把密钥，公钥自动写进 installer/update-keys.json
//   node release/sign.mjs sign --key <私钥文件> --online <online.mjs 的输出目录>
//   node release/sign.mjs verify --online <online.mjs 的输出目录>
// 私钥用口令加密，口令只在这里问，不写进参数和环境变量，所以要在自己的终端里跑。
// 私钥不进仓库、不上传、不贴到聊天里。零依赖。
// 签名是清单的最后一项 ,"signature":"Base64"}，签的是去掉这一项以后的原始字节（RSA-3072、SHA-256、PKCS#1 v1.5）。
// 旧版更新程序不认识这一项，会直接跳过，所以 0.5 照样能用新清单更新。

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
export const KEYS = path.join(REPO, 'installer', 'update-keys.json');
const SIGNATURE = /,"signature":"([A-Za-z0-9+/=]*)"\}$/;

export const readKeys = (file = KEYS) => JSON.parse(fs.readFileSync(file, 'utf8')).keys;
const publicJwk = (key) => { const { n, e } = crypto.createPublicKey(key).export({ format: 'jwk' }); return { n, e }; };
/** 更新程序是 .NET Framework 写的，用普通 Base64，不是网址那种 */
const base64 = (url) => Buffer.from(url, 'base64url').toString('base64');
const toPublic = ({ n, e }) => crypto.createPublicKey({ format: 'jwk', key: { kty: 'RSA', n: Buffer.from(n, 'base64').toString('base64url'), e: Buffer.from(e, 'base64').toString('base64url') } });

/** 把签名拆下来：signed 是签过的那部分 */
export function split(text) {
  const m = SIGNATURE.exec(text);
  return m ? { signed: `${text.slice(0, m.index)}}`, signature: m[1] } : { signed: text, signature: null };
}

export function verify(text, keys = readKeys()) {
  const { signed, signature } = split(text);
  return signature !== null && keys.some((k) => crypto.verify('sha256', Buffer.from(signed), toPublic(k), Buffer.from(signature, 'base64')));
}

/** 签好的清单全文。已经签过的重新签。privateKey：KeyObject */
export function sign(text, privateKey, keys = readKeys()) {
  const { signed } = split(text);
  if (!signed.endsWith('}') || JSON.parse(signed).format !== 1) throw new Error('这不是 online.mjs 生成的清单');
  const signature = crypto.sign('sha256', Buffer.from(signed), privateKey).toString('base64');
  const out = `${signed.slice(0, -1)},"signature":"${signature}"}`;
  if (!verify(out, keys)) throw new Error('这把私钥和 installer/update-keys.json 里的公钥都对不上，更新程序不会认。换成对的私钥');
  return out;
}

/** 生成密钥。私钥加密后写到 out，公钥加进 keysFile */
export function keygen({ out, passphrase, keysFile = KEYS }) {
  const file = path.resolve(out);
  if (!path.relative(REPO, file).startsWith('..') && !path.isAbsolute(path.relative(REPO, file))) throw new Error('私钥不能放在仓库里，换个仓库外面的位置');
  if (fs.existsSync(file)) throw new Error(`文件已经存在，不覆盖：${file}`);
  if (passphrase.length < 8) throw new Error('口令至少 8 个字');
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 3072 });
  fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase }), { flag: 'wx', mode: 0o600 });
  const { n, e } = publicJwk(privateKey);
  const keys = [...readKeys(keysFile), { n: base64(n), e: base64(e) }];
  fs.writeFileSync(keysFile, `${JSON.stringify({ keys }, null, 2)}\n`);
  return keys.length;
}

export function openKey(file, passphrase) {
  try { return crypto.createPrivateKey({ key: fs.readFileSync(file), passphrase }); } catch (e) {
    if (e.code === 'ENOENT') throw new Error(`找不到私钥：${file}`);
    throw new Error('打不开私钥：口令不对，或者文件坏了');
  }
}

/** 问口令，输入的字不显示 */
async function askHidden(question) {
  if (!process.stdin.isTTY) throw new Error('要输口令，请在自己打开的终端里跑');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  process.stdout.write(question);
  rl._writeToOutput = () => {};
  const answer = await new Promise((resolve) => { rl.question('', resolve); });
  rl.close();
  process.stdout.write('\n');
  return answer;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...args] = process.argv.slice(2);
  const arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const manifest = () => path.join(arg('--online'), 'online.json');
  try {
    if (cmd === 'keygen' && arg('--out')) {
      const passphrase = await askHidden('给私钥设一个口令（至少 8 个字，不显示）：');
      if (passphrase !== await askHidden('再输一遍：')) throw new Error('两次输入的不一样');
      const count = keygen({ out: arg('--out'), passphrase });
      console.log(`已生成：${path.resolve(arg('--out'))}\n公钥已经写进 installer/update-keys.json（现在有 ${count} 把），请提交这个文件。\n私钥和口令另外备份一份，丢了就没法再给用户推更新。`);
    } else if (cmd === 'sign' && arg('--key') && arg('--online')) {
      fs.writeFileSync(manifest(), sign(fs.readFileSync(manifest(), 'utf8'), openKey(arg('--key'), await askHidden('私钥的口令：'))));
      console.log(`已签名：${manifest()}`);
    } else if (cmd === 'verify' && arg('--online')) {
      if (!verify(fs.readFileSync(manifest(), 'utf8'))) throw new Error('没有签名，或者签名不对');
      console.log('签名正确');
    } else throw new Error('用法见 release/sign.mjs 开头');
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exitCode = 1;
  }
}
