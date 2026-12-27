// 下载站上传脚本的离线测试：本机假 R2，不联网。node release/test-r2.mjs

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import './test-sign.mjs'; // 清单签名的测试，先跑它
import { makePlan, upload } from './publish-r2.mjs';
import { objectUrl, sign } from './r2-sign.mjs';
import { sign as signManifest } from './sign.mjs';

const VERSION = '0.68.0+mcp.20261220';
const NAME = 'BetterGI-MCP-0.68.0-mcp.20261220.zip';
const PACK = 'pack-0.68.0-mcp.20261220.bin';
const INST = 'BetterGI-MCP.OnlineInst.exe';
const OLD = { name: 'pack-0.68.0-mcp.20261219.bin', size: 5 };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgi-r2-test-'));
const zip = path.join(dir, 'a.zip');
const installer = path.join(dir, 'BetterGI-MCP.update.exe');
fs.writeFileSync(zip, crypto.randomBytes(300_000));
fs.writeFileSync(installer, crypto.randomBytes(50_000));
fs.writeFileSync(path.join(dir, PACK), crypto.randomBytes(80_000));
// 只在这次测试里用的钥匙
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 3072 });
const keys = [Object.fromEntries(Object.entries(privateKey.export({ format: 'jwk' })).filter(([k]) => ['n', 'e'].includes(k)).map(([k, v]) => [k, Buffer.from(v, 'base64url').toString('base64')]))];
const unsigned = JSON.stringify({ format: 1, version: VERSION, packs: [OLD, { name: PACK, size: 80_000 }] });
fs.writeFileSync(path.join(dir, 'online.json'), signManifest(unsigned, privateKey, keys));

// 假 R2：存进内存，并核对正文和声明的哈希一致
const store = new Map();
let stuck = false;
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c)).on('end', () => {
    if (stuck) return; // 收下了，一直不答复
    const key = req.url.replace('/monodock-dl/', '');
    const body = Buffer.concat(chunks);
    const hash = crypto.createHash('sha256').update(body).digest('hex');
    if (!req.headers.authorization?.includes('Credential=test-id/') || req.headers['x-amz-content-sha256'] !== hash) return res.writeHead(403).end('<Code>SignatureDoesNotMatch</Code>');
    if (req.method === 'PUT') { store.set(key, { body, headers: req.headers }); return res.writeHead(200).end(); }
    const hit = store.get(key);
    return hit ? res.writeHead(200, { 'x-amz-meta-sha256': hit.headers['x-amz-meta-sha256'] }).end() : res.writeHead(404).end();
  });
});
await new Promise((resolve, reject) => server.once('error', reject).listen(18990, '127.0.0.1', resolve));

let passed = 0;
async function test(name, fn) {
  store.clear();
  store.set(`bettergi-mcp/online/${OLD.name}`, { body: Buffer.from('12345'), headers: {} });
  await fn();
  passed++;
  console.log(`✓ ${name}`);
}

try {
  const env = { R2_ENDPOINT: 'http://127.0.0.1:18990', R2_ACCESS_KEY_ID: 'test-id', R2_SECRET_ACCESS_KEY: 'test-secret' };
  const opts = { zip, installer, online: dir, version: VERSION, keys };
  const plan = await makePlan(opts);
  const quiet = () => {};
  // 假的公网：GitHub 接口，和直接读假 R2 的下载域名
  const net = (digest) => async (url, { signal }) => {
    assert.ok(signal, `没带时限：${url}`);
    if (url.startsWith('https://api.github.com/')) {
      assert.ok(url.endsWith('/v0.68.0%2Bmcp.20261220'));
      return Response.json({ assets: plan.files.map((f) => ({ name: path.basename(f.name), digest: digest ?? `sha256:${f.sha256}` })) });
    }
    const hit = store.get(url.replace('https://dl.monodock.org/', ''));
    return hit ? new Response(hit.body, { headers: { 'content-length': String(hit.body.length) } }) : new Response('', { status: 404 });
  };

  await test('签名和 AWS 官方文档的例子一致', () => {
    const empty = crypto.createHash('sha256').update('').digest('hex');
    const auth = sign({
      method: 'GET', pathname: '/test.txt', region: 'us-east-1',
      keyId: 'AKIA' + 'IOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/' + 'bPxRfiCYEXAMPLEKEY',
      headers: { host: 'examplebucket.s3.amazonaws.com', range: 'bytes=0-9', 'x-amz-content-sha256': empty, 'x-amz-date': '20130524T000000Z' },
    });
    assert.ok(auth.endsWith('Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41'), auth);
    // 文档里上传的例子，对象名带 $，要编码成 %24
    const put = sign({
      method: 'PUT', pathname: objectUrl('https://examplebucket.s3.amazonaws.com', 'test$file.text').pathname, region: 'us-east-1',
      keyId: 'AKIA' + 'IOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/' + 'bPxRfiCYEXAMPLEKEY',
      headers: { date: 'Fri, 24 May 2013 00:00:00 GMT', host: 'examplebucket.s3.amazonaws.com', 'x-amz-content-sha256': crypto.createHash('sha256').update('Welcome to Amazon S3.').digest('hex'), 'x-amz-date': '20130524T000000Z', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' },
    });
    assert.ok(put.endsWith('Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd'), put);
    assert.equal(objectUrl(env.R2_ENDPOINT, 'b', "甲 a+b/c(1)!'*.zip").pathname, '/b/%E7%94%B2%20a%2Bb/c%281%29%21%27%2A.zip');
  });

  await test('四个文件都传上去，latest.json 指向安装程序，再跑一次会跳过', async () => {
    await upload(plan, env, { fetch: net(), log: quiet });
    assert.deepEqual(store.get(`bettergi-mcp/${NAME}`).body, fs.readFileSync(zip));
    assert.deepEqual(store.get(`bettergi-mcp/online/${PACK}`).body, fs.readFileSync(path.join(dir, PACK)));
    assert.deepEqual(store.get('bettergi-mcp/online/online.json').body, fs.readFileSync(path.join(dir, 'online.json')));
    const [full, , inst] = plan.files;
    assert.deepEqual(JSON.parse(store.get('bettergi-mcp/latest.json').body), { version: VERSION,
      url: `https://dl.monodock.org/bettergi-mcp/${INST}`, size: 50_000, sha256: inst.sha256,
      full: { url: `https://dl.monodock.org/bettergi-mcp/${NAME}`, size: 300_000, sha256: full.sha256 } });
    const lines = [];
    await upload(plan, env, { fetch: net(), log: (l) => lines.push(l) });
    assert.equal(lines.filter((l) => /跳过/.test(l)).length, 4);
  });

  await test('安装程序和清单每版同名，可以换成新的，而且不让缓存', async () => {
    for (const k of [INST, 'online/online.json']) store.set(`bettergi-mcp/${k}`, { body: Buffer.from('旧'), headers: { 'x-amz-meta-sha256': 'old' } });
    await upload(plan, env, { fetch: net(), log: quiet });
    const inst = store.get(`bettergi-mcp/${INST}`);
    assert.deepEqual(inst.body, fs.readFileSync(installer));
    assert.equal(inst.headers['cache-control'], 'no-cache');
  });

  await test('和 GitHub 上的不是同一批文件，或缺以前的 pack，都不上传', async () => {
    await assert.rejects(upload(plan, env, { fetch: net('sha256:00'), log: quiet }), /不一样/);
    store.clear();
    await assert.rejects(upload(plan, env, { fetch: net(), log: quiet }), /pack-0\.68\.0-mcp\.20261219\.bin 下载不了/);
    assert.equal(store.size, 0);
  });

  await test('带版本号的文件同名不同内容不覆盖，latest.json 不动', async () => {
    store.set(`bettergi-mcp/${NAME}`, { body: Buffer.from('旧'), headers: { 'x-amz-meta-sha256': 'old' } });
    await assert.rejects(upload(plan, env, { fetch: net(), log: quiet }), /不覆盖/);
    assert.ok(!store.has('bettergi-mcp/latest.json') && !store.has('bettergi-mcp/online/online.json'));
  });

  await test('清单没签名、签完又改过，都不上传', async () => {
    const online = path.join(dir, 'unsigned');
    fs.mkdirSync(online);
    fs.copyFileSync(path.join(dir, PACK), path.join(online, PACK));
    fs.writeFileSync(path.join(online, 'online.json'), unsigned);
    await assert.rejects(makePlan({ ...opts, online }), /没有签名/);
    fs.writeFileSync(path.join(online, 'online.json'), signManifest(unsigned, privateKey, keys).replace('80000', '80001'));
    await assert.rejects(makePlan({ ...opts, online }), /签名不对/);
  });

  await test('下载站一直不答复：过一阵就停，说清是哪个文件', async () => {
    stuck = true;
    try {
      await assert.rejects(upload(plan, { ...env, R2_IDLE_MS: '300' }, { fetch: net(), log: quiet }), /HEAD bettergi-mcp\/BetterGI-MCP-.*\.zip：0\.3 秒没有动静/);
    } finally {
      stuck = false;
    }
  });

  await test('版本号写错、缺凭据会停', async () => {
    await assert.rejects(makePlan({ ...opts, version: '0.68.0-mcp.1' }), /版本号/);
    await assert.rejects(makePlan({ ...opts, version: '0.68.0+mcp.20261221' }), /online\.json 是/);
    await assert.rejects(upload(plan, {}, { fetch: net(), log: quiet }), /R2_ENDPOINT/);
  });
  console.log(`全部通过：${passed} 项`);
} finally {
  server.close();
  server.closeAllConnections();
  fs.rmSync(dir, { recursive: true, force: true });
}
