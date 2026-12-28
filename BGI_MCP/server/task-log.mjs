// 从 BetterGI 的日志推断任务状态：在不在跑、有没有启动起来、是不是停下来等人。只看传进来的条目，不读文件。

/**
 * 由指定进程的日志条目推断任务状态。被取消的配置组没有“执行结束”，所以只认 任务启动/任务结束。
 * 官方版没有控制口，只能靠日志；有控制口时只用它补中断原因，status 不报告。
 * BetterGI 的日志不随界面语言翻译，一直是中文，所以按中文匹配。
 */
export function taskState(entries, pid) {
  const state = { running: false, group: null, since: null, lastEvent: null };
  let loaded = null;
  for (const e of entries) {
    if (e.pid !== pid) continue;
    const group = e.message.match(/^配置组 "(.+?)" 加载完成/);
    if (group) { loaded = group[1]; continue; }
    if (e.message.startsWith('→ "任务启动！"')) {
      Object.assign(state, { running: true, group: loaded, since: e.time, lastEvent: e.message });
      loaded = null;
    } else if (e.message.startsWith('→ "任务结束"')) {
      Object.assign(state, { running: false, group: null, since: e.time, lastEvent: state.lastEvent?.startsWith("任务中断") ? state.lastEvent : e.message });
    } else if (e.message.startsWith("任务中断")) state.lastEvent = e.message;
  }
  return state;
}

/** 同上，entries 是从新到旧的。往前找到最近一次“任务启动”和它前面的“加载完成”就够了，不用看完。 */
export function lastTaskState(entries, pid) {
  const seen = [];
  let started = false;
  for (const e of entries) {
    if (e.pid !== pid) continue;
    seen.push(e);
    const isStart = e.message.startsWith('→ "任务启动！"');
    if (started && (isStart || /^配置组 ".+?" 加载完成/.test(e.message))) break;
    started ||= isStart;
  }
  return taskState(seen.reverse(), pid);
}

/**
 * 从脚本自己写的日志看它是不是停下来等人。认的是说法，不是某一个脚本，所以可能漏认或认错，只当提示。
 * 说明文字原样带回，由模型判断该做什么。
 * 这些话是脚本作者写进日志的，不经过 BetterGI，控制口无从得知，只能读日志。
 */
export function waitingForUser(entries, pid) {
  const own = entries.filter((e) => e.pid === pid);
  // 上一个脚本说过的话不算
  const since = own.findLastIndex((e) => /^→ ("任务启动！"|脚本执行结束)/.test(e.message));
  const said = own.slice(since + 1).filter((e) => e.source === "Log" && e.level !== "DBG").slice(-8);
  const resumed = (e) => /继续执行|恢复|已检测到/.test(e.message);
  const at = said.findLastIndex((e) => !resumed(e) && /(脚本|流程|任务)?已暂停|等待(用户|人工|手动)|请(您|你)?手动|(键|按钮).{0,6}继续/.test(e.message));
  if (at < 0 || said.slice(at + 1).some(resumed)) return null;
  const messages = said.slice(Math.max(0, at - 4)).map((e) => e.message);
  const key = messages.join("\n").match(/按\s*(?:下|一下)?\s*["“【]?(F\d{1,2}|Home|End|Insert|Pause)["”】]?\s*键?/i)?.[1];
  return { messages, ...(key && { key }) };
}

/**
 * 判断配置组是否已经启动。entries 是发出启动请求之后的新日志；state 是控制口的 status，连不上时为 null。
 * 有控制口时以它报告的“这个组正在跑某个脚本”为准。只有组名不算：BetterGI 一接受请求就报告在运行，那时可能还在启动游戏、等进入主界面。
 * 很短的组可能在两次查询之间就跑完了，所以日志里的“加载完成”留作后备。
 * 返回 null 表示还看不出来，要接着等；failed 表示 BetterGI 拒绝启动。
 */
export function startEvidence(name, entries, state) {
  if (state?.taskRunning && state.group === name && state.project)
    return { evidence: "控制口状态", message: `BetterGI 报告配置组“${name}”正在运行，当前任务“${state.project}”` };
  // 启动失败的原因只写在日志里，控制口的 status 不报告。日志不随界面语言翻译，一直是中文
  const failed = entries.find((e) => e.message.startsWith("任务启动失败"));
  if (failed) return { failed: failed.message };
  // 官方版没有控制口，只能看日志；很短的组跑完后，这一行也是唯一的证据
  const loaded = entries.find((e) => e.message.startsWith(`配置组 "${name}" 加载完成`));
  return loaded ? { evidence: "日志", time: loaded.time, message: loaded.message } : null;
}
