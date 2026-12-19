// 同一时间只开一个游戏（两个区服合起来算）的离线测试。由 test.mjs 调用，全用假环境，Linux 也能跑
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addAccount } from "./add.mjs";
import { createSwitcher } from "./core.mjs";
import { A, B, adlNow, fakeEnv, login, rejects } from "./test-fake.mjs";

export async function runSingleTests(ok, tmp) {
  const dir = join(tmp, "single"), lock = join(dir, "launch.lock");
  const e = fakeEnv(dir), s = createSwitcher(e.deps), P = e.proc, L = e.launcher;
  const exe = "D:\\Games\\YuanShen.exe";
  L.candidates = [exe];
  L.files.add(exe);
  login(e, A, "100000001");
  await s.capture({ alias: "甲" });
  login(e, B, "100000002");
  await s.capture({ alias: "乙" });

  P.otherPids = [5];
  assert.deepEqual((await s.current()).other_running, ["hk4e_global"]);
  for (const p of [() => s.launch(), () => s.switchTo("甲", { launch: true }), () => addAccount(s, e.deps, { alias: "丙" })]) {
    await assert.rejects(p, (x) => x.code === "GAME_RUNNING" && x.details.game_biz === "hk4e_global");
  }
  assert.ok(adlNow(e).equals(B) && L.started.length === 0 && P.closes === 0, "没同意：号不换、不启动、不关");
  const r = await s.switchTo("甲", { launch: true, forceClose: true });
  assert.equal(r.closed.game_biz, "hk4e_global");
  assert.ok(r.launch.launched && P.otherPids.length === 0 && P.pids.length === 1 && adlNow(e).equals(A));
  ok("另一个区服开着：不同意就什么都不动，同意了先关掉它再换号启动");

  P.pids = [];
  P.otherPids = [5];
  await s.switchTo("乙");
  assert.deepEqual(P.otherPids, [5], "只换号、不启动，不用管另一个区服");
  P.otherPids = [];

  // 第一个停在权限框上时，第二个不管是启动、切号还是加号都不能进来
  let release;
  const atPrompt = new Promise((go) => { L.beforeStart = () => { go(); return new Promise((x) => { release = x; }); }; });
  const n = L.started.length, first = s.switchTo("甲", { launch: true });
  await atPrompt;
  const other = createSwitcher(e.deps);
  await rejects(other.launch(), "SWITCH_IN_PROGRESS");
  await rejects(other.switchTo("乙", { launch: true, forceClose: true }), "SWITCH_IN_PROGRESS");
  await rejects(other.switchTo("乙"), "SWITCH_IN_PROGRESS");
  await rejects(addAccount(other, e.deps, { alias: "丙" }), "SWITCH_IN_PROGRESS");
  release();
  assert.equal((await first).launch.launched, true);
  L.beforeStart = null;
  assert.ok(L.started.length === n + 1 && adlNow(e).equals(A), "只启动了一次，号没被后来的换掉");
  assert.ok(!existsSync(lock));
  ok("两边同时启动：只有第一个能启动，后来的报 SWITCH_IN_PROGRESS");

  // 换号的当口用户自己开了另一个区服：启动前再看一次
  P.pids = [];
  const write = e.reg.write;
  e.reg.write = async (...a) => { await write(...a); P.otherPids = [6]; };
  const late = await s.switchTo("乙", { launch: true });
  e.reg.write = write;
  assert.equal(late.launch.launched, false);
  assert.equal(late.launch.error.code, "GAME_RUNNING");
  P.otherPids = [];

  writeFileSync(lock, "999999999"); // 上次异常退出留下的锁，进程早没了
  assert.equal((await s.launch()).launched, true);
  ok("启动前再核对一次；异常退出留下的锁不挡后面的启动");
}
