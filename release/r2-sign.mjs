// 下载站（Cloudflare R2）请求的签名和地址，publish-r2.mjs、r2-audit.mjs 共用。用 S3 的接口，AWS 签名第 4 版。零依赖。

import crypto from 'node:crypto';

export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

/** 除了字母、数字和 -._~ 全部编码。encodeURIComponent 会放过 !'()*，对方却是编码以后再算签名 */
export const encode = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** 桶里一个对象的网址，不给名字就是整个桶。名字逐段编码：只交给 new URL 的话，加号、括号、$ 这些不会编码，签名对不上 */
export const objectUrl = (endpoint, bucket, key = '') => new URL(`/${[bucket, ...(key ? key.split('/') : [])].map(encode).join('/')}`, endpoint);

/** headers 的键要小写，且已含 host、x-amz-date、x-amz-content-sha256；pathname、query 要先编码，query 还要按名字排好 */
export function sign({ method, pathname, query = '', headers, keyId, secret, region = 'auto' }) {
  const time = headers['x-amz-date'];
  const scope = `${time.slice(0, 8)}/${region}/s3/aws4_request`;
  const names = Object.keys(headers).sort();
  const signed = names.join(';');
  const canonical = [method, pathname, query, ...names.map((n) => `${n}:${headers[n]}`), '', signed, headers['x-amz-content-sha256']].join('\n');
  const key = [region, 's3', 'aws4_request'].reduce(hmac, hmac(`AWS4${secret}`, time.slice(0, 8)));
  const signature = hmac(key, ['AWS4-HMAC-SHA256', time, scope, sha256(canonical)].join('\n')).toString('hex');
  return `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`;
}
