// HoYoverse 版：登录态是游戏目录里的 HoYoPass 文件夹。test.mjs 会跑它
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addAccount } from "./add.mjs";
import { GAMES, createSwitcher, encodeUid, loggedOutSinceEnter, uidInfoOutdated } from "./core.mjs";
import { packFiles, unpackFiles } from "./login.mjs";
import { A, B, fakeEnv, login, rejects } from "./test-fake.mjs";

const biz = "hk4e_global", exe = "D:\\G\\GenshinImpact.exe", dir = join("D:/G", "GenshinImpact_Data/SDKCaches/HoYoPass");
const state = (n) => [{ name: "AB12/HYPass_2", bytes: Buffer.from([0, 255, n, 0x80]) }, { name: "AB12/HYPass_2.crc", bytes: Buffer.from([n]) }];

export async function runFilesTests(ok, tmp) {
  const e = fakeEnv(join(tmp, "global"));
  const s = createSwitcher(e.deps);
  // 进过游戏：文件夹里是这个号，UidInfo 记下 UID
  const play = (n, uid) => { e.files.dirs.set(dir, state(n)); e.uidHint.uid = uid; e.uidHint.mtimeMs = e.tick(); e.uidHint.loggedOut = false; };
  const now = () => e.files.dirs.get(dir)?.[0]?.bytes[2];

  assert.equal((await s.current(biz)).state, "empty", "找不到游戏");
  Object.assign(e.launcher, { candidates: [exe], files: new Set([exe]) });
  assert.equal((await createSwitcher(e.deps).current(biz)).state, "empty");
  const g = createSwitcher(e.deps);
  e.files.dirs.set(dir, state(9));
  assert.equal((await g.current(biz)).state, "logged_out", "有文件但没进过游戏，不当成登录着");
  assert.deepEqual((await g.unsaved()).unsaved, []);

  play(1, "800000001");
  assert.deepEqual((await g.unsaved()).unsaved, [{ game_biz: biz, uid: "800000001" }]);
  await g.saveUnsaved([`${biz}:800000001`]);
  play(2, "800000002");
  await rejects(g.switchTo("800000001", { biz }), "UNSAVED_LOGIN");
  await g.capture({ biz, alias: "乙" });
  play(3, "800000002"); // 玩了一局，登录态被刷新
  const r = await g.switchTo("800000001", { biz });
  assert.deepEqual([r.refreshed, now()], ["乙", 1]);
  await g.switchTo("乙", { biz });
  assert.equal(now(), 3, "切回来用的是刷新过的那份");
  ok("HoYoverse 版：登录文件夹整份存、整份换，没进过游戏的不算登录着");

  play(3, "800000002");
  e.files.failWrite = true;
  await assert.rejects(g.switchTo("800000001", { biz }), (x) => x.code === "REGISTRY_WRITE_FAILED" && x.details.rolled_back === true);
  assert.deepEqual(e.files.dirs.get(dir), state(3), "写到一半失败，全部恢复");
  await g.clear({ biz });
  assert.deepEqual(e.files.dirs.get(dir), []);
  e.files.dirs.set(dir, state(0)); // 打开游戏又关掉，没登录
  await g.switchTo("乙", { biz }); // 不拦
  assert.equal(now(), 3);
  ok("HoYoverse 版：写失败回滚；清掉后没登录不拦切号");

  // --- 加号：不清登录。默认登着的旧号先进了大世界，不存、不报错，继续等 ---
  const adding = async (name, steps, opts, before = async () => {}) => {
    const e = fakeEnv(join(tmp, `global-${name}`)), s = createSwitcher(e.deps);
    Object.assign(e.launcher, { candidates: [exe], files: new Set([exe]) });
    const set = (n, uid) => { e.files.dirs.set(dir, state(n)); e.uidHint.uid = uid; e.uidHint.mtimeMs = e.tick(); e.uidHint.loggedOut = false; };
    // 和真游戏一样：UidInfo 只在这一局第一次进大世界时写，之后换号再进只更新 Last UID
    let first = true;
    const g = GAMES[biz], lastUid = (uid) => e.values.set(`${g.key}|${g.uid}`, encodeUid(g.uidType, uid));
    const enter = (n, uid) => {
      if (first) set(n, uid); else { e.files.dirs.set(dir, state(n)); Object.assign(e.uidHint, { loggedOut: false, outdated: true }); }
      first = false;
      lastUid(uid);
      e.gameLog.enter();
    };
    set(2, "800000002"); await s.capture({ biz, alias: "乙" });
    set(1, "800000001"); await s.capture({ biz, alias: "甲" });
    await before({ e, s, set });
    const script = steps({ e, enter, lastUid }).flatMap((x) => [x, () => {}, () => {}]), stages = [];
    let t = 0;
    const deps = { ...e.deps, sleep: async () => { t += 1500; script.shift()?.(); }, nowMs: () => t };
    const run = addAccount(s, deps, { biz, waitMs: 60_000, onProgress: (x) => stages.push(x), ...opts });
    return { e, s, stages, run, files: () => e.files.dirs.get(dir)[0].bytes[2] };
  };
  {
    let atLaunch;
    const a = await adding("add", ({ e, enter, lastUid }) => [
      () => { atLaunch = e.files.dirs.get(dir)[0].bytes[2]; },
      () => enter(4, "800000001"), () => e.gameLog.enter(), // 旧号自动进了大世界，又传送了一次
      () => { e.uidHint.loggedOut = true; },
      () => enter(5, "800000002"), // 又选成了另一个存过的号
      () => { enter(6, "800000003"); lastUid("800000001"); }, // 游戏还没来得及写：认不准，先不存
      () => lastUid("800000003"),
    ], { alias: "丙" });
    const r = await a.run;
    assert.equal(atLaunch, 1, "开游戏时登录记录还在");
    assert.deepEqual([r.added, r.account.alias, r.account.uid, r.cleared.cleared], [true, "丙", "800000003", false]);
    assert.deepEqual(a.stages, ["launching", "waitingKeep", "waitingOther", "waitingOther", "saving"], "每换一个别的号提醒一次");
    assert.deepEqual((await a.s.list(biz)).map((x) => x.uid), ["800000002", "800000001", "800000003"]);
    ok("HoYoverse 版加号：不清登录；旧号先进大世界不存、不报错，等到新号才存");
  }
  {
    const steps = ({ e, enter }) => [() => enter(4, "800000001"), () => { e.proc.otherPids = []; }];
    const a = await adding("cancel", steps, { alias: "丙" });
    const r = await a.run;
    assert.deepEqual([r.cancelled, r.restored, r.entered_other, a.files()], [true, "甲", "甲", 4], "关掉就是取消，旧号的新登录留着");
    const out = await adding("cancel-out", ({ e }) => [() => { e.files.dirs.set(dir, state(0)); e.uidHint.loggedOut = true; }, () => { e.proc.otherPids = []; }], { alias: "丙" });
    assert.equal((await out.run).restored, "甲");
    assert.equal(out.files(), 1, "退出登录后关掉：换回原来的号");
    const late = await (await adding("timeout", ({ enter }) => [() => enter(4, "800000001")], { alias: "丙", waitMs: 9000 })).run;
    assert.deepEqual([late.timed_out, late.entered_other], [true, "甲"]);
    ok("HoYoverse 版加号：旧号进过再关掉是取消，退出登录后关掉会换回来，超时写明进的是别的号");
  }
  {
    // 2026-12-19 实测发现：同一局里换号，UidInfo 还是旧号的。认错的话，新号的登录会存进旧号的记录
    const e = fakeEnv(join(tmp, "global-relogin")), s = createSwitcher(e.deps), g = GAMES[biz];
    Object.assign(e.launcher, { candidates: [exe], files: new Set([exe]) });
    const save = async (n, uid) => { e.files.dirs.set(dir, state(n)); Object.assign(e.uidHint, { uid, mtimeMs: e.tick() }); await s.capture({ biz }); };
    await save(2, "800000002"); await save(1, "800000001");
    e.files.dirs.set(dir, state(5));
    e.uidHint.outdated = true;
    for (const same of [null, "800000001"]) {
      if (same) e.values.set(`${g.key}|${g.uid}`, encodeUid(g.uidType, same));
      assert.equal((await s.current(biz)).state, "unsure");
      await rejects(s.capture({ biz }), "UID_UNSURE");
      await rejects(s.switchTo("800000001", { biz }), "UNSAVED_LOGIN");
    }
    e.values.set(`${g.key}|${g.uid}`, encodeUid(g.uidType, "800000002"));
    assert.equal((await s.switchTo("800000001", { biz })).refreshed, "800000002", "更新的是真正登着的那个号");
    assert.deepEqual(e.files.dirs.get(dir), state(1), "800000001 的存档没被盖掉");
    // 米哈游版的 Last UID 不可信：只说认不准
    const c = fakeEnv(join(tmp, "cn-relogin")), k = createSwitcher(c.deps);
    login(c, A, "100000001"); await k.capture({ alias: "甲" });
    login(c, B, "100000001"); c.uidHint.outdated = true;
    c.values.set(`${GAMES.hk4e_cn.key}|${GAMES.hk4e_cn.uid}`, encodeUid(g.uidType, "100000002"));
    assert.equal((await k.current()).state, "unsure");
    await assert.rejects(k.switchTo("甲"), (x) => x.code === "UNSAVED_LOGIN" && /重新打开/.test(x.message) && !/capture/.test(x.message), "这时候存也会被拒，不能叫人先存");
    ok("同一局里换过号：不信旧的 UidInfo，认不准就不存、不覆盖");
  }
  {
    const r = await (await adding("update", ({ enter }) => [() => enter(4, "800000001"), () => enter(7, "800000009"), () => enter(8, "800000002")], { update: "乙" })).run;
    assert.deepEqual([r.added, r.action, r.account.alias], [true, "updated", "乙"], "重新登录：等到要覆盖的那个号");
    const unsaved = async ({ set }) => set(3, "800000007");
    await rejects((await adding("unsaved", () => [], { alias: "丙" }, unsaved)).run, "UNSAVED_LOGIN");
    const d = await (await adding("drop", ({ enter }) => [() => enter(3, "800000007"), () => enter(6, "800000003")], { alias: "丙", discardUnsaved: true }, unsaved)).run;
    assert.equal(d.account.uid, "800000003", "说过不要存的号，进了大世界也不存成新号");
    ok("HoYoverse 版加号：重新登录登成别的号继续等；没存过的号先问，不会被当成新号");
  }

  assert.deepEqual(unpackFiles(packFiles(state(5).reverse())), state(5));
  const one = (name) => [{ name, bytes: Buffer.from("x") }];
  for (const name of ["a b/登录 1.dat", ".state", "a/.x/b-1_2.bin", "a..b", "é"]) assert.deepEqual(unpackFiles(packFiles(one(name))), one(name), `存得进就要换得回：${name}`);
  for (const name of ["../x", "a/../../x", "a/.. /x", "C:/x", "/x", "a\\x", "a//x", "x.", ""]) {
    const stored = Buffer.from(JSON.stringify({ v: 1, files: [{ name, b64: "eA==" }] })); // 不经过存的那一步，直接拿来换回
    for (const f of [() => packFiles(one(name)), () => unpackFiles(stored)]) assert.throws(f, { code: "LOGIN_FILES_INVALID" }, `存和换回都要拒绝：${name}`);
  }
  const enter = "PlayerModule OnPostEnterSceneRsp\n", out = "LogoutWithConfirm: Confirm logout\n", none = "Auto login failed with code: NoAccountForAutoLogin\n";
  assert.deepEqual([out + none + enter, enter + out, none, ""].map(loggedOutSinceEnter), [false, true, true, false]);
  const T = 1797608981, at = (t) => `PlayerModule OnPostEnterSceneRsp - NowTimeStamp:${t}\n`, before = (T - 8) * 1000;
  assert.deepEqual([at(T), at(T) + out, at(T) + out + none + at(T + 181), none + at(T)].map((l) => uidInfoOutdated(l, before)), [false, true, true, false]);
  assert.equal(uidInfoOutdated(at(T) + out + at(T + 181), (T + 172) * 1000), false, "换号之后又写过就可信");
  assert.deepEqual([uidInfoOutdated("", before, at(T) + out + at(T + 181)), uidInfoOutdated(at(T + 900), before, at(T) + out + at(T + 181))], [true, false], "这一局还没进大世界，看上一局");
  if (process.platform === "win32") {
    const { winFiles } = await import("./win.mjs");
    const real = join(tmp, "HoYo Pass");
    assert.deepEqual(await winFiles.read(real), []);
    mkdirSync(join(real, "old"), { recursive: true });
    writeFileSync(join(real, "old", "extra"), "x");
    await winFiles.write(real, state(7));
    assert.deepEqual(await winFiles.read(real), state(7), "多出来的文件删掉，其余原样");
    await winFiles.write(real, []);
    assert.deepEqual(await winFiles.read(real), []);
  }
  ok("HoYoverse 版：文件名不能跑出文件夹，认得退出登录的日志，真文件原样读写");
}
