// 按 BetterGI.deps.json（Release 编译留下的，写着实际打进包的组件）收集第三方许可证。
// 原文优先取 NuGet 包里自带的；包里没带的用 release/licenses/ 里存好的，对照表是 components.json。
// 哪个组件两处都找不到，就报出来并停止打包，不会漏掉新加的依赖。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('./licenses/', import.meta.url));
const read = (f) => fs.readFileSync(f, 'utf8').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').trim();
const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

function licenseFiles(dir, depth = 0) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) return depth < 3 ? licenseFiles(f, depth + 1) : [];
    return /licen[sc]e|notice|copying/i.test(e.name) && /\.(txt|md)$|^[^.]+$|\.(v8|fdlibm|strongtalk)$/i.test(e.name) ? [f] : [];
  });
}

/** 返回 { problems, list, texts, version }：list 是组件清单，texts 是许可证原文合集，都是给人看的文本；version 是编译时的版本号。 */
export function collectLicenses(depsFile, nugetRoot, dir = DIR) {
  const problems = [], rows = [], texts = new Map(); // 去掉空白后的内容 → { text, used }
  const map = JSON.parse(read(path.join(dir, 'components.json')));
  const rules = map.nuget.map(([re, file]) => [new RegExp(re), file]);
  const own = map.ownNuget.map((re) => new RegExp(re));
  const use = (file, name) => {
    const text = read(file), key = text.replace(/\s+/g, '');
    if (!key) return;
    if (!texts.has(key)) texts.set(key, { text, used: [] });
    if (!texts.get(key).used.includes(name)) texts.get(key).used.push(name);
  };

  const deps = JSON.parse(read(depsFile));
  const version = Object.keys(deps.libraries).find((k) => k.startsWith('BetterGI/'))?.slice(9);
  for (const [key, lib] of Object.entries(deps.targets[deps.runtimeTarget.name])) {
    const [fullId, ver] = key.split('/'), id = fullId.replace(/^runtimepack\./, '');
    if (!['package', 'runtimepack'].includes(deps.libraries[key].type) || own.some((re) => re.test(id))) continue;
    const shipped = ['runtime', 'native', 'resources'].some((k) => Object.keys(lib[k] ?? {}).length);
    if (!shipped && !map.nugetAlso.includes(id)) continue;
    const pkg = path.join(nugetRoot, id.toLowerCase(), ver.toLowerCase());
    if (!fs.existsSync(pkg)) { problems.push(`找不到 NuGet 包 ${id} ${ver}：${pkg}`); continue; }
    const spec = read(path.join(pkg, `${id.toLowerCase()}.nuspec`));
    const get = (re) => unescape(re.exec(spec)?.[1]?.trim() ?? '');
    const name = `${id} ${ver}`, files = licenseFiles(pkg);
    files.forEach((f) => use(f, name));
    if (!files.some((f) => /licen[sc]e|copying/i.test(path.basename(f)))) { // 只有 NOTICES 的不算
      const rule = rules.find(([re]) => re.test(id));
      if (!rule) { problems.push(`${name} 没有许可证原文。查清后把原文放进 release/licenses/，再登记到 components.json`); continue; }
      use(path.join(dir, rule[1]), name);
    }
    const lic = get(/<license type="expression"[^>]*>([^<]*)/) || '见原文';
    rows.push([name, lic, get(/<copyright>([^<]*)/) || get(/<authors>([^<]*)/), get(/<repository[^>]*url="([^"]*)/) || get(/<projectUrl>([^<]*)/)]);
  }
  for (const e of map.extra) if (e.file) use(path.join(dir, e.file), e.name);

  const line = '='.repeat(78);
  const list = ['第三方组件清单', '', 'BetterGI-MCP 带了下面这些第三方组件，版权归各自作者。许可证原文在“第三方许可证原文.txt”。', '',
    `一、非 NuGet 组件（${map.extra.length} 个）`, '',
    ...map.extra.map((e) => `- ${e.name}\n    许可证：${e.license}\n    来源：${e.source}${e.note ? `\n    说明：${e.note}` : ''}`), '',
    `二、.NET 运行时和 NuGet 组件（${rows.length} 个）`, '',
    ...rows.map(([n, l, c, u]) => `- ${n}\n    许可证：${l}${c ? `\n    版权：${c}` : ''}${u ? `\n    来源：${u}` : ''}`), ''];
  const all = ['第三方许可证原文', '', '每一段开头写着它适用于哪些组件。', '',
    ...[...texts.values()].flatMap((t) => [line, `适用于：${t.used.join('、')}`, line, '', t.text, ''])];
  const crlf = (a) => Buffer.from('\ufeff' + a.join('\n').replace(/\n/g, '\r\n'), 'utf8');
  return { problems, list: crlf(list), texts: crlf(all), count: rows.length + map.extra.length, version };
}
