// 把发布包传到国内能直连的下载站（Cloudflare R2），并更新客户端查的 latest.json。
//   node release/publish-r2.mjs --zip <完整包.zip> [--upgrade <升级包.zip>] --version <版本号>   只生成清单给你看，不联网
//   node --env-file=release/.env release/publish-r2.mjs --zip … --upgrade … --version … --upload   真的上传
// 会查 latest.json 的都是已经装了的人，所以有升级包时清单指向升级包，完整包写在 full 里。
// 凭据只从环境变量读：R2_ENDPOINT、R2_ACCESS_KEY_ID、R2_SECRET_ACCESS_KEY。零依赖。

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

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

async function describe(file, name) {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return { url: PUBLIC_BASE + name, size: fs.statSync(file).size, sha256: hash.digest('hex') };
}

export async function makeManifest(zip, version, upgrade) {
  if (!VERSION.test(version)) throw new Error(`版本号要写成 0.68.0+mcp.20261213 这样：${version}`);
  // 网址里的加号有的下载工具会当成空格，和 GitHub 上的附件名一样换成减号
  const tag = version.replace('+', '-');
  const full = await describe(zip, `BetterGI-MCP-${tag}.zip`);
  return upgrade ? { version, ...await describe(upgrade, `BetterGI-MCP-upgrade-${tag}.zip`), full } : { version, ...full };
}

export async function upload(zip, upgrade, manifest, env, { fetch = globalThis.fetch, log = console.log } = {}) {
  const missing = ['R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'].filter((k) => !env[k]);
  if (missing.length) throw new Error(`缺环境变量：${missing.join('、')}，写法见 release/README.md`);
  const endpoint = new URL(env.R2_ENDPOINT);
  if (endpoint.protocol !== 'https:' && endpoint.hostname !== '127.0.0.1') throw new Error('R2_ENDPOINT 要用 https://');

  // 两边必须是同一个文件，所以先发 GitHub Release，再传这里
  const files = upgrade ? [{ file: zip, ...manifest.full }, { file: upgrade, ...manifest }] : [{ file: zip, ...manifest }];
  const res = await fetch(RELEASE_API + encodeURIComponent(`v${manifest.version}`), { headers: { 'user-agent': 'BetterGI-MCP-release' } });
  if (!res.ok) throw new Error(`GitHub 上查不到 v${manifest.version} 的 Release（HTTP ${res.status}），先发那边`);
  const { assets } = await res.json();
  for (const f of files) {
    f.name = f.url.slice(PUBLIC_BASE.length);
    if (assets.find((a) => a.name === f.name)?.digest !== `sha256:${f.sha256}`) throw new Error(`GitHub Release 里的 ${f.name} 和本机这份不一样，或者没有这个附件`);
  }
  for (const f of files) await uploadFile(env, f, fetch, log);

  // 清单最后才换：前面任何一步失败，用户看到的还是上一版
  await put(env, `${PREFIX}latest.json`, Buffer.from(JSON.stringify(manifest, null, 2) + '\n'), {
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache',
  });
  const live = await fetch(`${PUBLIC_BASE}latest.json`, { cache: 'no-store' });
  if (!live.ok || (await live.json()).sha256 !== manifest.sha256) throw new Error('latest.json 传上去了，但公开地址读到的不是这一版，过一分钟再看');
  log(`完成：${PUBLIC_BASE}latest.json 已指向 ${manifest.version}`);
}

async function uploadFile(env, { file, name, url, size, sha256: hash }, fetch, log) {
  const key = PREFIX + name;
  const old = await r2(env, 'HEAD', key);
  if (old.status === 200 && old.headers['x-amz-meta-sha256'] === hash) log(`${name} 已经传过，跳过`);
  else if (old.status === 200) throw new Error(`下载站上已有同名但内容不同的 ${name}，不覆盖`);
  else if (old.status !== 404) throw new Error(`查询下载站失败：HTTP ${old.status}，检查凭据和 R2_ENDPOINT`);
  else {
    log(`正在上传 ${name}（${(size / 1e6).toFixed(0)} MB）…`);
    await put(env, key, { file, size, sha256: hash }, {
      'content-type': 'application/zip', 'cache-control': 'public, max-age=31536000, immutable', 'x-amz-meta-sha256': hash,
    });
  }

  const head = await fetch(url, { method: 'HEAD' });
  if (!head.ok || Number(head.headers.get('content-length')) !== size) throw new Error(`${url} 还下载不了或大小不对（HTTP ${head.status}），没有更新 latest.json`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  try {
    if (!arg('--zip') || !arg('--version')) throw new Error('用法：node release/publish-r2.mjs --zip <完整包.zip> [--upgrade <升级包.zip>] --version <版本号> [--upload]');
    const manifest = await makeManifest(arg('--zip'), arg('--version'), arg('--upgrade'));
    console.log(JSON.stringify(manifest, null, 2));
    if (args.includes('--upload')) await upload(arg('--zip'), arg('--upgrade'), manifest, process.env);
    else console.log('只是预览，没有上传。确认后加 --upload');
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exitCode = 1;
  }
}
