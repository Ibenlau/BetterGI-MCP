// test-logic.mjs 的一部分：启动配置组。也能单独跑：node test-group-start.mjs
import assert from "node:assert/strict";
import { ControlError } from "./control.mjs";
import { createGroupStarter } from "./group-start.mjs";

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
  // 从收到请求到有结果，采集和脚本都不能插进来；已经取消的不算
  const busy = [], { starter: idle } = await attempt({ running: true }, { prepare: async (s) => { busy.push(s.isStarting()); } });
  await attempt({}, { prepare: async (s) => { s.cancel(); busy.push(s.isStarting()); } });
  assert.deepEqual([...busy, idle.isStarting()], [true, false, false]);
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
