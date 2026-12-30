// 读写客户端配置文件：解析、保留格式、备份、写入后读回核对、从备份还原。
// 配置里可能有其他服务的密钥，所以这里的报错只给位置和原因，不带原文。
// 报错文字按当前语言生成，只拿来显示；要判断就看 error 是否存在或 e.code。
import { randomBytes } from "node:crypto";
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { KEY, isObj } from "./common.mjs";
import { t } from "./i18n.mjs";

/** 改文件的操作都经过这里。测试可以换成会出错的版本，模拟备份失败、写进去的不对。 */
export const fsio = {
  exists: existsSync,
  read: (f) => readFileSync(f),
  write: (f, data) => writeFileSync(f, data, { flush: true }), // 不等落盘就改名，断电后可能剩一个全是 0 的文件
  copy: (from, to) => copyFileSync(from, to, constants.COPYFILE_EXCL),
  rename: renameSync,
  rm: (f) => rmSync(f, { force: true }),
  mkdir: (d) => mkdirSync(d, { recursive: true }),
};

const fail = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });

function jsonErrorLine(text, e) {
  const m = /position (\d+)/.exec(e.message);
  if (!m) return t("json.atUnknown");
  return t("json.at", { line: text.slice(0, Number(m[1])).split("\n").length });
}

function detectIndent(text) {
  if (!/\n/.test(text.trim())) return 0; // 原来就是一行，保持一行
  const m = /\n([ \t]+)"/.exec(text);
  return m ? m[1] : 2;
}

const NEW_STYLE = { bom: false, indent: 2, eol: "\n", newline: true };

/**
 * JSONC（可以写注释、结尾可以多一个逗号的 JSON）换成普通 JSON：注释和多余的逗号换成空格，行号不变。
 * comments 说明有没有注释：有的话只能读，照这个结果写回去注释就没了。
 */
export function stripJsonc(text) {
  let comments = false;
  const bare = text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g, (m) => {
    if (m[0] === '"') return m;
    comments = true;
    return m.replace(/[^\r\n]/g, " ");
  });
  // [,] 和 {,} 里的不是“多一个”，留着让 JSON.parse 报错
  return { comments, text: bare.replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, (m, at) => (m === "," && !/[[{,]\s*$/.test(bare.slice(0, at)) ? " " : m)) };
}

/** 解析配置文本。0 字节或只有空白的，当作空配置 {}。section、jsonc、codec 见 clients.mjs。manual 为真是合法、但不能自动改。 */
export function parseConfigText(raw, { section = "mcpServers", jsonc = false, codec } = {}) {
  const bom = raw.charCodeAt(0) === 0xfeff, body = bom ? raw.slice(1) : raw;
  if (codec) {
    const { error, manual, entry } = codec.read(body);
    return error ? { error } : { data: entry ? { [section]: { [KEY]: entry } } : {}, manual, body, style: { bom } };
  }
  const { comments, text } = jsonc ? stripJsonc(body) : { comments: false, text: body };
  const style = { bom, indent: detectIndent(text), eol: text.includes("\r\n") ? "\r\n" : "\n", newline: /\n\s*$/.test(text) || !text.trim() };
  if (!text.trim()) return { data: {}, comments, style: { ...NEW_STYLE, bom } };
  let data;
  try { data = JSON.parse(text); } catch (e) { return { error: t("json.invalid", { where: jsonErrorLine(text, e) }) }; }
  if (!isObj(data)) return { error: t("json.notObject") };
  if (data[section] !== undefined && !isObj(data[section])) return { error: t("json.serversNotObject", { section }) };
  return { data, comments, style };
}

/** 读配置。文件不存在时当作空配置。lossy 为真是里面有不合 UTF-8 的字节（旧记事本存的 ANSI），认得出内容，但写回去那些字会变乱码。 */
export function readConfig(file, format) {
  if (!existsSync(file)) return { exists: false, data: {}, style: NEW_STYLE };
  let raw;
  try { raw = readFileSync(file); } catch (e) { return { exists: true, error: t("read.fail", { code: e.code ?? t("unknownReason") }) }; }
  const text = raw.toString("utf8"), lossy = !Buffer.from(text, "utf8").equals(raw), parsed = parseConfigText(text, format);
  return { exists: true, lossy, ...parsed, ...(parsed.error && lossy && { error: t("read.notUtf8") }) };
}

export function serialize(data, style) {
  let out = JSON.stringify(data, null, style.indent);
  if (style.eol === "\r\n") out = out.replace(/\n/g, "\r\n");
  return (style.bom ? "﻿" : "") + out + (style.newline ? style.eol : "");
}

// ---------- 备份 ----------

export function backupName(file, d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${file}.bak-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** 在同一文件夹里备份，读回和原文件一字不差才算成功；失败就抛 BACKUP_FAILED，原文件不动。 */
export function makeBackup(file, io = fsio) {
  const base = backupName(file);
  for (let i = 0; ; i++) {
    const backup = i ? `${base}-${i}` : base;
    try { io.copy(file, backup); } catch (e) {
      if (e.code === "EEXIST" && i < 50) continue;
      throw fail("BACKUP_FAILED", t("backup.fail", { code: e.code ?? e.message }));
    }
    let same = false;
    try { same = io.read(backup).equals(io.read(file)); } catch { /* 读不回来也算失败 */ }
    if (same) return backup;
    try { io.rm(backup); } catch { /* 删不掉就留着，不影响原文件 */ }
    throw fail("BACKUP_FAILED", t("backup.mismatch"));
  }
}

const BAK = /^\.bak-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-(\d+))?$/;

/** 这个配置文件的所有备份，新的在前。只认本工具起的名字：原名.bak-日期-时间。 */
export function listBackups(file) {
  const dir = dirname(file), name = basename(file);
  let names;
  try { names = readdirSync(dir); } catch { return []; }
  return names.flatMap((f) => {
    const m = f.startsWith(name) ? BAK.exec(f.slice(name.length)) : null;
    if (!m) return [];
    return [{ path: join(dir, f), when: `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}`, order: `${m.slice(1, 7).join("")}-${String(m[7] ?? 0).padStart(4, "0")}` }];
  }).sort((a, b) => (a.order < b.order ? 1 : -1));
}

// ---------- 写入和还原 ----------

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * 先写临时文件再替换，中途断电也不会留下写了一半的配置。
 * 客户端、杀毒软件会短暂占着文件，换不过去就再试几次（最多约 1 秒）。临时文件每次名字都不同，两个窗口同时写也不会写进同一个。
 */
function replaceFile(file, data, io) {
  const tmp = `${file}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
  try {
    io.write(tmp, data);
    for (let i = 0; ; i++) {
      try { io.rename(tmp, file); return; } catch (e) { if (i >= 9 || !["EPERM", "EACCES", "EBUSY"].includes(e.code)) throw e; }
      pause(100);
    }
  } catch (e) {
    try { io.rm(tmp); } catch { /* 尽力清理 */ }
    throw e;
  }
}

const readBack = (file, io) => { try { return io.read(file); } catch { return null; } };

/** 把文件恢复成备份的样子；原来没有文件（backup 为 null）就删掉。返回是否恢复成功。 */
function rollback(file, backup, io) {
  try {
    if (!backup) { io.rm(file); return !io.exists(file); }
    const orig = io.read(backup);
    replaceFile(file, orig, io);
    return readBack(file, io)?.equals(orig) ?? false;
  } catch { return false; }
}

/**
 * 写配置：先备份（备份失败就不写），再写，写完读回核对，不对就自动恢复。
 * 返回 { backup }（原来没有文件时为 null）。出错时抛出带 code 的错误：
 * BACKUP_FAILED（原文件没动）、VERIFY_FAILED（带 backup 和 restored）、其他（写入失败，原文件没动）。
 */
export function writeConfig(file, text, io = fsio) {
  io.mkdir(dirname(file));
  const backup = io.exists(file) ? makeBackup(file, io) : null;
  const data = Buffer.from(text, "utf8");
  replaceFile(file, data, io);
  if (readBack(file, io)?.equals(data)) return { backup };
  throw fail("VERIFY_FAILED", t("verify.write"), { backup, restored: rollback(file, backup, io) });
}

/**
 * 用备份还原：备份本身得是合法配置；先把当前文件也备份一份（失败就不还原），
 * 再替换，读回和备份一字不差才算成功，不然恢复成还原前的样子。返回 { before }。
 */
export function restoreBackup(file, backup, io = fsio, format) {
  const data = io.read(backup);
  const parsed = parseConfigText(data.toString("utf8"), format);
  if (parsed.error) throw fail("BAD_BACKUP", t("backup.bad", { error: parsed.error }));
  const before = io.exists(file) ? makeBackup(file, io) : null;
  replaceFile(file, data, io);
  if (readBack(file, io)?.equals(data)) return { before };
  throw fail("VERIFY_FAILED", t("verify.restore"), { backup: before, restored: rollback(file, before, io) });
}

/** 备份里有没有 bettergi，给还原列表用。只说这一项，不碰其他内容。 */
export function describeBackup(path, format = {}) {
  const r = readConfig(path, format), servers = r.data?.[format.section ?? "mcpServers"];
  if (r.error) return { usable: false, text: t("bak.unusable") };
  const has = isObj(servers) && servers[KEY] !== undefined;
  return { usable: true, has, text: t(has ? "bak.has" : "bak.hasNot") };
}

/**
 * 算出对一个配置文件要做什么。mode 为 install 或 uninstall，format 是 CLIENTS 里的那个客户端。
 * 返回 { action, text }，action：create / add / update / same / remove / absent / error / comments（要改，但里面有注释，或写法特别，不能动）。
 */
export function plan(file, mode, entry, format = {}) {
  const { section = "mcpServers", merge } = format;
  const cfg = readConfig(file, format);
  if (cfg.error) return { action: "error", error: cfg.error };
  const servers = cfg.data[section];
  const old = isObj(servers) ? servers[KEY] : undefined;
  const { codec } = format;
  if (cfg.manual) return { action: "comments" };
  const change = (action, data) => (cfg.lossy ? { action: "error", error: t("read.notUtf8") } : cfg.comments ? { action: "comments" }
    : { action, text: codec ? (cfg.style.bom ? "\ufeff" : "") + codec.write(cfg.body ?? "", data[section][KEY] ?? null) : serialize(data, cfg.style) });
  if (mode === "uninstall") {
    if (old === undefined) return { action: "absent" };
    const data = structuredClone(cfg.data);
    delete data[section][KEY];
    return change("remove", data);
  }
  const next = merge && isObj(old) ? merge(old, entry) : entry;
  if (old !== undefined && JSON.stringify(old) === JSON.stringify(next)) return { action: "same" };
  // 已有的 bettergi 原地改，没有就加在最后；其他项的顺序和内容都不变
  const data = structuredClone(cfg.data);
  if (!isObj(data[section])) data[section] = {};
  data[section][KEY] = next;
  return change(!cfg.exists ? "create" : old === undefined ? "add" : "update", data);
}
