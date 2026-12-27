// 看国内下载站（Cloudflare R2）用了多少空间，并清掉用不着的旧文件。
//   node --env-file=release/.env release/r2-audit.mjs [--keep-zips 2]            只看，不删
//   node --env-file=release/.env release/r2-audit.mjs [--keep-zips 2] --delete   真的删
// 能删的只有三种，都要认得出版本号，见 toKeep 和 removeOld：
//   完整压缩包，不在最新 N 个里、latest.json 也没指着的；同一版的旧升级包跟着它
//   pack，这一版和上一版的 online.json 都没用到、又比这一版旧的（用户 2026-12-25 定留 2 版）
// 凭据和 publish-r2.mjs 用同一份。零依赖。

import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { encode, objectUrl, sha256, sign } from './r2-sign.mjs';

const BUCKET = 'monodock-dl';
const PREFIX = 'bettergi-mcp/';
const SITE = 'https://dl.monodock.org';
const LATEST = `${PREFIX}latest.json`;
const ONLINE = `${PREFIX}online/online.json`;
// 免费额度，整个账户共用，见 https://developers.cloudflare.com/r2/pricing/
const FREE = 10e9;
const VERSION = '(\\d+)\\.(\\d+)\\.(\\d+)[-+]mcp\\.(\\d{8})(?:\\.(\\d+))?';
const RELEASE = new RegExp(`^${VERSION}$`);
const ZIP = new RegExp(`^bettergi-mcp/BetterGI-MCP-${VERSION}\\.zip$`);
const UPGRADE = new RegExp(`^bettergi-mcp/BetterGI-MCP-upgrade-${VERSION}\\.zip$`);
const PACK = new RegExp(`^bettergi-mcp/online/pack-${VERSION}\\.bin$`);
const KINDS = [
  ['在线安装用的 pack', PACK],
  ['完整压缩包', ZIP],
  ['旧升级包（v0.5 起不再做）', UPGRADE],
  ['安装程序', /^bettergi-mcp\/BetterGI-MCP\.OnlineInst\.exe$/],
  ['清单 latest.json、online.json', /^bettergi-mcp\/(latest|online\/online)\.json$/],
  ['其他（脚本不认识，不会删）', /^/],
];

const gb = (n) => `${(n / 1e9).toFixed(2)} GB`;
const total = (objects) => objects.reduce((sum, o) => sum + o.size, 0);

async function r2(env, method, key, params = {}) {
  const url = objectUrl(env.R2_ENDPOINT, BUCKET, key);
  url.search = Object.keys(params).sort().map((k) => `${encode(k)}=${encode(params[k])}`).join('&');
  const { host, ...headers } = {
    host: url.host,
    'x-amz-date': new Date().toISOString().replace(/[-:]|\.\d+/g, ''),
    'x-amz-content-sha256': sha256(''),
  };
  headers.authorization = sign({ method, pathname: url.pathname, query: url.search.slice(1), headers: { host, ...headers }, keyId: env.R2_ACCESS_KEY_ID, secret: env.R2_SECRET_ACCESS_KEY });
  let res, text;
  try {
    res = await fetch(url, { method, headers, redirect: 'error', signal: AbortSignal.timeout(60_000) });
    text = await res.text();
  } catch (e) {
    throw new Error(`${method} ${key || '对象列表'} 没有答复：${e.cause?.message ?? e.message}`);
  }
  // 错误答复只取错误代码，不打印签名细节
  if (!res.ok) throw new Error(`${method} ${key || '对象列表'} 失败：HTTP ${res.status} ${text.match(/<Code>(\w+)/)?.[1] ?? ''}`);
  return text;
}

const ENTITY = { lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#34': '"', amp: '&' };
const field = (xml, name) => xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1].replace(/&(lt|gt|quot|apos|#39|#34|amp);/g, (_, e) => ENTITY[e]);

/** 桶里的全部对象。一次最多给 1000 个，要翻页 */
export async function list(env) {
  const objects = [];
  let token;
  do {
    const xml = await r2(env, 'GET', '', { 'list-type': '2', ...(token && { 'continuation-token': token }) });
    // 看不懂的答复不能当成“桶是空的”
    if (!xml.includes('<ListBucketResult')) throw new Error('对象列表的答复看不懂，检查 R2_ENDPOINT');
    for (const [, item] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) objects.push({ key: field(item, 'Key'), size: Number(field(item, 'Size')) });
    token = field(xml, 'NextContinuationToken');
    if (field(xml, 'IsTruncated') === 'true' && !token) throw new Error('对象列表没给全，也没说从哪接着列');
  } while (token);
  if (objects.some((o) => !o.key || !Number.isFinite(o.size))) throw new Error('对象列表里有的条目缺名字或大小');
  return objects;
}

/** 版本号拆成五个数，好比先后。认不出就是 null */
const versionOf = (text, pattern) => pattern.exec(text)?.slice(1).map((n) => Number(n ?? 0)) ?? null;
const compare = (a, b) => a.map((n, i) => n - b[i]).find((d) => d) ?? 0;

/** 下载站的网址指着桶里的哪个对象。指着别处说明清单不对，不能当成“没指着谁” */
function keyOf(url) {
  const { origin, pathname } = new URL(url);
  if (origin !== SITE) throw new Error(`latest.json 指着别的网站：${url}`);
  return decodeURIComponent(pathname.slice(1));
}

/**
 * 不能删的。
 * 压缩包：版本号最新的几个，加上 latest.json 正指着的；升级包跟着同一版的压缩包。
 * pack：online.json 正在用的，和它记着的上一版用过的。比这一版还新的也留，可能正在发版；没记上一版的（v0.6 及以前生成的）分不清，全留
 */
export function toKeep(objects, keepZips, latest, online) {
  const of = (pattern) => objects.map((o) => ({ key: o.key, v: versionOf(o.key, pattern) })).filter((o) => o.v);
  const newest = of(ZIP).sort((a, b) => compare(b.v, a.v)).slice(0, keepZips);
  const now = versionOf(online.version, RELEASE);
  const packs = new Set([...online.packs.map((p) => p.name), ...(online.previous?.packs ?? [])].map((name) => `${PREFIX}online/${name}`));
  return new Set([
    ...[latest.url, latest.full?.url].filter(Boolean).map(keyOf),
    ...newest.map((z) => z.key),
    ...of(UPGRADE).filter((u) => newest.some((z) => compare(z.v, u.v) === 0)).map((u) => u.key),
    ...of(PACK).filter((p) => packs.has(p.key) || !online.previous || compare(p.v, now) >= 0).map((p) => p.key),
  ]);
}

/** 全脚本唯一发 DELETE 的地方。只放行旧的压缩包、升级包和没人用的 pack；清单、安装程序和不认识的，谁来调用都不删 */
export async function removeOld(env, key, keep) {
  if (![ZIP, UPGRADE, PACK].some((re) => re.test(key)) || !(keep instanceof Set) || keep.has(key)) throw new Error(`不能删 ${key}：只能删用不着的旧压缩包和旧 pack`);
  await r2(env, 'DELETE', key);
}

function report(objects, log) {
  const left = FREE - total(objects);
  log(`下载站的桶 ${BUCKET}：${objects.length} 个对象，共 ${gb(total(objects))}`);
  const kindOf = (o) => KINDS.find(([, re]) => re.test(o.key));
  for (const kind of KINDS) {
    const mine = objects.filter((o) => kindOf(o) === kind);
    if (mine.length) log(`  ${kind[0]}：${mine.length} 个，${gb(total(mine))}`);
    if (kind === KINDS.at(-1)) for (const o of mine) log(`    ${o.key}  ${gb(o.size)}`);
  }
  log(left >= 0 ? `离免费额度 ${gb(FREE)} 还剩 ${gb(left)}` : `已经超出免费额度 ${gb(FREE)}：多了 ${gb(-left)}`);
}

export async function audit({ keepZips = 2, remove = false }, env, log = console.log) {
  if (!Number.isInteger(keepZips) || keepZips < 1) throw new Error('--keep-zips 要写成 1 以上的整数');
  const missing = ['R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'].filter((k) => !env[k]);
  if (missing.length) throw new Error(`缺环境变量：${missing.join('、')}，写法见 release/README.md`);
  const endpoint = new URL(env.R2_ENDPOINT);
  if (endpoint.protocol !== 'https:' && endpoint.hostname !== '127.0.0.1') throw new Error('R2_ENDPOINT 要用 https://');

  const objects = await list(env);
  report(objects, log);
  // 有一个读不到就停在这里：不知道用户正在下载什么，不能删
  const [latest, online] = [JSON.parse(await r2(env, 'GET', LATEST)), JSON.parse(await r2(env, 'GET', ONLINE))];
  if (!RELEASE.test(online.version) || !Array.isArray(online.packs)) throw new Error('online.json 看不懂，什么都没删');
  const has = new Set(objects.map((o) => o.key));
  const broken = online.packs.filter((p) => !has.has(`${PREFIX}online/${p.name}`));
  if (broken.length) throw new Error(`online.json 要用的 pack 不在下载站上，用户装不了，马上核对：${broken.map((p) => p.name).join('、')}`);
  if (latest.version !== online.version) throw new Error(`latest.json 是 ${latest.version} 的，online.json 是 ${online.version} 的，多半是发版没做完：先把 publish-r2.mjs 跑完`);
  const keep = toKeep(objects, keepZips, latest, online);
  const old = objects.filter((o) => [ZIP, UPGRADE, PACK].some((re) => re.test(o.key)) && !keep.has(o.key));
  if (!online.previous) log('这一版的 online.json 没记上一版用了哪些 pack，分不清哪些没人用，pack 都先留着');
  if (!old.length) return log(`没有能删的：完整压缩包没超过 ${keepZips} 个，pack 也都还留着有用`);
  log(`完整压缩包留最新 ${keepZips} 个、pack 留这一版和上一版用到的，可以删 ${old.length} 个，腾出 ${gb(total(old))}：`);
  for (const o of old) log(`  ${o.key}  ${gb(o.size)}`);
  if (!remove) return log('只是预览，没有删除。确认后加 --delete');

  for (const o of old) await removeOld(env, o.key, keep);
  // 删没删成以重新列出来的为准
  const after = await list(env);
  const left = new Set(after.map((o) => o.key));
  const stuck = old.filter((o) => left.has(o.key));
  // 桶里还有别的项目的东西，它们自己会增减，不算
  const lost = objects.filter((o) => o.key.startsWith(PREFIX) && !old.includes(o) && !left.has(o.key));
  if (stuck.length) throw new Error(`还在，没删掉：${stuck.map((o) => o.key).join('、')}`);
  if (lost.length) throw new Error(`不该少的也不见了，马上核对：${lost.map((o) => o.key).join('、')}`);
  log(`已删除 ${old.length} 个，重新列过，其余都在`);
  report(after, log);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    // 参数写错会报错，不会当成没写
    const { values } = parseArgs({ options: { 'keep-zips': { type: 'string', default: '2' }, delete: { type: 'boolean', default: false } } });
    await audit({ keepZips: Number(values['keep-zips']), remove: values.delete }, process.env);
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exitCode = 1;
  }
}
