// 下载站上传脚本的离线测试：本机假 R2，不联网。node release/test-r2.mjs

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { makeManifest, sign, upload } from './publish-r2.mjs';

const VERSION = '0.68.0+mcp.20261220';
const NAME = 'BetterGI-MCP-0.68.0-mcp.20261220.zip';
const UP = 'BetterGI-MCP-upgrade-0.68.0-mcp.20261220.zip';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgi-r2-test-'));
const zip = path.join(dir, 'a.zip');
const up = path.join(dir, 'b.zip');
fs.writeFileSync(zip, crypto.randomBytes(300_000));
fs.writeFileSync(up, crypto.randomBytes(50_000));

// 假 R2：存进内存，并核对正文和声明的哈希一致
const store = new Map();
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c)).on('end', () => {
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
  await fn();
  passed++;
  console.log(`✓ ${name}`);
}

try {
  const env = { R2_ENDPOINT: 'http://127.0.0.1:18990', R2_ACCESS_KEY_ID: 'test-id', R2_SECRET_ACCESS_KEY: 'test-secret' };
  const manifest = await makeManifest(zip, VERSION, up);
  const quiet = () => {};
  // 假的公网：GitHub 接口，和直接读假 R2 的下载域名
  const net = (digest = `sha256:${manifest.full.sha256}`) => async (url) => {
    if (url.startsWith('https://api.github.com/')) {
      assert.ok(url.endsWith('/v0.68.0%2Bmcp.20261220'));
      return Response.json({ assets: [{ name: NAME, digest }, { name: UP, digest: `sha256:${manifest.sha256}` }] });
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
  });

  await test('上传两个包和清单，清单指向升级包，再跑一次会跳过', async () => {
    await upload(zip, up, manifest, env, { fetch: net(), log: quiet });
    assert.deepEqual(store.get(`bettergi-mcp/${NAME}`).body, fs.readFileSync(zip));
    const live = JSON.parse(store.get('bettergi-mcp/latest.json').body);
    assert.deepEqual(store.get(`bettergi-mcp/${UP}`).body, fs.readFileSync(up));
    assert.deepEqual(live, { version: VERSION, url: `https://dl.monodock.org/bettergi-mcp/${UP}`, size: 50_000, sha256: manifest.sha256,
      full: { url: `https://dl.monodock.org/bettergi-mcp/${NAME}`, size: 300_000, sha256: manifest.full.sha256 } });
    const lines = [];
    await upload(zip, up, manifest, env, { fetch: net(), log: (l) => lines.push(l) });
    assert.equal(lines.filter((l) => /跳过/.test(l)).length, 2);
  });

  await test('没有升级包时清单指向完整包', async () => {
    const only = await makeManifest(zip, VERSION);
    await upload(zip, undefined, only, env, { fetch: net(), log: quiet });
    assert.equal(JSON.parse(store.get('bettergi-mcp/latest.json').body).url, `https://dl.monodock.org/bettergi-mcp/${NAME}`);
  });

  await test('和 GitHub 上的不是同一个文件时不上传', async () => {
    await assert.rejects(upload(zip, up, manifest, env, { fetch: net('sha256:00'), log: quiet }), /不一样/);
    assert.equal(store.size, 0);
  });

  await test('同名不同内容不覆盖，清单不动', async () => {
    store.set(`bettergi-mcp/${NAME}`, { body: Buffer.from('旧'), headers: { 'x-amz-meta-sha256': 'old' } });
    await assert.rejects(upload(zip, up, manifest, env, { fetch: net(), log: quiet }), /不覆盖/);
    assert.ok(!store.has('bettergi-mcp/latest.json'));
  });

  await test('版本号写错、缺凭据会停', async () => {
    await assert.rejects(makeManifest(zip, '0.68.0-mcp.1'), /版本号/);
    await assert.rejects(upload(zip, up, manifest, {}, { fetch: net(), log: quiet }), /R2_ENDPOINT/);
  });
  console.log(`全部通过：${passed} 项`);
} finally {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
