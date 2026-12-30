// AI 在哪个桌面操作：主桌面（默认）还是 BetterGI 的桌面分身。只有用户能在 BetterGI 的“MCP”页选。
// 选了分身就只连分身：它断开时照实报错，绝不退回主桌面，否则 AI 会突然去抢用户的鼠标。
import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { ControlError } from "./control.mjs";

/** 和 BetterGI 的 AiDesktop.cs 读同一个文件、用同样的规则：没有文件、读不出、写得不对都算主桌面。每次现读，用户改了马上生效 */
export function isOnChild(root) {
  try { return JSON.parse(readFileSync(join(root, "User", "mcp-desktop.json"), "utf8").replace(/^\uFEFF/, ""))?.child === true; }
  catch { return false; }
}

/** 主桌面那份关掉了操控时，分身里还能做的：只看状态、停下 */
export const STOPPING = ["status", "task.cancel", "release", "record.stop", "shutdown"];

/** 比较用的路径，目录链接和 8.3 短名称都解开。Windows 报的进程路径已经解开了链接，但可能是短的，所以两边都要解 */
const real = (path) => { try { return realpathSync.native(path).toLowerCase(); } catch { return resolve(path).toLowerCase(); } };
export const isSamePath = (a, b) => real(a) === real(b);

/** 会启动脚本的操作。游戏开在另一个桌面时不能做：BetterGI 找不到游戏，会在这边再开一个 */
export const RUNNING = ["group.run", "project.run", "inventory.count"];

/**
 * Windows 不让主桌面的程序看分身里进程的路径（path 为 null），只凭路径会把自己那份当成“另一份 BetterGI”。
 * 所以看分身的控制口报的进程号和目录：对得上就补上路径。对不上、问不到的保持原样，仍然算另一份。
 */
export function adoptChild(processes, state, root) {
  const isOurs = typeof state?.root === "string" && isSamePath(state.root, root);
  return processes.map((p) => (isOurs && !p.path && p.name === "BetterGI" && p.pid === state.processId ? { ...p, path: join(root, "BetterGI.exe") } : p));
}

/** 分身里的 BetterGI 连不上。bgi 是看得到的所有 BetterGI 进程 */
export function childGone(bgi) {
  const why = !bgi.length ? "BetterGI 没有打开" : new Set(bgi.map((x) => x.sessionId)).size < 2 ? "分身没有打开，或里面没有 BetterGI" : "分身里的 BetterGI 没有答复，可能还在启动，或分身已经断开";
  return new ControlError("child_unavailable", `连不上桌面分身：${why}。用户选了让 AI 只在分身里操作，所以没有改到主桌面做，不要自己换`);
}

export const hostGone = () => new ControlError("child_unavailable", "主桌面的 BetterGI 没有打开。桌面分身要靠它显示，用户也要靠它急停，没有执行");
export const hostStopped = () => new ControlError("user_stopped", "用户在主桌面 BetterGI 的“MCP”页关掉了“允许 MCP 操控角色”，分身里也不能操控，没有执行。请先问用户");

export const gameElsewhere = () => new ControlError("game_other_desktop", "游戏开在另一个桌面，不在 AI 操作的这个桌面，没有执行");

/** 游戏是不是只开在另一个 Windows 会话里。不知道 BetterGI 在哪个会话时当作不是 */
export const isGameElsewhere = (games, sessionId) =>
  sessionId !== undefined && games.length > 0 && games.every((x) => x.sessionId !== undefined && x.sessionId !== sessionId);
