// 端到端测试：node test.mjs（只能在 Windows 上跑）
// 先跑不依赖系统的 test-logic.mjs，再在临时目录里编译一个假的 BetterGI.exe，通过真实 MCP 协议测试，不会碰真正的 BetterGI 或游戏。
// 控制口由本文件用真实命名管道模拟；BetterGI 侧由分支里的 ControlPipeTests 覆盖。
// 提权停止测的是去掉 -Verb RunAs 的副本，因此不弹 UAC；UAC 这一步本身需要人工验证。
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createServer } from "node:net";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { controlPipe } from "./control.mjs";

const here = dirname(fileURLToPath(import.meta.url));
// 纯逻辑部分单独成文件，Linux 也能跑；失败时 execFileSync 抛错，下面的都不跑
execFileSync(process.execPath, [join(here, "test-logic.mjs")], { stdio: "inherit" });
if (execFileSync("tasklist", ["/FI", "IMAGENAME eq BetterGI.exe", "/NH"], { encoding: "latin1" }).includes("BetterGI.exe")) {
  console.error("电脑上有 BetterGI 在运行，会和测试里的假程序混在一起。请先退出它再跑。");
  process.exit(3); // 3：现在跑不了，不是没过，tools/check.mjs 靠它区分
}
const tmp = mkdtempSync(join(tmpdir(), "bgi-mcp-test-"));
const root = join(tmp, "假 BetterGI's dir"); // 故意带中文、空格和单引号
const srv = join(tmp, "server");
const ps = (args) => execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", ...args], { encoding: "utf8" });

const FAKE = `
using System; using System.IO; using System.Text; using System.Drawing; using System.Diagnostics; using System.Windows.Forms;
static class P { [STAThread] static void Main(string[] a) {
  var me = Process.GetCurrentProcess(); Process main = null;
  foreach (var p in Process.GetProcessesByName("BetterGI")) try { if (p.Id != me.Id && p.MainModule.FileName == me.MainModule.FileName) main = p; } catch {}
  int pid = (main ?? me).Id;
  var log = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "log", "better-genshin-impact" + DateTime.Now.ToString("yyyyMMdd") + ".log");
  Action<string,string> w = (s, m) => File.AppendAllText(log, "[" + DateTime.Now.ToString("HH:mm:ss.fff") + "] [INF] [Primary:S1:P" + pid + ":T1] X." + s + "\\r\\n" + m + "\\r\\n\\r\\n", new UTF8Encoding(false));
  File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "args.txt"), string.Join("|", a));
  if (a.Length >= 2 && a[0] == "--startGroups") {
    if (a[1] == "失败组") w("TaskRunner", "任务启动失败：当前存在正在运行中的独立任务，请不要重复执行任务！");
    else if (a[1] != "沉默组") { w("ScriptService", "配置组 \\"" + a[1] + "\\" 加载完成，共1个脚本，开始执行"); w("TaskRunner", "→ \\"任务启动！\\""); }
  }
  if (main != null) return;
  var f = new Form { Text = "fake", Width = 640, Height = 360, BackColor = Color.Teal };
  f.Controls.Add(new Label { Text = "MCP TEST", ForeColor = Color.White, Font = new Font("Arial", 40), AutoSize = true, Top = 100, Left = 100 });
  Application.Run(f);
} }`;

/** 模拟 BetterGI 的控制口，行为由 handlers 决定；handlers 抛出的 code/message 作为业务失败返回。 */
function fakeControl(name, handlers) {
  const seen = [];
  const srv = createServer((socket) => {
    let buf = Buffer.alloc(0);
    socket.on("error", () => {});
    socket.on("close", () => { srv.closed++; });
    socket.on("data", async (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length < 5 || buf.length < 5 + buf.readUInt32LE()) return;
      assert.equal(buf[4], 1);
      const req = JSON.parse(buf.toString("utf8", 5));
      assert.equal(req.version, 2);
      seen.push(req.operation);
      let res;
      try { res = { success: true, data: await handlers[req.operation](req.data) ?? {} }; }
      catch (e) { res = { success: false, errorCode: e.code, errorMessage: e.message }; }
      const body = Buffer.from(JSON.stringify({ version: 2, requestId: req.requestId, operation: "response", ...res }));
      const head = Buffer.alloc(5); head.writeUInt32LE(body.length); head[4] = 1;
      // 故意拆成两段，验证客户端能拼包
      socket.write(Buffer.concat([head, body.subarray(0, 7)]));
      setTimeout(() => socket.write(body.subarray(7)), 20);
    });
  });
  return new Promise((ok, fail) => { srv.once("error", fail); srv.listen(name, () => ok(Object.assign(srv, { seen, handlers, closed: 0 }))); });
}

let server, other, control;
try {
  mkdirSync(join(root, "log"), { recursive: true });
  mkdirSync(join(root, "User", "ScriptGroup"), { recursive: true });
  for (const [name, status] of [["测试组", "Enabled"], ["失败组", "Enabled"], ["沉默组", "Enabled"], ["禁用组", "Disabled"]])
    writeFileSync(join(root, "User", "ScriptGroup", `${name}.json`), JSON.stringify({ name, projects: [{ index: 1, name: "t", status, jsScriptSettingsObject: { key: "SECRET" } }] }));
  writeFileSync(join(tmp, "fake.cs"), "﻿" + FAKE);
  writeFileSync(join(tmp, "build.ps1"), "param($src,$out) Add-Type -Path $src -OutputAssembly $out -OutputType WindowsApplication -ReferencedAssemblies System.Windows.Forms,System.Drawing");
  ps(["-File", join(tmp, "build.ps1"), join(tmp, "fake.cs"), join(tmp, "BetterGI.exe")]);
  cpSync(join(tmp, "BetterGI.exe"), join(root, "BetterGI.exe"));
  mkdirSync(join(tmp, "other", "log"), { recursive: true });
  cpSync(join(tmp, "BetterGI.exe"), join(tmp, "other", "BetterGI.exe"));
  cpSync(here, srv, { recursive: true });
  cpSync(join(here, "..", "setup"), join(tmp, "setup"), { recursive: true }); // 修法的四语文案在那边
  const helper = readFileSync(join(srv, "win.ps1"), "utf8");
  assert.ok(helper.includes(" -Verb RunAs"));
  writeFileSync(join(srv, "win.ps1"), helper.replace(" -Verb RunAs", ""));

  // --- 协议 ---
  server = spawn(process.execPath, [join(srv, "server.mjs"), "--bgi-root", root, "--lab"], { stdio: ["pipe", "pipe", "inherit"] });
  const pending = new Map();
  let id = 0;
  createInterface({ input: server.stdout }).on("line", (l) => { const m = JSON.parse(l); pending.get(m.id)?.(m); });
  const rpc = (method, params) => new Promise((r) => { pending.set(++id, r); server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
  const call = async (name, args) => (await rpc("tools/call", { name, arguments: args })).result;
  const until = async (condition) => { for (const end = Date.now() + 15000; !condition();) { assert.ok(Date.now() < end, "等待超时"); await new Promise((r) => setTimeout(r, 10)); } };
  const data = (r) => { assert.ok(!r.isError, r.content[0].text); return JSON.parse(r.content[0].text); };

  assert.equal((await rpc("initialize", { protocolVersion: "2024-11-05" })).result.protocolVersion, "2024-11-05");
  const { tools } = (await rpc("tools/list")).result;
  assert.equal(tools.length, 44, "43 个，加上 --lab 才有的 follow_guide");
  assert.ok(!tools.some((t) => t.name.startsWith("account_")), "AI 切号默认关闭");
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
  ps(["-Command", `Get-Process BetterGI | Where-Object { $_.Path -eq '${join(root, "BetterGI.exe").replaceAll("'", "''")}' } | Stop-Process -Force -PassThru | Wait-Process`]);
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
  assert.equal(controlPipe(sid, false), `\\\\.\\pipe\\BetterGI.v2.user-${sid}.control`);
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
  const look = await call("look", { turnDeg: 30 });
  assert.deepEqual(state.action, { kind: "look", turnDeg: 30, frameId: 5 }, "要带上模型最后看到的帧号");
  assert.deepEqual(JSON.parse(look.content[0].text), { completed: true, yawBefore: 60, yawAfter: 90, yawErrorDeg: 0.2 });
  assert.deepEqual([look.content[1].type, JSON.parse(look.content[2].text).when], ["image", "动作之后"]);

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
  const moveId = id;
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
    const viewId = id;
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
  assert.match((await call("observe")).content[0].text, /另一份 BetterGI/, "不能看别的 BetterGI 的画面");
  state.processId = pid;

  // --- 现成脚本 ---
  const route = (path, actions = []) => { const f = join(root, "User", "AutoPathing", path); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify({ info: {}, positions: actions.map((action) => ({ action })) })); };
  assert.match(data(await call("find_scripts", { query: "风车菊" })).message, /还没有安装任何路线/);
  assert.match((await call("gather", { material: "风车菊", amount: 5 })).content[0].text, /还没有安装任何路线/);
  const A = "地方特产\\蒙德\\风车菊\\甲", B = "地方特产\\蒙德\\风车菊\\乙";
  for (const n of [3, 12, 8]) route(join(A, `${n}-风车菊-${n}个.json`));
  route(join(B, "1-风车菊-30个.json"), ["anemo_collect"]);
  route("地方特产\\璃月\\清心\\甲\\1-清心-5个.json");
  route("食材与炼金\\晶蝶\\甲\\1-晶蝶-4个.json");
  route("食材与炼金\\苹果\\甲\\苹果1.json"); route("食材与炼金\\苹果\\甲\\苹果2.json"); route("食材与炼金\\苹果\\甲\\苹果3.json"); route("食材与炼金\\苹果\\甲\\苹果4.json");
  const js = join(root, "User", "JsScript", "Fishing");
  mkdirSync(js, { recursive: true });
  writeFileSync(join(js, "manifest.json"), JSON.stringify({ name: "自动钓鱼", description: "钓鱼", settings_ui: "settings.json" }));
  writeFileSync(join(js, "settings.json"), JSON.stringify([{ name: "area", type: "select", label: "地区", options: ["蒙德"], default: "蒙德" }, { type: "separator" }]));

  const found = data(await call("find_scripts", { query: "风车菊 蒙德" }));
  assert.deepEqual(found.routes.map((r) => [r.folder, r.total, r.notRefreshed]), [[B, 1, 0], [A, 3, 0]].sort((x, y) => x[0].localeCompare(y[0], "zh")));
  assert.deepEqual(found.routes.find((r) => r.folder === B).files[0].needs, ["风元素角色"]);
  assert.deepEqual(data(await call("find_scripts", { query: "钓鱼" })).scripts[0].settings, [{ name: "area", type: "select", label: "地区", options: ["蒙德"], default: "蒙德" }]);
  assert.match(data(await call("find_scripts", { query: "没有的东西" })).message, /没有匹配的/);

  // 模拟 BetterGI：一次运行要查两回状态才结束。bag 是背包，yields 是每条路线实际采到的
  const game = { bag: {}, yields: {}, fail: new Set(), unknown: new Set(), ran: [], batches: [], counts: 0, hold: false, account: "AAA" };
  const begin = (kind, finishRun) => { if (game.stopped) throw Object.assign(new Error("用户已急停，没有运行"), { code: "user_stopped" }); assert.ok(!state.run?.running, "上一次还没结束"); state.run = { id: (state.run?.id ?? 0) + 1, kind, running: true, cancelled: false }; state.taskRunning = true; state.polls = 0; state.finishRun = finishRun; return state.run; };
  // 和真的一样：路线跑完，由 BetterGI 记在最近认出的账号下
  const recordRoutes = (results = []) => {
    const file = join(root, "User", "McpRoutes.json"), book = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { accounts: {} };
    for (const { name, status } of results) if (status === "succeeded") (book.accounts[game.account] ??= {})[name] = new Date().toISOString();
    writeFileSync(file, JSON.stringify({ ...book, last: game.account }));
  };
  const finishRun = (extra) => { if (state.run.kind === "pathing") recordRoutes(extra.results); state.run = { ...state.run, running: false, ...extra }; state.taskRunning = false; };
  Object.assign(control.handlers, {
    status: () => { if (state.run?.running && !game.hold && ++state.polls > 2) finishRun(state.finishRun()); return state; },
    "inventory.count": ({ names }) => begin("inventory", () => { game.counts++; return { account: game.account, items: names.map((name) => game.unknown.has(name) ? { name, count: null, status: "unknown_item" } : name in game.bag ? game.bag[name] === "?" ? { name, count: null, status: "unreadable" } : { name, count: game.bag[name], status: "counted" } : { name, count: null, status: "not_found" }) }; }),
    "project.run": (request) => begin(request.script ? "javascript" : "pathing", () => {
      game.request = request; game.batches.push((request.routes ?? [request.script]).length);
      return { results: (request.routes ?? [request.script]).map((name) => {
        game.ran.push(name);
        if (game.fail.has(name)) return { name, status: "failed" };
        for (const [item, n] of Object.entries(game.yields[name] ?? {})) if (game.bag[item] !== "?") game.bag[item] = (game.bag[item] ?? 0) + n;
        return { name, status: "succeeded" };
      }) };
    }),
    "task.cancel": () => { const wasRunning = state.taskRunning; if (state.run?.running) finishRun({ cancelled: true, results: game.cancelled ?? [{ name: "", status: "failed" }] }); state.taskRunning = false; return { wasRunning, stopped: true }; },
  });
  const settle = async () => { let r; do r = data(await call("script_status", { waitSeconds: 50 })); while (r.state === "running"); return r; };
  const gather = async (args) => { Object.assign(game, { ran: [], batches: [], counts: 0 }); const r = await call("gather", args); assert.equal(data(r).state, "running", "要立即返回"); return settle(); };
  const A8 = join(A, "8-风车菊-8个.json"), A12 = join(A, "12-风车菊-12个.json"), A3 = join(A, "3-风车菊-3个.json"), B1 = join(B, "1-风车菊-30个.json");

  game.bag = { 风车菊: 10 };
  Object.assign(game.yields, { [A8]: { 风车菊: 5 }, [A12]: { 风车菊: 12 }, [A3]: { 风车菊: 3 }, [B1]: { 风车菊: 30 } });
  // 要 7 个：先跑标 8 个的，实际只有 5 个；再为缺的 2 个跑标 3 个的，够了就停
  let got = await gather({ material: "风车菊", amount: 7, party: "采集队" });
  assert.deepEqual([got.state, got.before, got.after, got.gained], ["done", 10, 18, 8]);
  assert.deepEqual(game.ran, [A8, A3], "以背包实数为准，不相信文件名");
  assert.deepEqual(got.ran, [{ routes: [{ route: A8, status: "succeeded" }], gained: 5 }, { routes: [{ route: A3, status: "succeeded" }], gained: 3 }]);
  assert.deepEqual(game.request, { routes: [A3], party: "采集队" });
  assert.equal(data(await call("find_scripts", { query: "风车菊 甲" })).routes[0].notRefreshed, 2);

  // 跑过的没刷新，只剩 12 个那条；这组不够再用要风元素角色的那组
  got = await gather({ material: "风车菊", amount: 20 });
  assert.deepEqual([got.state, got.gained, game.ran], ["done", 42, [A12, B1]]);
  got = await gather({ material: "风车菊", amount: 1 });
  assert.deepEqual([got.state, game.ran.length], ["incomplete", 0], "都没刷新时不能白跑");
  assert.match(got.reason, /没刷新/); assert.ok(got.nextRefresh);
  // 换账号后重新算
  game.account = "BBB";
  game.fail.add(A3);
  got = await gather({ material: "风车菊", amount: 3 });
  assert.deepEqual([game.ran, got.state], [[A3, A8], "done"], "失败的换下一条");
  game.fail.clear();
  got = await gather({ material: "风车菊", amount: 3 });
  assert.deepEqual(game.ran, [A3], "没跑完的路线不能记成已采");
  const saved = JSON.parse(readFileSync(join(root, "User", "McpRoutes.json"), "utf8"));
  assert.deepEqual([Object.keys(saved.accounts.AAA).length, Object.keys(saved.accounts.BBB).length], [4, 2]);

  // 背包里本来没有；采不到就停；数字认不出、不认识的物品都不能瞎跑
  game.yields["地方特产\\璃月\\清心\\甲\\1-清心-5个.json"] = { 清心: 5 };
  got = await gather({ material: "清心", amount: 5 });
  assert.deepEqual([got.state, got.before, got.gained], ["done", null, 5]);
  assert.match(got.notes.join(), /按 0 个算/);
  game.yields["食材与炼金\\晶蝶\\甲\\1-晶蝶-4个.json"] = { 晶核: 300 };
  got = await gather({ material: "晶核", amount: 4 });
  assert.deepEqual([got.state, got.gained], ["done", 4], "没看到不等于没有，不能把原有的算成新采的");
  assert.match(got.notes.join(), /重新推算/);
  game.bag.苹果 = 1;
  got = await gather({ material: "苹果", amount: 5 });
  assert.deepEqual([got.state, game.ran.length], ["incomplete", 3], "连续三条采不到就停");
  // 数不清背包不能一票否决：按文件名估算，并说明是估算；后来数清了就以实数为准
  game.account = "CCC"; game.bag.风车菊 = "?";
  got = await gather({ material: "风车菊", amount: 3 });
  assert.deepEqual([got.state, got.gained, got.estimated, game.ran], ["done", 3, true, [A3]]);
  assert.match(got.reason, /估算/);
  game.unknown.add("风车菊");
  got = await gather({ material: "风车菊", amount: 8 });
  assert.deepEqual([got.state, got.estimated, game.ran], ["done", true, [A8]]);
  assert.match(got.notes.join(), /不认识这种物品/);

  // 缺得多：连着跑几条才数一次；中间有失败的，照样接着跑、按实数补
  const N = [6, 5, 4, 3].map((n) => `食材与炼金\\树莓\\甲\\${n}-树莓-${n}个.json`);
  for (const [i, f] of N.entries()) { route(f); game.yields[f] = { 树莓: 6 - i }; }
  game.unknown.clear(); game.bag.树莓 = 100; game.fail.add(N[1]);
  got = await gather({ material: "树莓", amount: 13 });
  assert.deepEqual([got.state, got.gained, game.batches, game.counts], ["done", 13, [3, 1], 3], "三条连跑只数一次");
  assert.deepEqual(got.ran.map((x) => [x.routes.map((y) => y.status), x.gained]), [[["succeeded", "failed", "succeeded"], 9], [["succeeded"], 4]]);
  game.fail.clear();
  // 没标数量：先跑一条，按实际采到的估后面要几条
  const M = [1, 2, 3, 4].map((n) => `食材与炼金\\松茸\\甲\\松茸${n}.json`);
  for (const f of M) { route(f); game.yields[f] = { 松茸: 4 }; }
  game.bag.松茸 = 0;
  got = await gather({ material: "松茸", amount: 11 });
  assert.deepEqual([got.state, got.gained, game.batches, game.counts], ["done", 12, [1, 2], 3]);

  // 一批里取消：跑完的记成已采，被打断和没轮到的不记
  const K = [9, 8, 7].map((n) => `食材与炼金\\竹笋\\甲\\${n}-竹笋-${n}个.json`);
  K.forEach((f) => route(f));
  game.bag.竹笋 = 0; game.cancelled = [{ name: K[0], status: "succeeded" }, { name: K[1], status: "failed" }, { name: K[2], status: "not_run" }];
  data(await call("gather", { material: "竹笋", amount: 24 }));
  await until(() => state.run?.kind === "pathing" && state.run.running);
  game.hold = true;
  data(await call("bgi_cancel_task"));
  game.hold = false;
  got = await settle();
  assert.deepEqual([got.state, got.ran.at(-1).routes], ["cancelled", [{ route: K[0], status: "succeeded" }, { route: K[1], status: "cancelled" }]]);
  const recorded = Object.keys(JSON.parse(readFileSync(join(root, "User", "McpRoutes.json"), "utf8")).accounts.CCC);
  assert.deepEqual(K.map((f) => recorded.includes(f)), [true, false, false]);
  delete game.cancelled;

  // 取消：正在跑的停下，也不再跑下一条，不记成已采
  game.ran = [];
  data(await call("gather", { material: "苹果", amount: 5 }));
  await until(() => state.run?.kind === "pathing" && state.run.running);
  game.hold = true;
  assert.match((await call("gather", { material: "苹果", amount: 5 })).content[0].text, /还没结束/);
  assert.match((await call("bgi_start_group", { name: "测试组" })).content[0].text, /还没结束/);
  assert.equal(data(await call("bgi_cancel_task")).cancelled, true);
  game.hold = false;
  assert.equal(data(await call("script_status")).state, "cancelled", "取消返回后进度就应当已收尾");
  got = await settle();
  const runsAfterCancel = state.run.id;
  await new Promise((r) => setTimeout(r, 1500));
  assert.deepEqual([got.state, state.run.id, game.ran.length], ["cancelled", runsAfterCancel, 0]);
  assert.equal(got.ran.at(-1).routes[0].status, "cancelled");
  assert.match(got.notes.join(), /还没数/, "中断的路线可能已经采到一些，不能让人以为是 0");
  assert.equal(Object.keys(JSON.parse(readFileSync(join(root, "User", "McpRoutes.json"), "utf8")).accounts.CCC).length, recorded.length, "取消的不能记成已采");

  // 单独运行
  data(await call("run_script", { name: "自动钓鱼", settings: { area: "蒙德" } }));
  got = await settle();
  assert.deepEqual([got.state, game.request], ["done", { script: "Fishing", settings: { area: "蒙德" } }]);
  data(await call("run_script", { name: "苹果1.json" }));
  assert.equal((await settle()).target, "食材与炼金\\苹果\\甲\\苹果1.json");
  assert.match((await call("run_script", { name: "..\\..\\config" })).content[0].text, /没有“/);
  const counted = data(await call("count_items", { names: ["风车菊", "薄荷"] }));
  assert.deepEqual([counted.state, counted.items[1]], ["done", { name: "薄荷", count: null, status: "not_found" }]);
  game.stopped = true;
  const refusedRun = await call("gather", { material: "苹果", amount: 5 });
  assert.deepEqual([refusedRun.isError, refusedRun.content[0].text], [true, "失败：用户已急停，没有运行"], "急停要当场说清");
  game.stopped = false;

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

  // --- 停止 ---
  state.child = true;
  assert.match((await call("bgi_stop")).content[0].text, /桌面分身仍在运行/, "BetterGI 拒绝退出时不能改用强制关闭");
  assert.equal(data(await call("bgi_status")).betterGI.pid, pid);
  state.child = false;
  state.recordingNow = true;
  assert.match((await call("bgi_stop")).content[0].text, /有一次录制还没全写进去.*先用 record_script 的 stop.*腾出空间/, "录制的原因照原文带到");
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
  // 测试中途失败时，只清理临时目录里的假程序
  ps(["-Command", `Get-Process BetterGI -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${join(root, "BetterGI.exe").replaceAll("'", "''")}' } | Stop-Process -Force; exit 0`]);
  await new Promise((r) => setTimeout(r, 500));
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
