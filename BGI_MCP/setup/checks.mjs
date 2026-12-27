// 体检：一项项查出哪里没配好，并说清下一步。只读，不改任何文件。
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { BAD, HERE, KEY, MIN_NODE, OK, SERVER, UNKNOWN, context, isObj, samePath } from "./common.mjs";
import { CLIENTS, launchOf, pickTargets, targetName } from "./clients.mjs";
import { readConfig } from "./config.mjs";
import { checkCherry } from "./cherry.mjs";
import { oneDriveRoot } from "./onedrive.mjs";
import { t } from "./i18n.mjs";
import { createBgi } from "../server/bgi.mjs";

// 每项结果是 { item, status, detail, next, code }：status 是 common.mjs 的状态码，用来判断；code 是环境问题的编号，总表在 README.md；
// 其余是当前语言的文字，只用来显示。

const HOW_INSTALL = (id) => t("how.install", { id, name: CLIENTS[id].name });

export function checkNode(version = process.versions.node) {
  const [a, b] = version.split(".").map(Number);
  const good = a > MIN_NODE[0] || (a === MIN_NODE[0] && b >= MIN_NODE[1]);
  const item = t("item.node");
  return good
    ? { item, status: OK, detail: t("node.ok", { version, path: process.execPath }) }
    : { item, status: BAD, code: "E16", detail: t("node.old", { version }), next: t("node.oldNext", { min: MIN_NODE.join(".") }) };
}

export function checkBgi(found) {
  return found.root
    ? { item: "BetterGI.exe", status: OK, detail: t("bgi.found", { file: join(found.root, "BetterGI.exe"), how: found.how }) }
    : { item: "BetterGI.exe", status: BAD, detail: found.error, next: found.next };
}

/** 启动 MCP 服务端，问它有哪些工具，然后关掉。列工具时服务端不会碰 BetterGI。 */
export function checkServer(root, { timeout = 15000, nodePath = process.execPath, server = SERVER } = {}) {
  const item = t("item.server");
  if (!existsSync(server)) return Promise.resolve({ item, status: BAD, code: "E16", detail: t("server.missing", { file: server }), next: t("pkg.broken") });
  return new Promise((done) => {
    const child = spawn(nodePath, [server, ...(root ? ["--bgi-root", root] : [])], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let out = "", err = "", finished = false, version;
    const finish = (r) => { if (finished) return; finished = true; clearTimeout(timer); child.kill(); done({ item, ...(r.status === BAD && { code: "E16" }), ...r }); };
    const timer = setTimeout(() => finish({ status: BAD, detail: t("server.timeout", { sec: timeout / 1000 }), next: t("server.timeoutNext") }), timeout);
    const send = (m) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
    child.on("error", (e) => finish({ status: BAD, detail: t("server.spawnFail", { code: e.code ?? e.message }), next: t("server.spawnFailNext") }));
    child.on("exit", (code) => finish({ status: BAD, detail: t("server.exited", { code }) + (err.trim() ? t("sep.detail", { text: err.trim().slice(-300) }) : ""), next: t("sendDev") }));
    child.stdin.on("error", () => {}); // 服务端提前退出时写不进去，由 exit 报告
    child.stderr.on("data", (d) => { err += d; });
    child.stdout.on("data", (d) => {
      out += d;
      let i;
      while ((i = out.indexOf("\n")) >= 0) {
        const line = out.slice(0, i); out = out.slice(i + 1);
        let msg; try { msg = JSON.parse(line); } catch { continue; }
        if (msg.id === 1) {
          if (msg.error) return finish({ status: BAD, detail: t("server.handshake", { msg: msg.error.message }), next: t("sendDev") });
          version = msg.result?.serverInfo?.version;
          send({ method: "notifications/initialized" });
          send({ id: 2, method: "tools/list" });
        } else if (msg.id === 2) {
          const n = msg.result?.tools?.length;
          return finish(n ? { status: OK, detail: t("server.ok", { n, version: version ?? t("unknown") }) }
            : { status: BAD, detail: t("server.noTools"), next: t("sendDev") });
        }
      }
    });
    child.once("spawn", () => send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "bettergi-setup", version: "1" } } }));
  });
}

/** 一个配置文件是否指向现在这份。只看 bettergi 这一项。 */
function checkTarget(id, tg, { root, platform, nodePath }) {
  const c = CLIENTS[id], item = t("item.config", { name: targetName(c, tg) }), file = tg.file;
  const unverified = tg.verified ? "" : t("unverified");
  if (c.moved?.(file)) return { item, status: UNKNOWN, detail: t("cfg.movedCheck", { name: c.name }), next: t("cfg.movedNext", { name: c.name }) };
  if (!existsSync(file)) {
    return existsSync(dirname(file))
      ? { item, status: BAD, detail: t("cfg.noFile", { file, unverified }), next: HOW_INSTALL(id) }
      : { item, status: UNKNOWN, detail: t("cfg.noDir", { dir: dirname(file) }), next: t("cfg.noDirNext", { name: c.name, how: HOW_INSTALL(id) }) };
  }
  const cfg = readConfig(file, c);
  if (cfg.error) return { item, status: BAD, detail: t("cfg.broken", { file, error: cfg.error }), next: t("cfg.brokenNext", { name: c.name }) };
  if (cfg.manual) return { item, status: UNKNOWN, detail: t("cfg.manualCheck", { file }), next: HOW_INSTALL(id) };
  const e = cfg.data[c.section ?? "mcpServers"]?.[KEY];
  if (!isObj(e)) return { item, status: BAD, detail: t("cfg.noKey", { file, unverified }), next: HOW_INSTALL(id) };
  const { command, args } = launchOf(c, e);
  const at = args.indexOf("--bgi-root"), diffs = [];
  if (!samePath(command, nodePath, platform)) diffs.push(t("diff.node", { old: command, now: nodePath }));
  if (!samePath(args[0], SERVER, platform)) diffs.push(t("diff.server", { old: args[0], now: SERVER }));
  if (!root) diffs.push(t("diff.noRoot"));
  else if (at < 0 || !samePath(args[at + 1], root, platform)) diffs.push(t("diff.root", { old: at < 0 ? t("diff.notWritten") : args[at + 1], now: root }));
  if (!diffs.length) return { item, status: OK, detail: t("cfg.points", { file, unverified }) };
  return { item, status: root ? BAD : UNKNOWN, detail: t("cfg.diff", { diffs: diffs.join(t("sep.clauses")) }), next: t("cfg.diffNext", { how: HOW_INSTALL(id) }) };
}

/** 一个客户端的体检结果，普通版和商店版都装了就各一行。 */
export function checkClient(id, { root, configPath, ctx = context(), nodePath = process.execPath }) {
  const c = CLIENTS[id];
  const pick = pickTargets(id, { ctx, configPath, explicit: true, inUse: true });
  if (pick.unknown) return [{ item: t("item.config", { name: c.name }), status: UNKNOWN, detail: t("cfg.unknownOs"), next: t("cfg.unknownOsNext") }];
  return pick.targets.map((tg) => checkTarget(id, tg, { root, platform: ctx.platform, nodePath }))
    .map((r) => (r.status === BAD ? { ...r, code: "E15" } : r));
}

/** 有没有别的 BetterGI 开着，多半是官方版。同一时间只能开一份。查不了就不报。 */
async function checkOthers(root, platform) {
  if (platform !== "win32" || !root) return [];
  let others;
  try { ({ otherInstances: others } = await createBgi(root).brief()); } catch { return []; }
  const item = t("item.others");
  return [others ? { item, status: BAD, code: "E02", detail: t("E02.what"), next: t("E02.fix") } : { item, status: OK, detail: t("others.ok") }];
}

/** 本工具（账号库就在旁边）或 BetterGI 是不是放在 OneDrive 同步文件夹里。dirs 只给测试换 */
export async function checkOneDrive(root, { env, platform }, { dirs = [HERE] } = {}) {
  if (platform !== "win32") return [];
  const item = t("item.oneDrive"), dir = [...dirs, root].map((d) => d && oneDriveRoot(d, env)).find(Boolean);
  return [dir ? { item, status: BAD, detail: t("oneDrive.in", { dir }), next: t("oneDrive.next") } : { item, status: OK, detail: t("oneDrive.ok") }];
}

function countJson(dir, limit = 100000) {
  let n = 0;
  const stack = [dir];
  while (stack.length && n < limit) {
    let list;
    try { list = readdirSync(stack.pop(), { withFileTypes: true }); } catch { continue; }
    for (const d of list) {
      if (d.isDirectory()) stack.push(join(d.parentPath ?? d.path, d.name));
      else if (d.name.toLowerCase().endsWith(".json")) n++;
    }
  }
  return n;
}

export function checkRoutes(root) {
  const item = t("item.routes");
  if (!root) return { item, status: UNKNOWN, detail: t("routes.noRoot") };
  const dir = join(root, "User", "AutoPathing"), n = existsSync(dir) ? countJson(dir) : 0;
  return n
    ? { item, status: OK, detail: t("routes.ok", { n, dir }) }
    : { item, status: BAD, code: "E12", detail: t("routes.none"), next: t("routes.noneNext") };
}

/** cherry 为真时多一行 Cherry Studio。它不在 clients 里：读不到配置，只能说明去哪看。 */
export async function runChecks({ root, found, clients, configPath, ctx = context(), serverOptions, cherry }) {
  // 顺序就是用户排查的顺序：先有 Node 和 BetterGI，服务端才起得来，再看客户端和路线
  return [
    checkNode(),
    checkBgi(found),
    ...await checkOneDrive(root, ctx),
    ...await checkOthers(root, ctx.platform),
    await checkServer(root, serverOptions),
    ...clients.flatMap((id) => checkClient(id, { root, configPath, ctx })),
    ...(cherry ? [checkCherry()] : []),
    checkRoutes(root),
  ];
}

export function formatChecks(results) {
  const mark = { [OK]: "✔", [BAD]: "✘", [UNKNOWN]: "？" };
  const lines = results.map((r) => t("check.line", { mark: mark[r.status], item: r.item, status: t(`status.${r.status}`), detail: r.detail + (r.code ? ` [${r.code}]` : "") }) + (r.next ? t("check.next", { next: r.next }) : ""));
  const bad = results.filter((r) => r.status === BAD).length;
  lines.push("", bad ? t("check.someBad", { n: bad }) : t("check.allGood"));
  return lines.join("\n");
}
