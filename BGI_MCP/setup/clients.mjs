// AI 客户端：配置文件可能在哪、写进去的那一项长什么样、改完要用户做什么。
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { codexToml, dshYaml } from "./blocks.mjs";
import { KEY } from "./common.mjs";
import { readConfig } from "./config.mjs";
import { t } from "./i18n.mjs";

/**
 * 每个客户端的 targets(ctx) 列出它的配置文件可能在的位置，第一个是官方文档写的位置。
 * verified 为 false 的是没在官方文档里查到、也没在 Windows 上验证过的位置，输出时会注明“未核实”。
 * label 是文案的键（label.*），空串表示不用标注；after 也是文案的键，要看情况的写成函数。
 * 写法和多数客户端不同的才有下面几项：
 * - section：放 MCP 服务的那一项，默认 mcpServers。jsonc：配置里可以写注释，带注释的只读不改（见 config.mjs）。
 * - codec：配置不是 JSON 的，怎么读写（见 blocks.mjs）。flags：给服务端多加的参数，用户自己换过就照用户的。
 * - onlyInstalled：位置没核实过，没装就只给要粘贴的内容，不替它新建文件夹。
 * - launch：从写好的一项里取出 { command, args }。merge：更新已有的一项时，留住用户自己加的字段。
 * - moved：这个文件客户端已经不读了，只能请用户在它里面自己加。snippet：给用户粘贴的内容。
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
 * - Kilo Code（VS Code 扩展）：https://kilo.ai/docs/automate/mcp/using-in-kilo-code 和 github.com/Kilo-Org/kilocode 的
 *   packages/opencode/src/config/config.ts（2026-12-24 查，没有实机跑过）。全局配置在 ~/.config/kilo/，kilo.json 和 kilo.jsonc 都读，
 *   再合并，同一项以 kilo.jsonc 为准；第一次启动时自己建 kilo.jsonc。格式 { "mcp": { 名称: { type: "local", command: [程序, ...参数] } } }。
 * - 5ire：github.com/nanbingxyz/5ire 的源码（2026-12-24 查 v0.15.2 到 v0.15.4，没有实机跑过）。文件是 Electron 用户数据目录里的 mcp.json，
 *   格式同 Claude Desktop，另有 isActive 表示开关，不写就是关着。v0.15.2 及以前每次启动都读它；v0.15.3 起只在第一次启动时搬进自己的数据库，
 *   以后不再读，搬没搬过记在 Stories/legacy-data-migrator.store 里（src/main/services/legacy-data-migrator.ts）。
 * - Claude Code：用户级的服务在 ~/.claude.json 的 mcpServers，和 claude mcp add -s user 写的一样（2026-12-27 用 2.1.358 核对）。
 *   设了 CLAUDE_CONFIG_DIR 时在那个文件夹里。这个文件装过就有，没有就是没装，不替它新建。
 * - Codex：https://developers.openai.com/codex/mcp（2026-12-27 查）。~/.codex/config.toml 的 [mcp_servers.名称]，命令行、桌面版、编辑器插件共用；
 *   CODEX_HOME 可以换位置。工具默认 60 秒超时，写长一点。
 * - DeepSeek Harness（DSH）：来源见 blocks.mjs。~/.dsh/cordis.patch.yml 对这台电脑上所有 profile 生效，网页版、桌面版、命令行共用；DSH_HOME 可以换位置。
 *   图片平时由 DSH 上传后引用，上传不成才整张附在请求里，所以默认给小图；不默认 file，那样每看一眼都要多调一次读图工具。
 * - TRAE：官方文档只写了从界面里改，文件位置是社区说的，没有实机核对过。工具最多 40 个，所以带 --profile compact。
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

/** 5ire 是不是已经把 mcp.json 搬进自己的数据库。记录是 msgpack 转成的十六进制文字，搬过 MCP 设置才有 serversConfig 这个字段。 */
function fiveIreMoved(file) {
  try { return readFileSync(join(dirname(file), "Stories", "legacy-data-migrator.store"), "latin1").includes(Buffer.from("serversConfig").toString("hex")); }
  catch { return false; }
}

/** 一行命令里的一段，照 5ire 的读法（src/utils/command-line.ts）加引号：引号里连着的、结尾的反斜杠要写两遍。 */
const quoted = (s) => `"${s.replace(/\\(?=\\|$)/g, "\\\\")}"`;

/** 更新已有的一项：用户自己加的字段留着，关掉的打开。原来写的不是本机程序（比如只有网址），整项换掉 */
const keepOwn = ({ disabled, ...old }, entry) => (old.command === undefined ? entry : { ...old, ...entry });

const trae = (label, folder) => ({ env }) => (env.APPDATA ? [{ label, verified: false, file: join(env.APPDATA, folder, "User", "mcp.json") }] : []);

export const CLIENTS = {
  dsh: {
    name: "DeepSeek Harness (DSH)",
    targets: ({ env, home }) => [{ label: "", verified: true, file: join(env.DSH_HOME || join(home, ".dsh"), "cordis.patch.yml") }],
    codec: dshYaml,
    flags: ["--image-mode", "small"],
    entry: (command, args) => ({ command, args }),
    after: "after.dsh",
  },
  codex: {
    name: "OpenAI Codex",
    targets: ({ env, home }) => [{ label: "", verified: true, file: join(env.CODEX_HOME || join(home, ".codex"), "config.toml") }],
    section: "mcp_servers",
    codec: codexToml,
    entry: (command, args) => ({ command, args }),
    after: "after.codex",
  },
  "claude-code": {
    name: "Claude Code",
    targets: ({ env, home }) => [{ label: "", verified: true, fileMustExist: true, file: join(env.CLAUDE_CONFIG_DIR || home, ".claude.json") }],
    entry: (command, args) => ({ type: "stdio", command, args, env: {} }),
    merge: (old, entry) => keepOwn(old, { ...entry, env: old.env ?? {} }),
    after: "after.claudeCode",
  },
  trae: {
    name: "TRAE",
    targets: (ctx) => (ctx.platform === "win32" ? [["traeCn", "Trae CN"], ["traeIntl", "Trae"], ["traeSolo", "Trae SOLO CN"]].flatMap(([label, folder]) => trae(label, folder)(ctx)) : []),
    flags: ["--profile", "compact"],
    onlyInstalled: true,
    entry: (command, args) => ({ command, args }),
    merge: keepOwn,
    after: "after.trae",
  },
  claude: {
    name: "Claude Desktop",
    targets: ({ platform, env, home }) =>
      platform === "win32"
        ? claudeOnWindows(env)
        : platform === "darwin"
          ? [{ label: "", verified: true, file: join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json") }]
          : [],
    entry: (command, args) => ({ command, args }),
    merge: keepOwn,
    after: "after.claude",
  },
  cursor: {
    name: "Cursor",
    targets: ({ home }) => [{ label: "", verified: true, file: join(home, ".cursor", "mcp.json") }],
    entry: (command, args) => ({ type: "stdio", command, args }),
    merge: keepOwn,
    after: "after.cursor",
  },
  antigravity: {
    name: "Antigravity",
    targets: ({ home }) => [
      { label: "", verified: true, file: join(home, ".gemini", "config", "mcp_config.json") },
      { label: "oldPlace", verified: false, fileMustExist: true, file: join(home, ".gemini", "antigravity", "mcp_config.json") },
    ],
    entry: (command, args) => ({ command, args }),
    merge: keepOwn,
    after: "after.antigravity",
  },
  kilo: {
    name: "Kilo Code",
    targets: ({ home }) => {
      const [json, jsonc] = ["kilo.json", "kilo.jsonc"].map((n) => join(home, ".config", "kilo", n));
      if (!existsSync(jsonc)) return [{ label: "", verified: true, file: json }];
      // 平时看 kilo.jsonc。它里面没有这一项、kilo.json 里有，Kilo 用的就是 kilo.json 那一份
      const [over, base] = [jsonc, json].map((f) => readConfig(f, CLIENTS.kilo));
      const inJson = !over.error && over.data.mcp?.[KEY] === undefined && base.data?.mcp?.[KEY] !== undefined;
      const both = [{ label: "", verified: true, shadowed: inJson, file: jsonc }, { label: "kiloJson", verified: true, fileMustExist: true, shadowed: !inJson, file: json }];
      return inJson ? both.reverse() : both;
    },
    section: "mcp",
    jsonc: true,
    entry: (command, args) => ({ type: "local", command: [command, ...args] }),
    launch: (e) => { const [command, ...args] = Array.isArray(e.command) ? e.command : []; return { command, args }; },
    merge: (old, entry) => ({ ...old, ...entry, ...(old.enabled === false && { enabled: true }) }),
    after: "after.kilo",
  },
  "5ire": {
    name: "5ire",
    targets: ({ platform, env }) => (platform === "win32" && env.APPDATA ? [{ label: "", verified: false, file: join(env.APPDATA, "5ire", "mcp.json") }] : []),
    entry: (command, args) => ({ command, args, isActive: true }),
    merge: (old, entry) => ({ ...old, ...entry }),
    moved: fiveIreMoved,
    snippet: ({ command, args }) => [command, ...args].map(quoted).join(" "),
    after: (file) => (fiveIreMoved(file) ? "after.5ireMoved" : "after.5ire"),
  },
};

export const CLIENT_IDS = Object.keys(CLIENTS);

export const targetName = (c, tg) => (tg.label ? t("target.labeled", { name: c.name, label: t(`label.${tg.label}`) }) : c.name);
export const where = (tg) => t("where", { file: tg.file, unverified: tg.verified ? "" : t("unverified") });
/** 改完配置后请用户做的事，用当前语言。 */
export const afterText = (c, file) => t(typeof c.after === "function" ? c.after(file) : c.after);
/** 写好的一项里，启动用的程序和参数。 */
export const launchOf = (c, e) => (c.launch ? c.launch(e) : { command: e.command, args: Array.isArray(e.args) ? e.args : [] });

/**
 * 这次要处理哪些配置文件。
 * - 用 --config 指定了，就只处理它。
 * - 否则只处理“所在文件夹已经存在”的位置（说明装过、打开过），普通版和商店版都在就都处理。
 *   标了 fileMustExist 的位置，要文件本身已经存在才算。
 * - 一个都不在时：明确写了 --client 就用第一个位置（官方文档写的，没有就新建）；没写就跳过。
 * - shadowed 为真的位置，客户端也读，但 bettergi 这一项以另一个文件为准：接入和体检不看它（inUse 为真），撤销和还原要管。
 * 返回 { targets }；系统上不知道在哪时多一个 unknown，跳过时多一个 missing（可能的位置）。
 */
export function pickTargets(id, { ctx, configPath, explicit, inUse }) {
  if (configPath) return { targets: [{ label: "", verified: true, file: resolve(configPath) }] };
  const all = CLIENTS[id].targets(ctx).filter((t) => !(inUse && t.shadowed));
  if (!all.length) return { targets: [], unknown: true };
  const present = all.filter((t) => existsSync(t.fileMustExist ? t.file : dirname(t.file)));
  if (present.length) return { targets: present };
  return explicit && !CLIENTS[id].onlyInstalled ? { targets: [all[0]] } : { targets: [], missing: all };
}
