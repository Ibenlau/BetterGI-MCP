// 各模块共用的常量和小工具。
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = dirname(fileURLToPath(import.meta.url));
/** 发布包里服务端和本工具是兄弟目录：BGI_MCP/server、BGI_MCP/setup */
export const SERVER = resolve(HERE, "..", "server", "server.mjs");
export const KEY = "bettergi";
export const MIN_NODE = [18, 17]; // 与 server/README.md 一致

export const OK = "正常", BAD = "有问题", UNKNOWN = "没法确认";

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

export const indent = (s, n) => s.split("\n").map((l) => " ".repeat(n) + l).join("\n");
