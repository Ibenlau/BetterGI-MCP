// 会改配置文件的动作：接入、撤销、从备份还原。还有找 BetterGI 目录。
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { HERE, KEY, SERVER, context, indent, samePath } from "./common.mjs";
import { CLIENTS, afterText, pickTargets, targetName, where } from "./clients.mjs";
import { describeBackup, listBackups, plan, restoreBackup, writeConfig } from "./config.mjs";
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
export function desiredEntry(client, root, nodePath = process.execPath) {
  return CLIENTS[client].entry(nodePath, [SERVER, "--bgi-root", root]);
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
export function configure({ mode, clients, root, configPath, dryRun, ctx = context(), nodePath = process.execPath, explicitClient, io }) {
  const lines = [];
  let ok = true, touched = 0;
  for (const id of clients) {
    const c = CLIENTS[id];
    const pick = pickTargets(id, { ctx, configPath, explicit: explicitClient });
    if (pick.unknown) {
      lines.push(t("cfg.skipUnknownOs", { name: c.name }));
      if (explicitClient) ok = false;
      continue;
    }
    if (!pick.targets.length) {
      lines.push(t("cfg.skipMissing", { name: c.name, dirs: pick.missing.map((tg) => dirname(tg.file)).join(t("sep.list")) }));
      continue;
    }
    const entry = mode === "install" ? desiredEntry(id, root, nodePath) : null;
    for (const tg of pick.targets) {
      touched++;
      const name = targetName(c, tg), at = where(tg);
      const p = plan(tg.file, mode, entry);
      if (p.action === "error") {
        ok = false;
        lines.push(t("cfg.wontTouch", { name, at, error: p.error, client: c.name }));
        continue;
      }
      if (p.action === "same") { lines.push(t("cfg.same", { name, at })); continue; }
      if (p.action === "absent") { lines.push(t("cfg.absent", { name, at })); continue; }
      // p.action 是 create、add、update 或 remove，对应文案 dry.* 和 done.*
      if (dryRun) {
        lines.push(t("cfg.dry", { name, plan: t(`dry.${p.action}`), at }));
        if (entry) lines.push(t("cfg.willWrite", { json: indent(JSON.stringify({ [KEY]: entry }, null, 2), 4) }));
        continue;
      }
      try {
        const { backup } = writeConfig(tg.file, p.text, io);
        lines.push(t("cfg.done", { name, done: t(`done.${p.action}`), at }) + (backup ? t("cfg.backedUp", { backup }) : "") + `\n  ${afterText(c)}`);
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
      for (const b of listBackups(tg.file)) out.push({ ...b, id, client: c, target: tg, file: tg.file, about: describeBackup(b.path) });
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
    const { before } = restoreBackup(b.file, b.path, io);
    return { ok: true, lines: [t("restore.done", { name, when: b.when, at }) + (before ? t("restore.before", { before }) : "") + `\n  ${afterText(b.client)}`] };
  } catch (e) {
    if (e.code === "BAD_BACKUP") return { ok: false, lines: [t("restore.badBackup", { name, message: e.message })] };
    return { ok: false, lines: [t("cfg.failed", { name, text: failText(e, b.client.name, b.file), at })] };
  }
}
