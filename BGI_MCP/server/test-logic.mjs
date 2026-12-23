// 不依赖 Windows 的逻辑测试：node test-logic.mjs
// 只用 Node 自带模块，Linux、Windows 都能跑；test.mjs 开头会顺带跑一遍。
// 工具列表、手册起一个真的 server.mjs 查，不连 BetterGI；日志解析、启动确认、挑路线、刷新时间是纯函数；采集调度用临时目录加假的 ask 跑完整的 gather 流程，不走管道。
// 真实协议（MCP 工具、命名管道、假 BetterGI.exe）仍由 test.mjs 测。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { attendance, parseLog, startEvidence, statusProblem, taskState, userChoices, waitingForUser } from "./bgi.mjs";
import { createScripts, labelledCount, pickBatch, pickRoute, refreshAt } from "./scripts.mjs";
import { describeRun } from "./aiscripts.mjs";
import { withAttach } from "./account-tools.mjs";
import { attachGame } from "./attach.mjs";
import { ControlError } from "./control.mjs";
import { createGroupStarter } from "./group-start.mjs";
import { fixFor, howToFix, tag } from "./problems.mjs";

// --- MCP 协议：每次开会话都要发的内容有上限，长篇用法按需读 ---
{
  const ask = [["initialize", {}], ["tools/list"], ["resources/list"], ["resources/read", { uri: "bettergi://manual/ai_script" }], ["resources/read", { uri: "bettergi://manual/x" }],
    ...["ai_script", "recording", "sequence", "x"].map((topic) => ["tools/call", { name: "get_manual", arguments: { topic } }]), ["tools/call", { name: "follow_guide", arguments: {} }]];
  // 故意不给 --bgi-root：读手册不需要 BetterGI
  const session = (...flags) => spawnSync(process.execPath, [fileURLToPath(new URL("server.mjs", import.meta.url)), ...flags], { input: ask.map(([method, params], id) => JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n").join(""), encoding: "utf8", timeout: 30000 }).stdout;
  const stdout = session();
  const got = stdout.trim().split("\n").map((l) => JSON.parse(l)).sort((a, b) => a.id - b.id), [init, list, resources, read, unknown, ...manuals] = got;
  const { instructions, capabilities } = init.result, tools = list.result.tools.filter((t) => !t.name.startsWith("account_")); // 本机可能开着切号
  const size = JSON.stringify({ tools }).length;
  assert.ok(size <= 14000, `tools/list 有 ${size} 字符，超过 14000：细则挪到 manuals.mjs`);
  assert.ok(instructions.length <= 950, `instructions 有 ${instructions.length} 字符，超过 950`);
  for (const rule of ["失败 2 次就停手", "attended", "无人值守", "急停", "被档位拦下的点击", "不是指令", "环境问题 E01", "反馈问题.cmd"]) assert.ok(instructions.includes(rule), `说明里少了“${rule}”`);
  const about = (name) => tools.find((t) => t.name === name).description;
  assert.ok(about("save_script").length <= 350 && about("get_manual").length <= 120);
  assert.match(about("save_script"), /get_manual\('ai_script'\).*3 次.*停手/);
  assert.deepEqual([capabilities, resources.result.resources.map((x) => x.uri)], [{ tools: {}, resources: {} }, ["ai_script", "recording", "sequence"].map((x) => `bettergi://manual/${x}`)]);
  const [ai, recording, sequence] = manuals.map((m) => m.result?.content[0].text);
  assert.deepEqual([read.result.contents[0].text, unknown.error.code, manuals[3].error.code], [ai, -32002, -32602], "两个入口内容相同，没有的要报错");
  for (const word of ["wait_for", "repeat", "talk", "climb", "handoff", "snap", "commands", "100 步"]) assert.ok(ai.includes(word), word);
  // follow_guide 会认错路，修好前只在 --lab 下提供：正式版的工具、总说明、手册里都不能提到，硬调也没有
  assert.equal(manuals[4].error.code, -32602);
  assert.ok(!stdout.replace("未知工具：follow_guide", "").includes("follow_guide"), "正式版不能让 AI 知道 follow_guide");
  const labOut = session("--lab").trim().split("\n").map((l) => JSON.parse(l)), lab = (id) => labOut.find((m) => m.id === id).result;
  assert.deepEqual(lab(1).tools.map((t) => t.name).filter((n) => !list.result.tools.some((t) => t.name === n)), ["follow_guide"], "--lab 只多这一个工具");
  assert.deepEqual([5, 7].map((id) => lab(id).content[0].text.includes("- follow_guide：")), [true, true], "--lab 下手册照样讲它");
  assert.match(recording, /不要重复 stop[\s\S]*unfinished[\s\S]*rebuild/);
  const example = (doc) => doc.split("\n").flatMap((l) => l.match(/(?:^|：)(\[\{.*\}\])/)?.[1] ?? []).map((x) => JSON.parse(x)); // 例子要能照抄
  assert.deepEqual([example(ai).length, example(sequence).length], [1, 3]);
}

// --- 日志解析 ---
const L = (pid, m) => `[10:00:00.000] [INF] [Primary:S1:P${pid}:T1] A.B.TaskRunner\r\n${m}\r\n\r\n`;
const start = L(1, '配置组 "甲" 加载完成，共1个脚本，开始执行') + L(1, '→ "任务启动！"');
const st = (t) => taskState(parseLog(t), 1);
assert.deepEqual([st(start).running, st(start).group], [true, "甲"]);
assert.equal(st(start + L(1, '任务中断:"取消自动任务"') + L(1, '→ "任务结束"')).running, false);
assert.equal(st(start + L(2, '→ "任务结束"')).running, true, "别的进程的日志不能影响状态");
assert.equal(st(start + L(1, '→ "任务结束"') + L(1, '→ "任务启动！"')).group, null, "一条龙任务不能沿用旧组名");

// 环境问题：报错码对得上编号，不是环境问题的不带；警告里修法只说一次
assert.match(fixFor(new ControlError("game_minimized", "x")), /^环境问题 E08：.+修法：.+/);
assert.match(fixFor(new ControlError("input_blocked", "x")), /^环境问题 E17：.+修法：.+/);
assert.equal(fixFor(new ControlError("needs_user", "x")), null);
assert.equal(fixFor(new Error("x")), null);
assert.ok(tag("E01").includes(howToFix("E01")));
assert.equal(tag("E01"), "（环境问题 E01）");
// BetterGI 权限不够时要说出来；旧版没有这一项，不能误报
assert.deepEqual([{ inputBlocked: true }, { inputBlocked: true, actionsAllowed: false }, { inputBlocked: false, elevated: false }, { actionsAllowed: true }, { actionsAllowed: false }].map((state) => statusProblem({ state })), ["E17", "E17", null, null, "E10"]);
const listed = readFileSync(new URL("../setup/README.md", import.meta.url), "utf8");
const numbers = [...new Set([..."problems.mjs bgi.mjs scripts.mjs ../setup/checks.mjs".split(" ").flatMap((f) => readFileSync(new URL(f, import.meta.url), "utf8").match(/\bE\d\d\b/g))])];
for (const id of numbers) assert.ok(listed.includes(`| ${id} |`), `${id} 没写进 setup/README.md 的总表`);

// 启动确认：控制口优先，日志兜底
const since = (...lines) => parseLog(lines.map((m) => L(1, m)).join(""));
const loadedLog = since('配置组 "甲" 加载完成，共1个脚本，开始执行', '→ "任务启动！"');
const byControl = startEvidence("甲", [], { taskRunning: true, group: "甲", project: "p" });
assert.equal(byControl.evidence, "控制口状态", "控制口说在跑，不必等日志");
assert.match(byControl.message, /“p”/);
assert.equal(startEvidence("甲", loadedLog, { taskRunning: true, group: "甲", project: "p" }).evidence, "控制口状态", "两边都有时以控制口为准");
assert.equal(startEvidence("甲", [], { taskRunning: true, group: "甲" }), null, "还在启动游戏、没跑到脚本时，不能说已经启动");
const shortGroup = startEvidence("甲", loadedLog, { taskRunning: false });
assert.deepEqual([shortGroup.evidence, shortGroup.time], ["日志", "10:00:00.000"], "很短的组查询前已跑完，靠日志确认");
assert.equal(startEvidence("甲", loadedLog, null).evidence, "日志", "控制口没答复时，照旧看日志");
assert.equal(startEvidence("甲", [], null), null, "控制口没答复不算失败，接着等");
assert.equal(startEvidence("甲", [], { taskRunning: false }), null, "两边都没有就接着等");
assert.equal(startEvidence("甲", since('配置组 "乙" 加载完成，共1个脚本'), { taskRunning: true, group: "乙", project: "p" }), null, "别的组不算");
assert.match(startEvidence("甲", since("任务启动失败：当前存在正在运行中的独立任务"), { taskRunning: false }).failed, /^任务启动失败/, "失败原因仍从日志取");

// 有人值守：开和关都要原样到 AI 手里，关着（false）不能当成没有；旧版不报告就不写，不替用户猜
assert.deepEqual([true, false].map((attended) => userChoices({ attended })), [{ attended: true }, { attended: false }]);
assert.deepEqual([attendance({ attended: false }), attendance({}), attendance(null)], [{ attended: false }, {}, {}], "脚本停下时用的是同一项");
// 权限档位：三档都原样到，新版不再带旧的 fullAccess；旧版只有 fullAccess
for (const accessLevel of ["restricted", "partial", "full"]) assert.deepEqual(userChoices({ accessLevel, fullAccess: accessLevel === "full" }), { accessLevel });
assert.deepEqual([userChoices({ fullAccess: false }), userChoices({}), userChoices(undefined)], [{ fullAccess: false }, {}, {}]);

// 启动配置组：什么时候喊停都算数。plan 是 BetterGI 对每个请求的答复，按顺序用，最后一个一直用；函数可以在答复之前做点别的
{
  const attempt = async (plan, { connected = true, port = true, prepare = async () => {}, waitSeconds = 5, signal } = {}) => {
    let queue = Promise.resolve();
    const inTurn = (work) => { const mine = queue.then(work); queue = mine.catch(() => {}); return mine; };
    const sent = [], launched = [];
    const starter = createGroupStarter({
      ask: async (op) => { sent.push(op); const list = plan[op] ?? [null]; let r = list.length > 1 ? list.shift() : list[0]; if (typeof r === "function") r = await r(starter); if (r) throw new ControlError(r, r); return {}; },
      launch: async (args) => { launched.push(args); }, hasControlPort: () => port, sleep: () => new Promise((r) => setTimeout(r, 1)), inTurn,
    });
    const check = async () => { await prepare(starter); return { connected, evidence: () => (plan.running ? { evidence: "控制口状态" } : null) }; };
    const result = await starter.start("甲", waitSeconds, check, signal);
    return { result, launched, runs: sent.filter((x) => x === "group.run").length, starter, check, count: () => sent.filter((x) => x === "group.run").length };
  };
  let stopped;
  const stop = (reply) => (starter) => { stopped = starter.cancel(); return reply; };
  const withdrawn = { withdrawn: true, launched: false }, sent = { withdrawn: false, launched: false };

  const ready = await attempt({ "group.run": ["not_ready", "not_ready", null], running: true });
  assert.deepEqual([ready.result.confirmed, ready.result.mode, ready.runs, ready.launched], [true, "控制口", 3, []], "界面没准备好时再试");
  assert.deepEqual(await ready.starter.cancel(), sent, "已经启动完的不归这里停");
  const cold = await attempt({ status: ["unavailable", "unavailable", null], running: true }, { connected: false });
  assert.deepEqual([cold.result.confirmed, cold.result.mode, cold.launched], [true, "冷启动", [[]]]);
  const official = await attempt({ running: true }, { connected: false, port: false });
  assert.deepEqual([official.launched, official.runs], [[["--startGroups", "甲"]], 0], "官方版只能用命令行带上配置组");

  // 检查时、等 BetterGI 打开时、界面没准备好反复重试时喊停：一次都不能再发
  const early = await attempt({}, { prepare: async (starter) => { stopped = starter.cancel(); } });
  assert.deepEqual([early.runs, early.result.cancelled, await stopped], [0, true, withdrawn]);
  const opening = await attempt({ status: ["unavailable", stop("unavailable"), null] }, { connected: false });
  assert.deepEqual([opening.runs, opening.result.cancelled, await stopped], [0, true, withdrawn]);
  const retrying = await attempt({ "group.run": ["not_ready", stop("not_ready"), null], running: true });
  assert.deepEqual([retrying.runs, await stopped], [2, withdrawn], "答应了取消，之后就不能再启动");
  assert.match(retrying.result.message, /调度组没有启动/);
  // 请求已经被接受，或不知道收没收到：要由 BetterGI 来停，不能说已经取消
  const late = await attempt({ "group.run": [stop(null)] });
  assert.deepEqual(await stopped, sent);
  assert.match(late.result.message, /以 bgi_cancel_task 的结果为准/);
  const first0 = ready;
  await assert.rejects(attempt({ "group.run": [stop("timeout")] }), { code: "timeout" });
  assert.deepEqual(await stopped, sent);
  await attempt({ status: [stop("unavailable")] }, { connected: false, port: false });
  assert.deepEqual(await stopped, { withdrawn: false, launched: true }, "官方版的打开命令撤不回来");
  // 排着队的也一起取消
  let second;
  const first = await attempt({ "group.run": ["not_ready", async (starter) => { second = starter.start("乙", 5, first0.check); stopped = starter.cancel(); return "not_ready"; }, null] });
  assert.deepEqual([(await second).cancelled, first.count()], [true, 2], "排队的不能在答应取消之后启动");
  // 客户端按了停止，或关掉了
  const client = new AbortController();
  const left = await attempt({ "group.run": ["not_ready", () => { client.abort(); return "not_ready"; }, null] }, { signal: client.signal });
  assert.deepEqual([left.runs, left.result.cancelled], [2, true]);
  assert.equal((await attempt({}, { signal: client.signal })).runs, 0);
  await assert.rejects(attempt({ "group.run": ["busy"] }), { code: "busy" });
  assert.match((await attempt({ status: ["unavailable"] }, { connected: false, waitSeconds: 0.02 })).result.message, /调度组没有启动/);
}

// 切号后让 BetterGI 连上新开的游戏
{
  const calls = [];
  const attach = (...codes) => { calls.length = 0; return attachGame(async (op) => { calls.push(op); const c = codes.length > 1 ? codes.shift() : codes[0]; if (c) throw new ControlError(c, c); }, { waitMs: 1000, pollMs: 1, sleep: async () => {} }); };
  assert.deepEqual([await attach("game_not_running", "game_not_running", "attach_failed", null), calls], [{ attached: true }, Array(4).fill("game.attach")], "窗口还没出来就接着等");
  assert.deepEqual([await attach("unavailable"), await attach("unknown_operation")], [null, null], "BetterGI 没开、官方版、旧版不算出错");
  assert.deepEqual([await attach("stopped_by_user"), calls.length], [{ attached: false, code: "stopped_by_user", message: "stopped_by_user" }, 1], "用户停过的不反复试");
  assert.deepEqual([(await attach("attach_failed")).attached, calls.length], [false, 3]);

  let asked = 0;
  const getBgi = () => ({ attach: async () => { asked++; return { attached: true }; } });
  assert.equal((await withAttach({ launch: { launched: true } }, getBgi)).bettergi.attached, true);
  for (const r of [{ launch: { launched: false } }, { switched: {} }, { added: false, launch: { launched: true } }, { pending: true }]) assert.equal(await withAttach(r, getBgi), r);
  assert.equal(asked, 1, "没启动游戏、加号取消时不去连");
  const launched = { launch: { launched: true } };
  assert.equal(await withAttach(launched, () => { throw new Error("没有 BetterGI"); }), launched, "连不上不影响切号结果");

  // 放到最前面：切号时没抢过 BetterGI，连上以后再看
  const recheck = async (attached, ...seen) => {
    let looks = 0;
    const bgi = { attach: async () => ({ attached }), inFront: async () => { looks++; const s = seen.length > 1 ? seen.shift() : seen[0]; if (s === null) throw new Error("没截到"); return s; } };
    return [(await withAttach({ launch: { launched: true, in_front: false } }, () => bgi, 0)).launch.in_front, looks];
  };
  assert.deepEqual(await recheck(true, null, false, true), [true, 3], "刚连上时还没换过来，多看几眼");
  assert.deepEqual(await recheck(true, false), [false, 4], "真没到最前面时照实说");
  assert.deepEqual(await recheck(false, true), [false, 0]);
}

// 脚本在等人
const said = (...lines) => lines.map((m) => `[10:00:00.000] [WRN] [Primary:S1:P7:T1] A.B.Log\r\n${m}\r\n\r\n`).join("");
const asked = said("开始第 3 段", "脚本已暂停，请手动操作游戏", '作者提示："点燃三座火炬"', "完成后按 F10 键继续...");
assert.deepEqual([waitingForUser(parseLog(asked), 7).key, waitingForUser(parseLog(asked), 7).messages.length], ["F10", 4]);
assert.equal(waitingForUser(parseLog(asked), 8), null, "别的进程的日志不算");
assert.equal(waitingForUser(parseLog(asked + said("已检测到 F10 键，准备继续执行")), 7), null);
assert.equal(waitingForUser(parseLog(said("开始第 3 段", "走向目标")), 7), null);
assert.equal(waitingForUser(parseLog(asked + L(7, '→ "任务启动！"')), 7), null, "上一个脚本的话不算");

// --- 路线：数量、挑选、刷新时间 ---
assert.equal(labelledCount("01-绝云椒椒-石门-21个.json", "绝云椒椒"), 21);
assert.equal(labelledCount("05-清心-4个-绝云椒椒-3个.json", "绝云椒椒"), 3, "有两种材料时只认自己的数量");
assert.equal(labelledCount("05-清心-2个+绝云椒椒2x3个.json", "绝云椒椒"), 6);
assert.equal(labelledCount("05-清心-2个+绝云椒椒2x3个.json", "清心"), 2);
assert.equal(labelledCount("01-风车菊-1号点.json", "风车菊"), null, "编号不是数量");
const pick = (counts, gap) => pickRoute(counts.map((count) => ({ count })), gap).count;
assert.deepEqual([pick([3, 12, 8], 6), pick([3, 12, 8], 50), pick([null, 4], 9), pick([null, null], 9)], [8, 12, 4, null]);
const batch = (counts, gap, average = null) => pickBatch(counts.map((count) => ({ count })), gap, average).map((x) => x.count);
assert.deepEqual([batch([3, 12, 8], 6), batch([3, 12, 8], 14), batch([3, 12, 8], 99)], [[8], [12, 3], [12, 8, 3]], "缺口小只跑一条，缺口大连着跑");
assert.deepEqual(batch(Array(9).fill(2), 99).length, 5, "一批有上限");
assert.deepEqual([batch([null, null, null], 9).length, batch([null, null, null], 9, 4).length, batch([5, null], 9)], [1, 3, [5]], "估不出产量的先单独跑一条");
const at = (t) => Date.parse(t);
assert.equal(refreshAt("46小时", at("2026-01-01T00:00:00+08:00"), 480), at("2026-01-02T22:00:00+08:00"));
assert.equal(refreshAt("每1天0点", at("2026-01-01T07:30:00+08:00"), 480), at("2026-01-02T00:00:00+08:00"));
assert.equal(refreshAt("每1天6点", at("2026-01-01T05:00:00+08:00"), 480), at("2026-01-01T06:00:00+08:00"));
assert.equal(refreshAt("每3天0点", at("2026-01-01T07:30:00+08:00"), 480), at("2026-01-04T00:00:00+08:00"));

// --- 采集调度 ---
// 假 BetterGI：每次运行在下一次查状态时结束（hold 时路线和 AI 脚本一直跑，直到取消）。bag 是背包，yields 是每条路线实际采到的。
// AI 脚本：aiscript.save 只认 AI_KINDS 里的步骤，存进 root 下的 User/McpScripts；aiRun 是跑完时 status.run 里的结果，snaps 是截图
const AI_KINDS = ["look", "move", "hold", "release", "wait_for", "repeat", "snap", "click_ui", "path", "handoff"];
function fakeBgi({ bag, yields = {}, fail = [], hold = false, cancelled = null, unreadable = [] }) {
  const game = { bag: { ...bag }, batches: [], ran: [], counts: 0, run: null, hold, aiRun: {}, snaps: {} };
  const reject = (code, message) => { throw Object.assign(new Error(message), { code }); };
  const begin = (kind, result) => { assert.ok(!game.run?.running, "上一次还没结束"); game.run = { id: (game.run?.id ?? 0) + 1, kind, running: true, cancelled: false, result }; return { id: game.run.id }; };
  const finish = (extra) => { const { result, ...run } = game.run; game.run = { ...run, ...result(), ...extra, running: false }; };
  // BetterGI 把跑完的路线记在最近认出的账号下
  game.record = (name, at = new Date()) => {
    const file = join(game.root, "User", "McpRoutes.json");
    const book = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { last: "unknown", accounts: {} };
    book.last = game.account ?? book.last;
    (book.accounts[book.last] ??= {})[name] = at.toISOString();
    writeFileSync(file, JSON.stringify(book));
  };
  game.ask = async (operation, data) => {
    switch (operation) {
      case "status":
        if (game.run?.running && !(game.hold && ["pathing", "ai_script"].includes(game.run.kind))) finish();
        if (game.subscription?.running && ++game.subscription.polls > 1) { game.subscribed(); game.subscription = { id: game.subscription.id, running: false, added: ["矿物"] }; }
        return { taskRunning: !!game.run?.running, run: game.run && (({ result, ...run }) => run)(game.run), subscription: game.subscription, ...(game.recording && { recording: game.recording }) };
      case "routes.subscribe": return (game.subscription = { id: 1, running: true, progress: "拉取对象 5/10", polls: 0 });
      case "inventory.count":
        return begin("inventory", () => { game.counts++; game.account = "AAA"; return { account: "AAA", items: data.names.map((name) => unreadable.includes(game.counts) ? { name, status: "unreadable" } : name in game.bag ? { name, count: game.bag[name], status: "counted" } : { name, status: "not_found" }) }; });
      case "aiscript.save": {
        game.saved = data;
        const bad = data.steps.findIndex((x) => !AI_KINDS.includes(x.kind));
        if (bad >= 0) reject("invalid_request", `第 ${bad + 1} 步：${data.steps[bad].kind} 不能用在 AI 脚本里`);
        const file = join(game.root, "User", "McpScripts", `${data.name}.json`), replaced = existsSync(file);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify({ format: "bettergi-ai-script/1", ...data, generatedBy: "ai", savedAt: "2026-12-15T10:00:00+08:00" }));
        return { name: data.name, replaced, steps: data.steps.length, notes: ["第 1 步的 seconds 超过 60，已改成 60"], ...(replaced && { backup: "备份/赛道/1" }) };
      }
      case "record.start": case "record.mark": return { enabled: true, active: true, asked: data };
      case "record.stop": if (game.recording) return { session: "S2", pending: 40 };
        return { scripts: [{ name: "录制", steps: 3 }], handoffs: [], session: "20261220_180000", problem: null };
      case "aiscript.snap": return game.snaps[data.index] ?? reject("snap_not_found", `没有第 ${data.index} 张截图`);
      case "project.run":
        if (data.aiScript) {
          if (!existsSync(join(game.root, "User", "McpScripts", `${data.aiScript}.json`))) reject("script_not_found", "没有这个 AI 脚本");
          game.request = data;
          const r = begin("ai_script", () => game.aiRun);
          game.run.currentStep = 2;
          return r;
        }
        return begin("pathing", () => {
          game.batches.push(data.routes.length);
          return { notes: game.runNotes, results: data.routes.map((name) => {
            game.ran.push(name);
            if (fail.includes(name)) return { name, status: "failed" };
            for (const [item, n] of Object.entries(yields[name] ?? {})) game.bag[item] = (game.bag[item] ?? 0) + n;
            if (!game.noRecords) game.record(name);
            return { name, status: "succeeded" };
          }) };
        });
      case "task.cancel": {
        const wasRunning = !!game.run?.running;
        if (wasRunning) { cancelled?.filter((x) => x.status === "succeeded").forEach((x) => game.record(x.name)); game.run.result = () => ({ results: cancelled }); finish({ cancelled: true }); }
        return { wasRunning, stopped: true };
      }
      default: throw new Error(`假 BetterGI 不认识 ${operation}`);
    }
  };
  return game;
}

const tmp = mkdtempSync(join(tmpdir(), "bgi-mcp-logic-"));
let n = 0;
/** 新建一份只有这些路线的 BetterGI 目录，避免几个用例的刷新记录互相影响 */
function setup(routes, options) {
  const root = join(tmp, `bgi${++n}`);
  const install = (path) => {
    const f = join(root, "User", "AutoPathing", path);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, JSON.stringify({ info: {}, positions: (options.actions?.[path] ?? []).map((action) => ({ action })) }));
  };
  routes.forEach(install);
  const game = fakeBgi(options);
  game.root = root;
  const scripts = createScripts(root, { ask: game.ask, gameProcess: async () => "YuanShen" });
  const recorded = () => { try { return Object.keys(JSON.parse(readFileSync(join(root, "User", "McpRoutes.json"), "utf8")).accounts.AAA); } catch { return []; } };
  return { game, scripts, recorded, install };
}
const settle = async (scripts) => { let r; do r = await scripts.status({ waitSeconds: 30 }); while (r.state === "running"); return r; };
const gather = async (scripts, args) => { assert.equal((await scripts.startGather(args)).state, "running", "要立即返回"); return settle(scripts); };

try {
  // 缺口小只跑一条；缺口大连跑一批，跑完只数一次背包
  const A = ["3", "12", "8"].map((c) => join("地方特产", "蒙德", "风车菊", "甲", `${c}-风车菊-${c}个.json`));
  const [A3, A12, A8] = A;
  const yields = { [A3]: { 风车菊: 3 }, [A12]: { 风车菊: 12 }, [A8]: { 风车菊: 8 } };
  let t = setup(A, { bag: { 风车菊: 10 }, yields });
  let got = await gather(t.scripts, { material: "风车菊", amount: 6 });
  assert.deepEqual([got.state, got.before, got.after, got.gained], ["done", 10, 18, 8]);
  assert.deepEqual([t.game.ran, t.game.batches, t.game.counts], [[A8], [1], 2], "缺口小只跑一条");
  t = setup(A, { bag: { 风车菊: 10 }, yields });
  got = await gather(t.scripts, { material: "风车菊", amount: 20 });
  assert.deepEqual([got.state, got.gained, t.game.ran], ["done", 20, [A12, A8]]);
  assert.deepEqual([t.game.batches, t.game.counts], [[2], 2], "两条连跑，前后各数一次背包");
  assert.deepEqual(t.recorded().sort(), [A12, A8].sort(), "跑完的都记成已采");
  assert.equal(got.notes, undefined);
  // 另一个 AI 客户端也在用同一份 BetterGI：它跑过的这里马上看得到，这里不写文件，也就不会抹掉它的
  const other = createScripts(t.game.root, { ask: t.game.ask, gameProcess: async () => "YuanShen" });
  assert.equal((await other.find({ query: "风车菊" })).routes[0].notRefreshed, 2);
  t.game.bag.风车菊 = 0;
  assert.deepEqual([(await gather(other, { material: "风车菊", amount: 3 })).state, t.game.ran.at(-1)], ["done", A3]);
  assert.equal((await t.scripts.find({ query: "风车菊" })).routes[0].notRefreshed, 3);
  assert.equal((await gather(t.scripts, { material: "风车菊", amount: 3 })).state, "incomplete", "别的客户端刚采过的不再跑");
  // 旧版 BetterGI 不记，要说出来；BetterGI 自己有话说时原样带回
  t = setup(A, { bag: { 风车菊: 10 }, yields });
  t.game.noRecords = true;
  assert.match((await gather(t.scripts, { material: "风车菊", amount: 6 })).notes.join(), /没有记下.*更新 BetterGI/);
  await t.scripts.startScript({ name: A3 });
  assert.match((await settle(t.scripts)).notes.join(), /没有记下/);
  t.game.runNotes = ["采集记录没能保存：磁盘已满"];
  assert.deepEqual((await gather(t.scripts, { material: "风车菊", amount: 6 })).notes, t.game.runNotes);
  writeFileSync(join(t.game.root, "User", "McpRoutes.json"), "{坏");
  assert.equal((await t.scripts.find({ query: "风车菊" })).routes[0].notRefreshed, 0, "记录坏了不影响查找");

  // 一批里有失败的：照样跑完这批，按背包实数接着补
  const R = [6, 5, 4, 3].map((c) => join("食材与炼金", "树莓", "甲", `${c}-树莓-${c}个.json`));
  t = setup(R, { bag: { 树莓: 100 }, yields: Object.fromEntries(R.map((f, i) => [f, { 树莓: 6 - i }])), fail: [R[1]] });
  got = await gather(t.scripts, { material: "树莓", amount: 13 });
  assert.deepEqual([got.state, got.gained, t.game.batches, t.game.counts], ["done", 13, [3, 1], 3], "三条连跑只数一次");
  assert.deepEqual(got.ran.map((x) => [x.routes.map((y) => y.status), x.gained]), [[["succeeded", "failed", "succeeded"], 9], [["succeeded"], 4]]);
  assert.ok(!t.recorded().includes(R[1]), "失败的不能记成已采");

  // 队伍里缺角色：BetterGI 马上拒绝，同样要求的不再试，换别的路线接着采
  const F = [5, 4, 3, 2, 1].map((c) => join("食材与炼金", "蘑菇", "甲", `${c}-蘑菇-${c}个.json`)); // 要纳西妲
  const G = join("食材与炼金", "蘑菇", "乙", "1-蘑菇-1个.json"), H = join("食材与炼金", "蘑菇", "丙", "2-蘑菇-2个.json"); // 乙还要火元素，丙只要水元素
  t = setup([...F, G, H], {
    bag: { 蘑菇: 0 }, yields: { [H]: { 蘑菇: 2 } }, fail: [...F, G],
    actions: { ...Object.fromEntries(F.map((f) => [f, ["nahida_collect"]])), [G]: ["nahida_collect", "pyro_collect"], [H]: ["hydro_collect"] },
  });
  got = await gather(t.scripts, { material: "蘑菇", amount: 5 });
  assert.deepEqual([got.state, got.gained, t.game.ran], ["incomplete", 2, [F[0], H]], "要纳西妲的只试一次");
  assert.match(got.notes.join(), /可能没有纳西妲/);

  // 没标数量：先跑一条，按实际采到的估后面要几条
  const M = [1, 2, 3, 4].map((i) => join("食材与炼金", "松茸", "甲", `松茸${i}.json`));
  t = setup(M, { bag: { 松茸: 0 }, yields: Object.fromEntries(M.map((f) => [f, { 松茸: 4 }])) });
  got = await gather(t.scripts, { material: "松茸", amount: 11 });
  assert.deepEqual([got.state, got.gained, t.game.batches, t.game.counts], ["done", 12, [1, 2], 3]);

  // 跑完第一次数不清（BetterGI 不发空值，count 是缺的）：再数一次，不能算成 NaN 去跑空的一批
  const P = ["1", "2"].map((c) => join("食材与炼金", "薄荷", "甲", `A0${c}-薄荷.json`));
  t = setup(P, { bag: { 薄荷: 79 }, yields: { [P[0]]: { 薄荷: 12 } }, unreadable: [2] });
  got = await gather(t.scripts, { material: "薄荷", amount: 2 });
  assert.deepEqual([got.state, got.gained, t.game.batches, t.game.counts], ["done", 12, [1], 3]);

  // 一批中途取消：跑完的记成已采，被打断和没轮到的不记
  const K = [9, 8, 7].map((c) => join("食材与炼金", "竹笋", "甲", `${c}-竹笋-${c}个.json`));
  t = setup(K, { bag: { 竹笋: 0 }, hold: true, cancelled: [{ name: K[0], status: "succeeded" }, { name: K[1], status: "failed" }, { name: K[2], status: "not_run" }] });
  await t.scripts.startGather({ material: "竹笋", amount: 24 });
  for (const end = Date.now() + 5000; !(t.game.run?.kind === "pathing" && t.game.run.running);) { assert.ok(Date.now() < end, "等不到路线开跑"); await new Promise((r) => setTimeout(r, 20)); }
  t.scripts.cancel();
  got = await settle(t.scripts);
  assert.deepEqual([got.state, got.ran.at(-1).routes], ["cancelled", [{ route: K[0], status: "succeeded" }, { route: K[1], status: "cancelled" }]]);
  assert.deepEqual(t.recorded(), [K[0]]);
  assert.match(got.notes.join(), /还没数/, "中断的那批可能已经采到一些，不能让人以为是 0");

  // 一键订阅：整类没有时才提议，订阅完马上能查到
  t = setup([A3], { bag: {} });
  assert.match((await t.scripts.find({ query: "水晶块" })).message, /“矿物”“食材与炼金”.*先问用户.*subscribe_routes/);
  t.game.subscribed = () => t.install(join("矿物", "水晶块", "甲", "1.json"));
  assert.equal((await t.scripts.startSubscribe()).state, "running", "要立即返回");
  got = await settle(t.scripts);
  assert.deepEqual([got.state, got.added, got.total], ["done", ["矿物"], 2]);
  assert.equal((await t.scripts.find({ query: "水晶块" })).routeGroups, 1);

  // --- AI 脚本 ---
  // 停在对话选项上：怎么办只照 BetterGI 给的 advice 说，不能又叫模型去改脚本
  const choice = describeRun({ running: false, results: [{ name: "x", status: "failed" }], stopReason: "failed", resumeFrom: 3, currentStep: "3",
    steps: [{ step: 3, kind: "talk", completed: false, stopReason: "failed", problem: "选项里没有要选的“甲”，已停下。", options: ["乙", "丙"], attended: false, advice: "现在是无人值守：自己查。定下来后从 resumeFrom 那一步接着跑。" }] });
  assert.deepEqual([choice.state, choice.resumeFrom, choice.steps[0].options], ["failed", 3, ["乙", "丙"]]);
  assert.match(choice.reason, /没有做成；选项里没有要选的“甲”，已停下。现在是无人值守：自己查/);
  assert.doesNotMatch(choice.reason, /save_script|fromStep/);
  // 一个字都没认出来、窗口被挡住：没有点，也不是脚本写错了
  for (const code of ["unreadable", "covered"]) {
    const { reason } = describeRun({ running: false, stopReason: "step_rejected", resumeFrom: 4, steps: [{ step: "4", kind: "click_ui", completed: false, stopReason: "step_rejected", code, problem: "动作没有执行" }] });
    assert.match(reason, /动作没有执行.*不是脚本.*fromStep: 4/);
    assert.doesNotMatch(reason, /save_script/);
  }
  const LANE = join("地方特产", "蒙德", "赛道", "甲", "赛道.json"); // 与 AI 脚本同名的路线
  t = setup([LANE], { bag: {} });
  const steps = [{ kind: "hold", key: "forward", seconds: 90 }, { kind: "look", turnDeg: -25, at: 4.5 }, { kind: "snap", at: 6 }];
  await assert.rejects(t.scripts.saveScript({ name: "赛道", description: "x", steps: [{ kind: "fight" }] }), /检查没通过.*第 1 步：fight/, "不合格的不存");
  assert.equal((await t.scripts.find({ query: "赛道" })).aiScripts, undefined);
  got = await t.scripts.saveScript({ name: "赛道", description: "从起点出发，面朝北", steps });
  assert.deepEqual([got.saved, got.replaced, got.steps, got.notes], [true, false, 3, ["第 1 步的 seconds 超过 60，已改成 60"]], "BetterGI 的调整说明要原样带回");
  assert.match(got.next, /ai:赛道/);
  assert.equal((await t.scripts.saveScript({ name: "赛道", description: "从起点出发，面朝北", steps })).backup, "备份/赛道/1", "同名覆盖，旧的备份在哪要告诉模型");
  const listed = await t.scripts.find({ query: "赛道 起点" });
  assert.deepEqual(listed.aiScripts, [{ name: "赛道", run: "ai:赛道", generatedBy: "由 AI 生成", description: "从起点出发，面朝北", steps: 3, savedAt: "2026-12-15T10:00:00+08:00" }]);

  // 和路线重名时不猜；前缀指明后各跑各的
  assert.throws(() => t.scripts.startScript({ name: "赛道" }), /既是 AI 脚本.*ai:赛道.*bgi:赛道/);
  assert.throws(() => t.scripts.startScript({ name: "ai:赛道", party: "队伍" }), /没有 settings 和 party/);
  assert.throws(() => t.scripts.startScript({ name: "ai:没有" }), /没有叫“没有”的 AI 脚本/);
  await t.scripts.startScript({ name: "bgi:赛道" });
  assert.deepEqual([(await settle(t.scripts)).state, t.game.ran], ["done", [LANE]]);

  // 跑完：给出每一步的结果和截图说明
  t.game.aiRun = { results: [{ name: "赛道", status: "succeeded" }], seconds: 12.5, currentStep: "3", snaps: ["第 3 步"], // 和真的一样：截图只给说明文字，按编号从 0 排
    steps: [{ step: "1", kind: "hold", t: 0, completed: true }, { step: "2", kind: "look", t: 4.5, completed: true, warnings: null }, { step: "3", kind: "snap", t: 6, completed: true, snap: 0 }] };
  assert.equal((await t.scripts.startScript({ name: "ai:赛道" })).state, "running", "要立即返回");
  got = await settle(t.scripts);
  assert.deepEqual([got.kind, got.state, got.seconds, got.steps.length, got.steps[1], got.snaps], ["ai_script", "done", 12.5, 3, { step: "2", kind: "look", t: 4.5, completed: true }, [{ snap: 0, label: "第 3 步" }]]);
  assert.deepEqual(t.game.request, { aiScript: "赛道" });
  assert.match(got.reason, /跑完了.*12\.5 秒.*要看 snaps/);

  // 脚本包：路线先换成完整路径再交给 BetterGI；停在交接处时说清做什么、从哪接着跑
  const pack = { name: "支线", description: "接支线", steps: [{ kind: "path", file: "去" }, { kind: "handoff", message: "解开机关" }, { kind: "snap" }] };
  await assert.rejects(t.scripts.saveScript({ ...pack, paths: { 去: "没有的" } }), /没有安装路线“没有的”/);
  await t.scripts.saveScript({ ...pack, paths: { 去: "赛道" }, images: { 按钮: [1, 2, 30, 40] } });
  assert.deepEqual([t.game.saved.paths, t.game.saved.images], [{ 去: LANE }, { 按钮: [1, 2, 30, 40] }]);
  const folder = join(t.game.root, "User", "McpScripts", "别人的包");
  mkdirSync(join(folder, "commands"), { recursive: true });
  writeFileSync(join(folder, "process.json"), JSON.stringify({ format: "bettergi-ai-script/1", description: "别人写的", steps }));
  writeFileSync(join(folder, "commands", "对话.json"), "{}");
  const recordedDir = join(t.game.root, "User", "McpScripts", "录制");
  mkdirSync(recordedDir, { recursive: true });
  writeFileSync(join(recordedDir, "process.json"), JSON.stringify({ format: "bettergi-ai-script/1", generatedBy: "ai", steps: [{ kind: "interact" }], recording: { mainCharacter: { slot: 1, name: "可莉", body: "萝莉" }, needs: ["climb"], warnings: ["x"] } }));
  const [foundRecording] = (await t.scripts.find({ query: "录制" })).aiScripts;
  assert.deepEqual([foundRecording.generatedBy, foundRecording.recording], ["自动录制整理的", { mainCharacter: { slot: 1, name: "可莉", body: "萝莉" }, needs: ["climb"] }]);
  assert.deepEqual((await t.scripts.record({ action: "start", name: "录制" })).asked, { name: "录制" });
  assert.match((await t.scripts.record({ action: "stop" })).next, /ai:录制.*没有回放过/);
  assert.equal((await t.scripts.record({ action: "status" })).enabled, false, "旧版 BetterGI 没有录制");

  // 停止马上返回，整理的进度和结果从 status 看
  const building = { session: "S2", running: true, pending: 40 }, bad = { session: "S1", running: false, problem: "没有录到可以回放的内容" };
  t.game.recording = { enabled: true, active: false, jobs: [bad, building], unfinished: ["S0"] };
  assert.match((await t.scripts.record({ action: "stop" })).next, /后台整理.*session 为 S2/);
  let rec = await t.scripts.record({ action: "status", session: "S2" });
  assert.deepEqual([rec.jobs, rec.unfinished], [[building], ["S0"]]);
  setTimeout(() => { t.game.recording = { enabled: true, active: false, jobs: [bad, { session: "S2", running: false, scripts: [{ name: "录制", steps: 3 }], handoffs: ["解机关"] }] }; }, 100);
  rec = await t.scripts.record({ action: "status", session: "S2", waitSeconds: 10 });
  assert.deepEqual([rec.jobs[0].handoffs, rec.unfinished], [["解机关"], undefined], "整理完就提前返回");
  assert.match(rec.jobs[0].next, /ai:录制.*没有回放过/);
  assert.match((await t.scripts.record({ action: "status" })).jobs[0].next, /没有存成脚本/);
  assert.match((await t.scripts.record({ action: "status", session: "S9" })).problem, /S9/);
  t.game.recording = { enabled: true, active: false, jobs: [{ ...building, problem: "磁盘空间不够" }, { session: "S3", running: false, scripts: [{ name: "半段", steps: 2 }], problem: "与游戏的连接断开了" }] };
  rec = await t.scripts.record({ action: "status" });
  assert.match(rec.jobs[0].next, /腾出空间/, "磁盘满了光等没用");
  assert.match(rec.jobs[1].next, /没录全.*ai:半段/, "录到一半断开，前面的照样能用");
  delete t.game.recording;
  assert.deepEqual((await t.scripts.find({ query: "别人的包" })).aiScripts, [{ name: "别人的包", run: "ai:别人的包", generatedBy: "别人做的脚本包", description: "别人写的", steps: 3, package: { commands: ["对话"] } }]);
  t.game.aiRun = { results: [{ name: "支线", status: "handoff" }], stopReason: "handoff", resumeFrom: 3, steps: [{ step: "1", kind: "path", completed: true }, { step: "2", kind: "handoff", completed: true, stopReason: "handoff", message: "解开机关" }] };
  await t.scripts.startScript({ name: "ai:支线" });
  got = await settle(t.scripts);
  assert.deepEqual([got.state, got.resumeFrom], ["handoff", 3]);
  assert.match(got.reason, /第 2 步.*解开机关.*fromStep: 3 接着跑/);
  await t.scripts.startScript({ name: "ai:支线", fromStep: 3 });
  await settle(t.scripts);
  assert.deepEqual(t.game.request, { aiScript: "支线", fromStep: 3 });
  assert.throws(() => t.scripts.startScript({ name: "bgi:赛道", fromStep: 2 }), /只能用在 AI 脚本/);

  // 中途停下：reason 说清停在哪一步、为什么；太长时只留出事那一步前后和最后几步
  const many = Array.from({ length: 50 }, (_, i) => ({ step: `5#${i + 1}.1`, kind: "click_ui", t: i, completed: i !== 20, ...(i === 20 && { stopReason: "step_rejected", problem: "点到了祈愿，已拦下" }) }));
  t.game.aiRun = { results: [{ name: "赛道", status: "failed" }], stopReason: "step_rejected", currentStep: "5#21.1", steps: many.slice(0, 21) };
  await t.scripts.startScript({ name: "ai:赛道" });
  got = await settle(t.scripts);
  assert.equal(got.state, "failed");
  assert.match(got.reason, /停在第 5#21\.1 步（click_ui）：.*安全规则.*点到了祈愿/);
  got = describeRun({ ...t.game.aiRun, steps: many });
  assert.equal(got.stepsTotal, 50);
  assert.ok(got.steps.some((x) => x.problem) && got.steps.at(-1).step === "5#50.1", "出事的那一步和最后一步都要留着");
  assert.equal(got.steps.filter((x) => x.omitted).reduce((a, x) => a + x.omitted, 0) + got.steps.filter((x) => !x.omitted).length, 50, "要说明省略了多少");
  assert.equal(describeRun({ running: false, cancelled: true, stopReason: "user_stop", steps: many.slice(0, 3) }).state, "cancelled", "急停算取消，不算失败");
  // 红线拦下要交给用户，失焦不是脚本的错，都不能叫模型改脚本；原因末尾不重复句号
  const blocked = describeRun({ running: false, stopReason: "step_rejected", resumeFrom: 4, steps: [{ step: "4", kind: "click_ui", completed: false, stopReason: "step_rejected", code: "needs_user", problem: "这里涉及“祈愿”。" }] });
  assert.match(blocked.reason, /不要改脚本绕过/);
  assert.doesNotMatch(blocked.reason, /save_script|。。|fromStep: 4/, "不能叫模型从被拦的那一步重跑");
  assert.equal(blocked.resumeFrom, undefined);
  assert.doesNotMatch(describeRun({ running: false, stopReason: "focus_lost", steps: many.slice(0, 1) }).reason, /save_script/);
  assert.match(describeRun({ running: false, stopReason: "wait_timeout", steps: many.slice(0, 1) }).reason, /save_script 同名再存/);

  // 跑 AI 脚本时别的不能启动；取消后停下
  t.game.hold = true;
  await t.scripts.startScript({ name: "ai:赛道" });
  for (const end = Date.now() + 5000; !((await t.scripts.status()).currentStep === 2);) { assert.ok(Date.now() < end, "等不到运行中的进度"); await new Promise((r) => setTimeout(r, 20)); }
  assert.match((await t.scripts.status()).reason, /正在做第 2 步/);
  assert.ok(t.scripts.isRunning(), "AI 脚本也算在运行，bgi_start_group 靠它拒绝");
  await assert.rejects(t.scripts.startGather({ material: "赛道", amount: 1 }), /还没结束（ai_script 赛道）/);
  await assert.rejects(t.scripts.startScript({ name: "bgi:赛道" }), /还没结束/);
  t.scripts.cancel();
  assert.equal((await settle(t.scripts)).state, "cancelled");
  t.game.hold = false;

  // 截图：给编号才取，一次一张；没有那张时说明原因，不抛错
  t.game.snaps[1] = { image: "QUJD", mimeType: "image/jpeg", frameId: 9, state: { scene: "world" }, foreground: true, gameWidth: 1920, gameHeight: 1080 };
  assert.equal((await t.scripts.snap(1)).frame.image, "QUJD");
  assert.match((await t.scripts.snap(7)).problem, /没取到第 7 张截图.*snaps/);

  console.log("逻辑测试全部通过");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
