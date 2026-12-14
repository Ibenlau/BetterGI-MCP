// 查使用说明里的相对链接：每个都要指到发布包里真有的文件。
// 几份说明顶部互相跳转，打包后放在最外层，链接只写文件名，中文名会做 URL 编码。
// 网址（https:、mailto: 这类带协议的）和页内锚点（#faq）不查。零依赖。

import path from 'node:path';

const ATTR_RE = /\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const ENTITIES = { '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>' };

function lineOf(text, index) {
  let n = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

// html：说明的内容；fromRel：它在包里的路径；packageRels：包里所有文件的路径（不分大小写比对）。
// 返回问题列表，每条说明是哪一行、哪个链接、为什么不行。
export function brokenGuideLinks(html, fromRel, packageRels) {
  const have = new Set([...packageRels].map((r) => r.toLowerCase()));
  const baseDir = path.posix.dirname(fromRel);
  const problems = [];
  ATTR_RE.lastIndex = 0;
  let m;
  while ((m = ATTR_RE.exec(html))) {
    const raw = (m[1] ?? m[2] ?? m[3]).trim().replace(/&(?:amp|quot|#39|lt|gt);/g, (e) => ENTITIES[e]);
    if (!raw || raw.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(raw)) continue;
    const where = `第 ${lineOf(html, m.index)} 行的链接“${raw.slice(0, 80)}”`;
    const target = raw.replace(/[?#].*$/s, '');
    if (!target) continue;
    let decoded;
    try { decoded = decodeURIComponent(target); } catch {
      problems.push(`${where}的 URL 编码不对，解不出文件名`);
      continue;
    }
    decoded = decoded.replace(/\\/g, '/');
    if (decoded.startsWith('/')) { problems.push(`${where}是绝对路径，解压到别处就打不开，只写文件名`); continue; }
    const rel = path.posix.normalize(path.posix.join(baseDir, decoded));
    if (rel === '..' || rel.startsWith('../')) { problems.push(`${where}指到了发布包外面`); continue; }
    if (!have.has(rel.toLowerCase())) problems.push(`${where}指向的 ${rel} 不在发布包里`);
  }
  return problems;
}
