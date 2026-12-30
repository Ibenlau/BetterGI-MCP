// 不依赖 Windows 的逻辑测试：node test-logic.mjs
// 只用 Node 自带模块，Linux、Windows 都能跑；test.mjs 开头会顺带跑一遍。
// 工具列表、手册、精简档在 test-protocol.mjs，起一个真的 server.mjs 查，不连 BetterGI；启动配置组在 test-group-start.mjs，读日志在 test-logs.mjs。
// 启动确认、挑路线、刷新时间是纯函数；采集调度用临时目录加假的 ask 跑完整的 gather 流程，不走管道。
// 真实协议（MCP 工具、命名管道、假 BetterGI.exe）仍由 test.mjs 测。
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { attendance, inTestScope, statusProblem, userChoices } from "./bgi.mjs";
import { startEvidence, taskState, waitingForUser } from "./task-log.mjs";
import { adoptChild, isGameElsewhere } from "./desktop.mjs";
import { parseLog } from "./logs.mjs";
import { labelledCount, pickBatch, pickRoute, REFRESH, refreshAt } from "./routes.mjs";
import { findMonster, monstersOf, pickFights, worth } from "./monsters.mjs";
import { createScripts } from "./scripts.mjs";
import { describeRun } from "./aiscripts.mjs";
import { clearReplaced } from "./leftovers.mjs";
import { attachGame } from "./attach.mjs";
import { ControlError, controlPipe } from "./control.mjs";
import { fixFor, howToFix, tag } from "./problems.mjs";
import "./test-protocol.mjs"; // 这几份导入时就跑完，失败会直接抛错
import "./test-group-start.mjs";
import "./test-logs.mjs";
import "./test-script-ending.mjs";
import "./test-session-stats.mjs";
import "./test-long-run.mjs";
import "./test-counting.mjs";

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
assert.match(fixFor(new ControlError("unsupported_resolution", "x")) ?? "", /^环境问题 E01：/);
assert.equal(fixFor(new ControlError("needs_user", "x")), null);
assert.equal(fixFor(new Error("x")), null);
assert.ok(tag("E01").includes(howToFix("E01")));
assert.equal(tag("E01"), "（环境问题 E01）");
// BetterGI 权限不够时要说出来；旧版没有这一项，不能误报
assert.deepEqual([{ inputBlocked: true }, { inputBlocked: true, actionsAllowed: false }, { inputBlocked: false, elevated: false }, { actionsAllowed: true }, { actionsAllowed: false }].map((state) => statusProblem({ state })), ["E17", "E17", null, null, "E10"]);
assert.deepEqual([{ noChild: true, unreachable: true }, { others: true, noChild: true }, { elsewhere: true, state: { actionsAllowed: true } }].map(statusProblem), ["E18", "E02", "E20"]);
// 从主桌面读不到分身里进程的路径：进程号和目录都对得上才认，别人的仍算另一份
const inChild = { name: "BetterGI", pid: 7, path: null, sessionId: 2 }, bgiDir = join(tmpdir(), "BetterGI");
assert.deepEqual([{ processId: 7, root: bgiDir.toUpperCase() + sep }, { processId: 8, root: bgiDir }, { processId: 7, root: join(bgiDir, "x") }, { processId: 7 }, null]
  .map((s) => adoptChild([inChild], s, bgiDir)[0].path), [join(bgiDir, "BetterGI.exe"), null, null, null, null]);
{ // 文件夹搬走后原处留的目录链接，和真实路径是同一处
  const at = mkdtempSync(join(tmpdir(), "bgi-mcp-link-")), real = join(at, "真的"), link = join(at, "链接");
  mkdirSync(real);
  symlinkSync(real, link, "junction");
  assert.deepEqual([[link, real], [real, link], [join(link, "."), link], [link, at]].map(([root, given]) => !!adoptChild([inChild], { processId: 7, root }, given)[0].path), [true, true, true, false]);
  unlinkSync(link);
  rmSync(at, { recursive: true });
}
assert.deepEqual([[[], 1], [[{ sessionId: 2 }], 1], [[{ sessionId: 1 }, { sessionId: 2 }], 1], [[{ sessionId: 2 }], undefined]].map((x) => isGameElsewhere(...x)), [false, true, false, false]);
const listed = readFileSync(new URL("../setup/README.md", import.meta.url), "utf8");
const numbers = [...new Set([..."problems.mjs bgi.mjs scripts.mjs ../setup/checks.mjs".split(" ").flatMap((f) => readFileSync(new URL(f, import.meta.url), "utf8").match(/\bE\d\d\b/g))])];
for (const id of numbers) assert.ok(listed.includes(`| ${id} |`), `${id} 没写进 setup/README.md 的总表`);

// 测试用的隔离：不设环境变量时和没有这回事一样；设了只看得到那个文件夹里的程序，管道换名
{
  const names = ["BGI_MCP_TEST_SCOPE", "BGI_MCP_TEST_PIPE_SUFFIX"], before = names.map((n) => process.env[n]);
  const at = join(tmpdir(), "隔离"), inside = { pid: 1, path: join(at, "a", "BetterGI.exe") }, all = [inside, { pid: 2, path: join(`${at}2`, "BetterGI.exe") }, { pid: 3, path: null }];
  for (const n of names) delete process.env[n];
  assert.equal(inTestScope(all), all, "没设就原样返回");
  assert.deepEqual([controlPipe("S", false), controlPipe("S", true)], ["\\\\.\\pipe\\BetterGI.v2.user-S.control", "\\\\.\\pipe\\BetterGI.Lab.v2.user-S.control"], "产品的管道名一个字都不能变");
  Object.assign(process.env, { BGI_MCP_TEST_SCOPE: at, BGI_MCP_TEST_PIPE_SUFFIX: "x" });
  assert.deepEqual(inTestScope(all), [inside], "名字开头一样的别的文件夹、读不出路径的都不算");
  assert.equal(controlPipe("S", true), "\\\\.\\pipe\\BetterGI.Lab.v2.user-S.control.x");
  names.forEach((n, i) => { if (before[i] === undefined) delete process.env[n]; else process.env[n] = before[i]; });
}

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

// 老版本留下的切号器还在引用这几个导出，改名、删掉都会弄坏它，说明在 attach.mjs 开头
for (const [file, names] of Object.entries({ "attach.mjs": ["attachGame"], "control.mjs": ["controlPipe", "controlRequest"], "logs.mjs": ["linesBack"], "ps.mjs": ["asciiJson", "createPsWorker", "runPs"] })) {
  const m = await import(`./${file}`);
  for (const n of names) assert.equal(typeof m[n], "function", `${file} 少了 ${n}，老用户的切号器要用`);
}
{
  const calls = [];
  const attach = (...codes) => { calls.length = 0; return attachGame(async (op) => { calls.push(op); const c = codes.length > 1 ? codes.shift() : codes[0]; if (c) throw new ControlError(c, c); }, { waitMs: 1000, pollMs: 1, sleep: async () => {} }); };
  assert.deepEqual([await attach("game_not_running", "game_not_running", "attach_failed", null), calls], [{ attached: true }, Array(4).fill("game.attach")], "窗口还没出来就接着等");
  assert.deepEqual([await attach("unavailable"), await attach("unknown_operation")], [null, null], "BetterGI 没开、官方版、旧版不算出错");
  assert.deepEqual([await attach("stopped_by_user"), calls.length], [{ attached: false, code: "stopped_by_user", message: "stopped_by_user" }, 1], "用户停过的不反复试");
  assert.deepEqual([(await attach("attach_failed")).attached, calls.length], [false, 3]);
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
assert.deepEqual([REFRESH.魔晶块, REFRESH.烈焰花花蕊], [REFRESH.水晶块, "46小时"], "名称要和路线文件夹一样，不然查不到");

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
    if (game.refuses && operation !== "status") reject("user_stopped", "用户已急停，没有运行");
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
          if (game.skips) { assert.ok(game.batches.length < 5, "没完没了"); return {}; }
          return { notes: game.runNotes, results: data.routes.map((name) => {
            game.ran.push(name);
            if (fail.includes(name)) return { name, status: "failed" };
            for (const [item, n] of Object.entries(yields[name] ?? {})) game.bag[item] = (game.bag[item] ?? 0) + n;
            if (!game.noRecords && !data.skipHistory) game.record(name);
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
    writeFileSync(f, JSON.stringify({ info: {}, positions: (options.actions?.[path] ?? []).map((x) => (typeof x === "string" ? { action: x } : x)) }));
  };
  routes.forEach(install);
  const game = fakeBgi(options);
  game.root = root;
  const scripts = createScripts(root, { ask: game.ask, gameProcess: async () => "YuanShen", groupStarting: () => game.groupStarting });
  const recorded = () => { try { return Object.keys(JSON.parse(readFileSync(join(root, "User", "McpRoutes.json"), "utf8")).accounts.AAA); } catch { return []; } };
  return { game, scripts, recorded, install };
}
/** 更新程序的暂存区里放这些（末尾带 / 的是空文件夹），清一遍，看还剩几样 */
function afterClear(...paths) {
  const root = join(tmp, `bgi${++n}`), stage = join(root, ".bgimcp-update"), empty = (p) => p.endsWith("/");
  for (const p of paths) { mkdirSync(join(stage, empty(p) ? p : dirname(p)), { recursive: true }); if (!empty(p)) writeFileSync(join(stage, p), "x"); }
  clearReplaced(root);
  return paths.filter((p) => existsSync(join(stage, p))).length;
}
const settle = async (scripts) => { let r; do r = await scripts.status({ waitSeconds: 30 }); while (r.state === "running"); return r; };
const gather = async (scripts, args) => { assert.equal((await scripts.startGather(args)).state, "running", "要立即返回"); return settle(scripts); };

try {
  // 更新换下来的旧 node.exe：换完了的清掉；没做完的、正在做的、刚建好备份还没写日志的，一点不动
  assert.equal(afterClear("backup-1/5", "backup-22/5"), 0);
  for (const more of ["journal.txt", "journal.broken", "new/7", "dl/"]) assert.equal(afterClear("backup-1/5", more), 2, more);
  assert.equal(afterClear("backup-1/"), 1);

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
  // 没启动起来的不能顶掉上一次的结果；调度组正在启动时也不能跑；BetterGI 一条都没跑又没说原因，要停下
  const more = () => t.scripts.startGather({ material: "风车菊", amount: 3 });
  t.game.refuses = true;
  await assert.rejects(more(), { code: "user_stopped", message: /用户已急停/ }, "错误码要带出去，服务端靠它附上编号和修法");
  Object.assign(t.game, { refuses: false, groupStarting: true });
  await assert.rejects(more(), /正在启动调度组/);
  assert.deepEqual(await t.scripts.status(), got);
  Object.assign(t.game, { groupStarting: false, skips: true });
  assert.match((await gather(t.scripts, { material: "风车菊", amount: 3 })).reason, /一条路线都没有跑/);
  t.game.skips = false;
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

  // 打怪拿材料：怪物名、哪一阶的材料名都能找到；低阶按 3 合 1 折算，高阶不往下拆
  assert.deepEqual(["野伏众", "海乱鬼", "名刀镡", "风车菊"].map((x) => findMonster(x) && [findMonster(x).drops[0], findMonster(x).tier]), [["破旧的刀镡", null], ["破旧的刀镡", null], ["破旧的刀镡", 2], null]);
  assert.deepEqual([worth([10, 4, 1], 2), worth([10, 4, 1], 1), worth([10, 4, 1], 0), worth([10, 4, 1], null)], [3, 7, 10, 15]);
  const fights = (gap, tier, perFight) => pickFights([36, 14, 12, 7, 2].map((n) => ({ fights: Array(n) })), gap, tier, perFight).fights.length;
  assert.deepEqual([fights(12, 0), fights(12, null), fights(10, 1), fights(20, 2), fights(12, 0, 6), fights(5, 0, 0)], [12, 12, 36, 36, 2, 7], "挑刚好够的，都不够才挑最多的");
  const foe = (...path) => join("敌人与魔物", ...path), fight = (...xs) => xs.map((x) => ({ action: "fight", x, y: 0 }));
  assert.deepEqual([foe("蕈兽", "蕈兽@甲", "1.json"), foe("雷火大蕈", "1.json"), foe("愚人众风役人", "地方传奇@乙", "1.json")].map((p) => monstersOf(p).map((m) => m.drops[0])), [["蕈兽孢子"], ["失活菌核"], []]);
  assert.deepEqual(monstersOf(foe("丘丘人射手", "1.json")).map((m) => m.drops[0]), ["锐利的箭簇", "破损的面具"], "没有专打丘丘人的路线，借用射手的");
  const [Y1, Y2, Y3, Y4] = [foe("野伏众", "野伏众@甲", "1.json"), foe("野伏众", "野伏众@甲", "2.json"), foe("野伏众", "野伏众@乙", "3.json"), foe("野伏众", "野伏众@乙", "4.json")];
  const LOW = "破旧的刀镡", MID = "影打刀镡", TOP = "名刀镡";
  const foes = { actions: { [Y1]: fight(0, 500, 1000), [Y2]: fight(3000, 4000), [Y3]: fight(30, 530), [Y4]: fight(9000) }, yields: { [Y1]: { [LOW]: 3 }, [Y2]: { [LOW]: 3 }, [Y3]: { [LOW]: 99 }, [Y4]: { [LOW]: 3 } } };
  t = setup([Y4, Y3, Y2, Y1], { bag: { [LOW]: 0, [MID]: 0, [TOP]: 5 }, ...foes });
  got = await gather(t.scripts, { material: TOP, amount: 1 });
  // Y3 和 Y1 打的是同一群怪，不去；前两条只掉低阶，折不成一个名刀镡，不能当成白跑
  assert.deepEqual([got.state, got.gained, t.game.ran, t.game.batches], ["done", 1, [Y1, Y2, Y4], [1, 1, 1]]);
  assert.deepEqual([got.bag, t.game.bag[TOP]], [{ [LOW]: 9, [MID]: 0, [TOP]: 5 }, 5]);
  assert.match(got.notes.join(), /3 个低阶合 1 个高阶/);
  // 刚打过的不再去，和它重叠的 Y3 也不去；去别人的世界时不管刷新，也不动自己世界的记录，但这一次里仍不重复打
  t.game.ran.length = 0;
  const book = () => readFileSync(join(t.game.root, "User", "McpRoutes.json"), "utf8"), mine = book();
  assert.deepEqual([(await gather(t.scripts, { material: "野伏众", amount: 1 })).state, t.game.ran], ["incomplete", []]);
  got = await gather(t.scripts, { material: "野伏众", amount: 9, ignoreCd: true });
  assert.deepEqual([got.state, got.gained, t.game.ran, book()], ["done", 9, [Y1, Y2, Y4], mine]);
  assert.doesNotMatch(got.notes.join(), /没有记下/);
  // 打输一条接着跑下一条；关了拾取只提醒
  t = setup([Y1, Y2, Y4], { bag: { [LOW]: 0 }, ...foes, fail: [Y1] });
  writeFileSync(join(t.game.root, "User", "config.json"), JSON.stringify({ autoFightConfig: { pickDropsAfterFightEnabled: false, kazuhaPickupEnabled: false } }));
  got = await gather(t.scripts, { material: LOW, amount: 3 });
  assert.deepEqual([got.state, t.game.ran], ["done", [Y1, Y2]]);
  assert.match(got.notes.join(), /扫描掉落物光柱.*都关着/);
  await assert.rejects(async () => t.scripts.startGather({ material: "丘丘人", amount: 1 }), /脚本仓库里订阅“敌人与魔物”/);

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
  // 别的程序写到一半的临时文件夹、文件不列
  mkdirSync(join(t.game.root, "User", "McpScripts", ".录制.tmp"));
  writeFileSync(join(t.game.root, "User", "McpScripts", ".录制.json"), "{}");
  const recordings = (await t.scripts.find({ query: "录制" })).aiScripts, [foundRecording] = recordings;
  assert.equal(recordings.length, 1);
  assert.deepEqual([foundRecording.generatedBy, foundRecording.recording], ["自动录制整理的", { mainCharacter: { slot: 1, name: "可莉", body: "萝莉" }, needs: ["climb"] }]);
  assert.deepEqual((await t.scripts.record({ action: "start", name: "录制" })).asked, { name: "录制" });
  assert.match((await t.scripts.record({ action: "stop" })).next, /ai:录制.*没有回放过/);
  for (const action of ["pause", undefined]) await assert.rejects(t.scripts.record({ action }), /action 只能是 start/, "不能说成 BetterGI 版本太旧");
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
