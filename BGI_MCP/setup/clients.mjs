// AI 客户端：配置文件可能在哪、写进去的那一项长什么样、改完要用户做什么。
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { t } from "./i18n.mjs";

/**
 * 每个客户端的 targets(ctx) 列出它的配置文件可能在的位置，第一个是官方文档写的位置。
 * verified 为 false 的是没在官方文档里查到、也没在 Windows 上验证过的位置，输出时会注明“未核实”。
 * label 是文案的键（label.*），空串表示不用标注；after 也是文案的键。
 *
 * 来源：
 * - Claude Desktop：https://modelcontextprotocol.io/docs/develop/connect-local-servers
 *   Windows 为 %APPDATA%\Claude\claude_desktop_config.json，macOS 为 ~/Library/Application Support/Claude/…；
 *   格式 { "mcpServers": { 名称: { command, args, env } } }，改完要完全退出再打开。
 *   商店版（MSIX）现在把数据放在 %LOCALAPPDATA%\Claude-Data\claude_<发布者ID>，官方文档没写，
 *   2026-12-13 从 19.9903.1.0 的进程参数核实。较早的版本由系统把 %APPDATA% 重定向到
 *   %LOCALAPPDATA%\Packages\Claude_<发布者ID>\LocalCache\Roaming（github.com/anthropics/claude-code/issues/26073），未核实。
 * - Cursor：https://cursor.com/docs/context/mcp（2026-12 起跳转到 docs.grok.com/build/agents-window/mcp）
 *   全局配置 ~/.cursor/mcp.json，格式同上，字段表写明 stdio 服务要带 "type": "stdio"。
 * - Antigravity：https://antigravity.google/docs/mcp（2026-12 查询）
 *   全局配置 ~/.gemini/config/mcp_config.json，Antigravity 2.0、IDE、CLI 共用；格式同上，没有 type 字段，
 *   靠有 command 判断是本地 stdio 服务。~/.gemini/antigravity/mcp_config.json 是早期版本的位置，
 *   官方文档已不提，未核实。这个文件夹 Antigravity 还用来放别的东西，所以只在里面已经有 mcp_config.json 时才改。
 */

const CLAUDE_FILE = "claude_desktop_config.json";
const list = (dir) => { try { return readdirSync(dir); } catch { return []; } };

/**
 * Windows 上 Claude Desktop 的几种安装。数据搬走后旧目录会留下 .user-data-left.* 标记，
 * 写进那种目录 Claude 读不到，所以去掉。商店版的目录名带发布者 ID，不写死。
 */
function claudeOnWindows({ APPDATA, LOCALAPPDATA }) {
  const store = (parent, label, verified, ...sub) => !LOCALAPPDATA ? [] : list(join(LOCALAPPDATA, parent))
    .filter((n) => /^claude_/i.test(n)).sort()
    .map((n) => ({ label, verified, file: join(LOCALAPPDATA, parent, n, ...sub, CLAUDE_FILE) }))
    .filter((t) => existsSync(dirname(t.file)));
  return [
    ...(APPDATA ? [{ label: "plain", verified: true, file: join(APPDATA, "Claude", CLAUDE_FILE) }] : []),
    ...store("Claude-Data", "store", true),
    ...store("Packages", "oldStore", false, "LocalCache", "Roaming", "Claude"),
  ].filter((t) => !list(dirname(t.file)).some((n) => n.startsWith(".user-data-left")));
}

export const CLIENTS = {
  claude: {
    name: "Claude Desktop",
    targets: ({ platform, env, home }) =>
      platform === "win32"
        ? claudeOnWindows(env)
        : platform === "darwin"
          ? [{ label: "", verified: true, file: join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json") }]
          : [],
    entry: (command, args) => ({ command, args }),
    after: "after.claude",
  },
  cursor: {
    name: "Cursor",
    targets: ({ home }) => [{ label: "", verified: true, file: join(home, ".cursor", "mcp.json") }],
    entry: (command, args) => ({ type: "stdio", command, args }),
    after: "after.cursor",
  },
  antigravity: {
    name: "Antigravity",
    targets: ({ home }) => [
      { label: "", verified: true, file: join(home, ".gemini", "config", "mcp_config.json") },
      { label: "oldPlace", verified: false, fileMustExist: true, file: join(home, ".gemini", "antigravity", "mcp_config.json") },
    ],
    entry: (command, args) => ({ command, args }),
    after: "after.antigravity",
  },
};

export const CLIENT_IDS = Object.keys(CLIENTS);

export const targetName = (c, tg) => (tg.label ? t("target.labeled", { name: c.name, label: t(`label.${tg.label}`) }) : c.name);
export const where = (tg) => t("where", { file: tg.file, unverified: tg.verified ? "" : t("unverified") });
/** 改完配置后请用户做的事，用当前语言。 */
export const afterText = (c) => t(c.after);

/**
 * 这次要处理哪些配置文件。
 * - 用 --config 指定了，就只处理它。
 * - 否则只处理“所在文件夹已经存在”的位置（说明装过、打开过），普通版和商店版都在就都处理。
 *   标了 fileMustExist 的位置，要文件本身已经存在才算。
 * - 一个都不在时：明确写了 --client 就用第一个位置（官方文档写的，没有就新建）；没写就跳过。
 * 返回 { targets }；系统上不知道在哪时多一个 unknown，跳过时多一个 missing（可能的位置）。
 */
export function pickTargets(id, { ctx, configPath, explicit }) {
  if (configPath) return { targets: [{ label: "", verified: true, file: resolve(configPath) }] };
  const all = CLIENTS[id].targets(ctx);
  if (!all.length) return { targets: [], unknown: true };
  const present = all.filter((t) => existsSync(t.fileMustExist ? t.file : dirname(t.file)));
  if (present.length) return { targets: present };
  return explicit ? { targets: [all[0]] } : { targets: [], missing: all };
}
