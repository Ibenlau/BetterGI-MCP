// 不依赖 Windows 的逻辑测试：node test-logic.mjs
// 只用 Node 自带模块，Linux、Windows 都能跑；test.mjs 开头会顺带跑一遍。
// 日志解析、挑路线、刷新时间是纯函数；采集调度用临时目录加假的 ask 跑完整的 gather 流程，不走管道。
// 真实协议（MCP 工具、命名管道、假 BetterGI.exe）仍由 test.mjs 测。
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseLog, taskState, waitingForUser } from "./bgi.mjs";
import { createScripts, labelledCount, pickBatch, pickRoute, refreshAt } from "./scripts.mjs";

// --- 日志解析 ---
const L = (pid, m) => `[10:00:00.000] [INF] [Primary:S1:P${pid}:T1] A.B.TaskRunner\r\n${m}\r\n\r\n`;
const start = L(1, '配置组 "甲" 加载完成，共1个脚本，开始执行') + L(1, '→ "任务启动！"');
const st = (t) => taskState(parseLog(t), 1);
assert.deepEqual([st(start).running, st(start).group], [true, "甲"]);
assert.equal(st(start + L(1, '任务中断:"取消自动任务"') + L(1, '→ "任务结束"')).running, false);
assert.equal(st(start + L(2, '→ "任务结束"')).running, true, "别的进程的日志不能影响状态");
assert.equal(st(start + L(1, '→ "任务结束"') + L(1, '→ "任务启动！"')).group, null, "一条龙任务不能沿用旧组名");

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
function fakeBgi({ bag, yields = {}, fail = [], hold = false, cancelled = null }) {
  const game = { bag: { ...bag }, batches: [], ran: [], counts: 0, run: null, hold };
  const begin = (kind, result) => { assert.ok(!game.run?.running, "上一次还没结束"); game.run = { id: (game.run?.id ?? 0) + 1, kind, running: true, cancelled: false, result }; return { id: game.run.id }; };
  const finish = (extra) => { const { result, ...run } = game.run; game.run = { ...run, ...result(), ...extra, running: false }; };
  game.ask = async (operation, data) => {
    switch (operation) {
      case "status":
        if (game.run?.running && !(game.hold && game.run.kind === "pathing")) finish();
        return { taskRunning: !!game.run?.running, run: game.run && (({ result, ...run }) => run)(game.run) };
      case "inventory.count":
        return begin("inventory", () => { game.counts++; return { account: "AAA", items: data.names.map((name) => name in game.bag ? { name, count: game.bag[name], status: "counted" } : { name, count: null, status: "not_found" }) }; });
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
  for (const path of routes) {
    const f = join(root, "User", "AutoPathing", path);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, JSON.stringify({ info: {}, positions: [] }));
  }
  const game = fakeBgi(options);
  const scripts = createScripts(root, { ask: game.ask, gameProcess: async () => "YuanShen" });
  const recorded = () => { try { return Object.keys(JSON.parse(readFileSync(join(root, "User", "McpRoutes.json"), "utf8")).accounts.AAA); } catch { return []; } };
  return { game, scripts, recorded };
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

  // 没标数量：先跑一条，按实际采到的估后面要几条
  const M = [1, 2, 3, 4].map((i) => join("食材与炼金", "松茸", "甲", `松茸${i}.json`));
  t = setup(M, { bag: { 松茸: 0 }, yields: Object.fromEntries(M.map((f) => [f, { 松茸: 4 }])) });
  got = await gather(t.scripts, { material: "松茸", amount: 11 });
  assert.deepEqual([got.state, got.gained, t.game.batches, t.game.counts], ["done", 12, [1, 2], 3]);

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

  console.log("逻辑测试全部通过");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
