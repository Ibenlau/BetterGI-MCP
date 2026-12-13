// 会改配置文件的动作：接入、撤销、从备份还原。还有找 BetterGI 目录。
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { HERE, KEY, SERVER, context, indent, samePath } from "./common.mjs";
import { CLIENTS, pickTargets, targetName, where } from "./clients.mjs";
import { describeBackup, listBackups, plan, restoreBackup, writeConfig } from "./config.mjs";

// ---------- BetterGI 目录 ----------

/**
 * 用户指定的优先；没指定就从本工具所在位置逐级往上找“这一层就有 BetterGI.exe”的目录。
 * 不扫全盘，也不去兄弟目录里猜：用户可能还装着官方版。
 */
export function findBgiRoot(explicit, from = HERE) {
  if (explicit) {
    let dir = resolve(explicit);
    if (/BetterGI\.exe$/i.test(dir)) dir = dirname(dir); // 拖进来的是 exe 本身
    if (existsSync(join(dir, "BetterGI.exe"))) return { root: dir, how: "你指定的" };
    return { error: `你指定的目录里没有 BetterGI.exe：${dir}`, next: "请确认路径，要指到 BetterGI.exe 所在的那一层文件夹。" };
  }
  let dir = resolve(from);
  for (let i = 0; i < 16; i++) {
    if (existsSync(join(dir, "BetterGI.exe"))) return { root: dir, how: "在本工具所在位置的上层找到" };
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return {
    error: "没在本工具所在位置的上层找到 BetterGI.exe。",
    next: "请用 --bgi-root 指定带 MCP 的这一份 BetterGI 的目录，例如：--bgi-root \"D:\\BetterGI\"。为免连到官方版，本工具不会自己去别处找。",
  };
}

/** 写进客户端配置的这一项。node 用当前正在运行的这个：发布包自带 node.exe，双击时跑的就是它。 */
export function desiredEntry(client, root, nodePath = process.execPath) {
  return CLIENTS[client].entry(nodePath, [SERVER, "--bgi-root", root]);
}

/** 写入或还原失败时给人看的话。e.code 见 config.mjs。 */
function failText(e, name, file) {
  if (e.code === "BACKUP_FAILED") return `${e.message}，为免出错，这次没有改动。\n  请关掉 ${name} 再试；如果还不行，看看这个文件夹是不是只读、磁盘是不是满了。`;
  if (e.code === "VERIFY_FAILED") {
    if (e.restored) return `${e.message}，已经自动恢复成改之前的样子。\n  请关掉 ${name} 再试一次。`;
    return e.backup
      ? `${e.message}，自动恢复也没成功。\n  请把备份 ${e.backup} 复制一份，改名为 ${file}，换回原来的配置。`
      : `${e.message}，自动删除新文件也没成功。\n  请手动删掉 ${file}。`;
  }
  return `写入失败（${e.code ?? e.message}），原文件没有被改。\n  请关掉 ${name} 再试；如果还不行，看看这个文件夹是不是只读。`;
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
      lines.push(`${c.name}：这个系统上不知道它的配置文件在哪，跳过。可以用 --config 指定文件。`);
      if (explicitClient) ok = false;
      continue;
    }
    if (!pick.targets.length) {
      lines.push(`${c.name}：没找到它的配置目录（${pick.missing.map((t) => dirname(t.file)).join("、")}），像是没装或还没打开过，跳过。`);
      continue;
    }
    const entry = mode === "install" ? desiredEntry(id, root, nodePath) : null;
    for (const t of pick.targets) {
      touched++;
      const name = targetName(c, t), at = where(t);
      const p = plan(t.file, mode, entry);
      if (p.action === "error") {
        ok = false;
        lines.push(`${name}：没有改动。${at}\n  这个文件${p.error}。为免弄坏，本工具不会覆盖它。\n  请用记事本打开修好（或者在 ${c.name} 的设置里重新打开它），或者用“还原备份”换回以前的版本，再运行一次。`);
        continue;
      }
      if (p.action === "same") { lines.push(`${name}：已经接好了，这次没有改动。${at}`); continue; }
      if (p.action === "absent") { lines.push(`${name}：本来就没有接入，不用改。${at}`); continue; }
      const verb = { create: "新建配置文件并接入", add: "把 bettergi 加进配置", update: "把原来的 bettergi 改成指向现在这份", remove: "从配置里删掉 bettergi" }[p.action];
      if (dryRun) {
        lines.push(`${name}：只看不写，会${verb}，其他内容不动。${at}`);
        if (entry) lines.push(`  将写入的这一项：\n${indent(JSON.stringify({ [KEY]: entry }, null, 2), 4)}`);
        continue;
      }
      try {
        const { backup } = writeConfig(t.file, p.text, io);
        lines.push(`${name}：已${verb}，读回核对无误。${at}${backup ? `\n  原文件已备份到：${backup}` : ""}\n  ${c.after}`);
      } catch (e) {
        ok = false;
        lines.push(`${name}：${failText(e, c.name, t.file)}\n  ${at}`);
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
    for (const t of pickTargets(id, { ctx, configPath, explicit: false }).targets) {
      for (const b of listBackups(t.file)) out.push({ ...b, id, client: c, target: t, file: t.file, about: describeBackup(b.path) });
    }
  }
  return out;
}

export function formatBackups(list) {
  if (!list.length) return "没有找到本工具留下的备份。只有接入、撤销或还原改过配置，才会留下备份。";
  return list.map((b, i) => `${i + 1}. ${targetName(b.client, b.target)}，${b.when} 的备份，${b.about.text}\n   ${b.path}`).join("\n");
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
    return { ok: true, lines: [`${name}：已用 ${b.when} 的备份还原，读回核对无误。${at}${before ? `\n  还原前的文件已备份到：${before}` : ""}\n  ${b.client.after}`] };
  } catch (e) {
    if (e.code === "BAD_BACKUP") return { ok: false, lines: [`${name}：${e.message}，不用它还原，配置文件没有改动。请换一个备份。`] };
    return { ok: false, lines: [`${name}：${failText(e, b.client.name, b.file)}\n  ${at}`] };
  }
}
