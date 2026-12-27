// 下载站容量巡检的离线测试：本机假 R2，不联网，碰不到真的桶。node release/test-r2-audit.mjs

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { audit, list, removeOld, toKeep } from './r2-audit.mjs';
import { encode, sign } from './r2-sign.mjs';

const SCRIPT = fileURLToPath(new URL('./r2-audit.mjs', import.meta.url));
const env = { R2_ENDPOINT: 'http://127.0.0.1:18991', R2_ACCESS_KEY_ID: 'test-id', R2_SECRET_ACCESS_KEY: 'test-secret' };
const zip = (v) => `bettergi-mcp/BetterGI-MCP-0.68.0-mcp.${v}.zip`;
const pack = (v) => `bettergi-mcp/online/pack-0.68.0-mcp.${v}.bin`;
const INST = 'bettergi-mcp/BetterGI-MCP.OnlineInst.exe';
const LATEST = 'bettergi-mcp/latest.json';
const ONLINE = 'bettergi-mcp/online/online.json';
const UPGRADE = 'bettergi-mcp/BetterGI-MCP-upgrade-0.68.0-mcp.20261219.zip';
const FILES = {
  [zip('20261216')]: 612e6, [zip('20261219')]: 612e6, [zip('20261220')]: 548e6, [zip('20261224')]: 548e6,
  [pack('20261215')]: 90e6, [pack('20261220')]: 558e6, [pack('20261224')]: 63e6,
  [INST]: 862_720, [LATEST]: 500, [ONLINE]: 363_104, [UPGRADE]: 107e6, '别的项目/a&b.zip': 1e6,
};
// 列表按名字排，删也按这个顺序
const OLD = [zip('20261216'), zip('20261219'), UPGRADE, pack('20261215')];
const base = (key) => key.split('/').at(-1);

// 假 R2：按收到的请求重新算一遍签名，对象列表每页 4 个，续传标记里故意带要编码的字符
const store = new Map();
const seen = [];
let latest;
let online;
let failDelete;
let onDelete;
let garbled;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, env.R2_ENDPOINT);
  const key = decodeURIComponent(url.pathname).replace(/^\/monodock-dl\/?/, '');
  seen.push(`${req.method} ${key}`);
  const auth = req.headers.authorization ?? '';
  const headers = Object.fromEntries((auth.match(/SignedHeaders=([^,]+)/)?.[1] ?? 'x-amz-date').split(';').map((n) => [n, req.headers[n] ?? '']));
  const query = [...url.searchParams].map(([k, v]) => `${encode(k)}=${encode(v)}`).sort().join('&');
  // 真的 R2 也是先解码、再逐段编码了算签名
  const pathname = decodeURIComponent(url.pathname).split('/').map(encode).join('/');
  if (auth !== sign({ method: req.method, pathname, query, headers, keyId: 'test-id', secret: 'test-secret' })) return res.writeHead(403).end('<Code>SignatureDoesNotMatch</Code>');
  if (req.method === 'DELETE') {
    if (!failDelete) store.delete(key);
    onDelete?.();
    return res.writeHead(204).end();
  }
  if (key === LATEST && latest) return res.end(JSON.stringify(latest));
  if (key === ONLINE && online) return res.end(JSON.stringify(online));
  if (key) return res.writeHead(404).end('<Code>NoSuchKey</Code>');
  if (garbled) return res.end('<html>登录</html>');
  const from = Number(url.searchParams.get('continuation-token')?.replace('a+/=', '') ?? 0);
  const all = [...store].sort(([a], [b]) => (a < b ? -1 : 1));
  const more = from + 4 < all.length;
  res.end(`<?xml version="1.0"?><ListBucketResult><IsTruncated>${more}</IsTruncated>${all.slice(from, from + 4).map(([k, size]) => `<Contents><Key>${k.replaceAll('&', '&amp;')}</Key><Size>${size}</Size></Contents>`).join('')}${more ? `<NextContinuationToken>a+/=${from + 4}</NextContinuationToken>` : ''}</ListBucketResult>`);
});
await new Promise((resolve, reject) => server.once('error', reject).listen(18991, '127.0.0.1', resolve));

const deletes = () => seen.filter((s) => s.startsWith('DELETE'));
const left = () => [...store.keys()].sort();
const without = (keys) => Object.keys(FILES).filter((k) => !keys.includes(k)).sort();
// 真的把脚本当命令跑。环境变量指向假 R2
const cli = (args, extra = {}) => new Promise((resolve) => {
  execFile(process.execPath, [SCRIPT, ...args], { env: { ...process.env, ...env, ...extra } }, (e, stdout, stderr) => resolve({ code: e?.code ?? 0, out: stdout + stderr }));
});

let passed = 0;
async function test(name, fn) {
  store.clear();
  for (const [k, size] of Object.entries(FILES)) store.set(k, size);
  latest = { version: '0.68.0+mcp.20261224', url: `https://dl.monodock.org/${INST}`, full: { url: `https://dl.monodock.org/${zip('20261224')}` } };
  online = { version: latest.version, packs: [{ name: base(pack('20261224')) }], previous: { version: '0.68.0+mcp.20261220', packs: [base(pack('20261220'))] } };
  failDelete = garbled = false;
  onDelete = undefined;
  seen.length = 0;
  await fn();
  passed++;
  console.log(`✓ ${name}`);
}

try {
  await test('签名：带查询串的和 AWS 官方文档的例子一致', () => {
    const empty = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
    const auth = sign({
      method: 'GET', pathname: '/', query: 'max-keys=2&prefix=J', region: 'us-east-1', keyId: 'AKIA' + 'IOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/' + 'bPxRfiCYEXAMPLEKEY',
      headers: { host: 'examplebucket.s3.amazonaws.com', 'x-amz-content-sha256': empty, 'x-amz-date': '20130524T000000Z' },
    });
    assert.ok(auth.endsWith('Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7'), auth);
  });

  await test('默认只看不删：翻页列全，分类统计、剩余空间和建议都对，一个 DELETE 都不发', async () => {
    assert.deepEqual((await list(env)).map((o) => o.key).sort(), without([]));
    const { code, out } = await cli([]);
    assert.equal(code, 0, out);
    for (const line of ['12 个对象，共 3.14 GB', 'pack：3 个，0.71 GB', '完整压缩包：4 个，2.32 GB', '再做）：1 个，0.11 GB', '安装程序：1 个', 'online.json：2 个', '不会删）：1 个，0.00 GB', '别的项目/a&b.zip',
      '还剩 6.86 GB', '可以删 4 个，腾出 1.42 GB', ...OLD, '没有删除']) assert.ok(out.includes(line), `缺“${line}”：\n${out}`);
    assert.deepEqual(deletes(), []);
    assert.deepEqual(left(), without([]));
  });

  await test('--delete 只删超出保留数的旧压缩包、旧升级包和两版都没用到的 pack，其余都在', async () => {
    const { code, out } = await cli(['--delete']);
    assert.equal(code, 0, out);
    assert.match(out, /已删除 4 个/);
    assert.deepEqual(deletes(), OLD.map((k) => `DELETE ${k}`));
    assert.deepEqual(left(), without(OLD));
    seen.length = 0;
    assert.match((await cli(['--delete'])).out, /没有能删的/);
    assert.deepEqual(deletes(), []);
  });

  await test('硬保护：直接叫它删受保护的，也不发 DELETE', async () => {
    const keep = new Set([zip('20261224'), zip('20261220'), pack('20261220'), pack('20261224')]);
    const elsewhere = ['bettergi-mcp/online/BetterGI-MCP-0.68.0-mcp.20261216.zip', base(pack('20261215')), 'bettergi-mcp/online/pack-other.bin'];
    for (const key of [ONLINE, LATEST, INST, ...keep, ...elsewhere, `${pack('20261215')}\n${OLD[0]}`, `别的项目/${OLD[0]}`, '', undefined]) {
      await assert.rejects(removeOld(env, key, keep), /不能删/, String(key));
    }
    await assert.rejects(removeOld(env, OLD[0]), /不能删/); // 没给保留名单
    assert.deepEqual(seen, []);
  });

  await test('最新几个按版本号排，不按文字；latest.json 指着的旧包也留，网址写法不一样也认得', async () => {
    const objects = ['20261215', '20261215.10', '20261215.2', '20261214'].map((v) => ({ key: zip(v), size: 1 }));
    objects.push({ key: 'bettergi-mcp/BetterGI-MCP-0.100.0-mcp.20260101.zip', size: 1 });
    assert.deepEqual([...toKeep(objects, 3, {}, online)], [objects[4].key, zip('20261215.10'), zip('20261215.2')]);
    for (const url of [`https://DL.monodock.org:443/${OLD[0]}?v=1`, `https://dl.monodock.org/${OLD[0].replace('-mcp.', '%2Dmcp%2E')}`]) {
      latest.full.url = url;
      assert.ok(toKeep([...store.keys()].map((key) => ({ key })), 1, latest, online).has(OLD[0]), url);
    }
    await audit({ keepZips: 1, remove: true }, env, () => {});
    assert.deepEqual(left(), without([zip('20261219'), zip('20261220'), UPGRADE, pack('20261215')]));
    latest.full.url = 'https://example.com/a.zip';
    await assert.rejects(audit({ remove: true }, env, () => {}), /指着别的网站/);
  });

  await test('pack：这一版和上一版用到的、比清单新的都留；清单没记上一版的，一个也不删', async () => {
    const next = pack('20261225'); // 正在发下一版，pack 先传上来了，清单还没换
    store.set(next, 1);
    const keep = () => toKeep([...store.keys()].map((key) => ({ key })), 2, latest, online);
    assert.deepEqual([pack('20261215'), pack('20261220'), pack('20261224'), next].filter((k) => keep().has(k)), [pack('20261220'), pack('20261224'), next]);
    delete online.previous;
    const lines = [];
    await audit({ remove: true }, env, (l) => lines.push(l));
    assert.match(lines.join('\n'), /没记上一版用了哪些 pack/);
    assert.deepEqual(deletes(), [zip('20261216'), zip('20261219'), UPGRADE].map((k) => `DELETE ${k}`));
  });

  await test('读不到清单、两份清单不是同一版、要用的 pack 不在、列表看不懂，都不删；没删掉、别的少了会报错', async () => {
    const stops = (pattern) => assert.rejects(audit({ remove: true }, env, () => {}), pattern);
    const good = { latest, online };
    latest = undefined;
    await stops(/latest\.json 失败：HTTP 404 NoSuchKey/);
    ({ latest } = good);
    online = undefined;
    await stops(/online\.json 失败：HTTP 404 NoSuchKey/);
    online = {};
    await stops(/online\.json 看不懂/);
    online = { ...good.online, version: '0.68.0+mcp.20261225' };
    await stops(/多半是发版没做完/);
    online = { ...good.online, packs: [{ name: 'pack-0.68.0-mcp.20261218.bin' }] };
    await stops(/pack 不在下载站上.*20261218/);
    garbled = true;
    await stops(/看不懂/);
    garbled = false;
    ({ online } = good);
    assert.deepEqual(deletes(), []);
    failDelete = true;
    await stops(/没删掉/);
    await assert.rejects(audit({ remove: true }, { ...env, R2_SECRET_ACCESS_KEY: 'wrong' }, () => {}), /HTTP 403 SignatureDoesNotMatch/);
    // 删的同时少了别的：自己的要报，别的项目的不管
    failDelete = false;
    onDelete = () => store.delete('别的项目/a&b.zip');
    await audit({ remove: true }, env, () => {});
    for (const k of OLD) store.set(k, 1);
    onDelete = () => store.delete(INST);
    await stops(/不该少的也不见了.*OnlineInst/);
  });

  await test('参数写错、缺凭据：不联网就停', async () => {
    for (const args of [['--keep-zips', '0'], ['--keep-zips', 'abc'], ['--keep-zips', '1.5'], ['--keep-zip', '5'], ['delete']]) assert.equal((await cli([...args, '--delete'])).code, 1, args.join(' '));
    const { code, out } = await cli(['--delete'], { R2_SECRET_ACCESS_KEY: '' });
    assert.ok(code === 1 && /缺环境变量：R2_SECRET_ACCESS_KEY/.test(out), out);
    await assert.rejects(audit({}, { ...env, R2_ENDPOINT: 'http://example.com' }), /https/);
    assert.deepEqual(seen, []);
  });
  console.log(`全部通过：${passed} 项`);
} finally {
  server.close();
  server.closeAllConnections();
}
