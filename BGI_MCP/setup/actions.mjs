// 会改配置文件的动作：接入、撤销、从备份还原。还有找 BetterGI 目录。
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { HERE, KEY, SERVER, context, indent, isObj, samePath } from "./common.mjs";
import { CLIENTS, afterText, launchOf, pickTargets, targetName, where } from "./clients.mjs";
import { describeBackup, listBackups, plan, readConfig, restoreBackup, writeConfig } from "./config.mjs";
import { t } from "./i18n.mjs";

// ---------- BetterGI 目录 ----------

/**
 * 用户指定的优先；没指定就从本工具所在位置逐级往上找“这一层就有 BetterGI.exe”的目录。
 * 不扫全盘，也不去兄弟目录里猜：用户可能还装着官方版。
 */
export function findBgiRoot(explicit, from = HERE) {
  if (explicit) {
    let dir = resolve(explicit);
    if (/BetterGI\.exe$/i.test(dir)) dir = dirname(dir); // 拖进来的是 exe 本身
    if (existsSync(join(dir, "BetterGI.exe"))) return { root: dir, how: t("root.explicit") };
    return { error: t("root.notInDir", { dir }), next: t("root.notInDirNext") };
  }
  let dir = resolve(from);
  for (let i = 0; i < 16; i++) {
    if (existsSync(join(dir, "BetterGI.exe"))) return { root: dir, how: t("root.foundUp") };
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return {
    error: t("root.notFound"),
    next: t("root.notFoundNext"),
  };
}

/** 写进客户端配置的这一项。node 用当前正在运行的这个：发布包自带 node.exe，双击时跑的就是它。 */
export function desiredEntry(client, root, nodePath = process.execPath, flags = CLIENTS[client].flags ?? []) {
  return CLIENTS[client].entry(nodePath, [SERVER, "--bgi-root", root, ...flags]);
}

/** 可以给服务端多加的参数，含义见 server/README.md */
const FLAGS = ["--profile", "--image-mode"];

/** 这个配置文件（只打印时没有文件，传空串）里该带哪些参数：这次明确给了的优先，再是里面已有的，最后是这个客户端默认的。重新接入不会把用户选的档位冲掉。 */
export function flagsFor(c, file, given = {}) {
  const cfg = readConfig(file, c), old = cfg.data?.[c.section ?? "mcpServers"]?.[KEY], usual = c.flags ?? [];
  const args = isObj(old) ? launchOf(c, old).args : [];
  const after = (list, name) => (list.includes(name) ? list[list.indexOf(name) + 1] : undefined);
  return FLAGS.flatMap((name) => { const v = given[name] ?? after(args, name) ?? after(usual, name); return v ? [name, v] : []; });
}

/** 给用户自己粘贴的内容：多数客户端是一段 JSON，5ire 是一行命令，Codex、DSH 是它们自己的格式。 */
export function snippetOf(client, root, nodePath, flags) {
  const c = CLIENTS[client], entry = desiredEntry(client, root, nodePath, flags);
  if (c.codec) return c.codec.snippet(entry);
  return c.snippet ? c.snippet(entry) : JSON.stringify({ [c.section ?? "mcpServers"]: { [KEY]: entry } }, null, 2);
}

/** 写入或还原失败时给人看的话。e.code 见 config.mjs。 */
function failText(e, name, file) {
  if (e.code === "BACKUP_FAILED") return t("fail.backup", { message: e.message, name });
  if (e.code === "VERIFY_FAILED") {
    if (e.restored) return t("fail.verifyRestored", { message: e.message, name });
    return e.backup
      ? t("fail.verifyBackup", { message: e.message, backup: e.backup, file })
      : t("fail.verifyNoBackup", { message: e.message, file });
  }
  return t("fail.write", { code: e.code ?? e.message, name });
}

// ---------- 接入和撤销 ----------

/** 对每个客户端执行接入或撤销，返回给人看的几行字、是否全部成功、处理了几个配置文件。 */
export function configure({ mode, clients, root, configPath, dryRun, ctx = context(), nodePath = process.execPath, explicitClient, io, flags: given }) {
  const lines = [];
  let ok = true, touched = 0;
  for (const id of clients) {
    const c = CLIENTS[id];
    const pick = pickTargets(id, { ctx, configPath, explicit: explicitClient, inUse: mode === "install" });
    if (pick.unknown) {
      lines.push(t("cfg.skipUnknownOs", { name: c.name }));
      if (explicitClient) ok = false;
      continue;
    }
    if (!pick.targets.length) {
      lines.push(t("cfg.skipMissing", { name: c.name, dirs: pick.missing.map((tg) => dirname(tg.file)).join(t("sep.list")) }));
      if (explicitClient && mode === "install") { // 点名要接的，给出能自己粘贴的内容
        ok = false;
        lines.push(t("cfg.pasteInstead", { json: indent(snippetOf(id, root, nodePath, flagsFor(c, pick.missing[0].file, given)), 4) }));
      }
      continue;
    }
    for (const tg of pick.targets) {
      const flags = mode === "install" ? flagsFor(c, tg.file, given) : [];
      const entry = mode === "install" ? desiredEntry(id, root, nodePath, flags) : null, snippet = () => indent(snippetOf(id, root, nodePath, flags), 4);
      touched++;
      const name = targetName(c, tg), at = where(tg), moved = c.moved?.(tg.file);
      if (moved && entry) { // 写了它也不读，不能说接好了
        if (explicitClient) ok = false;
        lines.push(t("cfg.moved", { name, text: snippet() }));
        continue;
      }
      const p = plan(tg.file, mode, entry, c);
      if (p.action === "error") {
        ok = false;
        lines.push(t("cfg.wontTouch", { name, at, error: p.error, client: c.name }));
        continue;
      }
      if (p.action === "comments") {
        ok = false;
        const why = c.codec ? "manual" : "comments";
        lines.push(entry ? t(`cfg.${why}`, { name, at, json: snippet() }) : t(`cfg.${why}Remove`, { name, at }));
        continue;
      }
      if (p.action === "same") { lines.push(t("cfg.same", { name, at })); continue; }
      if (p.action === "absent") { lines.push(t("cfg.absent", { name, at }) + (moved ? `\n  ${afterText(c, tg.file)}` : "")); continue; }
      // p.action 是 create、add、update 或 remove，对应文案 dry.* 和 done.*
      if (dryRun) {
        lines.push(t("cfg.dry", { name, plan: t(`dry.${p.action}`), at }));
        if (entry) lines.push(t("cfg.willWrite", { json: c.codec ? snippet() : indent(JSON.stringify({ [KEY]: entry }, null, 2), 4) }));
        continue;
      }
      try {
        const { backup } = writeConfig(tg.file, p.text, io);
        lines.push(t("cfg.done", { name, done: t(`done.${p.action}`), at }) + (backup ? t("cfg.backedUp", { backup }) : "") + `\n  ${afterText(c, tg.file)}`);
      } catch (e) {
        ok = false;
        lines.push(t("cfg.failed", { name, text: failText(e, c.name, tg.file), at }));
      }
    }
  }
  return { ok, lines, touched };
}

// ---------- 还原备份 ----------

/** 各客户端配置文件的备份，按客户端、再按时间从新到旧排好。 */
export function collectBackups({ clients, configPath, ctx = context() }) {
  const out = [];
  for (const id of clients) {
    const c = CLIENTS[id];
    for (const tg of pickTargets(id, { ctx, configPath, explicit: false }).targets) {
      for (const b of listBackups(tg.file)) out.push({ ...b, id, client: c, target: tg, file: tg.file, about: describeBackup(b.path, c) });
    }
  }
  return out;
}

export function formatBackups(list) {
  if (!list.length) return t("bak.none");
  return list.map((b, i) => t("bak.item", { i: i + 1, name: targetName(b.client, b.target), when: b.when, about: b.about.text, path: b.path })).join("\n");
}

/** 在列表里找用户用 --backup 指定的那个备份。 */
export function findBackup(list, path, platform) {
  return list.find((b) => samePath(b.path, path, platform));
}

/** 用一个备份还原。返回 { ok, lines }。 */
export function doRestore(b, { io } = {}) {
  const name = targetName(b.client, b.target), at = where(b.target);
  try {
    const { before } = restoreBackup(b.file, b.path, io, b.client);
    return { ok: true, lines: [t("restore.done", { name, when: b.when, at }) + (before ? t("restore.before", { before }) : "") + `\n  ${afterText(b.client, b.file)}`] };
  } catch (e) {
    if (e.code === "BAD_BACKUP") return { ok: false, lines: [t("restore.badBackup", { name, message: e.message })] };
    return { ok: false, lines: [t("cfg.failed", { name, text: failText(e, b.client.name, b.file), at })] };
  }
}
