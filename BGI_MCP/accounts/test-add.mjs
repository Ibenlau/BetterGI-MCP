// 加号流程（add.mjs）和读游戏日志新增部分（win.mjs 的 winGameLog）的离线测试。由 test.mjs 调用，也可以单独跑：node test-add.mjs
// 全用假环境和临时文件，Linux 也能跑
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { addAccount } from "./add.mjs";
import { createSwitcher } from "./core.mjs";
import { A, B, C, adlNow, fakeEnv, login, loginOnly, rejects } from "./test-fake.mjs";
import { winGameLog } from "./win.mjs";

export async function runAddTests(ok) {
  const tmp = mkdtempSync(join(tmpdir(), "bgi-accounts-add-"));
  // 每次轮询前（sleep）按顺序做一件“用户的事”
  const env = (name) => {
    const e = fakeEnv(join(tmp, name));
    const s = createSwitcher(e.deps);
    const exe = "D:\\Games\\Genshin Impact Game\\YuanShen.exe";
    e.launcher.candidates = [exe];
    e.launcher.files.add(exe);
    const script = [];
    let t = 0;
    const deps = { ...e.deps, sleep: async () => { t += 1500; script.shift()?.(); }, nowMs: () => t };
    return { e, s, script, deps };
  };

  // --- 主路径：游戏开着、用户同意关；清登录态、启动，用户登录进游戏后存下来；上一局日志里的“进游戏”不算 ---
  {
    const { e, s, script, deps } = env("main");
    login(e, A, "100000001");
    await s.capture({ alias: "甲" });
    e.proc.pids = [1];
    e.gameLog.enter(); // 上一局进过游戏
    await rejects(addAccount(s, deps, { alias: "乙" }), "GAME_RUNNING");
    assert.equal(e.proc.closes, 0, "没同意就不关");
    const stages = [];
    script.push(() => {}, () => { login(e, B, "100000002"); e.gameLog.enter(); });
    const r = await addAccount(s, deps, { alias: "乙", forceClose: true, onProgress: (x) => stages.push(x) });
    assert.equal(r.added, true);
    assert.equal(r.account.alias, "乙");
    assert.equal(r.account.uid, "100000002");
    assert.equal(r.cleared.saved_as.alias, "甲", "清之前甲先存好");
    assert.equal(r.closed.method, "graceful");
    assert.equal(r.launch.launched, true);
    assert.deepEqual(r.warnings, [], "进了大世界存的，不提醒退出后再存");
    assert.deepEqual(stages, ["closing", "launching", "waiting", "saving"]);
    assert.ok(adlNow(e).equals(B));
    await rejects(addAccount(s, deps, { alias: "乙" }), "ALIAS_TAKEN");
    ok("加号：问过才关游戏，清掉、启动，进游戏后自动存；上一局的日志不算");
  }

  // --- 中途关掉游戏：马上结束，换回原来的号 ---
  {
    const { e, s, script, deps } = env("cancel");
    login(e, A, "100000001");
    await s.capture({ alias: "甲" });
    script.push(() => {}, () => { e.proc.pids = []; });
    const r = await addAccount(s, deps, { alias: "乙" });
    assert.equal(r.cancelled, true);
    assert.equal(r.restored, "甲");
    assert.ok(adlNow(e).equals(A), "换回了甲");
    assert.equal(r.added, false);
    ok("加号：没进游戏就关掉游戏是取消，马上返回并换回原来的号");
  }

  // --- 当前号没存过先拦（不关游戏）；超时照实返回；启动失败换回原来的号 ---
  {
    const { e, s, deps } = env("guards");
    login(e, C, "100000003");
    e.proc.pids = [1];
    await rejects(addAccount(s, deps, { alias: "乙", forceClose: true }), "UNSAVED_LOGIN");
    assert.equal(e.proc.closes, 0);
    e.proc.pids = [];
    await s.capture({ alias: "丙" });
    const r = await addAccount(s, deps, { alias: "乙", waitMs: 10_000 });
    assert.equal(r.timed_out, true);
    assert.equal(e.proc.pids.length, 1, "超时不关用户的游戏");
    e.proc.pids = [];
    login(e, C, "100000003");
    e.launcher.cancel = true;
    await assert.rejects(addAccount(s, deps, { alias: "乙" }), (x) => x.code === "LAUNCH_CANCELLED" && x.details.restored === "丙");
    assert.ok(adlNow(e).equals(C));
    await rejects(addAccount(s, deps, { update: "没有这个" }), "ACCOUNT_NOT_FOUND");
    ok("加号：没存过的号先拦、不关游戏；超时照实返回；启动失败换回原来的号");
  }

  // --- 2026-12-18 实测发现：切号后停在登录界面，游戏自动登录改了登录态，被当成没存过的号；加号关了游戏才报错 ---
  for (const when of ["关游戏前就变了", "关游戏时才变"]) {
    const { e, s, script, deps } = env(`not-entered-${when === "关游戏时才变"}`);
    login(e, B, "100000002");
    await s.capture({ alias: "乙" });
    login(e, A, "100000001");
    await s.capture({ alias: "甲" });
    await s.switchTo("乙", { launch: true });
    const refreshed = randomBytes(1200);
    if (when === "关游戏时才变") e.proc.onClose = () => loginOnly(e, refreshed); else loginOnly(e, refreshed);
    script.push(() => { e.proc.pids = []; }); // 用户没登录就关掉：换回乙
    const r = await addAccount(s, deps, { alias: "丙", forceClose: true });
    assert.equal(r.cleared.discarded_unsaved.reason, "not_entered");
    assert.equal(r.restored, "乙");
    assert.ok(adlNow(e).equals(B), "换回乙存的那份，没被认不准的登录态覆盖");
    // 清掉之后登的号没进游戏：不是切过去的，照旧要拦
    await s.clear();
    loginOnly(e, C);
    assert.equal((await s.current()).state, "unsaved");
    await rejects(s.switchTo("甲"), "UNSAVED_LOGIN");
    ok(`加号：切号后还没进游戏（${when}）不误拦，不白关游戏，不改存档`);
  }

  // --- 2026-12-18 实测发现：覆盖某个号时登成了另一个已存的号。不能存进去；加新号时登成已存的号也不能存成新号 ---
  {
    const { e, s, script, deps } = env("wrong-account");
    login(e, A, "100000001");
    await s.capture({ alias: "甲" });
    login(e, B, "100000002");
    const yi = (await s.capture({ alias: "乙" })).account;
    const fps = async () => (await s.list()).map((x) => x.fingerprint).join();
    const before = await fps();
    script.push(() => { login(e, randomBytes(1000), "100000001"); e.gameLog.enter(); });
    await rejects(addAccount(s, deps, { update: yi.id }), "UID_MISMATCH");
    assert.equal(await fps(), before, "两个号的存档都没变");
    e.proc.pids = [];
    login(e, B, "100000002");
    script.push(() => { login(e, randomBytes(1000), "100000001"); e.gameLog.enter(); });
    await rejects(addAccount(s, deps, { alias: "丙" }), "UID_MATCHES_OTHER");
    assert.equal((await s.list()).length, 2, "没多出一条");
    assert.equal(await fps(), before);
    ok("加号：覆盖时登成别的号、加新号时登成已存的号，都不存");
  }

  // --- 真文件：只读新增部分；游戏重写日志（变小或开头变了）就从头读 ---
  {
    const home = process.env.USERPROFILE;
    process.env.USERPROFILE = tmp;
    try {
      const game = { cacheDir: "logtest" };
      const dir = join(tmp, "AppData", "LocalLow", "logtest");
      mkdirSync(dir, { recursive: true });
      const f = join(dir, "output_log.txt");
      assert.equal((await winGameLog.read(game, null)).text, "", "没有日志不报错");
      writeFileSync(f, `[old] ${"x".repeat(400)} PlayerModule OnPostEnterSceneRsp\n`);
      let { cursor } = await winGameLog.read(game, null);
      appendFileSync(f, "[old] more\n");
      let r = await winGameLog.read(game, cursor);
      assert.equal(r.text, "[old] more\n");
      cursor = r.cursor;
      assert.equal((await winGameLog.read(game, cursor)).text, "");
      writeFileSync(f, "[new] start\n"); // 新一局：变小
      r = await winGameLog.read(game, cursor);
      assert.equal(r.text, "[new] start\n");
      writeFileSync(f, `[new2] ${"y".repeat(900)}\n`); // 新一局：比原来大，但开头不同
      r = await winGameLog.read(game, r.cursor);
      assert.ok(r.text.startsWith("[new2]"));
      ok("读游戏日志：只读新增部分，日志重写后从头读");
    } finally {
      if (home === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = home;
    }
  }
  rmSync(tmp, { recursive: true, force: true });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let n = 0;
  await runAddTests((name) => { n++; console.log(`  通过：${name}`); });
  console.log(`加号：${n} 项全部通过`);
}
