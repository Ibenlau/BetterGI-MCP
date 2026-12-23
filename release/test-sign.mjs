// 清单签名的离线测试。密钥当场生成、用完就丢。node release/test-sign.mjs
// 更新程序那一侧的核对在 installer/test.mjs 里测（要 Windows）。

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keygen, openKey, readKeys, sign, split, verify } from './sign.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgi-sign-test-'));
let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`✓ ${name}`);
}

try {
  const keysFile = path.join(dir, 'keys.json');
  const key = path.join(dir, 'main.key');
  fs.writeFileSync(keysFile, '{"keys":[]}');
  const passphrase = '只在测试里用的口令';
  const text = JSON.stringify({ format: 1, version: '0.68.0+mcp.20270101', files: [{ path: 'Assets/说明.txt' }] });

  test('生成：私钥加了密，公钥自动进公钥表；同名文件不覆盖，也不让放进仓库', () => {
    assert.equal(keygen({ out: key, passphrase, keysFile }), 1);
    assert.match(fs.readFileSync(key, 'utf8'), /ENCRYPTED/);
    assert.throws(() => openKey(key, '不对的口令'), /口令不对/);
    assert.throws(() => keygen({ out: key, passphrase, keysFile }), /不覆盖/);
    assert.throws(() => keygen({ out: fileURLToPath(new URL('./x.key', import.meta.url)), passphrase, keysFile }), /不能放在仓库里/);
    assert.throws(() => keygen({ out: path.join(dir, 'short.key'), passphrase: '太短', keysFile }), /至少 8 个字/);
  });

  test('签名：旧版照样读得懂，内容一个字都没变，重签不会叠两层', () => {
    const signed = sign(text, openKey(key, passphrase), readKeys(keysFile));
    assert.ok(verify(signed, readKeys(keysFile)));
    assert.equal(split(signed).signed, text);
    const { signature, ...rest } = JSON.parse(signed);
    assert.deepEqual(rest, JSON.parse(text));
    assert.ok(signature);
    assert.equal(sign(signed, openKey(key, passphrase), readKeys(keysFile)), signed);
  });

  test('改过一个字、没签名、别人的钥匙签的，都不认', () => {
    const keys = readKeys(keysFile);
    const signed = sign(text, openKey(key, passphrase), keys);
    assert.ok(!verify(signed.replace('20270101', '20270102'), keys));
    assert.ok(!verify(text, keys));
    assert.ok(!verify(signed, []));
    const other = crypto.generateKeyPairSync('rsa', { modulusLength: 3072 }).privateKey;
    assert.throws(() => sign(text, other, keys), /对不上/);
    assert.throws(() => sign('{"version":"x"}', openKey(key, passphrase), keys), /不是 online\.mjs/);
  });

  test('备用钥匙：公钥表里有两把时，哪一把签的都认', () => {
    const spare = path.join(dir, 'spare.key');
    assert.equal(keygen({ out: spare, passphrase, keysFile }), 2);
    for (const k of [key, spare]) assert.ok(verify(sign(text, openKey(k, passphrase), readKeys(keysFile)), readKeys(keysFile)));
  });
  console.log(`全部通过：${passed} 项`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
