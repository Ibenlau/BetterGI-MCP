// AI 脚本：模型写的一串动作（JSON，不是代码），存在 BetterGI 的 User/McpScripts/名称.json，由 BetterGI 按时刻执行。
// 带自定义指令、路线或识别图的是脚本包，是同一处的文件夹：process.json 加 commands、paths、templates。
// 这里只读目录、把保存交给控制口、把运行结果整理成模型看得懂的样子。步骤由 BetterGI 的 aiscript.save 检查，这里不重复检查。
// 步骤格式见 manuals.mjs 的 ai_script。
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** run_script 用它指明要跑 AI 脚本；路线、JS 脚本用 BGI_PREFIX。与已安装的重名时不猜。 */
export const AI_PREFIX = "ai:";
export const BGI_PREFIX = "bgi:";

/** 整个脚本停下的原因。所有按键此时都已抬起。 */
const STOPS = {
  user_stop: "用户按了急停，不要再操控，只有用户能在 BetterGI 首页重新打开",
  focus_lost: "游戏窗口失去焦点。先重跑一次，开了自动切回游戏的会自己切回去；还不行再请用户点一下游戏窗口",
  released: "被 release_all 或取消任务停下",
  timeout: "跑满了时间上限（10 分钟，带路线的 60 分钟）",
  step_rejected: "这一步碰到安全规则或做不到，原因在这一步的 problem",
  handoff: "脚本写好在这里停下交接",
  wait_timeout: "等画面超时，条件一直没出现",
  scene_changed: "界面变了",
  guide_lost: "跟着任务导航没走到（没看到星光、卡住或到时间），看画面走到后从下一步接着跑",
  game_unavailable: "与游戏的连接断开，或游戏窗口大小变了",
  failed: "没有做成",
};
/** steps 超过这么多就只留关键的几段 */
const MAX_STEPS = 30;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (path) => JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));

/** 去掉空值和图像，步骤的结果只留文字。 */
function compact(value) {
  if (Array.isArray(value)) return value.map(compact);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([k, v]) => v !== null && v !== undefined && !(Array.isArray(v) && !v.length) && !["image", "frames"].includes(k))
    .map(([k, v]) => [k, compact(v)]));
}

/** 太长时只留开头一步、出问题那一步前后、最后几步，中间用 {omitted: 省掉几步} 隔开。 */
function trimSteps(steps, focus) {
  if (steps.length <= MAX_STEPS) return steps;
  const keep = new Set([0]);
  const range = (from, to) => { for (let i = Math.max(0, from); i <= Math.min(steps.length - 1, to); i++) keep.add(i); };
  if (focus >= 0) range(focus - 4, focus + 2);
  range(steps.length - 8, steps.length - 1);
  const out = [];
  let skipped = 0;
  steps.forEach((step, i) => {
    if (!keep.has(i)) return void skipped++;
    if (skipped) out.push({ omitted: skipped });
    skipped = 0;
    out.push(step);
  });
  return out;
}

/**
 * 把控制口 status.run 里 AI 脚本的运行结果整理成 script_status 的字段。
 * state：running、done、handoff（停下来等交接）、cancelled、failed；reason 说清停在哪一步、为什么。
 */
export function describeRun(run) {
  const steps = (run.steps ?? []).map(compact);
  const status = run.results?.[0]?.status;
  const stopped = !run.running && !!(run.stopReason || run.problem || run.cancelled || (status && status !== "succeeded"));
  // 停下的那一步：stopReason 和整个脚本相同的，其次是 currentStep，再次是最后一个没做完的。
  // move 停在交互提示处时那一步也有 stopReason，但脚本会接着做，所以不能只看有没有 stopReason
  const current = run.currentStep ?? null;
  let at = -1;
  if (stopped) {
    if (run.stopReason) at = steps.findLastIndex((s) => s.stopReason === run.stopReason);
    if (at < 0 && current !== null) at = steps.findLastIndex((s) => String(s.step) === String(current));
    if (at < 0) at = steps.findLastIndex((s) => s.completed === false);
  }
  const where = at >= 0 ? `第 ${steps[at].step} 步（${steps[at].kind}）` : current !== null ? `第 ${current} 步` : "";
  const stop = run.stopReason ?? steps[at]?.stopReason;
  const why = [...new Set([stop && (STOPS[stop] ?? stop), steps[at]?.problem, run.problem].filter(Boolean).map((x) => String(x).replace(/。+$/, "")))].join("；");
  // 要用户自己做的、失焦、断开，都不是脚本写错了，不能让模型去改脚本绕过
  const forUser = steps[at]?.code === "needs_user";
  // 停在对话选项上时，接着怎么做由 BetterGI 按“有人值守”的开关给出，照原话转告，不再另说一套
  const advice = steps[at]?.advice;
  const code = steps[at]?.code;
  const next = advice ?? (forUser ? "这一步要用户自己做，不要改脚本绕过，告诉用户。用户做完后，要接着跑就用 fromStep 写这一步后面的步骤"
    : code === "unreadable" ? "不是脚本写错了：先看画面，等它稳定、文字看得清，再接着跑"
    : code === "covered" || stop === "focus_lost" || stop === "game_unavailable" ? "不是脚本的问题，处理好再用 run_script 重跑"
      : "看这一步和前后几步的结果、截图，改好用 save_script 同名再存");
  // 交接和失败都可以从某一步接着跑，不用从头来
  const again = run.resumeFrom > 1 && !forUser && !advice ? `。${stop === "handoff" ? "做完以后" : "前面的步骤不用重做时，"}用 run_script 加 fromStep: ${run.resumeFrom} 接着跑` : "";
  const state = run.running ? "running"
    : stop === "handoff" ? "handoff"
    : run.cancelled || stop === "released" || stop === "user_stop" ? "cancelled"
      : stopped ? "failed" : "done";
  const seconds = run.seconds !== undefined ? `，用时 ${run.seconds} 秒` : "";
  const reason = {
    running: where ? `正在做${where}` : "正在运行",
    done: `跑完了${seconds}。达没达到目的要看 snaps 截图或 observe 画面，不要只凭跑完了就说成功`,
    cancelled: `${where ? `停在${where}` : "已停下"}：${why || "已取消"}`,
    handoff: `脚本走到${where || "一步"}停下来交给你：${String(steps[at]?.message ?? "").replace(/。+$/, "")}。先看画面再做，你做不了的，按 attended 决定找不找用户${again || "。这是最后一步，做完就结束了"}`,
    failed: `${where ? `停在${where}` : "没跑完"}：${why || "原因用 bgi_log 查看"}。${String(next).replace(/。+$/, "")}${again}`,
  }[state];
  return {
    state, reason,
    ...(current !== null && { currentStep: current }),
    ...(stopped && run.resumeFrom && !forUser && { resumeFrom: run.resumeFrom }),
    ...(run.seconds !== undefined && { seconds: run.seconds }),
    ...(steps.length && { steps: trimSteps(steps, at), ...(steps.length > MAX_STEPS && { stepsTotal: steps.length }) }),
    ...(run.unrecordedSteps && { unrecordedSteps: run.unrecordedSteps }),
    ...(run.snaps?.length && { snaps: run.snaps.map((label, snap) => ({ snap, label })), snapHint: "要看某一张，用 script_status 的 snap 参数给它的编号，一次一张" }),
    ...(run.notes?.length && { notes: run.notes }),
  };
}

/** 录制信息里和“换号后能不能照跑”有关的几项 */
const recorded = ({ recordedAt, gameVersion, mainCharacter, needs, stages }) => compact({ recordedAt, gameVersion, mainCharacter, needs, stages });

/**
 * @param {string} root BetterGI 目录
 * @param {{ask: Function, findRoute: Function}} bgi 向 BetterGI 发请求；按名称找一条已安装的路线，返回相对路径
 */
export function createAiScripts(root, { ask, findRoute }) {
  const dir = join(root, "User", "McpScripts");

  /** 脚本包里有哪些指令、路线、识别图。能不能用由 BetterGI 运行前检查，这里只列名称。 */
  function parts(name) {
    const names = (folder) => { try { return readdirSync(join(dir, name, folder)).filter((f) => /\.(json|png)$/i.test(f)).map((f) => f.replace(/\.\w+$/, "")); } catch { return []; } };
    return Object.fromEntries([["commands", names("commands")], ["paths", names("paths")], ["images", names("templates")]].filter(([, v]) => v.length));
  }

  /** 目录里的 AI 脚本。坏文件也列出来，免得模型以为没有、又用同名存不上。名称不能以点开头，那些是别的程序放的临时文件 */
  const list = () => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []).filter((e) => !e.name.startsWith(".") && (e.isDirectory() || e.name.toLowerCase().endsWith(".json"))).map((e) => {
    const isPackage = e.isDirectory(), name = isPackage ? e.name : e.name.slice(0, -5);
    try {
      const { description = "", savedAt, steps, generatedBy, recording } = readJson(isPackage ? join(dir, name, "process.json") : join(dir, e.name));
      return { name, description: String(description), steps: Array.isArray(steps) ? steps.length : null, savedAt, ...(isPackage && { package: parts(name), byOthers: generatedBy !== "ai" }), ...(recording && { recording: recorded(recording) }) };
    } catch { return { name, problem: isPackage ? "脚本包里的 process.json 没有或读不出来" : "文件读不出来，要重新用 save_script 保存" }; }
  }).sort((a, b) => a.name.localeCompare(b.name, "zh", { numeric: true }));

  /** 按词查，与路线、JS 脚本的查法相同。 */
  const find = (hit) => list().filter((s) => hit(`${s.name} ${s.description ?? ""}`)).map(({ name, description, steps, savedAt, problem, package: pack, byOthers, recording }) => ({
    name, run: AI_PREFIX + name, generatedBy: byOthers ? "别人做的脚本包" : recording ? "自动录制整理的" : "由 AI 生成",
    ...(description && { description: description.slice(0, 200) }), ...(steps !== undefined && { steps }), ...(savedAt && { savedAt }), ...(pack && { package: pack }), ...(recording && { recording }), ...(problem && { problem }),
  }));

  /** 步骤原样交给 BetterGI 检查，检查过才存。notes 是它调整过的地方，原样带回。 */
  async function save({ name, description, steps, commands, paths, images }) {
    let r;
    const routes = paths && Object.fromEntries(Object.entries(paths).map(([k, v]) => [k, findRoute(String(v))]));
    try { r = await ask("aiscript.save", { name, description, steps, ...(commands && { commands }), ...(routes && { paths: routes }), ...(images && { images }) }, 15000); }
    catch (e) { throw e.code === "invalid_request" ? new Error(`BetterGI 检查没通过，没有保存：${e.message}（步骤格式用 get_manual 查 ai_script）`) : e; }
    return {
      saved: true, name: r.name ?? name, replaced: !!r.replaced, steps: r.steps,
      ...(r.notes?.length && { notes: r.notes }),
      ...(r.commands && { package: { commands: r.commands, paths: r.paths, images: r.images } }),
      ...(r.backup && { backup: r.backup }),
      ...(r.preview && { preview: r.preview }),
      next: `用 run_script 运行，name 写 ${AI_PREFIX}${r.name ?? name}；跑完用 script_status 看每步结果`,
    };
  }

  /** 最近一次运行拍的第 index 张截图，结构与 frame 操作相同。取不到时返回 problem，不抛错，进度结果照常给。 */
  async function snap(index) {
    try { return { frame: await ask("aiscript.snap", { index }, 15000) }; }
    catch (e) { return { problem: `没取到第 ${index} 张截图：${e.message}${e.code === "snap_not_found" ? "。编号见最近一次 AI 脚本运行结果的 snaps" : ""}` }; }
  }

  /** 自动录制。停止和重新整理都马上返回，结果用 status 看。 */
  async function record({ action, name, message, session, waitSeconds }, signal) {
    if (action === "status") return recordings(session, waitSeconds, signal);
    // 发过去的话，控制口只会说不认识这个操作，被当成 BetterGI 版本太旧
    if (!["start", "mark", "stop", "rebuild"].includes(action)) throw new Error("参数 action 只能是 start / mark / stop / status / rebuild");
    const r = compact(await ask(`record.${action}`, { start: { name }, mark: { message }, rebuild: { session } }[action], 60000));
    if (r.scripts) return withNext(r); // 0.6 之前的版本整理完才答复
    if (action === "start") return { ...r, next: "已经在录。请用户切回游戏正常玩，玩完说一声，再用 stop 停止" };
    if (action === "mark") return r;
    return { ...r, next: `${action === "stop" ? "录制已停下，" : ""}正在后台整理成脚本。用 action 为 status、session 为 ${r.session}、waitSeconds 为 50 等结果，还没好就再等一次` };
  }

  /** 正在录的、停下后在整理的、还没存成脚本的。指定的那一次（不指定时是全部）整理完就提前返回。 */
  async function recordings(session, waitSeconds, signal) {
    const deadline = Date.now() + Math.min(50, Math.max(0, Number(waitSeconds) || 0)) * 1000;
    for (;;) {
      const { recording } = await ask("status");
      if (!recording) return { enabled: false, problem: "这一版 BetterGI 没有自动录制，请更新" };
      const { jobs: all = [], unfinished = [], ...now } = compact(recording);
      const jobs = all.filter((x) => !session || x.session === session);
      if (jobs.some((x) => x.running) && Date.now() < deadline && !signal?.aborted) { await sleep(500); continue; }
      return {
        ...now, ...(jobs.length && { jobs: jobs.map(withNext) }),
        ...(unfinished.length && { unfinished, unfinishedHint: "这几次录了但还没有存成脚本，原始记录都在。告诉用户，要的话用 rebuild 逐个整理" }),
        ...(session && !jobs.length && !unfinished.includes(session) && { problem: `没有查到 ${session} 的整理情况，可能 BetterGI 重新打开过。用 find_scripts 看有没有存成脚本，没有就用 rebuild` }),
      };
    }
  }

  /** 这次录制接下来该怎么做。problem 可以和脚本一起出现：录到一半出了问题，前面的照样存成脚本 */
  function withNext(r) {
    if (r.running) return r.problem ? { ...r, next: "先把 problem 告诉用户。说磁盘空间不够的，用户腾出空间才会接着整理，光等没用" } : r;
    if (!r.scripts?.length) return { ...r, next: "没有存成脚本，原因见 problem。原始记录没有删" };
    const runs = r.scripts.map((s) => AI_PREFIX + s.name).join("、");
    return { ...r, next: `${r.problem ? "录的时候出过问题，可能没录全，先把 problem 告诉用户。" : ""}已存成脚本包，按顺序用 run_script 跑：${runs}。handoffs 是回放时会停下来要处理的地方。没有回放过，不要说已经能用` };
  }

  return { list, find, save, snap, record };
}
