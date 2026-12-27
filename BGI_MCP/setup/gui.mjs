// 给图形窗口（panel.ps1）用的入口：node gui.mjs <命令> [参数] [--bgi-root 目录] --lang zh-Hans。结果是标准输出里的一段 JSON，出错时是 { error }。
// 真正做事的还是 actions、checks 这几个文件，这里只把结果整理成窗口要的样子。配置内容不输出，里面可能有别的服务的密钥。
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { HERE, OK, SERVER, context } from "./common.mjs";
import { CLIENTS, CLIENT_IDS, afterText, pickTargets, targetName } from "./clients.mjs";
import { getLang, pickLang, setLang } from "./i18n.mjs";
import { checkClient, runChecks } from "./checks.mjs";
import { collectBackups, configure, desiredEntry, doRestore, findBackup, findBgiRoot, snippetOf } from "./actions.mjs";
import { cherryFound, cherryLink } from "./cherry.mjs";
import { plan } from "./config.mjs";
import { createBgi } from "../server/bgi.mjs";

const GUIDES = { "zh-Hans": "使用说明.html", en: "guide.en.html" };
/** 发布包里说明书在最外层，源码里在 docs/。 */
const guide = () => [join(HERE, "..", "..", GUIDES[getLang()]), join(HERE, "..", "..", "docs", GUIDES[getLang()])].find(existsSync) ?? null;

/**
 * 一个客户端的状态：ok 接好了、off 没接、other 接的是别的位置、broken 配置文件坏了、missing 没装，
 * comments 配置里有注释、moved 它不再读配置文件，这两种要用户自己加。装了几种版本时，取最需要处理的那个。
 */
function clientState(id, root, ctx) {
  const pick = pickTargets(id, { ctx, explicit: false, inUse: true });
  const backups = collectBackups({ clients: [id], ctx }).length;
  if (!pick.targets.length) return { id, name: CLIENTS[id].name, state: "missing", connected: false, backups };
  const c = CLIENTS[id], good = checkClient(id, { root, ctx }).map((r) => r.status === OK);
  const states = pick.targets.map((tg, i) => c.moved?.(tg.file) ? "moved" : good[i] ? "ok"
    : ({ error: "broken", comments: "comments", create: "off", add: "off", update: "other", same: "ok" })[plan(tg.file, "install", desiredEntry(id, root ?? ""), c).action]);
  const state = ["broken", "comments", "other", "off", "moved", "ok"].find((s) => states.includes(s));
  return { id, name: CLIENTS[id].name, state, connected: states.some((s) => s === "ok" || s === "other"), backups };
}

/** 用户给 AI 选了哪一档，问正在运行的 BetterGI。只看：换档只能由用户在 BetterGI 的“MCP”页做。 */
async function accessLevel(root, status) {
  if (!root) return "unknown";
  const s = await status(root);
  if (!s.betterGI.running) return s.otherInstances ? "other" : "closed"; // other：开着的是另一个文件夹里的那份
  if (["restricted", "partial", "full"].includes(s.accessLevel)) return s.accessLevel;
  return s.fullAccess === undefined ? "unknown" : s.fullAccess ? "oldOn" : "oldOff"; // 旧版没有三档，只有开和关
}

const result = (r, id, file) => ({ ok: r.ok, text: r.lines.join("\n"), after: afterText(CLIENTS[id], file) });
const fileOf = (id, ctx) => pickTargets(id, { ctx, explicit: true }).targets[0]?.file;

/** ctx、status、cherry 只给测试换成假的。 */
export async function gui(argv, { ctx = context(), status = (root) => createBgi(root).brief(), cherry = cherryFound } = {}) {
  const { values: v, positionals: [cmd, arg] } = parseArgs({ args: argv, allowPositionals: true, options: { lang: { type: "string" }, "bgi-root": { type: "string" } } });
  if (v.lang) setLang(pickLang(v.lang));
  const found = findBgiRoot(v["bgi-root"]), root = found.root;
  if ((["connect", "disconnect", "backups"].includes(cmd) || (cmd === "print" && arg)) && !CLIENTS[arg]) throw new Error(`unknown client: ${arg}`);
  switch (cmd) {
    case "state":
      return { root: root ?? null, guide: guide(), clients: CLIENT_IDS.map((id) => clientState(id, root, ctx)) };
    case "check":
      return { checks: await runChecks({ root, found, clients: [], ctx }) };
    case "access":
      return { access: await accessLevel(root, status) };
    case "connect":
      if (!root) return { ok: false, text: `${found.error}\n${found.next}` };
      return result(configure({ mode: "install", clients: [arg], root, ctx, explicitClient: true }), arg, fileOf(arg, ctx));
    case "disconnect":
      return result(configure({ mode: "uninstall", clients: [arg], ctx, explicitClient: true }), arg, fileOf(arg, ctx));
    case "backups":
      return { backups: collectBackups({ clients: [arg], ctx }).map((b) => ({ path: b.path, name: targetName(b.client, b.target), when: b.when, about: b.about.text, usable: b.about.usable })) };
    case "restore": {
      const b = findBackup(collectBackups({ clients: CLIENT_IDS, ctx }), resolve(arg), ctx.platform);
      if (!b) throw new Error(`not a backup: ${arg}`);
      return result(doRestore(b), b.id, b.file);
    }
    case "print": // 手动粘贴的一段。写了客户端就给它的写法，没写是给其他客户端的
      if (!root) return { ok: false, text: `${found.error}\n${found.next}` };
      return { ok: true, json: snippetOf(arg ?? "claude", root), file: arg && fileOf(arg, ctx) };
    case "cherry": // Cherry Studio 的导入链接，由窗口打开或复制。found 为 false 是没装或没打开过
      if (!root) return { ok: false, text: `${found.error}\n${found.next}` };
      return { ok: true, link: cherryLink(root), found: cherry() };
    default:
      throw new Error(`unknown command: ${cmd}`);
  }
}

export async function runGui(argv = process.argv.slice(2), deps) {
  let out;
  try {
    if (!existsSync(SERVER)) throw Object.assign(new Error(SERVER), { code: "BROKEN" });
    out = await gui(argv, deps);
  } catch (e) { out = { error: { code: e.code ?? "INTERNAL", message: e.message } }; }
  process.stdout.write(JSON.stringify(out));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await runGui();
