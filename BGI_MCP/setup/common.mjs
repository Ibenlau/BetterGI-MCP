// 各模块共用的常量和小工具。
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = dirname(fileURLToPath(import.meta.url));
/** 发布包里服务端和本工具是兄弟目录：BGI_MCP/server、BGI_MCP/setup */
export const SERVER = resolve(HERE, "..", "server", "server.mjs");
export const KEY = "bettergi";
export const MIN_NODE = [18, 17]; // 与 server/README.md 一致

/** 体检结果的状态码。只拿来判断；显示的文字由 i18n 的 status.* 给出。 */
export const OK = "ok", BAD = "bad", UNKNOWN = "unknown";

export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export function context(env = process.env, platform = process.platform) {
  const home = (platform === "win32" ? env.USERPROFILE : env.HOME) || homedir();
  return { env, platform, home };
}

export const samePath = (a, b, platform) => {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const [x, y] = [resolve(a), resolve(b)];
  return platform === "win32" ? x.toLowerCase() === y.toLowerCase() : x === y;
};

/** 这个文件是不是直接运行的。import.meta.url 是解开链接后的路径，argv[1] 不是，要先解开再比（不用 .native，Node 自己用的就是普通这种） */
export const isMain = (url) => { try { return realpathSync(process.argv[1]) === fileURLToPath(url); } catch { return false; } };

export const indent = (s, n) => s.split("\n").map((l) => " ".repeat(n) + l).join("\n");
