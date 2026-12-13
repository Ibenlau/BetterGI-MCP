// 体检：一项项查出哪里没配好，并说清下一步。只读，不改任何文件。
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { BAD, KEY, MIN_NODE, OK, SERVER, UNKNOWN, context, isObj, samePath } from "./common.mjs";
import { CLIENTS, pickTargets, targetName } from "./clients.mjs";
import { readConfig } from "./config.mjs";

const HOW_INSTALL = (id) => `双击“接入AI客户端.cmd”选 1 接入，或运行：node setup.mjs install --client ${id}`;

export function checkNode(version = process.versions.node) {
  const [a, b] = version.split(".").map(Number);
  const good = a > MIN_NODE[0] || (a === MIN_NODE[0] && b >= MIN_NODE[1]);
  return good
    ? { item: "Node 版本", status: OK, detail: `${version}（${process.execPath}）` }
    : { item: "Node 版本", status: BAD, detail: `${version}，太旧了`, next: `需要 ${MIN_NODE.join(".")} 以上。请用发布包自带的 node.exe 运行本工具，或安装新版 Node。` };
}

export function checkBgi(found) {
  return found.root
    ? { item: "BetterGI.exe", status: OK, detail: `${join(found.root, "BetterGI.exe")}（${found.how}）` }
    : { item: "BetterGI.exe", status: BAD, detail: found.error, next: found.next };
}

/** 启动 MCP 服务端，问它有哪些工具，然后关掉。列工具时服务端不会碰 BetterGI。 */
export function checkServer(root, { timeout = 15000, nodePath = process.execPath, server = SERVER } = {}) {
  const item = "MCP 服务端";
  if (!existsSync(server)) return Promise.resolve({ item, status: BAD, detail: `没找到 ${server}`, next: "发布包不完整，请重新下载解压，不要单独挪动 setup 文件夹。" });
  return new Promise((done) => {
    const child = spawn(nodePath, [server, ...(root ? ["--bgi-root", root] : [])], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let out = "", err = "", finished = false, version;
    const finish = (r) => { if (finished) return; finished = true; clearTimeout(timer); child.kill(); done({ item, ...r }); };
    const timer = setTimeout(() => finish({ status: BAD, detail: `${timeout / 1000} 秒内没有回应`, next: "可能被杀毒软件拦住了。请把 BetterGI 的文件夹加进杀毒软件的信任列表再试。" }), timeout);
    const send = (m) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
    child.on("error", (e) => finish({ status: BAD, detail: `启动不了 Node（${e.code ?? e.message}）`, next: "请确认 node.exe 还在，没有被杀毒软件删掉。" }));
    child.on("exit", (code) => finish({ status: BAD, detail: `服务端一启动就退出了（退出码 ${code}）${err.trim() ? `：${err.trim().slice(-300)}` : ""}`, next: "请把这几行发给开发者。" }));
    child.stdin.on("error", () => {}); // 服务端提前退出时写不进去，由 exit 报告
    child.stderr.on("data", (d) => { err += d; });
    child.stdout.on("data", (d) => {
      out += d;
      let i;
      while ((i = out.indexOf("\n")) >= 0) {
        const line = out.slice(0, i); out = out.slice(i + 1);
        let msg; try { msg = JSON.parse(line); } catch { continue; }
        if (msg.id === 1) {
          if (msg.error) return finish({ status: BAD, detail: `握手失败：${msg.error.message}`, next: "请把这几行发给开发者。" });
          version = msg.result?.serverInfo?.version;
          send({ method: "notifications/initialized" });
          send({ id: 2, method: "tools/list" });
        } else if (msg.id === 2) {
          const n = msg.result?.tools?.length;
          return finish(n ? { status: OK, detail: `能启动，列出了 ${n} 个工具（服务端版本 ${version ?? "未知"}）` }
            : { status: BAD, detail: "能启动，但没有列出工具", next: "请把这几行发给开发者。" });
        }
      }
    });
    child.once("spawn", () => send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "bettergi-setup", version: "1" } } }));
  });
}

/** 一个配置文件是否指向现在这份。只看 bettergi 这一项。 */
function checkTarget(id, t, { root, platform, nodePath }) {
  const c = CLIENTS[id], item = `${targetName(c, t)} 配置`, file = t.file;
  const unverified = t.verified ? "" : "（这个位置未核实）";
  if (!existsSync(file)) {
    return existsSync(dirname(file))
      ? { item, status: BAD, detail: `还没接入（${file} 不存在）${unverified}`, next: HOW_INSTALL(id) }
      : { item, status: UNKNOWN, detail: `没找到 ${dirname(file)}，可能没装或还没打开过`, next: `装好并打开过一次 ${c.name} 后，再接入：${HOW_INSTALL(id)}` };
  }
  const cfg = readConfig(file);
  if (cfg.error) return { item, status: BAD, detail: `${file} ${cfg.error}`, next: `${c.name} 自己也会读不了。请用记事本打开修好，或者用“还原备份”换回以前的版本。` };
  const e = cfg.data.mcpServers?.[KEY];
  if (!isObj(e)) return { item, status: BAD, detail: `还没接入（${file} 里没有 bettergi）${unverified}`, next: HOW_INSTALL(id) };
  const args = Array.isArray(e.args) ? e.args : [];
  const at = args.indexOf("--bgi-root"), diffs = [];
  if (!samePath(e.command, nodePath, platform)) diffs.push(`Node 是 ${e.command}，现在用的是 ${nodePath}`);
  if (!samePath(args[0], SERVER, platform)) diffs.push(`服务端是 ${args[0]}，现在这份是 ${SERVER}`);
  if (!root) diffs.push("没找到现在这份 BetterGI，没法对照目录");
  else if (at < 0 || !samePath(args[at + 1], root, platform)) diffs.push(`BetterGI 目录是 ${at < 0 ? "（没写）" : args[at + 1]}，现在这份是 ${root}`);
  if (!diffs.length) return { item, status: OK, detail: `指向现在这份（${file}）${unverified}` };
  return { item, status: root ? BAD : UNKNOWN, detail: `指向的不是现在这份：${diffs.join("；")}`, next: `${HOW_INSTALL(id)}，会改成现在这份（先备份）。` };
}

/** 一个客户端的体检结果，普通版和商店版都装了就各一行。 */
export function checkClient(id, { root, configPath, ctx = context(), nodePath = process.execPath }) {
  const c = CLIENTS[id];
  const pick = pickTargets(id, { ctx, configPath, explicit: true });
  if (pick.unknown) return [{ item: `${c.name} 配置`, status: UNKNOWN, detail: "这个系统上不知道它的配置文件在哪", next: "如果装了它，可以用 --config 指定配置文件再查。" }];
  return pick.targets.map((t) => checkTarget(id, t, { root, platform: ctx.platform, nodePath }));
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
  const item = "采集路线";
  if (!root) return { item, status: UNKNOWN, detail: "先要找到 BetterGI 目录才能查" };
  const dir = join(root, "User", "AutoPathing"), n = existsSync(dir) ? countJson(dir) : 0;
  return n
    ? { item, status: OK, detail: `已有 ${n} 条路线（${dir}）` }
    : { item, status: BAD, detail: "还没有订阅采集路线", next: "打开 BetterGI 的脚本仓库，在“地图追踪”里订阅“地方特产”“矿物”“食材与炼金”。不订阅也能用看画面、操控角色的功能，只是不能自动采材料。" };
}

export async function runChecks({ root, found, clients, configPath, ctx = context(), serverOptions }) {
  // 顺序就是用户排查的顺序：先有 Node 和 BetterGI，服务端才起得来，再看客户端和路线
  return [
    checkNode(),
    checkBgi(found),
    await checkServer(root, serverOptions),
    ...clients.flatMap((id) => checkClient(id, { root, configPath, ctx })),
    checkRoutes(root),
  ];
}

export function formatChecks(results) {
  const mark = { [OK]: "✔", [BAD]: "✘", [UNKNOWN]: "？" };
  const lines = results.map((r) => `${mark[r.status]} ${r.item}：${r.status}。${r.detail}${r.next ? `\n    下一步：${r.next}` : ""}`);
  const bad = results.filter((r) => r.status === BAD).length;
  lines.push("", bad ? `有 ${bad} 项要处理，按上面“下一步”做完后再运行一次。` : "没有发现问题。");
  return lines.join("\n");
}
