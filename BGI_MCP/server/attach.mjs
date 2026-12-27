// 让 BetterGI 连上刚打开的游戏：切号后游戏是新开的，截图器已经停了，不连就要用户去点一次“启动”。
// 这里自己不用，也别删：老版本（v0.4–v0.6）留在用户电脑上的切号器（../accounts）还在引用它。
// 那份切号器不再更新，所以下面这些的文件名、导出名和用法都不能变，test-logic.mjs 守着：
//   attach.mjs 的 attachGame；control.mjs 的 controlPipe、controlRequest；logs.mjs 的 linesBack；ps.mjs 的 asciiJson、createPsWorker、runPs
import { ControlError } from "./control.mjs";

// 游戏窗口要过几秒到十几秒才出来；刚出来时大小还在变，也可能一次没连上
const RETRY = { game_not_running: Infinity, attach_failed: 3 };

/**
 * request(operation, data, timeout) 向 BetterGI 的控制口发请求。
 * 返回 {attached:true}；{attached:false, code, message} 是没连上和原因；BetterGI 没开、是官方版或旧版时返回 null，不用告诉用户。
 */
export async function attachGame(request, { waitMs = 45000, pollMs = 2000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const deadline = Date.now() + waitMs, seen = {};
  for (;;) {
    try {
      await request("game.attach", undefined, 30000);
      return { attached: true };
    } catch (e) {
      const code = e instanceof ControlError ? e.code : "failed";
      if (code === "unavailable" || code === "unknown_operation") return null;
      seen[code] = (seen[code] ?? 0) + 1;
      if (!(seen[code] < RETRY[code]) || Date.now() + pollMs > deadline) return { attached: false, code, message: e.message };
    }
    await sleep(pollMs);
  }
}
