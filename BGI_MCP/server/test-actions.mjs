// test.mjs 的一部分：观察画面和动作工具。t 是 test.mjs 传来的假 BetterGI 和 MCP 客户端，不能单独跑。
import assert from "node:assert/strict";

export async function testActions({ server, control, state, pid, rpc, call, data, until, lastId }) {
  // --- 观察画面 ---
  assert.match((await call("observe")).content[0].text, /还没有连接游戏/);
  state.frame = { frameId: 5, ageMs: 30, foreground: true, taskRunning: false, gameWidth: 1920, gameHeight: 1080, frameSeconds: [0], mimeType: "image/jpeg",
    image: "QUJD".repeat(200000), state: { scene: "world", yawDeg: 137.5, interactPrompt: null, activeCharacter: null, blank: false } };
  const view = await call("observe");
  assert.deepEqual(state.frameRequest, { grid: true, maxWidth: 1536, frames: 1, seconds: 0 });
  assert.deepEqual([view.content[0].type, view.content[0].mimeType, view.content[0].data.length], ["image", "image/jpeg", 800000]);
  assert.deepEqual(JSON.parse(view.content[1].text), { frameId: 5, ageMs: 30, foreground: true, taskRunning: false, scene: "world", yawDeg: 137.5, interactPrompt: null, activeCharacter: null });
  Object.assign(state.frame, { foreground: false, gameWidth: 2560, gameHeight: 1440, frameSeconds: [0, 1], state: { scene: "unknown", blank: true } });
  const sequence = JSON.parse((await call("observe_sequence", { seconds: 1, frames: 2, region: [0, 100, 500, 600], grid: false })).content[1].text);
  assert.deepEqual(state.frameRequest, { grid: false, maxWidth: 1920, frames: 2, seconds: 1, region: [0, 100, 500, 600] });
  assert.deepEqual([sequence.frameSeconds, sequence.region, sequence.yawDeg, sequence.warnings.length], [[0, 1], [0, 100, 500, 600], null, 3]);
  assert.match(sequence.warnings.join(), /E07.*E01/s, "窗口不在前台、分辨率不对都带编号");
  // 动作和截图的参数由控制口检查，这里只提醒写错的参数名；控制口的提醒也要带回来
  state.frame.warnings = ["maxWidth 已改成 1920"];
  const odd = await call("observe", { gird: true });
  assert.match(JSON.parse(odd.content.at(-1).text).warnings[0], /没有 gird 这个参数/);
  assert.ok(JSON.parse(odd.content[1].text).warnings.includes("maxWidth 已改成 1920"));
  delete state.frame.warnings;

  // --- 动作 ---
  const frame = { ...state.frame, frameId: 8, foreground: true, gameWidth: 1920, gameHeight: 1080, image: "QUJD", state: { scene: "world", yawDeg: 90, blank: false } };
  state.act = { completed: true, details: { yawBefore: 60, yawAfter: 90, yawErrorDeg: 0.2 }, frames: [{ label: "after", frame }] };
  const asked = control.seen.length;
  await call("observe");
  const look = await call("look", { turnDeg: 30 });
  assert.ok(control.seen.slice(asked).filter((x) => x === "status").length < 2, "刚核对过连着的是哪一份，紧接着的不用再问");
  assert.deepEqual(state.action, { kind: "look", turnDeg: 30, frameId: 5 }, "要带上模型最后看到的帧号");
  assert.deepEqual(JSON.parse(look.content[0].text), { completed: true, yawBefore: 60, yawAfter: 90, yawErrorDeg: 0.2 });
  assert.deepEqual([look.content[1].type, JSON.parse(look.content[2].text).when], ["image", "动作之后"]);

  // 快没血、没换人却换了角色：各提醒一次。自己换的不提醒
  const step = async (name, args, seen) => {
    state.act = { completed: true, details: {}, frames: [{ label: "after", frame: { ...frame, state: { ...frame.state, ...seen } } }] };
    return JSON.parse((await call(name, args)).content.at(-1).text);
  };
  assert.equal((await step("jump", {}, { activeCharacter: 1 })).warnings, undefined);
  const low = await step("jump", {}, { activeCharacter: 1, lowHealth: true });
  assert.ok(low.lowHealth && /变红.*teleport statue/.test(low.warnings.join()));
  assert.equal((await step("jump", {}, { activeCharacter: 1, lowHealth: true })).warnings, undefined, "说过一次就不再重复");
  assert.match((await step("jump", {}, { activeCharacter: 2 })).warnings.join(), /从 1 号变成了 2 号/);
  assert.equal((await step("switch_character", { slot: 3 }, { activeCharacter: 3 })).warnings, undefined);

  state.act = { completed: false, stopReason: "focus_lost", details: {}, frames: [{ label: "before_release", frame }, { label: "after_shot", frame }] };
  const shotResult = await call("aim_shot", { x: 600, y: 400 });
  assert.equal(state.action.frameId, 8, "动作返回的画面也算看过");
  assert.equal(shotResult.content.filter((x) => x.type === "image").length, 2);
  assert.match(JSON.parse(shotResult.content[0].text).note, /点一下游戏窗口/);

  // 自动战斗、传送、松手
  state.act = { completed: false, stopReason: "failed", details: { problem: "传送失败" }, frames: [{ label: "after", frame: { ...frame, state: { ...frame.state, motion: "climb" } } }] };
  const teleport = await call("teleport", { to: "statue" });
  assert.deepEqual(state.action, { kind: "teleport", to: "statue", frameId: 8 });
  assert.equal(JSON.parse(teleport.content[0].text).problem, "传送失败");
  assert.equal(JSON.parse(teleport.content[2].text).motion, "climb");
  await call("fight", { seconds: 15 });
  assert.deepEqual(state.action, { kind: "fight", seconds: 15, frameId: 8 });
  await call("act_sequence", { steps: [{ action: "drop" }, { action: "wait", seconds: 1 }] });
  assert.equal(state.action.steps[0].kind, "drop");

  // 调时间、连着做几个动作
  state.act = { completed: true, details: { timeSet: null }, frames: [{ label: "clock", frame }, { label: "after", frame }] };
  const clock = await call("set_time", { hour: 7 });
  assert.deepEqual(state.action, { kind: "set_time", hour: 7, frameId: 8 });
  assert.equal(JSON.parse(clock.content[0].text).timeSet, null, "没看清不能变成别的值");
  assert.match(JSON.parse(clock.content[2].text).when, /时钟页/);
  state.act = { completed: false, stopReason: "step_rejected", details: { steps: [{ kind: "cast", completed: true }, { kind: "attack", completed: false, problem: "当前界面是 dialog" }], skipped: 1 }, frames: [{ label: "after", frame }] };
  const steps = await call("act_sequence", { steps: [{ action: "cast", skill: "skill" }, { action: "attack" }, { action: "wait", seconds: 0.5 }] });
  assert.deepEqual(state.action, { kind: "sequence", steps: [{ kind: "cast", skill: "skill" }, { kind: "attack" }, { kind: "wait", seconds: 0.5 }], frameId: 8 });
  assert.match(JSON.parse(steps.content[0].text).note, /后面的没有做/);

  state.actError = Object.assign(new Error("用户已急停"), { code: "user_stopped" });
  const refused = await call("move", { direction: "forward" });
  assert.deepEqual([refused.isError, refused.content[0].text], [true, "失败：用户已急停"]);
  state.actError = null;
  // 其余工具在这里检查：数值截断并提醒，缺参数或名称不对才拒绝
  const clamped = await call("bgi_log", { lines: 9999 });
  assert.match(clamped.content.at(-1).text, /已把 9999 改成 300/);
  for (const [name, bad] of [["bgi_get_group", {}], ["bgi_screenshot", { target: "desktop" }], ["bgi_log", { date: "../x" }]])
    assert.equal((await rpc("tools/call", { name, arguments: bad })).error?.code, -32602, name + JSON.stringify(bad));

  // 动作进行中：release_all 不被挡住；客户端取消时必须断开连接，BetterGI 据此抬键
  let finish;
  state.act = new Promise((r) => { finish = r; });
  state.action = null;
  let replied = false;
  call("move", { direction: "forward", seconds: 5 }).then(() => { replied = true; });
  const moveId = lastId();
  await until(() => state.action);
  assert.deepEqual(data(await call("release_all")).releasedKeys, ["VK_W"]);
  const closed = control.closed;
  server.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: moveId } }) + "\n");
  await until(() => control.closed > closed);
  finish({});
  await call("release_all");
  assert.equal(replied, false, "已取消的请求不应再回复");

  // 截图中途取消也要断开；客户端没收到的画面不算看过，下个动作仍带原来的帧号
  const takeFrame = control.handlers.frame;
  for (const tool of ["observe", "observe_sequence"]) {
    state.frame.frameId = 20;
    control.handlers.frame = takeFrame;
    await call(tool);
    let deliver;
    state.frameRequest = null;
    control.handlers.frame = async (request) => { state.frameRequest = request; await new Promise((r) => { deliver = r; }); return { ...state.frame, frameId: 21 }; };
    call(tool);
    const viewId = lastId();
    await until(() => state.frameRequest);
    const before = control.closed;
    server.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: viewId } }) + "\n");
    await until(() => control.closed > before);
    deliver();
    state.act = { completed: true, details: {}, frames: [] };
    await call("look", { turnDeg: 10 });
    assert.equal(state.action.frameId, 20, tool);
  }
  control.handlers.frame = takeFrame;

  state.processId = pid + 1;
  await new Promise((r) => setTimeout(r, 2100)); // 刚核对过的两秒内不再核对，换一份 BetterGI 光启动就不止两秒
  assert.match((await call("observe")).content[0].text, /另一份 BetterGI/, "不能看别的 BetterGI 的画面");
  state.processId = pid;
}
