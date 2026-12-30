// test-logic.mjs 的一部分：换会话接着做、看图模式、原地打转提醒。不连 BetterGI。也能单独跑：node test-long-run.mjs
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createImages } from "./images.mjs";
import { describeLast } from "./last-run.mjs";
import { createScripts } from "./scripts.mjs";
import { createStallWatch } from "./stall.mjs";

const tmp = mkdtempSync(join(tmpdir(), "bgi-mcp-long-"));
try {
  // --- 换会话接着做：同一个 BetterGI，前后两个会话 ---
  {
    const root = join(tmp, "bgi"), js = join(root, "User", "JsScript", "Story"), file = join(root, "User", "McpLastRun.json");
    mkdirSync(js, { recursive: true });
    writeFileSync(join(js, "manifest.json"), JSON.stringify({ name: "自动剧情", settings_ui: "settings.json" }));
    const checkbox = (name, label) => ({ name, type: "checkbox", label });
    writeFileSync(join(js, "settings.json"), JSON.stringify([{ name: "story", type: "input-text", label: "剧情" }, checkbox("useBreakPoint", "使用断点"), checkbox("clearResume", "清除断点")]));
    const bgi = { processId: 7, run: undefined, lastId: 0 };
    const ask = async (operation, data) => {
      if (operation === "status") return structuredClone(bgi);
      assert.equal(operation, "project.run");
      bgi.request = data;
      bgi.run = { id: ++bgi.lastId, kind: "javascript", running: true };
      return { id: bgi.run.id };
    };
    const open = () => createScripts(root, { ask, gameProcess: async () => "YuanShen" });
    const until = async (condition) => { for (const end = Date.now() + 5000; !condition();) { assert.ok(Date.now() < end, "等待超时"); await new Promise((r) => setTimeout(r, 20)); } };
    const saved = () => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {});

    assert.deepEqual(await open().status(), { state: "none", message: "这次会话还没有运行过路线或脚本" });
    // 第一个会话跑到一半断了，脚本还在 BetterGI 里跑：第二个会话接着看，不重跑
    const first = open();
    await first.startScript({ name: "自动剧情", settings: { story: "序章" } });
    await until(() => saved().runId === 1);
    first.waiting({ messages: ["点燃火炬"], key: "F10" });
    first.abandon();
    await new Promise((r) => setTimeout(r, 700));
    assert.deepEqual([saved().state, saved().waitingForUser.key], ["running", "F10"], "会话断了不等于脚本停了");
    const second = open();
    const going = await second.status();
    assert.deepEqual([going.state, going.target, going.fromLastSession, bgi.lastId], ["running", "Story", true, 1]);
    assert.ok(!["runId", "processId", "request", "startedAt", "isRoute"].some((k) => k in going), "内部的字段不给模型看");
    await assert.rejects(second.startScript({ name: "自动剧情" }), /还没结束/);
    second.abandon();
    // 没人看着的时候跑完了：第三个会话能补上结果
    Object.assign(bgi.run, { running: false, results: [{ name: "Story", status: "failed" }] });
    const third = await open().status();
    assert.deepEqual([third.state, third.lastSession.state, third.lastSession.resume], ["none", "failed", { tool: "run_script", args: { name: "Story", settings: { story: "序章", useBreakPoint: true } } }], "从断点接着做，清除断点的那一项不能碰");
    assert.match(third.lastSession.next, /使用断点.*不要改成从头开始/);
    // BetterGI 重启过，运行编号碰巧一样，也不能当成同一次
    writeFileSync(file, JSON.stringify({ ...saved(), state: "running", waitingForUser: { messages: ["点燃火炬"] } }));
    Object.assign(bgi, { processId: 8, run: { id: 1, kind: "javascript", running: true } });
    const after = (await open().status()).lastSession;
    assert.deepEqual([after.state, after.waitingForUser.messages], ["interrupted", ["点燃火炬"]]);
    // 采集中途断了会话：原因不能赖到 BetterGI 头上；最后一批还在跑时，先等它跑完再接着采
    writeFileSync(file, JSON.stringify({ ...saved(), kind: "gather", target: "苹果", request: { material: "苹果", amount: 20 }, amount: 20, gained: 8, runId: 1, processId: 8, state: "running", waitingForUser: undefined }));
    const cutGather = async () => (await open().status()).lastSession;
    const stillGoing = await cutGather();
    assert.deepEqual([stillGoing.state, /BetterGI 关过/.test(stillGoing.reason), stillGoing.resume.args.amount], ["interrupted", false, 12]);
    assert.match(stillGoing.next, /最后一批还在跑.*bgi_status.*还差 12 个/);
    bgi.run.running = false;
    assert.doesNotMatch((await cutGather()).next, /还在跑/);
    // 坏了的、太久以前的都当没有
    writeFileSync(file, JSON.stringify({ ...saved(), updatedAt: Date.now() - 8 * 86400_000 }));
    assert.equal((await open().status()).lastSession, undefined);
    writeFileSync(file, "{坏");
    assert.equal((await open().status()).lastSession, undefined);
  }

  // 各种任务怎么接着做
  const last = (fields) => describeLast({ startedAt: 0, reason: "x", ...fields });
  assert.deepEqual(last({ kind: "gather", target: "苹果", state: "failed", amount: 20, gained: 8, request: { material: "苹果", amount: 20, party: "采集队" } }).resume, { tool: "gather", args: { material: "苹果", amount: 12, party: "采集队" } });
  assert.deepEqual(last({ kind: "ai_script", target: "解谜", state: "handoff", resumeFrom: 6, request: { name: "ai:解谜" } }).resume.args, { name: "ai:解谜", fromStep: 6 });
  assert.equal(last({ kind: "run", target: "a.json", state: "done", request: { name: "a.json" } }).resume, undefined, "跑完的不劝人重跑");
  assert.match(last({ kind: "run", target: "a.json", state: "cancelled", request: { name: "a.json" } }).next, /用户说要接着做再跑/);

  // --- 看图模式 ---
  const picture = Buffer.from("假图").toString("base64"), content = [{ type: "text", text: "1" }, { type: "image", data: picture, mimeType: "image/jpeg" }, { type: "text", text: "2" }];
  assert.equal(createImages("inline").deliver(content), content, "默认一个字都不改");
  assert.deepEqual([createImages("inline").frame({ maxWidth: 1536, frames: 1 }), createImages("inline").action], [{ maxWidth: 1536, frames: 1 }, {}]);
  assert.deepEqual(createImages("small").frame({ maxWidth: 1536, frames: 1 }), { maxWidth: 960, frames: 1, smallImage: true });
  assert.deepEqual(createImages("off").deliver(content).map((c) => c.text), ["1", "2"]);
  const shots = join(tmp, "frames"), toFile = createImages("file", shots);
  const paths = Array.from({ length: 45 }, () => { const [a, b, c] = toFile.deliver(content); assert.deepEqual([a.text, c.text], ["1", "2"]); return JSON.parse(b.text).imageFile; });
  assert.equal(readFileSync(paths.at(-1), "utf8"), "假图");
  assert.deepEqual([readdirSync(shots).length, paths.filter(existsSync).length, existsSync(paths[4]), existsSync(paths[5])], [40, 40, false, true], "只留最近 40 张，删旧的");
  writeFileSync(join(shots, "别人的.jpg"), "x");
  toFile.deliver(content);
  assert.ok(existsSync(join(shots, "别人的.jpg")), "不是自己存的不删");
  mkdirSync(join(shots, "frame-0000000000001-1-1.jpg", "删不掉"), { recursive: true });
  assert.match(toFile.deliver(content)[1].text, /imageFile/, "旧图正被别的程序占着、删不掉，新图照样给");
  writeFileSync(join(tmp, "占住"), "");
  assert.match(createImages("file", join(tmp, "占住")).deliver(content)[1].text, /imageProblem/, "存不下来要说，不能报错");

  // --- 原地打转 ---
  const watch = createStallWatch(), still = { completed: true, viewStill: true }, times = (n, f) => Array.from({ length: n }, (_, i) => !!f(i));
  assert.deepEqual(times(5, () => watch.check("move", { direction: "forward" }, still)), [false, false, false, false, true]);
  assert.equal(watch.check("observe", {}), null);
  assert.match(watch.check("move", { direction: "forward" }, still), /连着做了 6 次/, "看一眼画面不打断计数");
  assert.equal(watch.check("move", { direction: "forward" }, { viewStill: false }), null);
  assert.equal(watch.check("move", { direction: "forward" }, still), null, "动了就重新数");
  watch.check("interact", {}, { changed: true });
  assert.deepEqual(times(8, (i) => watch.check("click_ui", { x: i }, { changed: false })), [...Array(7).fill(false), true], "换着地方点也没用，八次");
  watch.check("interact", {}, { changed: true });
  assert.ok(!times(20, () => watch.check("attack", {}, { completed: true })).includes(true), "看不出起没起作用的不算");
  assert.ok(!times(12, (i) => watch.check("run_script", { name: i }, null, new Error(`错 ${i}`))).includes(true), "各种不同的报错不算");
  assert.deepEqual(times(5, () => watch.check("teleport", { to: "x" }, null, new Error("没找到"))).at(-1), true, "一直报同一个错");

  // --- 绕圈：画面一直在变，但离目标没有更近 ---
  let clock = 0;
  const fresh = () => createStallWatch(() => clock), walk = (w, distanceM, more) => w.check("move", { direction: "forward" }, { viewStill: false, quest: "去找七七", distanceM, ...more });
  let circle = fresh();
  assert.deepEqual(times(12, () => walk(circle, 120)), [...Array(8).fill(false), true, false, false, false], "第一次记下距离，再走八次没更近才说，说完重新数");
  circle = fresh();
  assert.match(Array.from({ length: 9 }, (_, i) => walk(circle, 120, { viewStill: i === 8 })).at(-1) ?? "", /【原地打转】又走了 8 次/, "正好那一步撞了墙，也要说");
  circle = fresh();
  assert.ok(!times(30, (i) => walk(circle, 300 - i * 4)).includes(true), "一直在靠近的不说");
  assert.ok(!times(30, (i) => walk(circle, 4 + i % 5)).includes(true), "到了附近来回找是正常的");
  circle = fresh();
  assert.ok(!times(20, (i) => walk(circle, i < 7 ? 14 : 200 - i * 4)).includes(true), "点地图传送到远处再走回来，从新地方比起");
  circle = fresh();
  assert.ok(!times(30, () => circle.check("move", {}, { viewStill: false })).includes(true), "没有在追踪的任务，看不出远近");
  circle = fresh();
  assert.ok(!times(16, (i) => walk(circle, 120, { quest: i < 8 ? "去找七七" : "与凯瑟琳对话" })).includes(true), "任务换了重新数");
  circle = fresh();
  assert.ok(times(9, (i) => walk(circle, 120, { quest: ["聆听七七的故事…", "聆听七七的故事", "聆听七匕的故事"][i % 3] })).at(-1), "同一个任务认得有出入，不能当成换了");
  const go = (w, to) => w.check("teleport", { to }, { completed: true, to });
  circle = fresh();
  assert.deepEqual([go(circle, "望舒客栈"), go(circle, "璃月港"), go(circle, "望舒客栈")], [null, null, null]);
  assert.match(go(circle, "望舒客栈"), /第 3 次传送到“望舒客栈”/);
  circle = fresh();
  assert.ok(!times(6, () => { clock += 6 * 60_000; return go(circle, "望舒客栈"); }).includes(true), "隔得久的不算");
  circle = fresh();
  assert.deepEqual(times(6, (i) => circle.check("move", {}, { viewStill: false, motion: i % 2 ? null : "climb" })), [false, false, false, false, true, false], "第三次爬上去");
  circle = fresh();
  assert.ok(!times(9, () => circle.check("move", {}, { viewStill: false, motion: "climb" })).includes(true), "一直往上爬的不算");

  // --- 图多了提醒一次 ---
  const many = createImages("inline"), sizes = Array.from({ length: 101 }, () => many.deliver(content).length);
  assert.deepEqual(sizes.flatMap((n, i) => (n > content.length ? [i + 1] : [])), [50, 100]);
  const none = createImages("off");
  assert.ok(Array.from({ length: 60 }, () => none.deliver(content)).every((c) => c.length === 2), "不给图的不用提醒");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
