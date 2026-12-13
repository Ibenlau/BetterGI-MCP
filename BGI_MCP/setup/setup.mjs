#!/usr/bin/env node
// BetterGI MCP 接入和体检小工具。零第三方依赖，Node 18.17 以上。
// 用法见 README.md，或运行：node setup.mjs --help。不带参数运行时显示中文菜单。
//
// 只做这几件事：把 bettergi 这一项写进 AI 客户端的配置、撤销这一项、从备份还原、检查哪里没配好。
// 不启动 BetterGI 和游戏，不改注册表，不要管理员权限，不联网。
// 客户端配置里可能有别的服务的密钥，所以除了 bettergi 这一项，配置内容一律不打印。
//
// 按子域分在几个文件里：
//   common.mjs   共用常量      clients.mjs  各客户端的配置位置    config.mjs  读写、备份、还原
//   checks.mjs   体检          actions.mjs  接入、撤销、还原      menu.mjs    中文菜单
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { BAD, KEY, OK, SERVER, context } from "./common.mjs";
import { CLIENT_IDS, CLIENTS, targetName } from "./clients.mjs";
import { checkNode, formatChecks, runChecks } from "./checks.mjs";
import { collectBackups, configure, desiredEntry, doRestore, findBackup, findBgiRoot, formatBackups } from "./actions.mjs";
import { confirm, lineReader, menu } from "./menu.mjs";

export * from "./common.mjs";
export * from "./clients.mjs";
export * from "./config.mjs";
export * from "./checks.mjs";
export * from "./actions.mjs";

const HELP = `BetterGI MCP 接入和体检

  node setup.mjs                           中文菜单（双击“接入AI客户端.cmd”也是这个）
  node setup.mjs check                     检查哪里没配好
  node setup.mjs install                   接入 Claude Desktop、Cursor、Antigravity（只接已装的）
  node setup.mjs install --client cursor   只接入一个：claude、cursor 或 antigravity
  node setup.mjs uninstall                 撤销接入，只删 bettergi 这一项
  node setup.mjs restore                   列出配置文件的备份；在命令行窗口里运行时可以选一个还原
  node setup.mjs restore --backup <文件>   用指定的备份还原
  node setup.mjs print                     打印一段 JSON，给其他客户端手动粘贴

可选：
  --bgi-root <目录>   BetterGI.exe 所在目录。不填就从本工具所在位置往上找
  --config <文件>     指定客户端配置文件（只能和一个 --client 一起用）
  --dry-run           只看不写：说明会改什么，不动任何文件`;

const COMMANDS = ["check", "install", "uninstall", "restore", "print"];

async function restore({ clients, configPath, ctx, log, ask, backup }) {
  const list = collectBackups({ clients, configPath, ctx });
  if (backup) {
    const b = findBackup(list, resolve(backup), ctx.platform);
    if (!b) { log(`这不是本工具认得的备份：${resolve(backup)}\n先运行 node setup.mjs restore 看看有哪些备份；备份在 --config 指定的位置时，要同时写 --client 和 --config。`); return 1; }
    const r = doRestore(b);
    log(r.lines.join("\n"));
    return r.ok ? 0 : 1;
  }
  log(formatBackups(list));
  if (!list.length) return 0;
  if (!ask) { log(`\n要还原哪一个，运行：node setup.mjs restore --backup "上面列出的备份路径"`); return 0; }
  const a = await ask("\n输入要还原的编号，然后按回车（直接回车取消）：");
  const n = Number(a), b = a && Number.isInteger(n) ? list[n - 1] : undefined;
  if (!b) { log(a ? `没有编号 ${a}，已取消。` : "已取消。"); return 0; }
  if (!await confirm(ask, `要用 ${b.when} 的备份替换 ${targetName(b.client, b.target)} 现在的配置吗？现在的文件会先备份。输入 y 确定，直接回车取消：`)) { log("已取消。"); return 0; }
  const r = doRestore(b);
  log(r.lines.join("\n"));
  return r.ok ? 0 : 1;
}

export async function main(argv = process.argv.slice(2), { ctx = context(), log = console.log, ask } = {}) {
  if (!argv.length) {
    const reader = ask ? null : lineReader();
    try { return await menu({ main: (a, o) => main(a, { ctx, ...o }), ask: ask ?? reader.ask, log, findRoot: findBgiRoot }); }
    finally { reader?.close(); }
  }
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: {
      client: { type: "string" }, "bgi-root": { type: "string" }, config: { type: "string" }, backup: { type: "string" },
      "dry-run": { type: "boolean", default: false }, help: { type: "boolean", short: "h", default: false },
    } });
  } catch (e) { log(`参数不对：${e.message}\n\n${HELP}`); return 2; }
  const { values: v, positionals } = parsed;
  const cmd = positionals[0] ?? "check"; // 只带选项不带命令时，和以前一样做体检
  if (v.help || !COMMANDS.includes(cmd) || positionals.length > 1) { log(HELP); return v.help ? 0 : 2; }
  const clientArg = v.client ?? "all";
  if (clientArg !== "all" && !CLIENTS[clientArg]) { log(`--client 只能是 ${CLIENT_IDS.join("、")} 或 all，你写的是 ${clientArg}`); return 2; }
  if (v.config && clientArg === "all") { log("用 --config 时要同时写清是哪个客户端，例如 --client claude"); return 2; }
  const clients = clientArg === "all" ? CLIENT_IDS : [clientArg];
  const explicitClient = clientArg !== "all";

  if (cmd === "restore") {
    // 在命令行窗口里直接运行时也能选；没有窗口（被别的程序调用）时只列出来
    const reader = !ask && !v.backup && process.stdin.isTTY ? lineReader() : null;
    try { return await restore({ clients, configPath: v.config, ctx, log, ask: ask ?? reader?.ask, backup: v.backup }); }
    finally { reader?.close(); }
  }
  if (cmd === "uninstall") {
    const r = configure({ mode: "uninstall", clients, configPath: v.config, dryRun: v["dry-run"], ctx, explicitClient });
    log(r.lines.join("\n"));
    return r.ok ? 0 : 1;
  }
  const found = findBgiRoot(v["bgi-root"]), root = found.root;
  if (cmd === "check") {
    const results = await runChecks({ root, found, clients, configPath: v.config, ctx });
    log(formatChecks(results));
    return results.some((r) => r.status === BAD) ? 1 : 0;
  }
  // install 和 print 都要先确定 BetterGI 目录和服务端
  if (!root) { log(`${found.error}\n${found.next}`); return 1; }
  if (!existsSync(SERVER)) { log(`没找到 MCP 服务端：${SERVER}\n发布包不完整，请重新下载解压，不要单独挪动 setup 文件夹。`); return 1; }
  const node = checkNode();
  if (node.status !== OK) { log(`${node.detail}。${node.next}`); return 1; }
  if (cmd === "print") {
    log(`把下面这段放进客户端的 MCP 配置。已经有 "mcpServers" 时，只把 "${KEY}" 这一项加进去：\n`);
    log(JSON.stringify({ mcpServers: { [KEY]: desiredEntry("claude", root) } }, null, 2));
    return 0;
  }
  log(`BetterGI 目录：${root}（${found.how}）`);
  const r = configure({ mode: "install", clients, root, configPath: v.config, dryRun: v["dry-run"], ctx, explicitClient });
  if (!r.touched) r.lines.push("没有找到已装的 Claude Desktop、Cursor 或 Antigravity。其他客户端请运行：node setup.mjs print，把打印的内容粘进它的 MCP 配置。");
  log(r.lines.join("\n"));
  return r.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => { process.exitCode = code; }, (e) => { console.error(`出错了：${e.message}`); process.exitCode = 1; });
}
