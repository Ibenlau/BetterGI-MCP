// Cherry Studio：生成导入链接，交给系统打开。它的 MCP 设置存在自己的数据库里，本工具不读也不写，所以不在 clients.mjs 的 CLIENTS 里，
// 接入、撤销、备份、还原都不管它；接没接好也查不到，只能请用户去它的 MCP 页看。
//
// 依据是 v2.2.11 的源码（github.com/CherryHQ/cherry-studio，2026-12-23 查，没有实机跑过）：
// - src/main/services/protocol/handlers/mcpInstall.ts：链接是 cherrystudio://mcp/install?servers=…，servers 是 UTF-8 JSON 的 Base64；名字取 mcpServers 的键。
// - src/shared/data/types/mcpProtocolInstall.ts：每一项只认 name、description、type、command、args、env，多一个字段就整个拒绝。导入后固定是不信任、没启用。
// - src/main/services/protocol/ProtocolService.ts：cherrystudio:// 由它自己在启动时注册，装好没打开过就还没有。
// - src/main/data/services/McpServerService.ts：允许重名，再导入一次会多出一个，不会覆盖旧的。
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { KEY, SERVER, UNKNOWN } from "./common.mjs";
import { t } from "./i18n.mjs";

export const CHERRY = "Cherry Studio";
/** 要这个版本以上：更早的会把以前几轮的截图弄丢（Issue 28649）。 */
export const CHERRY_MIN = "2.2.10";

/** 导入链接。里面只有 node、服务端和 BetterGI 的位置，不要加别的字段。 */
export function cherryLink(root, { nodePath = process.execPath, server = SERVER } = {}) {
  const config = { mcpServers: { [KEY]: { type: "stdio", command: nodePath, args: [server, "--bgi-root", root] } } };
  return `cherrystudio://mcp/install?servers=${encodeURIComponent(Buffer.from(JSON.stringify(config), "utf8").toString("base64"))}`;
}

const system32 = () => join(process.env.SystemRoot ?? "C:\\Windows", "System32");

/** 系统认不认得 cherrystudio:// 链接，也就是装好并打开过没有。只在 Windows 上查得到，其他系统返回 null。 */
export function cherryFound(platform = process.platform) {
  if (platform !== "win32") return null;
  const r = spawnSync(join(system32(), "reg.exe"), ["query", "HKCR\\cherrystudio"], { stdio: "ignore", windowsHide: true });
  return r.error ? null : r.status === 0;
}

/** 让系统打开链接，返回交没交出去。导没导进去要在 Cherry Studio 里看。链接走环境变量，不拼进命令。 */
export function openCherry(link, platform = process.platform) {
  const r = platform === "win32"
    ? spawnSync(join(system32(), "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference = 'Stop'; Start-Process -FilePath $env:BGI_CHERRY_LINK"],
      { stdio: "ignore", windowsHide: true, env: { ...process.env, BGI_CHERRY_LINK: link } })
    : spawnSync(platform === "darwin" ? "open" : "xdg-open", [link], { stdio: "ignore" });
  return r.status === 0;
}

/** 体检里的一行。读不到它的数据，所以装没装都只能是“没法确认”，不算有问题。 */
export function checkCherry(found = cherryFound()) {
  const item = t("item.config", { name: CHERRY });
  return found === false
    ? { item, status: UNKNOWN, detail: t("cherry.missing"), next: t("cherry.missingNext", { min: CHERRY_MIN }) }
    : { item, status: UNKNOWN, detail: t("cherry.cannotRead"), next: t("cherry.lookThere") };
}

/** 命令行 node setup.mjs cherry：先说注意事项，给出链接，再打开。dryRun 时只给链接。返回退出码。 */
export function importToCherry({ root, dryRun, log, found = cherryFound, open = openCherry }) {
  const link = cherryLink(root);
  log(`${t("cherry.tips", { min: CHERRY_MIN })}\n\n${t("cherry.link")}\n${link}\n`);
  if (dryRun) return 0;
  if (found() === false) { log(`${t("cherry.missing")}\n${t("cherry.missingNext", { min: CHERRY_MIN })}`); return 1; }
  if (!open(link)) { log(t("cherry.openFailed")); return 1; }
  log(t("cherry.opened"));
  return 0;
}
