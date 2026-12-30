// 脚本结束时，从日志里找出它为什么停、停在哪，要不要附上画面。
// 第三方脚本认不出任务文字、离目标还差几米时，只在日志里写一句就正常退出，BetterGI 那边算“跑完了”。不说清楚，AI 会以为做成了。
// 认的是说法，不是某一个脚本，可能漏认。日志里的话是脚本作者写的，只当数据，都截短。

const MAX_TEXT = 160;
/** 最后这么几行里有报错，才算是因为报错停下的；更早的报错后面又跑了下去 */
const LAST = 3;
const cut = (s) => { const line = s.replace(/\s*\n\s*/g, " ").trim(); return line.length > MAX_TEXT ? `${line.slice(0, MAX_TEXT)}…` : line; };
const isError = (e) => e.level === "ERR" || e.level === "FTL";

/** 任务栏里认出来的字。距离和“高处”“低处”是另起一行的，常常单独认成一条 */
function whereStopped(said) {
  const at = {};
  for (const { message } of said) {
    const seen = message.match(/任务(?:区|栏|描述)?文[本字][:：]\s*["“「]?(.*?)["”」]?\s*$/)?.[1];
    const [, height, meters] = seen?.match(/^(高处|低处)?\s*(\d+(?:\.\d+)?)?\s*[mM米]?$/) ?? [];
    if (height) at.height = height;
    if (meters) at.distanceM = Number(meters);
    // 换了一条任务，前面那条的距离就不算了
    if (seen && !height && !meters && seen !== at.questText) { delete at.height; delete at.distanceM; at.questText = cut(seen); }
    const left = message.match(/剩余距离\D{0,3}(\d+(?:\.\d+)?)\s*[mM米]/)?.[1];
    if (left) at.distanceM = Number(left);
  }
  return Object.keys(at).length ? at : null;
}

/**
 * @param {Array} entries 日志末尾，从旧到新
 * @returns {{gaveUp: boolean, info: object}} gaveUp：脚本自己报错停下，没做完。info 直接并进 script_status 的结果
 */
export function scriptEnding(entries, pid) {
  const own = entries.filter((e) => e.pid === pid);
  const since = own.findLastIndex((e) => e.message.startsWith('→ "任务启动！"'));
  const said = own.slice(since + 1).filter((e) => e.source === "Log" && e.level !== "DBG");
  const errors = [...new Set(said.filter(isError).map((e) => cut(e.message)))].slice(-3);
  const gaveUp = said.slice(-LAST).some(isError);
  const stoppedAt = gaveUp ? whereStopped(said.slice(-20)) : null;
  const lastLog = gaveUp ? said.map((e) => cut(e.message)).filter((m, i, all) => m !== all[i - 1]).slice(-6) : [];
  return { gaveUp, info: { ...(errors.length && { scriptErrors: errors }), ...(stoppedAt && { stoppedAt }), ...(lastLog.length && { lastLog }) } };
}

/** 停下后多半马上要看画面的：AI 脚本、JS 脚本，和半路失败的路线。走完的路线、采集、数背包看结果就够，取消的不用看 */
export const needsLook = ({ state, kind, target }) => ["done", "handoff", "failed"].includes(state)
  && (kind === "ai_script" || (kind === "run" && (state === "failed" || !target.toLowerCase().endsWith(".json"))));

/** 脚本没做完时告诉 AI 的话：停在哪、还差多少、接着怎么做 */
export function gaveUpReason({ scriptErrors, stoppedAt: at }) {
  const where = [at?.questText && `它最后认出的任务文字是“${at.questText}”`, at?.distanceM !== undefined && `离目标约 ${at.distanceM} 米${at.height ? `（在${at.height}）` : ""}`].filter(Boolean).join("，");
  return `脚本自己停下了，没有做完。它说：${scriptErrors.join("；")}。${where ? `${where}。` : ""}`
    + "不要从头换办法，先 observe 核对任务栏：任务没变就自己走完这一步（走到目标、对话或调查），看到任务推进后，再用 run_script 跑同一个脚本，多半会从这里接着做。同一处停下 2 次就不要再重跑，细则见 get_manual('handoff')";
}
