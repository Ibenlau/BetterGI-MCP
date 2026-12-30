// 不是 JSON 的客户端配置：Codex 的 TOML、DeepSeek Harness（DSH）的 YAML 补丁。
// 零依赖，所以不做完整的解析器：只找出 bettergi 自己那一块来加、改、删，别的内容（包括注释）一个字都不动。
// 看不懂的写法一律不碰：坏了的返回 error，合法但不好自动改的返回 manual，由用户自己粘贴。写进去的字符串用 JSON 的写法，它在 TOML 和 YAML 的双引号里都合法。
//
// 每种格式三个函数：read(文本) 返回 { entry }、{ error } 或 { manual: true }；write(文本, entry) 返回新文本，entry 为 null 是删掉；snippet(entry) 是给用户粘贴的一段。
import { KEY } from "./common.mjs";
import { t } from "./i18n.mjs";

const eolOf = (text) => (text.includes("\r\n") ? "\r\n" : "\n");
const isBlank = (line) => /^\s*(#.*)?$/.test(line);
/** 接在末尾，和前面的内容空一行 */
const append = (text, block, eol) => text + (text && !text.endsWith("\n") ? eol : "") + (text.trim() ? eol : "") + block.join(eol) + eol;
/** 拿掉 [from, to) 这几行，连同我们加它时空的那一行 */
function cut(lines, from, to) {
  const before = lines.slice(0, from), after = lines.slice(to);
  if (before.length && !before.at(-1).trim() && !after.some((l) => l.trim())) before.pop();
  return [...before, ...after];
}

// ---------- TOML ----------

/** 从 text 的 at 处读一个字符串，返回 [内容, 结束位置]；不是字符串或没写完返回 null。 */
function readString(text, at) {
  const m = /^(?:"(?:\\.|[^"\\\r\n])*"|'[^'\r\n]*')/.exec(text.slice(at));
  if (!m) return null;
  if (m[0][0] === "'") return [m[0].slice(1, -1), at + m[0].length];
  try { return [JSON.parse(m[0]), at + m[0].length]; } catch { return null; }
}

/** 跳过一个单行字符串，返回结束位置。只认边界，不管转义写得对不对 */
const skipString = (line, at) => { const m = /^(?:"(?:\\.|[^"\\])*"|'[^']*')/.exec(line.slice(at)); return m ? at + m[0].length : -1; };

/** 字符串，或只装字符串的数组（可以换行、带注释、末尾多一个逗号）。别的返回 undefined。 */
function readValue(text) {
  const one = readString(text, 0);
  if (one) return one[0];
  if (text[0] !== "[") return undefined;
  const out = [];
  for (let i = 1; ;) {
    i += /^(?:[\s,]|#[^\n]*(?:\n|$))*/.exec(text.slice(i))[0].length;
    if (text[i] === "]") return out;
    const next = readString(text, i);
    if (!next) return undefined;
    out.push(next[0]);
    i = next[1];
  }
}

/** 表头或键的各段：a."b c".d。认不出返回 null。 */
function keyPath(text) {
  const out = [];
  for (let i = 0; ;) {
    i += /^\s*/.exec(text.slice(i))[0].length;
    const bare = /^[A-Za-z0-9_-]+/.exec(text.slice(i))?.[0], quoted = bare ? null : readString(text, i);
    if (!bare && !quoted) return null;
    out.push(bare ?? quoted[0]);
    i = bare ? i + bare.length : quoted[1];
    i += /^\s*/.exec(text.slice(i))[0].length;
    if (i >= text.length) return out;
    if (text[i++] !== ".") return null;
  }
}

/**
 * 把 TOML 切成一条条语句：{ from, to, header } 或 { from, to, key, value }，跨行的数组、多行字符串算一条。
 * 只为了分清哪一行真是表头，不检查内容对不对。没写完的返回 null。
 */
function tomlStatements(lines) {
  const out = [];
  let open = null, depth = 0, start = 0;
  for (const [n, line] of lines.entries()) {
    if (!open && !depth) {
      if (isBlank(line)) continue;
      start = n;
    }
    const isHeader = !open && !depth && /^\s*\[/.test(line);
    for (let i = 0; i < line.length;) {
      if (open) {
        const end = line.indexOf(open, i);
        if (end < 0) break;
        i = end + 3;
        while (line[i] === open[0]) i++; // 多行字符串可以用引号结尾，一共最多五个
        open = null;
        continue;
      }
      const three = line.slice(i, i + 3);
      if (three === '"""' || three === "'''") { open = three; i += 3; continue; }
      if (line[i] === '"' || line[i] === "'") {
        i = skipString(line, i);
        if (i < 0) return null;
        continue;
      }
      if (line[i] === "#") break;
      if ("[{".includes(line[i])) depth++;
      if ("]}".includes(line[i])) depth--;
      if (depth < 0) return null;
      i++;
    }
    if (open || depth) { if (isHeader) return null; continue; }
    if (isHeader) {
      const m = /^\s*(?:\[\[(.*?)\]\]|\[(.*?)\])\s*(?:#.*)?$/.exec(line), path = m && keyPath(m[1] ?? m[2]);
      if (!path) return null;
      out.push({ from: n, to: n + 1, header: path });
      continue;
    }
    const text = lines.slice(start, n + 1).join("\n"), eq = /^\s*((?:"(?:\\.|[^"\\])*"|'[^']*'|[^=#"'])+?)\s*=\s*([\s\S]*)$/.exec(text);
    const key = eq && keyPath(eq[1]);
    if (!key) return null;
    out.push({ from: start, to: n + 1, key, value: eq[2] });
  }
  return open || depth ? null : out;
}

/** bettergi 占的几块。main 是 [mcp_servers.bettergi] 自己，blocks 还包括它下面的 .env、.tools 这些 */
function tomlBlocks(text) {
  const lines = text.split(/\r?\n/), statements = tomlStatements(lines);
  if (!statements) return { error: t("toml.broken") };
  const tables = [{ header: [], from: 0, to: 0, items: [] }];
  for (const s of statements) {
    if (s.header) tables.push({ header: s.header, from: s.from, to: s.to, items: [] });
    else { tables.at(-1).items.push(s); tables.at(-1).to = s.to; }
  }
  // mcp_servers = { … }、[mcp_servers] 下面写 bettergi = { … } 也合法，但不能再写一个同名的表，改起来容易弄坏
  const inline = tables.some(({ header, items }) => items.some(({ key }) => {
    const full = [...header, ...key];
    return full[0] === "mcp_servers" && (full.length === 1 || (full[1] === KEY && header.length < 2));
  }));
  if (inline) return { manual: true };
  const blocks = tables.filter(({ header }) => header[0] === "mcp_servers" && header[1] === KEY);
  const mains = blocks.filter(({ header }) => header.length === 2);
  if (mains.length > 1 || (blocks.length && !mains.length)) return { manual: true };
  return { lines, blocks, main: mains[0] };
}

/** 单次最长要等 55 秒，Codex 默认 60 秒就算超时，留出余量 */
const TOML_EXTRA = ["startup_timeout_sec = 30", "tool_timeout_sec = 120"];
const tomlLines = ({ command, args }) => [`command = ${JSON.stringify(command)}`, `args = [${args.map((a) => JSON.stringify(a)).join(", ")}]`];
const tomlBlock = (entry) => [`[mcp_servers.${KEY}]`, ...tomlLines(entry), ...TOML_EXTRA];

export const codexToml = {
  read(text) {
    const { error, manual, main } = tomlBlocks(text);
    if (!main) return { error, manual };
    const value = (name) => { const s = main.items.find(({ key }) => key.length === 1 && key[0] === name); return s && readValue(s.value); };
    const off = main.items.some(({ key, value: v }) => key[0] === "enabled" && /^false\b/.test(v));
    return { entry: { command: value("command"), args: value("args"), ...(off && { enabled: false }) } };
  },
  write(text, entry) {
    const eol = eolOf(text), { lines, blocks, main } = tomlBlocks(text);
    if (!entry) return [...blocks].reverse().reduce((all, b) => cut(all, b.from, b.to), lines).join(eol);
    if (!main) return append(text, tomlBlock(entry), eol);
    // 只换 command、args，去掉 enabled = false；用户自己加的超时、env 和注释都留着
    const mine = main.items.filter(({ key }) => key.length === 1 && ["command", "args", "enabled"].includes(key[0]));
    const kept = lines.slice(main.from + 1, main.to).filter((_, i) => !mine.some((s) => i + main.from + 1 >= s.from && i + main.from + 1 < s.to));
    return [...lines.slice(0, main.from + 1), ...tomlLines(entry), ...kept, ...lines.slice(main.to)].join(eol);
  },
  snippet: (entry) => tomlBlock(entry).join("\n"),
};

// ---------- DSH 的 cordis.patch.yml ----------
// 最外层是一个列表，每一项是一个补丁。来源：github.com/deepseek-ai/deepseek-harness 的 docs/user/guide/mcp-memory.md、packages/boot/app-boot、packages/mcp/mcp-client（2026-12-27 查）

const yamlBlock = ({ command, args }) => [
  "- insert:",
  `    - id: mcp-${KEY}`,
  "      name: '@deepseek-ai/dsh-mcp-client'",
  "      config:",
  `        serverName: ${KEY}`,
  "        transport: stdio",
  `        command: ${JSON.stringify(command)}`,
  `        args: [${args.map((a) => JSON.stringify(a)).join(", ")}]`,
  "        toolCallTimeoutMs: 120000", // 默认 60 秒，单次最长要等 55 秒，留出余量
];

/** 最外层的各项，和里面属于 bettergi 的那一项 */
function yamlItems(text) {
  const lines = text.split(/\r?\n/), items = [];
  let empty = -1;
  for (const [n, line] of lines.entries()) {
    if (isBlank(line)) continue;
    if (/^-(\s|$)/.test(line)) items.push({ from: n, to: n + 1 });
    else if (/^\s/.test(line) && items.length) items.at(-1).to = n + 1;
    else if (/^\[\s*\]\s*(#.*)?$/.test(line) && !items.length && empty < 0) empty = n; // 空列表
    else return { manual: true };
  }
  if (empty >= 0 && items.length) return { manual: true };
  const named = new RegExp(`^\\s+serverName:\\s*(["']?)${KEY}\\1\\s*(#.*)?$`), body = ({ from, to }) => lines.slice(from, to);
  const mine = items.filter((x) => body(x).some((l) => named.test(l)));
  // 一个补丁里插了好几样，或者同名的写了两份：分不清该动哪几行
  if (mine.length > 1 || (mine[0] && body(mine[0]).filter((l) => /^\s*(-\s+)*-?\s*id:/.test(l)).length !== 1)) return { manual: true };
  return { lines, items, empty, mine: mine[0] };
}

/** 换掉已有的那一项：command、args 各占一行时只换这两行，去掉 disabled: true，用户自己加的超时、env 和注释都留着。别的写法整块换 */
function yamlUpdate(body, entry) {
  const at = ["command", "args"].map((name) => body.flatMap((l, i) => { const m = new RegExp(`^(\\s+${name}:\\s+)(.*)$`).exec(l); return m ? [{ i, head: m[1], old: m[2] }] : []; }));
  const [[command], [args]] = at;
  const simple = at.every((x) => x.length === 1) && (readValue(command.old) !== undefined || /^\w/.test(command.old)) && Array.isArray(readValue(args.old));
  if (!simple) return yamlBlock(entry);
  const out = [...body];
  out[command.i] = command.head + JSON.stringify(entry.command);
  out[args.i] = `${args.head}[${entry.args.map((a) => JSON.stringify(a)).join(", ")}]`;
  return out.filter((l) => !/^\s+disabled:\s*true\b/.test(l));
}

export const dshYaml = {
  read(text) {
    const { manual, lines, mine } = yamlItems(text);
    if (!mine) return { manual };
    const body = lines.slice(mine.from, mine.to);
    const value = (name) => { const m = body.map((l) => new RegExp(`^\\s+${name}:\\s+(.*)$`).exec(l)).find(Boolean); return m && (readValue(m[1]) ?? (/^[^"'[{&*!|>#]/.test(m[1]) ? m[1].trim() : undefined)); };
    const args = value("args");
    return { entry: { command: value("command"), args: Array.isArray(args) ? args : [], ...(body.some((l) => /^\s+disabled:\s*true\b/.test(l)) && { disabled: true }) } };
  },
  write(text, entry) {
    const eol = eolOf(text), { lines, items, empty, mine } = yamlItems(text);
    if (entry && mine) return [...lines.slice(0, mine.from), ...yamlUpdate(lines.slice(mine.from, mine.to), entry), ...lines.slice(mine.to)].join(eol);
    if (entry) return append(empty < 0 ? text : lines.filter((_, n) => n !== empty).join(eol), yamlBlock(entry), eol);
    const left = cut(lines, mine.from, mine.to);
    // 空文件、只剩注释的文件会让 DSH 启动失败，要留一个空列表
    return items.length > 1 ? left.join(eol) : [...left.filter((l, i) => l.trim() || i < left.length - 1), "[]", ""].join(eol);
  },
  snippet: (entry) => yamlBlock(entry).join("\n"),
};
