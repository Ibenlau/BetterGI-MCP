// 不依赖 Windows 的逻辑测试：node test-logic.mjs
// 只用 Node 自带模块，Linux、Windows 都能跑；test.mjs 开头会顺带跑一遍。
// 日志解析、启动确认、挑路线、刷新时间是纯函数；采集调度用临时目录加假的 ask 跑完整的 gather 流程，不走管道。
// 真实协议（MCP 工具、命名管道、假 BetterGI.exe）仍由 test.mjs 测。
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseLog, startEvidence, taskState, waitingForUser } from "./bgi.mjs";
import { createScripts, labelledCount, pickBatch, pickRoute, refreshAt } from "./scripts.mjs";

// --- 日志解析 ---
const L = (pid, m) => `[10:00:00.000] [INF] [Primary:S1:P${pid}:T1] A.B.TaskRunner\r\n${m}\r\n\r\n`;
const start = L(1, '配置组 "甲" 加载完成，共1个脚本，开始执行') + L(1, '→ "任务启动！"');
const st = (t) => taskState(parseLog(t), 1);
assert.deepEqual([st(start).running, st(start).group], [true, "甲"]);
assert.equal(st(start + L(1, '任务中断:"取消自动任务"') + L(1, '→ "任务结束"')).running, false);
assert.equal(st(start + L(2, '→ "任务结束"')).running, true, "别的进程的日志不能影响状态");
assert.equal(st(start + L(1, '→ "任务结束"') + L(1, '→ "任务启动！"')).group, null, "一条龙任务不能沿用旧组名");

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
assert.equal(startEvidence("甲", loadedLog, null).evidence, "日志", "官方版没有控制口，照旧看日志");
assert.equal(startEvidence("甲", [], null), null, "冷启动时控制口还连不上，不算失败，接着等");
assert.equal(startEvidence("甲", [], { taskRunning: false }), null, "两边都没有就接着等");
assert.equal(startEvidence("甲", since('配置组 "乙" 加载完成，共1个脚本'), { taskRunning: true, group: "乙", project: "p" }), null, "别的组不算");
assert.match(startEvidence("甲", since("任务启动失败：当前存在正在运行中的独立任务"), { taskRunning: false }).failed, /^任务启动失败/, "失败原因仍从日志取");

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
// 假 BetterGI：每次运行在下一次查状态时结束（hold 时一直跑，直到取消）。bag 是背包，yields 是每条路线实际采到的
function fakeBgi({ bag, yields = {}, fail = [], hold = false, cancelled = null, unreadable = [] }) {
  const game = { bag: { ...bag }, batches: [], ran: [], counts: 0, run: null, hold };
  const begin = (kind, result) => { assert.ok(!game.run?.running, "上一次还没结束"); game.run = { id: (game.run?.id ?? 0) + 1, kind, running: true, cancelled: false, result }; return { id: game.run.id }; };
  const finish = (extra) => { const { result, ...run } = game.run; game.run = { ...run, ...result(), ...extra, running: false }; };
  game.ask = async (operation, data) => {
    switch (operation) {
      case "status":
        if (game.run?.running && !(game.hold && game.run.kind === "pathing")) finish();
        if (game.subscription?.running && ++game.subscription.polls > 1) { game.subscribed(); game.subscription = { id: game.subscription.id, running: false, added: ["矿物"] }; }
        return { taskRunning: !!game.run?.running, run: game.run && (({ result, ...run }) => run)(game.run), subscription: game.subscription };
      case "routes.subscribe": return (game.subscription = { id: 1, running: true, progress: "拉取对象 5/10", polls: 0 });
      case "inventory.count":
        return begin("inventory", () => { game.counts++; return { account: "AAA", items: data.names.map((name) => unreadable.includes(game.counts) ? { name, status: "unreadable" } : name in game.bag ? { name, count: game.bag[name], status: "counted" } : { name, status: "not_found" }) }; });
      case "project.run":
        return begin("pathing", () => {
          game.batches.push(data.routes.length);
          return { results: data.routes.map((name) => {
            game.ran.push(name);
            if (fail.includes(name)) return { name, status: "failed" };
            for (const [item, n] of Object.entries(yields[name] ?? {})) game.bag[item] = (game.bag[item] ?? 0) + n;
            return { name, status: "succeeded" };
          }) };
        });
      case "task.cancel": {
        const wasRunning = !!game.run?.running;
        if (wasRunning) { game.run.result = () => ({ results: cancelled }); finish({ cancelled: true }); }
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

  console.log("逻辑测试全部通过");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
