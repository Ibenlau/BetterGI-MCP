#!/usr/bin/env node
// BetterGI MCP 接入和体检小工具。零第三方依赖，Node 18.17 以上。
// 用法见 README.md，或运行：node setup.mjs --help。不带参数运行时显示菜单，双击入口打开的是设置窗口（panel.ps1，后台是 gui.mjs）。
// 界面语言：先看 --lang，没写就跟系统语言（见 i18n.mjs）。支持简中和英文。
//
// 只做这几件事：把 bettergi 这一项写进 AI 客户端的配置、撤销这一项、从备份还原、检查哪里没配好。
// 不启动 BetterGI 和游戏，不改注册表，不要管理员权限，不联网。
// 菜单第 7 项只是打开反馈窗口（BetterGI-MCP.update.exe --feedback），联网提交由那个窗口做。
// 客户端配置里可能有别的服务的密钥，所以除了 bettergi 这一项，配置内容一律不打印。
//
// 按子域分在几个文件里：
//   common.mjs   共用常量      clients.mjs  各客户端的配置位置    config.mjs  读写、备份、还原
//   checks.mjs   体检          actions.mjs  接入、撤销、还原      menu.mjs    菜单
//   blocks.mjs   Codex 的 TOML、DSH 的 YAML 里只改我们那一块
//   cherry.mjs   Cherry Studio 的导入链接（不碰它的数据）
//   i18n.mjs     选语言、取文案  lang-*.mjs   各语言的文案
//   undo.mjs     卸载前的收尾，由更新程序调用
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { BAD, KEY, OK, SERVER, context } from "./common.mjs";
import { CLIENT_IDS, CLIENTS, targetName } from "./clients.mjs";
import { pickLang, setLang, t, takeLang } from "./i18n.mjs";
import { checkNode, formatChecks, runChecks } from "./checks.mjs";
import { collectBackups, configure, doRestore, findBackup, findBgiRoot, formatBackups, snippetOf } from "./actions.mjs";
import { importToCherry } from "./cherry.mjs";
import { confirm, lineReader, menu } from "./menu.mjs";
import { IMAGE_MODES } from "../server/images.mjs";
import { PROFILES } from "../server/profile.mjs";

export * from "./common.mjs";
export * from "./clients.mjs";
export * from "./config.mjs";
export * from "./checks.mjs";
export * from "./actions.mjs";
export * from "./cherry.mjs";
export * from "./i18n.mjs";

const COMMANDS = ["check", "install", "uninstall", "restore", "print", "cherry"];

async function restore({ clients, configPath, ctx, log, ask, backup }) {
  const list = collectBackups({ clients, configPath, ctx });
  if (backup) {
    const b = findBackup(list, resolve(backup), ctx.platform);
    if (!b) { log(t("restore.notBackup", { path: resolve(backup) })); return 1; }
    const r = doRestore(b);
    log(r.lines.join("\n"));
    return r.ok ? 0 : 1;
  }
  log(formatBackups(list));
  if (!list.length) return 0;
  if (!ask) { log(t("restore.howTo")); return 0; }
  const a = await ask(t("restore.pick"));
  const n = Number(a), b = a && Number.isInteger(n) ? list[n - 1] : undefined;
  if (!b) { log(a ? t("restore.noNum", { a }) : t("cancelled")); return 0; }
  if (!await confirm(ask, t("restore.confirm", { when: b.when, name: targetName(b.client, b.target) }))) { log(t("cancelled")); return 0; }
  const r = doRestore(b);
  log(r.lines.join("\n"));
  return r.ok ? 0 : 1;
}

/**
 * 命令行入口。写了 --lang 就换成那种语言（规则和系统语言一样，见 pickLang），没写就保持当前语言。
 * 只写了 --lang、没有别的参数时，和不带参数一样进菜单。cherry 只给测试换成假的。
 */
export async function main(rawArgv = process.argv.slice(2), { ctx = context(), log = console.log, ask, cherry } = {}) {
  const { lang, rest: argv } = takeLang(rawArgv);
  if (lang === null) { log(t("arg.bad", { msg: t("arg.noLang"), help: t("help") })); return 2; }
  if (lang !== undefined) setLang(pickLang(lang));
  if (!argv.length || (argv.length === 1 && argv[0] === "menu")) {
    const reader = ask ? null : lineReader();
    try { return await menu({ main: (a, o) => main(a, { ctx, cherry, ...o }), ask: ask ?? reader.ask, log, findRoot: findBgiRoot }); }
    finally { reader?.close(); }
  }
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: {
      client: { type: "string" }, "bgi-root": { type: "string" }, config: { type: "string" }, backup: { type: "string" },
      profile: { type: "string" }, "image-mode": { type: "string" },
      "dry-run": { type: "boolean", default: false }, help: { type: "boolean", short: "h", default: false },
    } });
  } catch (e) { log(t("arg.bad", { msg: e.message, help: t("help") })); return 2; }
  const { values: v, positionals } = parsed;
  const cmd = positionals[0] ?? "check"; // 只带选项不带命令时，和以前一样做体检
  if (v.help || !COMMANDS.includes(cmd) || positionals.length > 1) { log(t("help")); return v.help ? 0 : 2; }
  const clientArg = v.client ?? "all";
  if (clientArg !== "all" && !CLIENTS[clientArg]) { log(t("arg.client", { list: CLIENT_IDS.join(t("sep.list")), got: clientArg })); return 2; }
  if (v.config && clientArg === "all") { log(t("arg.configNeedsClient")); return 2; }
  // 给服务端的两个参数，写错了客户端里只会显示连不上，所以在这里就查
  for (const [name, allowed] of Object.entries({ profile: PROFILES, "image-mode": IMAGE_MODES }))
    if (v[name] !== undefined && !allowed.includes(v[name])) { log(t("arg.choice", { name, list: allowed.join(t("sep.list")), got: v[name] })); return 2; }
  const flags = { "--profile": v.profile, "--image-mode": v["image-mode"] };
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
    const results = await runChecks({ root, found, clients, configPath: v.config, ctx, cherry: !explicitClient });
    log(formatChecks(results));
    return results.some((r) => r.status === BAD) ? 1 : 0;
  }
  // install、print 和 cherry 都要先确定 BetterGI 目录和服务端
  if (!root) { log(`${found.error}\n${found.next}`); return 1; }
  if (!existsSync(SERVER)) { log(t("setup.noServer", { file: SERVER, next: t("pkg.broken") })); return 1; }
  const node = checkNode();
  if (node.status !== OK) { log(t("setup.nodeBad", { detail: node.detail, next: node.next })); return 1; }
  if (cmd === "print") {
    const id = explicitClient ? clientArg : "claude", given = Object.entries(flags).flatMap(([k, x]) => (x ? [k, x] : []));
    log(CLIENTS[id].codec || CLIENTS[id].snippet ? t("print.file", { file: CLIENTS[id].targets(ctx)[0]?.file ?? CLIENTS[id].name }) : t("print.intro", { key: KEY }));
    log(snippetOf(id, root, process.execPath, given.length ? given : undefined));
    return 0;
  }
  if (cmd === "cherry") return importToCherry({ root, dryRun: v["dry-run"], log, ...cherry });
  log(t("setup.root", { root, how: found.how }));
  const r = configure({ mode: "install", clients, root, configPath: v.config, dryRun: v["dry-run"], ctx, explicitClient, flags });
  if (!r.touched) r.lines.push(t("install.none"));
  log(r.lines.join("\n"));
  return r.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => { process.exitCode = code; }, (e) => { console.error(t("crash", { msg: e.message })); process.exitCode = 1; });
}
