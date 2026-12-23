// BetterGI 0.68.0 控制层：进程、日志、调度组、启动、取消、停止、截图。
// 本版 BetterGI 带控制口，取消、停止、启动配置组都走管道，不弹 UAC；官方版没有控制口，只能做有限操作。
// 原则：任何动作都以事后观察到的结果为准，不因为“命令发出去了”就报成功。
import { spawn, execFile } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { attachGame } from "./attach.mjs";
import { createGroupStarter } from "./group-start.mjs";
import { howToFix, tag } from "./problems.mjs";
import { ControlError, controlPipe, controlRequest } from "./control.mjs";
import { createScripts } from "./scripts.mjs";

const WIN_PS1 = join(dirname(fileURLToPath(import.meta.url)), "win.ps1");
const POWERSHELL = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const LOG_RE = /^better-genshin-impact(\d{8})\.log$/;
const HEAD_RE = /^\[(\d{2}:\d{2}:\d{2}\.\d{3})\] \[([A-Z]+)\] \[[^\]]*?:P(\d+):T\d+\] (.*)$/;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (p) => JSON.parse(readFileSync(p, "utf8").replace(/^\uFEFF/, ""));

function exec(file, args, timeout) {
  return new Promise((done) => {
    execFile(file, args, { encoding: "utf8", timeout, windowsHide: true, maxBuffer: 64 << 20 }, (error, stdout, stderr) =>
      done({ code: error ? (typeof error.code === "number" ? error.code : -1) : 0, timedOut: !!error?.killed, stdout, stderr }));
  });
}

async function winHelper(args, timeout = 20000) {
  const r = await exec(POWERSHELL, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", WIN_PS1, ...args], timeout);
  let out;
  try { out = JSON.parse(r.stdout.trim()); }
  catch { throw new Error(`Windows 助手脚本失败（退出码 ${r.code}）：${(r.stderr || r.stdout).trim().slice(0, 500)}`); }
  if (out.error) throw new Error(out.error);
  return out;
}

/** 安装目录必须显式指定。不自动发现，以免误操作用户现役的那一份。 */
export function findRoot(explicit) {
  if (!explicit) throw new Error("必须用 --bgi-root 指定 BetterGI 目录");
  const root = resolve(explicit);
  if (!existsSync(join(root, "BetterGI.exe"))) throw new Error(`目录里没有 BetterGI.exe：${root}`);
  return root;
}

/** 把日志文本解析成条目；正文可能有多行。 */
export function parseLog(text) {
  const entries = [];
  for (const line of text.split(/\r?\n/)) {
    const h = line.match(HEAD_RE);
    if (h) entries.push({ time: h[1], level: h[2], pid: Number(h[3]), source: h[4].split(".").pop(), message: "" });
    else if (entries.length && line.trim()) {
      const e = entries[entries.length - 1];
      e.message += (e.message ? "\n" : "") + line;
    }
  }
  return entries;
}

/**
 * 由指定进程的日志条目推断任务状态。被取消的配置组没有“执行结束”，所以只认 任务启动/任务结束。
 * 官方版没有控制口，只能靠日志；有控制口时也用它补开始时间和中断原因，status 不报告这两项。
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

/** 动作提前停止时告诉模型发生了什么。所有按键此时都已抬起。 */
const STOP_NOTES = {
  focus_lost: "游戏窗口失去焦点，动作已中止。先重试一次：用户在 BetterGI 设置里开了“游戏失去焦点时候，强制恢复激活游戏窗口”的话，下一个动作前会自动切回游戏；还不行再请用户点一下游戏窗口（环境问题 E07）",
  user_stop: "用户按了急停，不要再操控。只有用户能在 BetterGI 首页重新打开（环境问题 E10）",
  task_resumed: "脚本已经继续运行（多半是用户按了暂停键），动作已中止，不要再操控",
  released: "动作被 release_all 或取消任务中止",
  timeout: "动作超时，已中止",
  game_unavailable: "与游戏的连接断开，或游戏窗口大小变了",
  scene_changed: "移动途中界面变了，已停下，先看画面",
  interact_prompt: "移动途中出现了交互提示，已停下",
  guide_lost: "没能跟着导航走到，result 说明是哪种。先 observe 看画面：看得到任务图标就用 look_at 对准再 move；白天浅色地面、雪地上星光淡，可以用 set_time 调到 20 点再试；卡住了换个方向绕开再用 follow_guide；离得太远先 teleport 到附近",
  step_rejected: "有一步被安全规则拦下，或做不到，已停下，原因在那一步的 problem。后面的没有做",
  failed: "没有做成，原因见 problem",
};

/** 有人值守还是无人值守，决定 AI 拿不准时能不能问用户。旧版 BetterGI 没有这一项 */
export const attendance = (state) => (typeof state?.attended === "boolean" ? { attended: state.attended } : {});

/** 用户在 BetterGI 的“MCP”页给 AI 选的几项，这里只能看，原样转告。旧版没有三档，只报告 fullAccess；没有的项不写 */
export const userChoices = (state) => ({
  ...(state?.accessLevel ? { accessLevel: state.accessLevel } : state?.fullAccess !== undefined && { fullAccess: state.fullAccess }),
  ...attendance(state),
  // 允不允许 AI 启动带命令的配置组
  ...(state?.commandGroupsAllowed !== undefined && { commandGroupsAllowed: state.commandGroupsAllowed }),
});

/** bgi_status 要提醒的环境问题，一次只说最要紧的一个。旧版 BetterGI 不报告 inputBlocked，当作没有这个问题 */
export const statusProblem = ({ others, unreachable, state }) =>
  others ? "E02" : unreachable ? "E03" : state?.inputBlocked ? "E17" : state?.actionsAllowed === false ? "E10" : null;

export function createBgi(root, { lab = false } = {}) {
  const exe = join(root, "BetterGI.exe");
  const logDir = join(root, "log");
  const groupDir = join(root, "User", "ScriptGroup");

  const logFiles = () => (existsSync(logDir) ? readdirSync(logDir).filter((f) => LOG_RE.test(f)).sort() : []);
  const readLog = (f) => parseLog(readFileSync(join(logDir, f), "utf8"));
  // 跨零点的任务会分布在两个文件里
  const recentEntries = () => logFiles().slice(-2).flatMap(readLog);
  /** 最新日志的末尾，供反复查询。日志可能有几十兆，不整个读。 */
  function tailEntries(bytes = 128 << 10) {
    const file = logFiles().pop();
    if (!file) return [];
    const fd = openSync(join(logDir, file), "r");
    try {
      const size = statSync(join(logDir, file)).size, buffer = Buffer.alloc(Math.min(size, bytes));
      readSync(fd, buffer, 0, buffer.length, size - buffer.length);
      return parseLog(buffer.toString("utf8"));
    } finally { closeSync(fd); }
  }
  const groupNames = () => (existsSync(groupDir) ? readdirSync(groupDir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : []);

  let sidCache = null;
  let verifiedPid = null;
  let lastFrameId; // 模型最后看到的帧
  let queue = Promise.resolve(); // 启动和停止不能同时做
  const inTurn = (work) => { const mine = queue.then(work); queue = mine.catch(() => {}); return mine; };
  const userSid = async () => (sidCache ??= (await winHelper(["-Action", "procs"])).sid);

  async function processes() {
    const { processes: all, sid } = await winHelper(["-Action", "procs"]);
    const same = (p) => p.path && resolve(p.path).toLowerCase() === exe.toLowerCase();
    return {
      sid,
      bgi: all.filter((p) => p.name === "BetterGI" && same(p)),
      otherBgi: all.filter((p) => p.name === "BetterGI" && !same(p)),
      game: all.filter((p) => p.name !== "BetterGI"),
    };
  }

  function progress(startedAfter) {
    const dir = join(logDir, "task_progress");
    if (!existsSync(dir)) return null;
    const f = readdirSync(dir).filter((x) => /^\d{14}\.json$/.test(x)).sort().pop();
    if (!f) return null;
    let j;
    try { j = readJson(join(dir, f)); } catch { return null; } // BetterGI 可能正在写
    if (j.endTime || new Date(j.startTime) < startedAfter) return null; // 旧的、被中断的记录不代表现在
    return { group: j.currentScriptGroupName, currentProject: j.currentScriptGroupProjectInfo?.name ?? null, finishedProjects: (j.history || []).length };
  }

  /** 连接本目录这份 BetterGI 的控制口。没有或不是同一份时返回 null 和原因。 */
  async function control(p) {
    if (!p.bgi.length) return { request: null };
    const pipe = controlPipe(p.sid, lab);
    try {
      const state = await controlRequest(pipe, "status");
      if (!p.bgi.some((x) => x.pid === state.processId)) return { request: null, reason: "控制口属于另一份 BetterGI" };
      return { state, request: (operation, data, timeout) => controlRequest(pipe, operation, data, timeout) };
    } catch (e) {
      return { request: null, reason: e.code === "unavailable" ? "这份 BetterGI 没有 MCP 控制口（官方版，或还在启动）" : e.message };
    }
  }

  async function inspect() {
    const p = await processes();
    const c = await control(p);
    const main = c.state ? p.bgi.find((x) => x.pid === c.state.processId) : p.bgi[0];
    // 有控制口时以 BetterGI 自己报告的为准，日志只补充开始时间
    const logged = main ? taskState(recentEntries(), main.pid) : null;
    const task = c.state
      ? { running: c.state.taskRunning, group: c.state.group ?? null, project: c.state.project ?? null, lastEvent: logged.lastEvent, ...(c.state.taskRunning && handoffInfo(c.state)) }
      : logged;
    return { p, c, main, task };
  }

  /** 自动录制里 AI 该知道的几件事，什么都没有时不提。细节用 record_script 的 status 看。 */
  const recordingNote = ({ active, jobs = [], unfinished = [] } = {}) => {
    const processing = jobs.filter((x) => x.running).map((x) => x.session);
    const note = { ...(active && { active }), ...(processing.length && { processing }), ...(unfinished.length && { unfinished }) };
    return Object.keys(note).length ? { recording: note } : {};
  };

  /** AI 启动的配置组跑完后的结果。只列没成功的，成功的看总数。旧版 BetterGI 不报告 */
  const lastGroup = (run) => {
    if (run?.kind !== "group" || run.running) return {};
    const notSucceeded = (run.results ?? []).filter((x) => x.status !== "succeeded");
    return { lastGroup: { name: run.group, ...(run.cancelled && { cancelled: true }), ...(run.problem && { problem: run.problem }), counts: run.counts,
      ...(notSucceeded.length && { notSucceeded: notSucceeded.slice(0, 30) }), ...(run.notes?.length && { notes: run.notes }) } };
  };

  /** 正在运行的任务是不是停着，或在等人。 */
  function handoffInfo(state) {
    const waiting = waitingForUser(tailEntries(), state.processId);
    return { ...(state.taskPaused && { paused: true }), ...(waiting && { waitingForUser: waiting }) };
  }

  async function status(seen) {
    const { p, c, main, task } = seen ?? await inspect();
    const problem = statusProblem({ others: p.otherBgi.length > 0, unreachable: main && !c.request, state: c.state });
    return {
      bgiRoot: root,
      betterGI: main ? { running: true, pid: main.pid, startedAt: main.startedAt, control: c.request ? "可用" : `不可用：${c.reason}`,
        // 只在不正常时提：没有管理员权限；游戏权限更高，按键和鼠标送不进去
        ...(c.state?.elevated === false && { elevated: false }), ...(c.state?.inputBlocked && { inputBlocked: true }) } : { running: false },
      game: p.game.length ? { running: true, pid: p.game[0].pid, process: p.game[0].name } : { running: false },
      // 急停后为 false，只有用户能在 BetterGI 首页重新打开
      ...(c.state?.actionsAllowed !== undefined && { actionsAllowed: c.state.actionsAllowed }),
      ...userChoices(c.state),
      ...recordingNote(c.state?.recording),
      task: task && { ...task, progress: task.running ? progress(new Date(main.startedAt)) : null },
      ...lastGroup(c.state?.run),
      // 不在本目录、或无法核实路径的 BetterGI 进程；本服务不会操作它们
      ...(p.otherBgi.length && { otherInstances: p.otherBgi.map((x) => x.pid) }),
      ...(problem && { problem: howToFix(problem) }),
    };
  }

  function getGroup(name) {
    if (!groupNames().includes(name)) throw new Error(`调度组不存在：${name}。现有：${groupNames().join("、") || "（无）"}`);
    const g = readJson(join(groupDir, `${name}.json`));
    return {
      name: g.name ?? name,
      projects: (g.projects || []).map((x) => ({ index: x.index, name: x.name, folder: x.folderName, type: x.type, status: x.status, schedule: x.schedule, runNum: x.runNum })),
    };
  }

  function listGroups() {
    return groupNames().map((name) => {
      try {
        const { projects } = getGroup(name);
        return { name, projects: projects.length, enabled: projects.filter((x) => x.status === "Enabled").length };
      } catch (e) { return { name, error: e.message }; }
    });
  }

  function log({ lines = 40, date, contains, level } = {}) {
    const files = logFiles();
    const f = date ? `better-genshin-impact${date}.log` : files[files.length - 1];
    if (!f || !files.includes(f)) throw new Error(date ? `没有 ${date} 的日志` : "还没有任何日志");
    const hit = readLog(f).filter((e) => (!level || e.level === level) && (!contains || e.message.includes(contains) || e.source.includes(contains)));
    return { file: f, matched: hit.length, entries: hit.slice(-lines) };
  }

  /** 启动配置组，流程见 group-start.mjs；这里检查能不能启动。 */
  const startGroup = ({ name, waitSeconds = 30 }, signal) => starter.start(name, waitSeconds, async () => {
    if (scripts.isRunning()) throw new Error("路线、采集或 AI 脚本还没结束，没有启动。用 script_status 查看，或先用 bgi_cancel_task 取消");
    const group = getGroup(name);
    if (!group.projects.some((x) => x.status === "Enabled")) throw new Error(`调度组“${name}”里没有启用的任务`);
    const seen = await inspect();
    const before = await status(seen);
    // 同一用户下 BetterGI 只有一个根实例：这里若不拦，请求会被转发给另一份 BetterGI。
    if (before.otherInstances) throw new ControlError("other_instance", `另一份 BetterGI 正在运行（PID ${before.otherInstances.join(", ")}），两份不能同时操作游戏，已拒绝。请先由用户手动退出那一份`);
    if (before.betterGI.running && !seen.c.request) throw new Error(`BetterGI 已在运行，但无法让它启动配置组：${seen.c.reason}。刚打开的话等几秒再试；一直这样，请先退出 BetterGI 再启动`);

    const file = logFiles().pop();
    const offset = file ? statSync(join(logDir, file)).size : 0;
    const newEntries = () => logFiles().filter((f) => !file || f >= file).flatMap((f) => {
      const raw = readFileSync(join(logDir, f));
      return parseLog((f === file ? raw.subarray(offset) : raw).toString("utf8"));
    });
    return { connected: !!seen.c.request, evidence: (state) => startEvidence(name, newEntries(), state) };
  }, signal);

  /** 这份 BetterGI 带不带控制口，没打开时也能看出来：程序里有没有我们加的 ControlPipeServer。 */
  function hasControlPort() {
    const dll = join(root, "BetterGI.dll");
    return !existsSync(dll) || readFileSync(dll).includes("ControlPipeServer");
  }

  /** 打开 BetterGI。它必须以管理员运行，会弹一次 UAC。 */
  async function launch(args) {
    const child = spawn(exe, [...args, ...(lab ? ["--lab"] : [])], { cwd: root, detached: true, stdio: "ignore" });
    await new Promise((ok, fail) => { child.once("spawn", ok); child.once("error", fail); });
    child.unref();
  }

  /** 让正在运行的脚本停在原地，之后可以用动作工具操控。 */
  async function pauseScript() {
    await ask("task.pause", undefined, 25000);
    const { waitingForUser: waiting } = handoffInfo(await ask("status"));
    return { paused: true, ...(waiting && { waitingForUser: waiting }), message: "脚本已停在原地，现在可以用 observe 和动作工具。做完回到游戏主界面，再用 resume_script 交回" };
  }

  /** 交回操控权，并看一眼脚本是不是真的往下走了。 */
  async function resumeScript({ key } = {}) {
    const r = await ask("task.resume", key && { key }, 15000);
    const warnings = [...(r.warnings ?? [])];
    await sleep(2500);
    const state = await ask("status"), { waitingForUser: waiting } = handoffInfo(state);
    if (state.taskRunning && waiting) warnings.push(`脚本好像还在等${waiting.key ? `用户按 ${waiting.key} 键` : "用户操作"}，没有往下走，原话见 waitingForUser`);
    return { resumed: !r.paused, taskRunning: state.taskRunning, ...(state.taskRunning && waiting && { waitingForUser: waiting }), ...(warnings.length && { warnings }) };
  }

  /** 路线、脚本的进度。脚本停下等人时提前返回，不让模型干等。 */
  async function scriptStatus({ waitSeconds = 0 } = {}) {
    const deadline = Date.now() + waitSeconds * 1000;
    for (;;) {
      const s = await scripts.status({ waitSeconds: Math.min(3, Math.max(0, (deadline - Date.now()) / 1000)) });
      // 停下来要 AI 自己定的，带上能不能问用户
      if (s.state !== "running") return ["handoff", "failed"].includes(s.state) ? { ...s, ...attendance(await ask("status").catch(() => null)) } : s;
      const now = await ask("status").catch(() => null), info = now?.taskRunning ? handoffInfo(now) : {};
      if (info.paused || info.waitingForUser) return { ...s, ...info, ...attendance(now) };
      if (Date.now() >= deadline) return s;
    }
  }

  async function cancelTask() {
    const wasRunning = scripts.isRunning(); // 两条路线之间 BetterGI 会短暂空闲
    scripts.cancel();
    const { withdrawn, launched } = await starter.cancel();
    const { c, main } = await inspect();
    if (!main && launched) throw new Error("撤不回来：打开 BetterGI 的命令已经带着调度组发出去了。UAC 弹窗还在的话，请用户点“否”；BetterGI 打开后会直接运行调度组，要停就用 bgi_stop 关闭它");
    // 撤回了启动，也要看 BetterGI 里有没有别的任务在跑，有就一起停
    if (withdrawn && !c.state?.taskRunning) return { cancelled: true, message: "已取消启动，调度组不会运行" };
    if (!main) return { cancelled: false, message: "BetterGI 没有运行，没有可取消的任务" };
    if (!c.request) throw new Error(`无法取消任务：${c.reason}。请让用户按 BetterGI 里设置的“停止当前脚本/独立任务”快捷键，或用 bgi_stop 关闭 BetterGI`);
    const r = await c.request("task.cancel", undefined, 15000);
    if (!r.stopped) throw new Error("已请求取消，但任务 10 秒内没有停下。请稍后用 bgi_status 核实");
    if (wasRunning) await scripts.status({ waitSeconds: 3 }); // 等进度记录收尾，免得紧接着查还显示在运行
    return { cancelled: r.wasRunning || wasRunning, message: r.wasRunning || wasRunning ? "任务已停止，BetterGI 仍在运行" : "当时没有正在运行的任务" };
  }

  const stop = () => inTurn(async () => {
    scripts.cancel();
    const { p: { bgi }, c } = await inspect();
    if (!bgi.length) return { stopped: true, message: "BetterGI 本来就没有运行" };
    const pids = bgi.map((p) => p.pid);
    const remaining = async () => { const alive = new Set((await processes()).bgi.map((p) => p.pid)); return pids.filter((x) => alive.has(x)); };

    if (c.request) {
      await c.request("shutdown", undefined, 20000).catch((e) => {
        throw e.code === "recording_active" ? new ControlError(e.code, `BetterGI 没有关闭：${e.message} 正在录就先用 record_script 的 stop。已经停了还这样，是磁盘满了没写完：告诉用户腾出空间，过几秒再试，不要重复 stop，也不要让用户强行结束 BetterGI。后台整理没做完不影响关闭，重开后可以 rebuild`) : e;
      });
      const deadline = Date.now() + 20000;
      let left;
      do { await sleep(300); left = await remaining(); } while (left.length && Date.now() < deadline);
      if (left.length) throw new Error(`BetterGI 已答应退出，但 20 秒后仍在运行（PID ${left.join(", ")}）。请让用户查看 BetterGI 是否有弹窗`);
      return { stopped: true, pids, method: "控制口" };
    }

    // 官方版没有控制口，只能提权关闭
    const r = await winHelper(["-Action", "stop", "-Exe", exe, "-Targets", bgi.map((p) => `${p.pid}:${p.startTicks}`).join(",")], 55000)
      .catch((e) => ({ outcome: "error", detail: e.message }));
    const left = await remaining();
    if (!left.length) return { stopped: true, pids, method: "提权关闭" };
    const why = r.outcome === "declined" ? "UAC 授权被拒绝" : r.outcome === "error" ? `没有等到提权结果（UAC 可能还在等待确认）：${r.detail}` : `提权进程退出码 ${r.exitCode}`;
    throw new Error(`BetterGI 仍在运行（PID ${left.join(", ")}）：${why}`);
  });

  const screenshot = ({ target = "game", maxWidth = 1280 } = {}) =>
    winHelper(["-Action", "shot", "-Target", target, "-MaxWidth", String(maxWidth), "-Exe", exe]);

  /** 向本目录这份 BetterGI 发请求，用于截图和动作。 */
  async function ask(operation, data, timeout, signal) {
    const pipe = controlPipe(await userSid(), lab);
    try {
      // 先核对是不是本目录这份 BetterGI；核对结果按进程号缓存，避免每次截图都去枚举进程
      const { processId } = await controlRequest(pipe, "status");
      if (processId !== verifiedPid) {
        if (!(await processes()).bgi.some((x) => x.pid === processId)) throw new ControlError("other_instance", "正在运行的是另一份 BetterGI，不是本服务对应的这一份");
        // BetterGI 重启后帧号重新计数，旧帧号没有意义
        if (verifiedPid !== null) { lastFrameId = undefined; delete data?.frameId; }
        verifiedPid = processId;
      }
      return await controlRequest(pipe, operation, data, timeout, signal);
    } catch (e) {
      if (e.code === "unavailable") throw new ControlError(e.code, "连不上 BetterGI：它没有运行，或者是不带 MCP 控制口的官方版");
      if (e.code === "unknown_operation") throw new ControlError(e.code, "这份 BetterGI 版本太旧，不支持这个操作");
      throw e;
    }
  }

  /** 切号后游戏是新开的，让 BetterGI 重新连上。结果见 attach.mjs。 */
  const attach = () => attachGame(ask);

  /** 游戏现在是否在最前面。不算模型看过画面，所以不动 lastFrameId。 */
  const inFront = async () => (await ask("frame", { grid: false, maxWidth: 320 }, 10000)).foreground;

  /** 整理一帧画面，读不出的状态保持 null。past 为 true 表示是以前拍的，不算模型看过的最新一帧。 */
  function describe(r, { region, frames = 1, past = false } = {}) {
    if (!past) lastFrameId = r.frameId;
    const { image, mimeType, state, ageMs, frameId, foreground, taskRunning, gameWidth, gameHeight, frameSeconds } = r;
    const warnings = [...(r.warnings ?? [])];
    if (state.blank) warnings.push("画面几乎是纯色，可能在加载或转场，也可能没有截到内容，不要据此判断");
    if (!foreground) warnings.push(`游戏窗口不在前台${tag("E07")}`);
    if (gameWidth !== 1920 || gameHeight !== 1080) warnings.push(`游戏画面是 ${gameWidth}x${gameHeight}，不是 1920x1080，状态识别可能不准${tag("E01")}`);
    return {
      image, mimeType,
      info: {
        frameId, ageMs, foreground, taskRunning,
        scene: state.scene, yawDeg: state.yawDeg ?? null, interactPrompt: state.interactPrompt ?? null, activeCharacter: state.activeCharacter ?? null,
        ...(state.motion && { motion: state.motion }),
        ...(region && { region }), ...(frames > 1 && { frameSeconds }), ...(warnings.length && { warnings }),
      },
    };
  }

  /** 让 BetterGI 用自己的截图器取画面，附带从画面读出的状态。 */
  async function observe({ grid = true, region, maxWidth = 1536, frames = 1, seconds = 0 } = {}, signal) {
    const r = await ask("frame", { grid, maxWidth, frames, seconds, ...(region && { region }) }, 15000 + seconds * 1000, signal);
    return describe(r, { region, frames });
  }

  /** 做一个动作。附上模型最后看到的帧号，界面已经变了时 BetterGI 会提醒。 */
  async function act(action, signal) {
    const r = await ask("act", { ...action, ...(lastFrameId !== undefined && { frameId: lastFrameId }) }, 55000, signal); // 要长于 BetterGI 里最长的动作（40 秒加截图）
    const result = { completed: r.completed, ...(r.stopReason && { stopReason: r.stopReason, note: STOP_NOTES[r.stopReason] }), ...r.details };
    return { result, frames: r.frames.map(({ label, frame }) => ({ label, ...describe(frame) })) };
  }

  const release = () => ask("release", undefined, 5000);

  /** 最近一次 AI 脚本运行时拍的第 index 张截图：{ shot } 或 { problem }。 */
  async function snap(index) {
    const { frame, problem } = await scripts.snap(index);
    if (!frame) return { problem };
    const r = describe(frame, { past: true });
    return { shot: { ...r, info: { when: `AI 脚本运行时拍的第 ${index} 张截图，不是现在的画面`, snap: index, ...r.info } } };
  }

  const starter = createGroupStarter({ ask, launch, hasControlPort, inTurn });
  const scripts = createScripts(root, { ask, gameProcess: async () => (await processes()).game[0]?.name });

  return { scripts, status: () => status(), attach, inFront, observe, act, release, listGroups, getGroup, log, startGroup, pauseScript, resumeScript, scriptStatus, snap, cancelTask, stop, screenshot };
}
