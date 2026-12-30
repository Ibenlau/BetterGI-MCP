// test.mjs 的一部分：上一个会话断了，新会话接手停住的剧情脚本，解决卡点后交回，全程不重跑。照 docs/AI_SETUP_AND_USAGE.md 第 4 节走一遍。
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { connect } from "./test-harness.mjs";

export async function testTakeover({ srv, root, control, state, said, sayNow }) {
  const folder = join(root, "User", "JsScript", "Story"), kept = { ...control.handlers }, open = () => connect(srv, ["--bgi-root", root, "--lab", "--image-mode", "small"]);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "manifest.json"), JSON.stringify({ name: "自动剧情", settings_ui: "settings.json" }));
  writeFileSync(join(folder, "settings.json"), JSON.stringify([{ name: "useBreakPoint", type: "checkbox", label: "使用断点" }]));
  let started = 0;
  Object.assign(control.handlers, {
    status: () => state,
    "project.run": () => { started++; state.run = { id: 900 + started, kind: "javascript", running: true }; Object.assign(state, { taskRunning: true, taskPaused: false }); return { id: state.run.id }; },
  });
  const close = async ({ server }) => { const gone = new Promise((r) => server.once("exit", r)); server.stdin.end(); await gone; };
  try {
    // 第一个会话：跑起来，停下等人，暂停接手，然后断了
    const first = open();
    first.data(await first.call("run_script", { name: "自动剧情" }));
    sayNow(said("脚本已暂停，请手动操作游戏", '作者提示："点燃三座火炬"', "完成后按 F10 键继续..."));
    assert.equal(first.data(await first.call("pause_script")).waitingForUser.key, "F10");
    await close(first);
    assert.deepEqual([started, state.taskRunning, state.taskPaused], [1, true, true], "会话断了，脚本还停在原地");

    // 新会话
    const next = open();
    const found = next.data(await next.call("script_status"));
    assert.deepEqual([found.state, found.target, found.paused, found.waitingForUser.key], ["running", "Story", true, "F10"]);
    assert.match(found.waitingForUser.messages.join(), /点燃三座火炬/);
    const again = (await next.call("run_script", { name: "自动剧情" })).content[0].text;
    assert.match(again, /还没结束.*停着等你接手.*动作工具.*resume_script.*不要为此取消/, "重跑要被拒绝");
    assert.doesNotMatch(again, /bgi_cancel_task/, "不能叫模型把还能接着跑的剧情取消掉");
    assert.doesNotMatch(again, /act_sequence/, "精简档没有这个工具，不能叫模型去用");
    assert.equal((await next.call("bgi_start_group", { name: "测试组" })).content[0].text, again, "启动调度组被拒绝时也一样");
    assert.deepEqual((await next.call("pause_script")).content.map((c) => c.type), ["text", "image", "text"], "已经停着也能再调，附上画面");
    state.act = { completed: true, details: { prompt: "点燃" }, frames: [] };
    next.data(await next.call("interact", {}));
    const back = next.data(await next.call("resume_script", { key: "F10" }));
    assert.deepEqual([back.resumed, back.taskRunning, back.waitingForUser, state.resumeKey], [true, true, undefined, "F10"]);
    const going = next.data(await next.call("script_status"));
    assert.deepEqual([going.state, going.paused, going.waitingForUser], ["running", undefined, undefined]);
    // 跑完了，结果归新会话
    Object.assign(state, { taskRunning: false, run: { ...state.run, running: false, results: [{ name: "Story", status: "succeeded" }] } });
    assert.equal(next.data(await next.call("script_status", { waitSeconds: 10 })).state, "done");
    assert.equal(started, 1, "从头到尾只启动过一次");
    await close(next);
  } finally {
    Object.assign(control.handlers, kept);
    Object.assign(state, { taskRunning: false, taskPaused: false });
    delete state.run;
  }
}
