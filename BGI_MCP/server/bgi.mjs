// BetterGI 控制层：进程、日志、调度组、启动、取消、停止、截图。
// 本版 BetterGI 带控制口，取消、停止、启动配置组都走管道，不弹 UAC；官方版没有控制口，只能做有限操作。
// 原则：任何动作都以事后观察到的结果为准，不因为“命令发出去了”就报成功。
import { spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createGroupStarter } from "./group-start.mjs";
import { createHealthWatch } from "./health.mjs";
import { createImages } from "./images.mjs";
import { createLogs, fitEntries } from "./logs.mjs";
import { howToFix, tag } from "./problems.mjs";
import { ControlError, controlPipe, controlRequest } from "./control.mjs";
import { createPsWorker, runPs } from "./ps.mjs";
import { createScripts } from "./scripts.mjs";

const WIN_PS1 = join(dirname(fileURLToPath(import.meta.url)), "win.ps1");
/** 核对过连着的是哪一份以后，这么久之内不再问。换一份 BetterGI 光启动就要好几秒 */
const VERIFIED_MS = 2000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (p) => JSON.parse(readFileSync(p, "utf8").replace(/^\uFEFF/, ""));

/** 调度组、组里的任务一次最多列多少个 */
const MAX_LISTED = 100;
const listed = (all) => (all.length > MAX_LISTED ? { shown: all.slice(0, MAX_LISTED), note: `一共 ${all.length} 个，只列了前 ${MAX_LISTED} 个` } : { shown: all });

/** 查进程、截图 */
const winHelper = createPsWorker(WIN_PS1);

/** 提权关闭 BetterGI。要等用户点权限框，所以单独开一个，不占着上面那个 */
async function stopElevated(exe, targets) {
  const r = await runPs(["-File", WIN_PS1, "-Action", "stop", "-Exe", exe, "-Targets", targets], { timeoutMs: 55000 });
  let out;
  try { out = JSON.parse(r.stdout.trim()); }
  catch { return { outcome: "error", detail: r.timedOut ? "等了 55 秒" : `Windows 助手脚本失败（退出码 ${r.code}）：${(r.stderr || r.stdout).trim().slice(0, 500)}` }; }
  return out.error ? { outcome: "error", detail: out.error } : out;
}

/** 安装目录必须显式指定。不自动发现，以免误操作用户现役的那一份。 */
export function findRoot(explicit) {
  if (!explicit) throw new Error("必须用 --bgi-root 指定 BetterGI 目录");
  const root = resolve(explicit);
  if (!existsSync(join(root, "BetterGI.exe"))) throw new Error(`目录里没有 BetterGI.exe：${root}`);
  return root;
}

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
  guide_lost: "没能跟着导航走到，result 说明是哪种，先看附的图。有 guideYawDeg 就用 look 转到那个方位，看清不是悬崖再短步 move；没有就用 look_at 对准任务图标，白天看不清星光可以 set_time 到 20 点再试。stuck 换方向绕开；left_route 是攀上了墙、在滑翔或掉下去了；low_health 先 teleport 到 statue；离得太远先 teleport 到附近",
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

/** 只给自动测试用：设了 BGI_MCP_TEST_SCOPE（一个文件夹），就当只有它里面的程序在运行，看不到电脑上真的 BetterGI 和游戏。没设时原样返回 */
export function inTestScope(processes, scope = process.env.BGI_MCP_TEST_SCOPE) {
  if (!scope) return processes;
  const prefix = (resolve(scope) + sep).toLowerCase();
  return processes.filter((p) => p.path && resolve(p.path).toLowerCase().startsWith(prefix));
}

/** @param {{lab?: boolean, compact?: boolean, images?: object}} options compact：精简档，没有 record_script 这几个工具，见 profile.mjs，提示里不能叫 AI 去用。images 见 images.mjs */
export function createBgi(root, { lab = false, compact = false, images = createImages("inline") } = {}) {
  const exe = join(root, "BetterGI.exe");
  const logDir = join(root, "log");
  const groupDir = join(root, "User", "ScriptGroup");
  const logs = createLogs(logDir);
  const groupNames = () => (existsSync(groupDir) ? readdirSync(groupDir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : []);

  let sidCache = null;
  let verifiedPid = null, verifiedAt = 0;
  let lastFrameId; // 模型最后看到的帧
  const health = createHealthWatch();
  let queue = Promise.resolve(); // 启动和停止不能同时做
  const inTurn = (work) => { const mine = queue.then(work); queue = mine.catch(() => {}); return mine; };
  const userSid = async () => (sidCache ??= (await winHelper("procs")).sid);

  async function processes() {
    const { processes, sid } = await winHelper("procs"), all = inTestScope(processes);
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
    return { p, c, main };
  }

  /** 正在做什么。有控制口时以 BetterGI 自己报告的为准，日志只看末尾，补上最近一次为什么停下；官方版只能从日志里找。 */
  function currentTask({ c: { state }, main }) {
    if (!main) return null;
    if (!state) return lastTaskState(logs.back(), main.pid);
    const recent = logs.tail();
    return { running: state.taskRunning, group: state.group ?? null, project: state.project ?? null, lastEvent: taskState(recent, main.pid).lastEvent, ...(state.taskRunning && handoffInfo(state, recent)) };
  }

  /** 只要知道开着没有、开着的是哪一份、用户给了哪一档。接入工具用，不读日志。 */
  async function brief() {
    const { p, c, main } = await inspect();
    return { betterGI: { running: !!main }, ...userChoices(c.state), ...otherInstances(p) };
  }
  /** 不在本目录、或无法核实路径的 BetterGI 进程；本服务不会操作它们 */
  const otherInstances = (p) => (p.otherBgi.length ? { otherInstances: p.otherBgi.map((x) => x.pid) } : {});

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
  function handoffInfo(state, recent = logs.tail()) {
    const waiting = waitingForUser(recent, state.processId);
    return { ...(state.taskPaused && { paused: true }), ...(waiting && { waitingForUser: waiting }) };
  }

  async function status() {
    const seen = await inspect(), { p, c, main } = seen, task = currentTask(seen);
    const lastSession = c.state && !scripts.isRunning() ? await scripts.recall() : null;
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
      ...(lastSession && { lastSession }),
      ...otherInstances(p),
      ...(problem && { problem: howToFix(problem) }),
    };
  }

  function getGroup(name) {
    if (!groupNames().includes(name)) throw new Error(`调度组不存在：${name}。现有：${groupNames().slice(0, MAX_LISTED).join("、") || "（无）"}`);
    const g = readJson(join(groupDir, `${name}.json`));
    return {
      name: g.name ?? name,
      projects: (g.projects || []).map((x) => ({ index: x.index, name: x.name, folder: x.folderName, type: x.type, status: x.status, schedule: x.schedule, runNum: x.runNum })),
    };
  }

  function listGroups() {
    const { shown, note } = listed(groupNames());
    return [...shown.map((name) => {
      try {
        const { projects } = getGroup(name);
        return { name, projects: projects.length, enabled: projects.filter((x) => x.status === "Enabled").length };
      } catch (e) { return { name, error: e.message }; }
    }), ...(note ? [{ note }] : [])];
  }

  /** 给模型看的任务清单 */
  function showGroup(name) {
    const group = getGroup(name), { shown, note } = listed(group.projects);
    return { ...group, projects: shown, ...(note && { note }) };
  }

  function log({ lines = 40, date, contains, level } = {}) {
    const files = logs.files();
    const f = date ? `better-genshin-impact${date}.log` : files[files.length - 1];
    if (!f || !files.includes(f)) throw new Error(date ? `没有 ${date} 的日志` : "还没有任何日志");
    const hit = [];
    for (const e of logs.back([f])) {
      if ((level && e.level !== level) || (contains && !e.message.includes(contains) && !e.source.includes(contains))) continue;
      hit.push(e);
      if (hit.length === lines) break;
    }
    const kept = fitEntries(hit), note = kept.length < hit.length ? `太长，只给最后 ${kept.length} 条，要找具体的请用 contains 或 level` : hit.length === lines && `只找了最后 ${lines} 条，更早的没有看`;
    return { file: f, ...(note && { note }), entries: kept.reverse() };
  }

  /** 启动配置组，流程见 group-start.mjs；这里检查能不能启动。 */
  const startGroup = ({ name, waitSeconds = 30 }, signal) => starter.start(name, waitSeconds, async () => {
    if (scripts.isRunning()) throw new Error("路线、采集或 AI 脚本还没结束，没有启动。用 script_status 查看，或先用 bgi_cancel_task 取消");
    const group = getGroup(name);
    if (!group.projects.some((x) => x.status === "Enabled")) throw new Error(`调度组“${name}”里没有启用的任务`);
    const { p, c, main } = await inspect();
    // 同一用户下 BetterGI 只有一个根实例：这里若不拦，请求会被转发给另一份 BetterGI。
    if (p.otherBgi.length) throw new ControlError("other_instance", `另一份 BetterGI 正在运行（PID ${p.otherBgi.map((x) => x.pid).join(", ")}），两份不能同时操作游戏，已拒绝。请先由用户手动退出那一份`);
    if (main && !c.request) throw new Error(`BetterGI 已在运行，但无法让它启动配置组：${c.reason}。刚打开的话等几秒再试；一直这样，请先退出 BetterGI 再启动`);

    const newEntries = logs.fromNow();
    return { connected: !!c.request, evidence: (state) => startEvidence(name, newEntries(), state) };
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

  /** 让正在运行的脚本停在原地，之后可以用动作工具操控。中途取消时 BetterGI 会恢复原样，不会停在那里没人管。 */
  async function pauseScript(signal) {
    await ask("task.pause", undefined, 25000, signal);
    const { waitingForUser: waiting } = handoffInfo(await ask("status"));
    if (waiting) scripts.waiting(waiting);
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
  async function scriptStatus({ waitSeconds = 0 } = {}, signal) {
    const deadline = Date.now() + waitSeconds * 1000;
    for (;;) {
      const s = await scripts.status({ waitSeconds: Math.min(3, Math.max(0, (deadline - Date.now()) / 1000)) });
      // 停下来要 AI 自己定的，带上能不能问用户
      if (s.state !== "running") return ["handoff", "failed"].includes(s.state) ? { ...s, ...attendance(await ask("status").catch(() => null)) } : s;
      const now = await ask("status").catch(() => null), info = now?.taskRunning ? handoffInfo(now) : {};
      if (info.waitingForUser) scripts.waiting(info.waitingForUser);
      if (info.paused || info.waitingForUser) return { ...s, ...info, ...attendance(now) };
      if (Date.now() >= deadline || signal?.aborted) return s;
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
        throw e.code === "recording_active" ? new ControlError(e.code, `BetterGI 没有关闭：${e.message} 正在录就${compact ? "请用户先在 BetterGI 的“MCP”页点“结束并保存”" : "先用 record_script 的 stop"}。已经停了还这样，是磁盘满了没写完：告诉用户腾出空间，过几秒再试，${compact ? "" : "不要重复 stop，也"}不要让用户强行结束 BetterGI。后台整理没做完不影响关闭，重开后可以${compact ? "在那一页点“重新整理”" : " rebuild"}`) : e;
      });
      const deadline = Date.now() + 20000;
      let left;
      do { await sleep(300); left = await remaining(); } while (left.length && Date.now() < deadline);
      if (left.length) throw new Error(`BetterGI 已答应退出，但 20 秒后仍在运行（PID ${left.join(", ")}）。请让用户查看 BetterGI 是否有弹窗`);
      return { stopped: true, pids, method: "控制口" };
    }

    // 官方版没有控制口，只能提权关闭
    const r = await stopElevated(exe, bgi.map((p) => `${p.pid}:${p.startTicks}`).join(","));
    const left = await remaining();
    if (!left.length) return { stopped: true, pids, method: "提权关闭" };
    const why = r.outcome === "declined" ? "UAC 授权被拒绝" : r.outcome === "error" ? `没有等到提权结果（UAC 可能还在等待确认）：${r.detail}` : `提权进程退出码 ${r.exitCode}`;
    throw new Error(`BetterGI 仍在运行（PID ${left.join(", ")}）：${why}`);
  });

  /** 截窗口。游戏多半是管理员权限，Windows 不让普通权限的程序截它，这时改用 BetterGI 自己的截图器 */
  async function screenshot(args) {
    const { target = "game", maxWidth = 1280 } = images.screenshot(args ?? {});
    try { return await winHelper("shot", { target, maxWidth, exe }, 20000); }
    catch (e) {
      if (target !== "game") throw e;
      const seen = await observe({ grid: false, maxWidth }).catch(() => null);
      if (!seen) throw new Error(`截不到游戏窗口（${e.message}）。游戏是管理员权限时，要先打开 BetterGI 并连上游戏才能截`);
      return { data: seen.image, mimeType: seen.mimeType, blank: false, ...seen.info };
    }
  }

  /** 向本目录这份 BetterGI 发请求，用于截图和动作。先问 status，核对是不是本目录这一份；刚核对过的不再问。 */
  async function ask(operation, data, timeout, signal) {
    const pipe = controlPipe(await userSid(), lab), isStatus = operation === "status";
    if (!["status", "frame", "act"].includes(operation)) health.reset(); // 跑脚本时可能换过人
    try {
      if (isStatus || Date.now() - verifiedAt > VERIFIED_MS) {
        const state = await controlRequest(pipe, "status", undefined, isStatus ? timeout : undefined, signal);
        // 按进程号记着，免得每次都去枚举进程
        if (state.processId !== verifiedPid) {
          if (!(await processes()).bgi.some((x) => x.pid === state.processId)) throw new ControlError("other_instance", "正在运行的是另一份 BetterGI，不是本服务对应的这一份");
          // BetterGI 重启后帧号重新计数，旧帧号没有意义
          if (verifiedPid !== null) { lastFrameId = undefined; delete data?.frameId; }
          verifiedPid = state.processId;
        }
        verifiedAt = Date.now();
        if (isStatus) return state;
      }
      return await controlRequest(pipe, operation, data, timeout, signal);
    } catch (e) {
      if (e.code === "unavailable") throw new ControlError(e.code, "连不上 BetterGI：它没有运行，或者是不带 MCP 控制口的官方版");
      if (e.code === "unknown_operation") throw new ControlError(e.code, "这份 BetterGI 版本太旧，不支持这个操作");
      throw e;
    }
  }

  /** 整理一帧画面，读不出的状态保持 null。past 为 true 表示是以前拍的，不算模型看过的最新一帧。 */
  function describe(r, { region, frames = 1, past = false, swaps = false } = {}) {
    if (!past) lastFrameId = r.frameId;
    const { image, mimeType, state, ageMs, frameId, foreground, taskRunning, gameWidth, gameHeight, frameSeconds } = r;
    const warnings = [...(r.warnings ?? [])];
    if (state.blank) warnings.push("画面几乎是纯色，可能在加载或转场，也可能没有截到内容，不要据此判断");
    if (!past) warnings.push(...health.check(state, swaps));
    if (!foreground) warnings.push(`游戏窗口不在前台${tag("E07")}`);
    if (gameWidth !== 1920 || gameHeight !== 1080) warnings.push(`游戏画面是 ${gameWidth}x${gameHeight}，不是 1920x1080，状态识别可能不准${tag("E01")}`);
    return {
      image, mimeType,
      info: {
        frameId, ageMs, foreground, taskRunning,
        scene: state.scene, yawDeg: state.yawDeg ?? null, interactPrompt: state.interactPrompt ?? null, activeCharacter: state.activeCharacter ?? null,
        ...(state.motion && { motion: state.motion }), ...(state.lowHealth && { lowHealth: true }),
        ...(region && { region }), ...(frames > 1 && { frameSeconds }), ...(warnings.length && { warnings }),
      },
    };
  }

  /** 让 BetterGI 用自己的截图器取画面，附带从画面读出的状态。 */
  async function observe({ grid = true, region, maxWidth = 1536, frames = 1, seconds = 0 } = {}, signal) {
    const r = await ask("frame", images.frame({ grid, maxWidth, frames, seconds, ...(region && { region }) }), 15000 + seconds * 1000, signal);
    return describe(r, { region, frames });
  }

  /** 做一个动作。附上模型最后看到的帧号，界面已经变了时 BetterGI 会提醒。 */
  async function act(action, signal) {
    const r = await ask("act", { ...action, ...images.action, ...(lastFrameId !== undefined && { frameId: lastFrameId }) }, 55000, signal); // 要长于 BetterGI 里最长的动作（40 秒加截图）
    const result = { completed: r.completed, ...(r.stopReason && { stopReason: r.stopReason, note: STOP_NOTES[r.stopReason] }), ...r.details };
    const swaps = [action, ...(action.steps ?? [])].some((x) => ["switch_character", "fight"].includes(x?.kind));
    return { result, frames: r.frames.map(({ label, frame }) => ({ label, ...describe(frame, { swaps }) })) };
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
  const scripts = createScripts(root, { ask, gameProcess: async () => (await processes()).game[0]?.name, groupStarting: starter.isStarting, recentLog: () => logs.tail() });

  return { scripts, status, brief, observe, act, release, listGroups, showGroup, log, startGroup, pauseScript, resumeScript, scriptStatus, snap, cancelTask, stop, screenshot };
}
