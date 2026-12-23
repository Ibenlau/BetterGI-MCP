// 把发布包传到国内能直连的下载站（Cloudflare R2），并更新客户端查的 latest.json。
//   node release/publish-r2.mjs --zip <完整包.zip> --installer <BetterGI-MCP.update.exe> --online <online.mjs 的输出目录> --version <版本号>
//   node --env-file=release/.env release/publish-r2.mjs …同上… --upload
// 不带 --upload 只列出要传什么，不联网。清单 latest.json 指向在线安装程序：v0.4 及更早的版本发现新版时用浏览器打开它。
// 凭据只从环境变量读：R2_ENDPOINT、R2_ACCESS_KEY_ID、R2_SECRET_ACCESS_KEY。零依赖。

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { readKeys, verify } from './sign.mjs';

const BUCKET = 'monodock-dl';
const PREFIX = 'bettergi-mcp/';
const PUBLIC_BASE = `https://dl.monodock.org/${PREFIX}`;
const RELEASE_API = 'https://api.github.com/repos/Ibenlau/BetterGI-MCP/releases/tags/';
const VERSION = /^\d+\.\d+\.\d+\+mcp\.\d{8}(\.\d+)?$/;

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

// AWS 签名第 4 版。headers 的键要小写，且已含 host、x-amz-date、x-amz-content-sha256
export function sign({ method, pathname, headers, keyId, secret, region = 'auto' }) {
  const time = headers['x-amz-date'];
  const scope = `${time.slice(0, 8)}/${region}/s3/aws4_request`;
  const names = Object.keys(headers).sort();
  const signed = names.join(';');
  const canonical = [method, pathname, '', ...names.map((n) => `${n}:${headers[n]}`), '', signed, headers['x-amz-content-sha256']].join('\n');
  const key = [region, 's3', 'aws4_request'].reduce(hmac, hmac(`AWS4${secret}`, time.slice(0, 8)));
  const signature = hmac(key, ['AWS4-HMAC-SHA256', time, scope, sha256(canonical)].join('\n')).toString('hex');
  return `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`;
}

// body：不给（HEAD）、Buffer，或 { file, size, sha256 }
async function r2(env, method, key, body, extra = {}) {
  const url = new URL(`/${BUCKET}/${key}`, env.R2_ENDPOINT);
  const size = body ? body.size ?? body.length : 0;
  const headers = {
    ...extra,
    host: url.host,
    'x-amz-date': new Date().toISOString().replace(/[-:]|\.\d+/g, ''),
    'x-amz-content-sha256': body?.sha256 ?? sha256(body ?? ''),
  };
  headers.authorization = sign({ method, pathname: url.pathname, headers, keyId: env.R2_ACCESS_KEY_ID, secret: env.R2_SECRET_ACCESS_KEY });
  if (body) headers['content-length'] = size;
  const req = (url.protocol === 'http:' ? http : https).request(url, { method, headers });
  const answer = new Promise((resolve, reject) => {
    req.on('error', reject);
    req.on('response', (res) => {
      let text = '';
      res.setEncoding('utf8').on('data', (c) => { text += c; }).on('error', reject)
        .on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
  });
  if (body?.file) await Promise.all([answer, pipeline(fs.createReadStream(body.file), req)]);
  else req.end(body);
  return answer;
}

async function put(env, key, body, headers) {
  const res = await r2(env, 'PUT', key, body, headers);
  // 错误答复只取错误代码，不打印签名细节
  if (res.status !== 200) throw new Error(`上传 ${key} 失败：HTTP ${res.status} ${res.text.match(/<Code>(\w+)/)?.[1] ?? ''}`);
}

const IMMUTABLE = 'public, max-age=31536000, immutable';

async function describe(file, name, type, cache = IMMUTABLE) {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return { file, name, url: PUBLIC_BASE + name, size: fs.statSync(file).size, sha256: hash.digest('hex'), type, cache };
}

/** 要传的文件，按上传顺序。名字固定的两个（安装程序、online.json）每版都会换，所以不让缓存，放在最后 */
export async function makePlan({ zip, installer, online, version, keys = readKeys() }) {
  if (!VERSION.test(version)) throw new Error(`版本号要写成 0.68.0+mcp.20261213 这样：${version}`);
  const text = fs.readFileSync(path.join(online, 'online.json'), 'utf8');
  const list = JSON.parse(text);
  if (list.version !== version) throw new Error(`online.json 是 ${list.version} 的，不是 ${version}`);
  // 没签名的传上去，更新程序不认，所有人都更新不了
  if (!verify(text, keys)) throw new Error('online.json 没有签名，或者签名不对：先跑 node release/sign.mjs sign');
  // 网址里的加号有的下载工具会当成空格，和 GitHub 上的附件名一样换成减号
  const tag = version.replace('+', '-');
  const pack = `pack-${tag}.bin`;
  const files = [
    await describe(zip, `BetterGI-MCP-${tag}.zip`, 'application/zip'),
    await describe(path.join(online, pack), `online/${pack}`, 'application/octet-stream'),
    await describe(installer, 'BetterGI-MCP.OnlineInst.exe', 'application/octet-stream', 'no-cache'),
    await describe(path.join(online, 'online.json'), 'online/online.json', 'application/json; charset=utf-8', 'no-cache'),
  ];
  const brief = ({ url, size, sha256: hash }) => ({ url, size, sha256: hash });
  return { files, olderPacks: list.packs.filter((p) => p.name !== pack), latest: { version, ...brief(files[2]), full: brief(files[0]) } };
}

export async function upload({ files, olderPacks, latest }, env, { fetch = globalThis.fetch, log = console.log } = {}) {
  const missing = ['R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'].filter((k) => !env[k]);
  if (missing.length) throw new Error(`缺环境变量：${missing.join('、')}，写法见 release/README.md`);
  const endpoint = new URL(env.R2_ENDPOINT);
  if (endpoint.protocol !== 'https:' && endpoint.hostname !== '127.0.0.1') throw new Error('R2_ENDPOINT 要用 https://');

  // 两边必须是同一批文件（客户端连不上下载站会换 GitHub），所以先发 GitHub Release，再传这里
  const res = await fetch(RELEASE_API + encodeURIComponent(`v${latest.version}`), { headers: { 'user-agent': 'BetterGI-MCP-release' } });
  if (!res.ok) throw new Error(`GitHub 上查不到 v${latest.version} 的 Release（HTTP ${res.status}），先发那边`);
  const { assets } = await res.json();
  for (const f of files) {
    const asset = path.posix.basename(f.name);
    if (assets.find((a) => a.name === asset)?.digest !== `sha256:${f.sha256}`) throw new Error(`GitHub Release 里的 ${asset} 和本机这份不一样，或者没有这个附件`);
  }
  // 没变的内容引用以前的 pack，少一个客户端就装不上
  for (const p of olderPacks) await checkPublic(fetch, `${PUBLIC_BASE}online/${p.name}`, p.size);
  for (const f of files) await uploadFile(env, f, fetch, log);

  // latest.json 最后才换：前面任何一步失败，用户都不会收到新版提醒
  await put(env, `${PREFIX}latest.json`, Buffer.from(JSON.stringify(latest, null, 2) + '\n'), {
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache',
  });
  const live = await fetch(`${PUBLIC_BASE}latest.json`, { cache: 'no-store' });
  if (!live.ok || (await live.json()).sha256 !== latest.sha256) throw new Error('latest.json 传上去了，但公开地址读到的不是这一版，过一分钟再看');
  log(`完成：${PUBLIC_BASE}latest.json 已指向 ${latest.version}`);
}

async function checkPublic(fetch, url, size) {
  const head = await fetch(url, { method: 'HEAD' });
  if (!head.ok || Number(head.headers.get('content-length')) !== size) throw new Error(`${url} 下载不了或大小不对（HTTP ${head.status}），没有更新 latest.json`);
}

async function uploadFile(env, { file, name, url, size, sha256: hash, type, cache }, fetch, log) {
  const key = PREFIX + name;
  const old = await r2(env, 'HEAD', key);
  if (![200, 404].includes(old.status)) throw new Error(`查询下载站失败：HTTP ${old.status}，检查凭据和 R2_ENDPOINT`);
  if (old.status === 200 && old.headers['x-amz-meta-sha256'] === hash) log(`${name} 已经传过，跳过`);
  else if (old.status === 200 && cache === IMMUTABLE) throw new Error(`下载站上已有同名但内容不同的 ${name}，不覆盖`);
  else {
    log(`正在上传 ${name}（${(size / 1e6).toFixed(1)} MB）…`);
    await put(env, key, { file, size, sha256: hash }, { 'content-type': type, 'cache-control': cache, 'x-amz-meta-sha256': hash });
  }

  // 清单会被压缩传输，拿不到原始大小，读回来比内容
  if (!name.endsWith('.json')) return checkPublic(fetch, url, size);
  const live = await fetch(url, { cache: 'no-store' });
  if (!live.ok || sha256(Buffer.from(await live.arrayBuffer())) !== hash) throw new Error(`${url} 读到的不是这一版，没有更新 latest.json`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const opts = { zip: arg('--zip'), installer: arg('--installer'), online: arg('--online'), version: arg('--version') };
  try {
    if (Object.values(opts).some((v) => !v)) throw new Error('用法：node release/publish-r2.mjs --zip <完整包.zip> --installer <BetterGI-MCP.update.exe> --online <目录> --version <版本号> [--upload]');
    const plan = await makePlan(opts);
    for (const f of plan.files) console.log(`${f.name}  ${f.size} 字节  ${f.sha256}`);
    console.log(JSON.stringify(plan.latest, null, 2));
    if (args.includes('--upload')) await upload(plan, process.env);
    else console.log('只是预览，没有上传。确认后加 --upload');
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exitCode = 1;
  }
}
