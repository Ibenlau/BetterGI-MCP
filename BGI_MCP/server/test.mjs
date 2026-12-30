// 端到端测试：node test.mjs（只能在 Windows 上跑）
// 先跑不依赖系统的 test-logic.mjs，再在临时目录里编译一个假的 BetterGI.exe，通过真实 MCP 协议测试，不会碰真正的 BetterGI 或游戏。
// 分成几份：test-harness.mjs 是假程序和客户端，test-actions.mjs、test-scripts.mjs、test-takeover.mjs 是三组用例，都由本文件按顺序跑。
// 控制口由本文件用真实命名管道模拟；BetterGI 侧由分支里的 ControlPipeTests 覆盖。
// 提权停止测的是去掉 -Verb RunAs 的副本，因此不弹 UAC；UAC 这一步本身需要人工验证。
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { controlPipe } from "./control.mjs";
import { testActions } from "./test-actions.mjs";
import { connect, fakeControl, prepareFiles } from "./test-harness.mjs";
import { testScripts } from "./test-scripts.mjs";
import { testTakeover } from "./test-takeover.mjs";

const here = dirname(fileURLToPath(import.meta.url));
// 纯逻辑部分单独成文件，Linux 也能跑；PowerShell 帮手也单独测。两份一起跑，有没过的下面都不跑
await Promise.all(["test-logic.mjs", "test-ps.mjs"].map((name) => new Promise((ok, fail) => {
  spawn(process.execPath, [join(here, name)], { stdio: "inherit" }).once("close", (code) => (code ? fail(new Error(`${name} 没过`)) : ok()));
})));
// 只看得到自己临时目录里的假程序，管道名也带随机后缀：电脑上开着真的 BetterGI，或几份测试同时跑，都互不相干
const { tmp, root, srv, ps, inRoot, build, cleanUp } = prepareFiles();

let server, other, control, child;
try {
  build();

  // --- 协议 ---
  const client = connect(srv, ["--bgi-root", root, "--lab"]), { rpc, call, until, data } = client;
  server = client.server;

  assert.equal((await rpc("initialize", { protocolVersion: "2024-11-05" })).result.protocolVersion, "2024-11-05");
  const { tools } = (await rpc("tools/list")).result;
  assert.equal(tools.length, 44);
  assert.match(tools.find((t) => t.name === "act_sequence").inputSchema.properties.steps.items.properties.pitchDeg.description, /不是绝对角度/, "连着做时也要看得到这条提醒");
  assert.equal((await rpc("no/such")).error.code, -32601);
  assert.equal((await rpc("tools/call", { name: "bgi_start_group", arguments: {} })).error.code, -32602);
  assert.ok(!JSON.stringify(await call("bgi_get_group", { name: "测试组" })).includes("SECRET"), "脚本设置可能含密钥，不能外泄");

  // --- 隔离：另一份 BetterGI 在运行时必须拒绝启动，也不能停掉它 ---
  other = spawn(join(tmp, "other", "BetterGI.exe"), { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 1500));
  assert.deepEqual(data(await call("bgi_status")).otherInstances, [other.pid]);
  assert.match((await call("bgi_start_group", { name: "测试组" })).content[0].text, /已拒绝/);
  assert.match(data(await call("bgi_stop")).message, /本来就没有运行/);
  assert.equal(other.exitCode, null);
  other.kill();
  await new Promise((r) => other.once("exit", r));

  // --- 启动 ---
  assert.equal(data(await call("bgi_status")).betterGI.running, false);
  assert.match((await call("bgi_start_group", { name: "..\\x" })).content[0].text, /不存在/);
  assert.match((await call("bgi_start_group", { name: "禁用组" })).content[0].text, /没有启用/);
  const silent = data(await call("bgi_start_group", { name: "沉默组", waitSeconds: 2 }));
  assert.deepEqual([silent.confirmed, silent.mode], [false, "冷启动"]);
  assert.match(silent.message, /调度组没有启动.*再启动一次/, "连不上时要说清还没启动");
  assert.equal(readFileSync(join(root, "args.txt"), "utf8"), "--lab", "冷启动只打开 BetterGI，不用命令行带上配置组，那样 F12 停不下它");

  // --- 没有控制口（官方版）：没开时用命令行带上配置组打开，靠日志证实；能看状态，但不能在运行中启动或取消 ---
  ps(["-Command", `Get-Process BetterGI | Where-Object { ${inRoot} } | Stop-Process -Force -PassThru | Wait-Process`]);
  writeFileSync(join(root, "BetterGI.dll"), "official");
  const byLog = data(await call("bgi_start_group", { name: "测试组", waitSeconds: 10 }));
  assert.deepEqual([byLog.confirmed, byLog.mode, byLog.evidence], [true, "冷启动", "日志"]);
  assert.equal(readFileSync(join(root, "args.txt"), "utf8"), "--startGroups|测试组|--lab");
  writeFileSync(join(root, "BetterGI.dll"), "ControlPipeServer");
  const unreachable = await call("observe");
  assert.match(unreachable.content[0].text, /连不上 BetterGI/);
  assert.match(unreachable.content[1].text, /^环境问题 E03：/, "报错要带编号和修法");
  assert.match(data(await call("bgi_status")).problem, /E03/);
  const official = data(await call("bgi_status"));
  assert.match(official.betterGI.control, /不可用：.*没有 MCP 控制口/);
  assert.match((await call("bgi_start_group", { name: "测试组" })).content[0].text, /无法让它启动配置组/);
  assert.match((await call("bgi_cancel_task")).content[0].text, /无法取消任务/);

  // --- 控制口 ---
  const sid = JSON.parse(ps(["-File", join(srv, "win.ps1"), "-Action", "procs"])).sid;
  assert.equal(controlPipe(sid, false), `\\\\.\\pipe\\BetterGI.v2.user-${sid}.control.${process.env.BGI_MCP_TEST_PIPE_SUFFIX}`, "测试的管道不能和真的同名");
  const pid = official.betterGI.pid;
  const state = { controlVersion: 1, processId: pid + 1, taskRunning: false };
  const said = (...lines) => lines.map((m) => `[10:00:00.000] [WRN] [Primary:S1:P7:T1] A.B.Log\r\n${m}\r\n\r\n`).join("");
  const sayNow = (text) => appendFileSync(join(root, "log", readdirSync(join(root, "log")).filter((f) => f.endsWith(".log")).sort().pop()), text.replaceAll(":P7:", `:P${pid}:`));
  const run = (name) => execFileSync(join(root, "BetterGI.exe"), ["--startGroups", name]);
  control = await fakeControl(controlPipe(sid, true), {
    status: () => state,
    frame: (request) => { state.frameRequest = request; if (!state.frame) throw Object.assign(new Error("BetterGI 还没有连接游戏"), { code: "game_not_attached" }); return state.frame; },
    act: (action) => { state.action = action; if (state.actError) throw state.actError; return state.act; },
    "task.pause": () => { if (!state.taskRunning) throw Object.assign(new Error("现在没有脚本在运行"), { code: "no_task" }); state.taskPaused = true; return { paused: true }; },
    // 按了继续键，脚本才会往下走
    "task.resume": (request) => { state.taskPaused = false; state.resumeKey = request?.key; if (request?.key) sayNow(said("脚本继续执行...")); return { paused: false }; },
    release: () => ({ wasActing: true, releasedKeys: ["VK_W"] }),
    "group.run": ({ name }) => { if (state.taskRunning) throw Object.assign(new Error("BetterGI 正在执行任务。"), { code: "busy" }); run(name); if (name === "测试组") Object.assign(state, { taskRunning: true, group: name, project: "t" }); },
    "task.cancel": () => { const wasRunning = state.taskRunning; if (!state.stuck) Object.assign(state, { taskRunning: false, group: undefined }); return { wasRunning, stopped: !state.taskRunning }; },
    shutdown: () => { if (state.recordingNow) throw Object.assign(new Error("有一次录制还没全写进去。"), { code: "recording_active" }); if (state.child) throw Object.assign(new Error("桌面分身仍在运行"), { code: "child_session_active" }); setTimeout(() => process.kill(pid), 100); return { wasRunning: false, stopped: true }; },
  });
  assert.match(data(await call("bgi_status")).betterGI.control, /属于另一份/, "进程对不上时不能使用这个控制口");
  assert.match((await call("bgi_cancel_task")).content[0].text, /无法取消任务/);
  assert.ok(control.seen.every((x) => x === "status"), "核对不通过时只允许查询状态");
  state.processId = pid;
  assert.equal(data(await call("bgi_status")).betterGI.control, "可用");
  // 权限档位只转告：新版报告 accessLevel，旧版只有 fullAccess
  state.fullAccess = true;
  assert.deepEqual((({ accessLevel, fullAccess }) => [accessLevel, fullAccess])(data(await call("bgi_status"))), [undefined, true]);
  Object.assign(state, { accessLevel: "partial", fullAccess: false });
  assert.deepEqual((({ accessLevel, fullAccess }) => [accessLevel, fullAccess])(data(await call("bgi_status"))), ["partial", undefined]);
  // 有人值守也只转告，旧版没有这一项
  assert.equal("attended" in data(await call("bgi_status")), false);
  Object.assign(state, { attended: false, recording: { enabled: true, active: true, jobs: [{ session: "S1", running: true, pending: 3 }, { session: "S0", running: false }], unfinished: ["S9"] } });
  assert.deepEqual((({ attended, recording }) => [attended, recording])(data(await call("bgi_status"))), [false, { active: true, processing: ["S1"], unfinished: ["S9"] }]);
  state.commandGroupsAllowed = false;
  state.run = { id: 1, kind: "group", group: "甲", running: false, counts: { total: 2, succeeded: 1, failed: 1, notRun: 0 }, results: [{ name: "a", status: "succeeded" }, { name: "b", status: "failed" }] };
  assert.deepEqual((({ commandGroupsAllowed, lastGroup }) => [commandGroupsAllowed, lastGroup])(data(await call("bgi_status"))), [false, { name: "甲", counts: state.run.counts, notSucceeded: [{ name: "b", status: "failed" }] }]);
  delete state.run; delete state.recording;
  assert.equal("recording" in data(await call("bgi_status")), false);
  assert.equal(data(await call("bgi_cancel_task")).cancelled, false);

  assert.match((await call("bgi_start_group", { name: "失败组", waitSeconds: 5 })).content[0].text, /失败：任务启动失败/);
  const hot = data(await call("bgi_start_group", { name: "测试组", waitSeconds: 10 }));
  assert.deepEqual([hot.confirmed, hot.mode, hot.evidence], [true, "控制口", "控制口状态"], "有控制口时以它的状态为准");
  const running = data(await call("bgi_status"));
  assert.deepEqual([running.task.running, running.task.group, running.task.project], [true, "测试组", "t"]);
  assert.match((await call("bgi_start_group", { name: "测试组" })).content[0].text, /正在执行任务/);

  state.stuck = true;
  assert.match((await call("bgi_cancel_task")).content[0].text, /没有停下/, "没停下不能报成功");
  state.stuck = false;
  assert.equal(data(await call("bgi_cancel_task")).cancelled, true);
  assert.equal(data(await call("bgi_status")).task.running, false);

  // --- 脚本交接 ---
  const asked = said("开始第 3 段", "脚本已暂停，请手动操作游戏", '作者提示："点燃三座火炬"', "完成后按 F10 键继续...");

  assert.match((await call("pause_script")).content[0].text, /没有脚本在运行/);
  data(await call("bgi_start_group", { name: "测试组", waitSeconds: 10 }));
  sayNow(asked);
  assert.match(data(await call("bgi_status")).task.waitingForUser.messages.join(), /点燃三座火炬/);
  assert.equal(data(await call("pause_script")).waitingForUser.key, "F10");
  assert.equal(data(await call("bgi_status")).task.paused, true);
  // 忘了按继续键：脚本没往下走，要如实说
  assert.match(data(await call("resume_script")).warnings.join(), /还在等用户按 F10 键/);
  data(await call("pause_script"));
  const handedBack = data(await call("resume_script", { key: "F10" }));
  assert.deepEqual([handedBack.resumed, handedBack.warnings, state.resumeKey], [true, undefined, "F10"]);
  assert.equal((await rpc("tools/call", { name: "resume_script", arguments: { key: "F12" } })).error?.code, -32602);
  data(await call("bgi_cancel_task"));

  // 启动还在等日志确认时，取消不能被排队挡住
  const waiting = call("bgi_start_group", { name: "沉默组", waitSeconds: 8 });
  const asks = () => control.seen.filter((x) => x === "group.run").length, asksBefore = asks();
  await until(() => asks() > asksBefore);
  await new Promise((r) => setTimeout(r, 500));
  const t0 = Date.now();
  data(await call("bgi_cancel_task"));
  assert.ok(Date.now() - t0 < 4000, "取消被启动阻塞了");
  assert.match(data(await waiting).message, /已取消。.*以 bgi_cancel_task 的结果为准/);

  await testActions({ ...client, control, state, pid });
  await testScripts({ ...client, root, control, state });
  await testTakeover({ srv, root, control, state, said, sayNow });

  // 接手时附上当前画面；看图模式从命令行一路带到控制口
  state.taskRunning = true;
  assert.deepEqual((await call("pause_script")).content.map((c) => c.type), ["text", "image", "text"]);
  Object.assign(state, { taskRunning: false, taskPaused: false });
  process.env.TEMP = process.env.TMP = tmp;
  for (const mode of ["small", "file", "off"]) {
    const other = connect(srv, ["--bgi-root", root, "--lab", "--image-mode", mode]);
    const [first] = (await other.call("observe", {})).content;
    if (mode === "small") {
      assert.deepEqual([first.type, state.frameRequest.maxWidth, state.frameRequest.smallImage], ["image", 960, true]);
      state.act = { completed: true, details: {}, frames: [] };
      await other.call("jump", {});
      assert.equal(state.action.smallImage, true);
    } else if (mode === "file") assert.equal(readFileSync(JSON.parse(first.text).imageFile).toString("base64"), state.frame.image);
    // 脚本停下时附的那张也照这个模式给
    state.frameRequest = null;
    other.data(await other.call("run_script", { name: "自动钓鱼" }));
    const [, picture, ...rest] = (await other.call("script_status", { waitSeconds: 20 })).content;
    assert.deepEqual([picture.type, rest.length, state.frameRequest.maxWidth], mode === "small" ? ["image", 1, 960] : ["text", mode === "file" ? 1 : 0, 1536], mode);
    if (mode === "file") assert.ok(existsSync(JSON.parse(picture.text).imageFile));
    other.server.stdin.end();
  }

  // --- 截图 ---
  const shot = await call("bgi_screenshot", { target: "bettergi", maxWidth: 400 });
  assert.equal(shot.content[0].type, "image", JSON.stringify(shot).slice(0, 300));
  const jpg = Buffer.from(shot.content[0].data, "base64");
  assert.equal(jpg.readUInt16BE(0), 0xffd8);
  assert.ok(!shot.content[1].text.includes("警告"), shot.content[1].text);
  // 假窗口不支持高 DPI，固定 640x360；尺寸偏大说明截图四周混进了黑边
  const size = JSON.parse(shot.content[1].text);
  assert.deepEqual([size.windowWidth, size.windowHeight], [640, 360]);
  if (process.env.KEEP_SHOT) writeFileSync(process.env.KEEP_SHOT, jpg);

  // 文件夹搬走、原处留了目录链接：Windows 报的是真实路径，--bgi-root 还是链接，不能当成另一份
  const linked = join(tmp, "链接"), viaLink = (symlinkSync(root, linked, "junction"), connect(srv, ["--bgi-root", linked, "--lab"]));
  const throughLink = data(await viaLink.call("bgi_status"));
  assert.deepEqual([throughLink.betterGI.control, throughLink.otherInstances], ["可用", undefined]);
  const linkShot = await viaLink.call("bgi_screenshot", { target: "bettergi", maxWidth: 200 });
  assert.equal(linkShot.content[0].type, "image", JSON.stringify(linkShot).slice(0, 300));
  viaLink.server.stdin.end();
  unlinkSync(linked);

  // 游戏窗口截不到时改用 BetterGI 的截图器（这里没有假游戏窗口，必定截不到）
  const game = await call("bgi_screenshot", { target: "game" });
  assert.equal(game.content[0].data, state.frame.image, JSON.stringify(game).slice(0, 300));
  assert.equal(state.frameRequest.grid, false);

  // --- 停止 ---
  state.child = true;
  assert.match((await call("bgi_stop")).content[0].text, /桌面分身仍在运行/, "BetterGI 拒绝退出时不能改用强制关闭");
  assert.equal(data(await call("bgi_status")).betterGI.pid, pid);
  state.child = false;
  state.recordingNow = true;
  assert.match((await call("bgi_stop")).content[0].text, /有一次录制还没全写进去.*先用 record_script 的 stop.*腾出空间/, "录制的原因照原文带到");
  const small = connect(srv, ["--bgi-root", root, "--lab", "--profile", "compact"]);
  const smallSays = (await small.call("bgi_stop")).content[0].text;
  assert.match(smallSays, /有一次录制还没全写进去.*“MCP”页点“结束并保存”.*腾出空间.*重新整理/);
  assert.doesNotMatch(smallSays, /record_script|stop|rebuild/, "精简档没有录制工具，不能叫 AI 去用");
  small.server.stdin.end();
  state.recordingNow = false;
  const viaControl = data(await call("bgi_stop"));
  assert.deepEqual([viaControl.pids, viaControl.method], [[pid], "控制口"]);
  assert.equal(data(await call("bgi_status")).betterGI.running, false);
  control.close();

  // --- 没有控制口时提权停止。等 BetterGI 打开时取消，之后就不能再启动配置组 ---
  const opening = call("bgi_start_group", { name: "沉默组", waitSeconds: 40 });
  while (!data(await call("bgi_status")).betterGI.running) await new Promise((r) => setTimeout(r, 100));
  while (!/已取消启动/.test(data(await call("bgi_cancel_task")).message)) await new Promise((r) => setTimeout(r, 100));
  assert.match(data(await opening).message, /已取消，调度组没有启动/);
  const pid2 = data(await call("bgi_status")).betterGI.pid;
  const wrong = JSON.parse(ps(["-File", join(srv, "win.ps1"), "-Action", "stop", "-Exe", join(root, "BetterGI.exe"), "-Targets", `${pid2}:123`]));
  assert.equal(wrong.exitCode, 3, "启动时刻不符的进程不能动");
  assert.equal(data(await call("bgi_status")).betterGI.pid, pid2);
  const elevated = data(await call("bgi_stop"));
  assert.deepEqual([elevated.pids, elevated.method], [[pid2], "提权关闭"]);
  assert.equal(data(await call("bgi_status")).betterGI.running, false);

  // --- 冷启动：先打开 BetterGI，等控制口能用，再经控制口启动配置组 ---
  const cold = call("bgi_start_group", { name: "测试组", waitSeconds: 50 });
  while (!(state.processId = data(await call("bgi_status")).betterGI.pid)) await new Promise((r) => setTimeout(r, 100));
  let tries = 0;
  control = await fakeControl(controlPipe(sid, true), {
    status: () => state,
    act: (action) => { state.action = action; return new Promise(() => {}); },
    "group.run": ({ name }) => { if (!tries++) throw Object.assign(new Error("界面没有响应"), { code: "not_ready" }); Object.assign(state, { taskRunning: true, group: name, project: "t" }); },
  });
  const started = data(await cold);
  assert.deepEqual([started.confirmed, started.mode, started.evidence, tries], [true, "冷启动", "控制口状态", 2], "界面还没准备好时再试一次");
  assert.equal(readFileSync(join(root, "args.txt"), "utf8"), "--lab");
  Object.assign(state, { taskRunning: false, group: undefined, project: undefined });

  // --- 用户选了桌面分身：只连分身，断了就报错，绝不退回主桌面 ---
  const host = control, choice = join(root, "User", "mcp-desktop.json");
  const askedOf = (c) => c.seen.filter((x) => x !== "status").length, before = askedOf(host), launchedWith = readFileSync(join(root, "args.txt"), "utf8");
  writeFileSync(choice, '{"child":true}');
  const gone = data(await call("bgi_status"));
  assert.match(gone.betterGI.control, /连不上桌面分身/);
  assert.match(gone.problem, /E18/);
  for (const [tool, args] of [["move", { direction: "forward", seconds: 1 }], ["observe", {}], ["bgi_screenshot", {}], ["bgi_start_group", { name: "测试组" }], ["bgi_cancel_task", {}], ["bgi_stop", {}]]) {
    const refused = await call(tool, args);
    assert.match(refused.content.map((x) => x.text).join(" "), /连不上桌面分身.*E18/s, `${tool} 要照实报分身连不上`);
  }
  assert.equal(askedOf(host), before, "分身连不上时，主桌面那份不能收到任何操作");
  const childState = { ...state, taskRunning: false, childSession: true, sessionId: 99 }, acted = [];
  let lost = false;
  child = await fakeControl(controlPipe(sid, true, true), {
    status: () => childState,
    act: (action) => { if (lost) throw Object.assign(new Error("没有任何窗口在最前面"), { code: "no_foreground" }); acted.push(action.kind); return { completed: true, details: {}, frames: [] }; },
    "inventory.count": () => { childState.run = { id: 9, kind: "inventory", running: false, problem: "模拟键鼠消息发送失败！常见原因：你未以管理员权限运行程序" }; return { id: 9 }; },
    release: () => ({ wasActing: false, releasedKeys: [] }),
    "task.cancel": () => { acted.push("cancel"); return { wasRunning: true, stopped: true }; },
  });
  assert.equal(data(await call("bgi_status")).desktop, "child");
  await call("move", { direction: "forward", seconds: 1 });
  assert.deepEqual([acted, askedOf(host)], [["move"], before], "动作只到分身");
  // 主桌面那份关掉了操控，后来才打开的分身也不能动
  state.actionsAllowed = false;
  await new Promise((r) => setTimeout(r, 2100));
  assert.match((await call("move", { direction: "forward", seconds: 1 })).content.map((x) => x.text).join(" "), /主桌面.*E10/s);
  assert.deepEqual([acted.length, data(await call("bgi_status")).actionsAllowed], [1, false]);
  delete state.actionsAllowed;
  // 刚核对过，主桌面那份就没了：游戏那边只会说没有权限、没有窗口，要换成真正的原因
  await call("move", { direction: "forward", seconds: 1 });
  acted.pop();
  host.close();
  lost = true;
  assert.match((await call("move", { direction: "forward", seconds: 1 })).content.map((x) => x.text).join(" "), /主桌面的 BetterGI 没有打开.*E18/s);
  lost = false;
  const again = await fakeControl(controlPipe(sid, true), host.handlers);
  await call("move", { direction: "forward", seconds: 1 });
  acted.pop();
  again.close();
  await call("count_items", { names: ["风车菊"] });
  assert.match(data(await call("script_status", { waitSeconds: 5 })).reason, /主桌面的 BetterGI 没有打开.*E18/s);
  // 主桌面那份没开着：不能操控，但一定停得下来
  await new Promise((r) => setTimeout(r, 2100));
  assert.match((await call("move", { direction: "forward", seconds: 1 })).content[0].text, /主桌面的 BetterGI 没有打开/);
  assert.equal(data(await call("bgi_cancel_task")).cancelled, true);
  assert.deepEqual(acted, ["move", "cancel"]);
  control = await fakeControl(controlPipe(sid, true), host.handlers);
  child.close();
  await new Promise((r) => setTimeout(r, 2100));
  assert.match((await call("move", { direction: "forward", seconds: 1 })).content[0].text, /连不上桌面分身/, "中途断开也不退回");
  assert.deepEqual([askedOf(host), askedOf(control), readFileSync(join(root, "args.txt"), "utf8")], [before, 0, launchedWith], "也不能替用户打开 BetterGI");
  rmSync(choice);
  assert.equal(data(await call("bgi_status")).betterGI.control, "可用", "改回主桌面马上生效");

  // --- 客户端退出：进行中的动作要断开，服务端自己也要退出 ---
  state.action = null;
  call("move", { direction: "forward", seconds: 5 });
  await until(() => state.action);
  assert.equal(state.action.frameId, undefined, "BetterGI 重启后不能再用旧帧号");
  const closedBefore = control.closed;
  server.stdin.end();
  await until(() => control.closed > closedBefore && server.exitCode !== null);
  console.log("全部通过");
} finally {
  server?.stdin.end();
  other?.kill();
  control?.close();
  child?.close();
  await cleanUp();
}
