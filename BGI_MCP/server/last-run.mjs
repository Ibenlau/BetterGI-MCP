// 上一次跑脚本、路线、采集做到哪，记在 <BetterGI>\User\McpLastRun.json，换了会话、MCP 重启后接着做时用。
// 只记怎么启动的、停在哪、为什么停。不记剧情做到第几段：剧情脚本自己有断点，还会按游戏里的任务文字重新对位，另记一份反而会对不上。
// 也不记坐标：过一会儿、换个号就不准了，拿来用会走错。
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { AI_PREFIX } from "./aiscripts.mjs";

const KINDS = ["run", "ai_script", "gather"];
/** 太久以前的多半已经不想接着做了 */
const KEEP_MS = 7 * 24 * 3600_000;
const BREAKPOINT = /断点|续跑|接着上次|resume|breakpoint/i, CLEARS = /清|删|重置|重新开始|不使用|禁用|关闭|clear|reset|delete|disable/i;

export function createLastRun(root) {
  const file = join(root, "User", "McpLastRun.json");
  let saved; // 本会话写过的

  /** job 是 scripts.mjs 里正在跑或刚结束的那一项。写不下不能影响正事 */
  function save(job, extra = {}) {
    if (!KINDS.includes(job.kind) || !job.runId) return;
    const { kind, target, request, startedAt, runId, processId, state, reason, gained, amount, resumeFrom, stoppedAt } = job;
    const waiting = extra.waitingForUser ?? (state === "running" && saved?.runId === runId ? saved.waitingForUser : undefined);
    saved = { version: 1, kind, target, request, startedAt, runId, processId, state, reason, gained, amount, resumeFrom, stoppedAt, waitingForUser: waiting, updatedAt: Date.now() };
    try {
      mkdirSync(dirname(file), { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;
      writeFileSync(temporary, JSON.stringify(saved, null, 1));
      renameSync(temporary, file); // 正在写时被关掉，也不留半截文件
    } catch { /* 没写成就算了 */ }
  }

  function read() {
    try {
      const r = JSON.parse(readFileSync(file, "utf8"));
      return r.version === 1 && KINDS.includes(r.kind) && r.request && Date.now() - r.updatedAt < KEEP_MS ? r : null;
    } catch { return null; }
  }

  return { save, read };
}

/** BetterGI 里现在的这次运行，是不是记下的那一次。编号只在同一个进程里有意义 */
export const isSameRun = (last, state) => !!state?.run && state.processId === last.processId && state.run.id === last.runId;

/** 脚本设置里“从断点接着做”的那个勾选项。有好几个都像时不猜 */
function breakpointOf(settings = []) {
  const found = settings.filter(({ name, type, label }) => type === "checkbox" && BREAKPOINT.test(`${name} ${label}`) && !CLEARS.test(`${name} ${label}`));
  return found.length === 1 ? found[0] : null;
}

/**
 * 给新会话看的摘要：上次跑的什么、停在哪、接着做该怎么调。
 * @param {object} last read 的结果 @param {Array} settings 这个 JS 脚本的设置项，没有就不给
 * @param {boolean} isStillRunning 采集断了会话，最后那一批还在 BetterGI 里跑
 */
export function describeLast(last, settings, isStillRunning = false) {
  const { kind, target, request, startedAt, state, reason, gained, amount, resumeFrom, stoppedAt, waitingForUser } = last;
  const cut = state === "running";
  const view = {
    kind, target, startedAt: new Date(startedAt).toLocaleString("zh-CN", { hour12: false }),
    state: cut ? "interrupted" : state, reason: !cut ? reason : kind === "gather" ? "上一个会话断了，后面几批没有再跑" : "没跑完就断了：BetterGI 关过，或后来又跑了别的",
    ...(gained !== undefined && { gained, amount }), ...(stoppedAt && { stoppedAt }), ...(cut && waitingForUser && { waitingForUser }),
  };
  if (state === "done") return { ...view, next: "上次已经跑完了，不用接着做" };
  const [resume, how] = nextStep();
  return { ...view, resume, next: `${isStillRunning ? "最后一批还在跑，先用 bgi_status 等 task.running 变成 false。" : ""}${state === "cancelled" ? "上次是取消停下的，用户说要接着做再跑。" : ""}${how}。换过游戏账号就不要接着跑` };

  function nextStep() {
    if (kind === "gather") {
      const left = Math.max(1, amount - (gained ?? 0));
      return [{ tool: "gather", args: { ...request, amount: left } }, `还差 ${left} 个，照 resume 接着采；最后一批可能没数到，要准就先 count_items`];
    }
    if (kind === "ai_script") {
      const name = AI_PREFIX + target;
      return resumeFrom > 1 ? [{ tool: "run_script", args: { name, fromStep: resumeFrom } }, `先看画面，前面的步骤不用重做，就照 resume 从第 ${resumeFrom} 步接着跑`]
        : [{ tool: "run_script", args: { name } }, "没有记到停在第几步，先看画面再决定从哪一步跑"];
    }
    const point = breakpointOf(settings);
    if (!point) return [{ tool: "run_script", args: request }, settings ? "没看出这个脚本有断点设置，重跑多半从头来，先看它的 description" : "路线只能从头走"];
    return [{ tool: "run_script", args: { ...request, settings: { ...request.settings, [point.name]: true } } },
      `这个脚本自己记着做到哪（设置里的“${point.label || point.name}”），照 resume 跑会从断点接着做，不要改成从头开始。${waitingForUser ? "它停下时在等人做一步，先看画面，没做的先做完" : "先看画面，核对任务栏"}`];
  }
}
