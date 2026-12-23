// 安装、更新、卸载和反馈窗口的文字：每条都要有四种语言，占位符和换行要一致。不用编译，哪里都能跑。
//   node installer/test-lang.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const LANGS = ['zh-Hans', 'zh-Hant', 'en', 'ja'];
const src = (f) => fs.readFileSync(fileURLToPath(new URL(`src/${f}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const holders = (s) => [...s.matchAll(/\{\d+[^{}]*\}/g)].map((m) => m[0]).sort();
const lines = (s) => s.split('\n').length;

const texts = {};
for (const f of ['Lang.cs', 'LangFeedback.cs']) {
  const s = src(f);
  const keys = [...s.matchAll(/^\s*\["(\w+)"\]\s*=/gm)].length;
  let read = 0;
  for (const [, key, body] of s.matchAll(/\["(\w+)"\]\s*=\s*new\[\]\s*\{((?:[^"{}]|"(?:\\.|[^"\\])*")*)\}/g)) {
    read++;
    assert.ok(!(key in texts), `${key} 写了两次`);
    texts[key] = [...body.matchAll(/"(?:\\.|[^"\\])*"/g)].map((m) => JSON.parse(m[0]));
  }
  assert.equal(read, keys, `${f} 有 ${keys - read} 条读不出来，写法要和别的一样`);
}
for (const [key, t] of Object.entries(texts)) {
  assert.equal(t.length, LANGS.length, `${key} 要有 ${LANGS.length} 种语言，现在是 ${t.length} 种`);
  t.forEach((x, i) => {
    assert.ok(x.trim(), `${key} 的 ${LANGS[i]} 是空的`);
    assert.deepEqual(holders(x), holders(t[0]), `${key} 的 ${LANGS[i]} 占位符和简中不一致`);
    assert.equal(lines(x), lines(t[0]), `${key} 的 ${LANGS[i]} 换行和简中不一致`);
  });
}
// 代码里用到的都要有
const used = new Set();
for (const f of fs.readdirSync(fileURLToPath(new URL('src/', import.meta.url))).filter((x) => x.endsWith('.cs'))) {
  for (const [, k] of src(f).matchAll(/\bLang\.T\("(\w+)"(?!\s*\+)/g)) used.add(k);
}
for (const k of used) assert.ok(texts[k], `代码里用到 ${k}，但没有这条文字`);
console.log(`安装程序的文字：${Object.keys(texts).length} 条，四种语言的占位符和换行一致`);
