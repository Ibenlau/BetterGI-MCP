// 多账号切换的离线测试：node test.mjs
// 前半用内存里的假注册表、假进程、假加密跑核心逻辑，Linux 也能跑；
// 后半只在 Windows 上跑：真 PowerShell、真 DPAPI，写的是临时测试键 HKCU\Software\bgi-mcp-test-*，跑完删掉，不碰游戏的键。
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AccountError, GAMES, createSwitcher, loggedOutSinceEnter, sha256 } from "./core.mjs";
import { run } from "./accounts.mjs";
import { checkArgv, poll, request, serve } from "./runner.mjs";
import { createService } from "./service.mjs";
import { fileAudit, fileStore } from "./store.mjs";

let passed = 0;
const ok = (name) => { passed++; console.log(`  通过：${name}`); };
const tmp = mkdtempSync(join(tmpdir(), "bgi-accounts-"));
import { runAddTests } from "./test-add.mjs";
import { runFilesTests } from "./test-files.mjs";
import { runSafetyTests } from "./test-safety.mjs";
import { runSingleTests } from "./test-single.mjs";
import { A, B, B2, C, adlNow, fakeEnv, g, login, loginOnly, logoutLoginOnly, rejects, sleep } from "./test-fake.mjs";

// --- 主路径：保存两个号、识别、切换，字节一点不差 ---
const dir = join(tmp, "main");
const env = fakeEnv(dir);
const sw = createSwitcher(env.deps);
const outputs = [];
const keep = (x) => { outputs.push(JSON.stringify(x)); return x; };
{
  assert.equal(keep(await sw.current()).state, "empty");
  await rejects(sw.capture({ alias: "A" }), "REGISTRY_EMPTY");

  login(env, A, "100000001");
  assert.equal(keep(await sw.current()).state, "unsaved");
  const a = keep(await sw.capture({ alias: "账号A" }));
  assert.equal(a.action, "created");
  assert.equal(a.account.uid, "100000001", "从游戏记下的 UidInfo 读出 UID");
  const cur = keep(await sw.current());
  assert.equal(cur.state, "matched");
  assert.equal(cur.account.alias, "账号A");

  login(env, B, "100000002");
  keep(await sw.capture({ alias: "账号B" }));
  assert.equal(keep(await sw.current()).account.alias, "账号B");

  const r = keep(await sw.switchTo("账号A"));
  assert.equal(r.already_current, false);
  assert.ok(adlNow(env).equals(A), "写回的字节和保存时一模一样");
  assert.equal(env.values.get(`${g.key}|${g.uid}`).bytes.toString(), "100000001\0", "Last UID 一起写回");
  assert.equal(keep(await sw.current()).account.alias, "账号A");
  assert.ok(keep(await sw.list()).find((x) => x.alias === "账号A").is_current);
  ok("保存 A、B 两个号，切回 A：任意字节原样写回，UID 同步，能认出当前号");

  const again = keep(await sw.capture({ alias: "账号A" }));
  assert.equal(again.action, "updated");
  assert.equal((await sw.list()).length, 2);
  assert.equal(keep(await sw.switchTo("账号A")).already_current, true);
  ok("同一个登录态只存一份；已经是这个号就不再写注册表");

  // 游戏刷新了 A 的登录态（字节变了，UID 不变）：认得出还是 A，切走前先更新快照，切回来写的是新的
  const A2 = randomBytes(2100);
  login(env, A2, "100000001");
  const rotated = keep(await sw.current());
  assert.equal(rotated.account.alias, "账号A");
  assert.equal(rotated.snapshot_outdated, true);
  const away = keep(await sw.switchTo("账号B"));
  assert.equal(away.refreshed, "账号A");
  assert.ok(adlNow(env).equals(B));
  keep(await sw.switchTo("账号A"));
  assert.ok(adlNow(env).equals(A2), "切回来写的是刷新后的登录态");
  login(env, A, "100000001");
  assert.equal(keep(await sw.capture()).action, "updated", "按 UID 认出是同一个号，不新建");
  assert.equal((await sw.list()).length, 2);
  ok("登录态被游戏刷新后：按 UID 认出同一个号，切走前自动更新快照，不重复保存");

  // 实测：登着 B 玩完，Last UID 键仍是 A 的。只能按 UidInfo 认成 B，切走前更新的是 B

  login(env, B2, "100000002");
  env.values.set(`${g.key}|${g.uid}`, { kind: "binary", bytes: Buffer.from("100000001\0") });
  assert.equal(keep(await sw.current()).account.alias, "账号B");
  assert.equal(keep(await sw.switchTo("账号A")).refreshed, "账号B");
  keep(await sw.switchTo("账号B"));
  assert.ok(adlNow(env).equals(B2), "B 的新登录态存在 B 名下");
  keep(await sw.switchTo("账号A"));
  assert.ok(adlNow(env).equals(A));
  ok("Last UID 键和实际登录的号对不上时，按游戏记下的 UID 认号");
}

// --- 红线：游戏开着不切、写坏自动回滚、并发互斥、解不开不写 ---
{
  env.proc.pids = [4321];
  const before = adlNow(env);
  await rejects(sw.switchTo("账号B"), "GAME_RUNNING");
  assert.ok(adlNow(env).equals(before));
  env.proc.pids = [];
  ok("游戏开着时拒绝切号，注册表不动");

  env.reg.failOn = (name) => name === g.uid;
  await assert.rejects(sw.switchTo("账号B"), (e) => e.code === "REGISTRY_WRITE_FAILED" && e.details.rolled_back === true);
  assert.ok(adlNow(env).equals(A), "写 UID 失败后登录态回滚成 A");
  assert.equal(env.values.get(`${g.key}|${g.uid}`).bytes.toString(), "100000001\0");

  ok("写到一半失败，自动回滚到切换前");

  env.reg.delay = 30;
  const results = await Promise.allSettled([sw.switchTo("账号B"), sw.switchTo("账号B")]);
  env.reg.delay = 0;
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(results.find((x) => x.status === "rejected").reason.code, "SWITCH_IN_PROGRESS");
  assert.ok(adlNow(env).equals(B2), "B 的快照此时已是刷新后的");
  ok("两个切号同时来，后到的报 SWITCH_IN_PROGRESS");

  const data = JSON.parse(readFileSync(join(dir, "accounts.json"), "utf8"));
  const saved = data.accounts.find((x) => x.alias === "账号A");
  saved.payload = Buffer.from("ENC1garbage").toString("base64");
  await env.store.save(data);
  const writes = env.reg.writes;
  await rejects(sw.switchTo("账号A"), "CREDENTIAL_DECRYPT_FAILED");
  assert.equal(env.reg.writes, writes, "校验不过时一次都没写");
  ok("凭证解不开或校验不过，不写注册表");
}

// --- 过期号重登后覆盖、删除不动注册表 ---
{
  login(env, C, "100000001");
  const r = keep(await sw.capture({ update: "账号A" }));
  assert.equal(r.action, "updated");
  assert.equal(r.account.fingerprint, sha256(C).slice(0, 8));
  await rejects(sw.capture({ update: "账号B" }), "UID_MISMATCH"); // 登着账号A，覆盖不了账号B
  keep(await sw.edit("账号B", { status: "expired" }));
  await rejects(sw.edit("账号B", { status: "bad" }), "INVALID_STATUS");
  const removed = keep(await sw.remove("账号A"));
  assert.equal(removed.removed.alias, "账号A");
  assert.ok(adlNow(env).equals(C), "删除记录不动注册表");
  assert.equal(keep(await sw.current()).state, "unsaved");
  ok("--update 覆盖过期号；改状态；删除只删记录");
}

// --- 加新号：清掉登录态。没存过的号、游戏开着都不清 ---
{
  const e3 = fakeEnv(join(tmp, "clear"));
  const s3 = createSwitcher(e3.deps);
  login(e3, A, "100000001");
  await rejects(s3.clear(), "UNSAVED_LOGIN");
  assert.ok(adlNow(e3).equals(A));
  await s3.capture({ alias: "甲" });
  e3.proc.pids = [1];
  await rejects(s3.clear(), "GAME_RUNNING");
  e3.proc.pids = [];
  login(e3, randomBytes(1200), "100000001");
  const r = await s3.clear();
  assert.equal(r.cleared, true);
  assert.equal(r.refreshed, "甲", "清之前先把刷新过的登录态存好");
  assert.equal(adlNow(e3), undefined);
  assert.equal((await s3.current()).state, "empty");
  assert.equal((await s3.clear()).cleared, false);
  ok("clear：当前号存过才清，清前更新快照，游戏开着不清");
}

// --- 首次打开一键存入：只找进过游戏、没存过的号；确认后换了号就不存 ---
{
  const e = fakeEnv(join(tmp, "unsaved-list"));
  const s = createSwitcher(e.deps);
  assert.deepEqual(await run(["unsaved"], e.deps), { unsaved: [] }, "没登录");
  login(e, A, null);
  assert.deepEqual((await s.unsaved()).unsaved, [], "没进过游戏，认不出是谁");
  login(e, A, "100000001");
  assert.deepEqual((await s.unsaved()).unsaved, [{ game_biz: "hk4e_cn", uid: "100000001" }]);
  assert.equal((await s.list()).length, 0, "只查不存");
  logoutLoginOnly(e, B);
  assert.deepEqual((await s.unsaved()).unsaved, [], "退出登录");
  login(e, B, "100000002");
  assert.deepEqual(await run(["save-unsaved", "hk4e_cn:100000001"], e.deps), { saved: [], skipped: ["hk4e_cn:100000001"] }, "确认的不是现在这个号");
  await rejects(s.capture({ expectUid: "100000001" }), "UID_MISMATCH");
  const { saved } = await run(["save-unsaved", "hk4e_cn:100000002"], e.deps);
  assert.deepEqual([saved.length, saved[0].alias, saved[0].uid], [1, "100000002", "100000002"]);
  assert.deepEqual((await s.unsaved()).unsaved, [], "存过的不再提示");
  await rejects(run(["save-unsaved"], e.deps), "BAD_ARGS");
  ok("一键存入当前登录的号：空、退登、没进过游戏的不算，换了号不存，名字用 UID");
}

// --- 游戏里“登录其他账号”登了新号、没存：切号先拦下（关游戏之前就拦），用户确认不要才切走 ---
{
  const e7 = fakeEnv(join(tmp, "unsaved-switch"));
  const s7 = createSwitcher(e7.deps);
  login(e7, A, "100000001");
  await s7.capture({ alias: "甲" });
  login(e7, B, "100000002");
  await rejects(s7.switchTo("甲"), "UNSAVED_LOGIN");
  assert.ok(adlNow(e7).equals(B), "拦下时不动注册表");
  e7.proc.pids = [1];
  await rejects(s7.switchTo("甲", { forceClose: true }), "UNSAVED_LOGIN");
  assert.equal(e7.proc.closes, 0, "没白关游戏");
  e7.proc.pids = [];
  const r = await run(["switch", "甲", "--discard-unsaved"], e7.deps);
  assert.equal(r.discarded_unsaved.fingerprint, sha256(B).slice(0, 8));
  assert.ok(adlNow(e7).equals(A));
  ok("切号：当前号没存过先拦下，--discard-unsaved 才切走");
}

// --- 切号后停在登录界面，游戏自动登录改了登录态：再切号不拦，原来的存档不动；进了游戏就照常按 UID 认 ---
{
  const e9 = fakeEnv(join(tmp, "not-entered"));
  const s9 = createSwitcher(e9.deps);
  login(e9, B, "100000002");
  await s9.capture({ alias: "乙" });
  login(e9, A, "100000001");
  await s9.capture({ alias: "甲" });
  await s9.switchTo("乙");
  loginOnly(e9, C);
  const cur = await s9.current();
  assert.deepEqual([cur.state, cur.expected.alias], ["not_entered", "乙"]);
  e9.proc.pids = [1];
  const r = await s9.switchTo("甲", { forceClose: true });
  assert.deepEqual([r.closed.method, r.discarded_unsaved.reason], ["graceful", "not_entered"]);
  assert.equal((await s9.list()).find((x) => x.alias === "乙").fingerprint, sha256(B).slice(0, 8), "乙的快照没动");
  await s9.switchTo("乙");
  login(e9, C, "100000003"); // 登了新号并进了游戏：是真的没存过，要拦
  await rejects(s9.switchTo("甲"), "UNSAVED_LOGIN");
  ok("切号后还没进游戏、登录态被游戏刷新：不误拦，不动存档");
}

// --- 游戏里退出登录、登了别的号却没进游戏：UidInfo 还是上一个号，不能认成它、拿新号覆盖它的快照 ---
{
  const e8 = fakeEnv(join(tmp, "ingame-logout"));
  const s8 = createSwitcher(e8.deps);
  login(e8, A, "100000001");
  await s8.capture({ alias: "甲" });
  login(e8, B, "100000002");
  await s8.capture({ alias: "乙" });
  await s8.switchTo("甲");
  login(e8, A, "100000001"); // 切号后进了游戏，UidInfo 比切号新
  logoutLoginOnly(e8, C);
  const cur = await s8.current();
  assert.equal(cur.state, "logged_out", "不认成甲");
  assert.equal(cur.detected_uid, null);
  const r = await s8.switchTo("乙"); // 不拦，直接换掉
  assert.equal(r.discarded_unsaved.reason, "logged_out");
  assert.ok(adlNow(e8).equals(B));
  assert.equal((await s8.list()).find((x) => x.alias === "甲").fingerprint, sha256(A).slice(0, 8), "甲的快照没被覆盖");
  login(e8, C, "100000003"); // 新号进过游戏：照常认出 UID，是真号，要拦
  const c2 = await s8.current();
  assert.equal(c2.state, "unsaved");
  assert.equal(c2.detected_uid, "100000003");
  await rejects(s8.switchTo("甲"), "UNSAVED_LOGIN");
  const log = (...lines) => lines.map((l) => `[t] ${l}`).join("\n");
  assert.equal(loggedOutSinceEnter(log("PlayerModule OnPostEnterSceneRsp", "HoYoSDKLogoutConfirm OnLogout, isSaved: True")), true);
  assert.equal(loggedOutSinceEnter(log("HoYoSDKLogoutConfirm OnLogout, isSaved: True", "PlayerModule OnPostEnterSceneRsp")), false);
  assert.equal(loggedOutSinceEnter(log("PlayerModule OnPostEnterSceneRsp")), false);
  assert.equal(loggedOutSinceEnter(""), false, "日志里没有这两种记录就照旧");
  ok("游戏里退出登录后没进游戏：不按 UidInfo 认号，切号直接换掉；进过游戏的新号照样拦");
}

// --- 2026-12-17 审查发现：clear 后登录新号、没进游戏就退出，UidInfo 还是旧号的。不能把新号认成旧号、覆盖旧号的凭证 ---
{
  const e6 = fakeEnv(join(tmp, "stale"));
  const s6 = createSwitcher(e6.deps);
  login(e6, A, "100000001");
  await s6.capture({ alias: "甲" });
  await s6.clear();
  loginOnly(e6, B);
  const cur = await s6.current();
  assert.equal(cur.state, "unsaved", "不认成甲");
  assert.equal(cur.detected_uid, null, "UidInfo 在 clear 之后没更新过，不用");
  await rejects(s6.clear(), "UNSAVED_LOGIN"); // 以前会先把新号的登录态存进甲名下再清
  const r = await s6.capture({ alias: "乙" });
  assert.equal(r.action, "created");
  assert.equal(r.account.uid, null, "不拿甲的 UID 当新号的");
  assert.ok(r.warnings.some((w) => w.includes("UID")));
  const jia = (await s6.list()).find((x) => x.alias === "甲");
  assert.equal(jia.fingerprint, sha256(A).slice(0, 8), "甲的凭证没被覆盖");
  await s6.switchTo("甲");
  assert.ok(adlNow(e6).equals(A));

  // 切号之后进了游戏：UidInfo 是切号后写的，游戏刷新了登录态也照样按 UID 认出甲
  login(e6, randomBytes(1100), "100000001");
  assert.equal((await s6.current()).account.alias, "甲");
  // 第二道防线：只靠 UID 认出甲，却要存成别的备注名，拦下来
  await rejects(s6.capture({ alias: "丙" }), "UID_MATCHES_OTHER");
  assert.equal((await s6.capture()).action, "updated");
  assert.equal((await s6.list()).length, 2);
  ok("clear 或切号后游戏还没记下新 UID：不按旧 UID 认号；按 UID 认出却给了别的备注名就拦下");
}

// --- 启动游戏：路径只认游戏本体，没设置就用探测到的，切完再启动 ---
{
  const e4 = fakeEnv(join(tmp, "launch"));
  const s4 = createSwitcher(e4.deps);
  const L = e4.launcher;
  const game = "E:\\Genshin Impact Game\\YuanShen.exe";
  login(e4, A, "100000001");
  await s4.capture({ alias: "甲" });
  login(e4, B, "100000002");
  await s4.capture({ alias: "乙" });

  await rejects(s4.launch(), "GAME_PATH_UNKNOWN");
  L.candidates = ["C:\\Program Files\\miHoYo Launcher\\games\\Genshin Impact Game\\YuanShen.exe", game, "E:\\genshin impact game\\yuanshen.exe"];
  L.files.add(game);
  assert.deepEqual((await s4.profile()).detected_exe_paths, [game], "只留存在的，大小写不同算同一个");
  const r = await s4.switchTo("甲", { launch: true });
  assert.ok(adlNow(e4).equals(A));
  assert.deepEqual(r.launch, { launched: true, pid: 999, exe_path: game, exe_source: "detected", in_front: true });
  assert.deepEqual(L.started.at(-1), { exe: game, args: "", cwd: "E:\\Genshin Impact Game", biz: "hk4e_cn" }, "工作目录是游戏所在目录，带上区服好找免 UAC 任务");
  await rejects(s4.launch(), "GAME_RUNNING");
  await rejects(s4.switchTo("乙", { launch: true }), "GAME_RUNNING");
  assert.ok(adlNow(e4).equals(A), "游戏开着时不切也不启动");
  ok("切号后启动游戏：没设置路径就用探测到的，工作目录对，游戏开着拒绝");

  e4.proc.pids = [];
  await rejects(s4.profile({ exe: "C:\\Program Files\\miHoYo Launcher\\launcher.exe" }), "INVALID_EXE_PATH");
  await rejects(s4.profile({ exe: "D:\\nowhere\\YuanShen.exe" }), "INVALID_EXE_PATH");
  await rejects(s4.profile({ exe: "YuanShen.exe" }), "INVALID_EXE_PATH");
  const other = "D:\\Games\\YuanShen.exe";
  L.files.add(other);
  await run(["profile", "--exe", other, "--args", "-screen-width 1920 -screen-height 1080 -screen-fullscreen 0"], e4.deps);
  await s4.edit("乙", { alias: "乙号" }); // 存账号库时不能把游戏路径弄丢
  const r2 = await run(["switch", "乙号", "--launch"], e4.deps);
  assert.equal(r2.launch.exe_source, "profile");
  assert.deepEqual(L.started.at(-1), { exe: other, args: "-screen-width 1920 -screen-height 1080 -screen-fullscreen 0", cwd: "D:\\Games", biz: "hk4e_cn" });
  ok("游戏路径只认游戏本体、要存在；设置的路径和启动参数优先，命令行 --launch 可用");

  e4.proc.pids = [];
  L.cancel = true;
  const r3 = await s4.switchTo("甲", { launch: true });
  assert.ok(adlNow(e4).equals(A), "取消提权不影响已经切好的号");
  assert.equal(r3.launch.launched, false);
  assert.equal(r3.launch.error.code, "LAUNCH_CANCELLED");
  L.cancel = false;
  L.silent = true;
  await rejects(s4.launch(), "LAUNCH_UNCONFIRMED");
  L.files.delete(other);
  await rejects(s4.launch(), "INVALID_EXE_PATH");
  ok("取消提权、启动后看不到进程、设置的路径没了：照实报错，号照样切好");
}

// --- 游戏开着时替用户关掉再切：先校验、已是这个号不关、关不掉或取消都不切 ---
{
  const e5 = fakeEnv(join(tmp, "close"));
  const s5 = createSwitcher(e5.deps);
  const P = e5.proc;
  login(e5, A, "100000001");
  await s5.capture({ alias: "甲" });
  login(e5, B, "100000002");
  await s5.capture({ alias: "乙" });
  const game = "E:\\Game\\YuanShen.exe";
  e5.launcher.candidates = [game];
  e5.launcher.files.add(game);

  // 登着乙在玩，游戏退出时把乙的新登录态写进注册表
  const B3 = randomBytes(1400);
  P.pids = [7];
  P.onClose = () => login(e5, B3, "100000002");
  e5.launcher.frontFails = true;
  const r = await run(["switch", "甲", "--force-close", "--launch"], e5.deps);
  assert.deepEqual(r.closed, { method: "graceful", pids: [7] });
  assert.equal(r.refreshed, "乙", "关掉以后才读登录态，乙退出时写的新登录态存下了");
  assert.ok(adlNow(e5).equals(A));
  assert.deepEqual([r.launch.launched, r.launch.in_front], [true, false], "没放到最前面不算启动失败");
  P.onClose = null;
  ok("--force-close：关掉游戏，存下当前号退出时的登录态，再切、再启动");

  P.pids = [8];
  const same = await s5.switchTo("甲", { forceClose: true, launch: true });
  assert.equal(same.already_current, true);
  assert.deepEqual(P.pids, [8], "已经是这个号，游戏不关");
  assert.equal(same.launch, undefined);

  const closes = P.closes;
  P.closeMode = "cancel";
  await rejects(s5.switchTo("乙", { forceClose: true }), "CLOSE_CANCELLED");
  P.closeMode = "stubborn";
  await rejects(s5.switchTo("乙", { forceClose: true }), "GAME_RUNNING");
  assert.ok(adlNow(e5).equals(A), "取消或关不掉时一点没动");
  P.closeMode = "graceful";

  const data = JSON.parse(readFileSync(join(tmp, "close", "accounts.json"), "utf8"));
  data.accounts.find((x) => x.alias === "乙").payload = Buffer.from("ENC1garbage").toString("base64");
  await e5.store.save(data);
  await rejects(s5.switchTo("乙", { forceClose: true }), "CREDENTIAL_DECRYPT_FAILED");
  assert.equal(P.closes, closes + 2, "凭证坏了就不去关游戏");
  assert.deepEqual(P.pids, [8]);
  ok("已是这个号不关；取消权限框、关不掉、凭证坏了：游戏和注册表都不动");
}

// --- 不泄漏：账号库、审计日志、所有输出里都没有凭证原文 ---
{
  const files = readFileSync(join(dir, "accounts.json"), "utf8") + readFileSync(join(dir, "audit.log"), "utf8");
  const leaks = (text) => [A, B, B2, C].some((x) => text.includes(x.toString("base64")) || text.includes(x.toString("hex")) || text.includes(sha256(x)));
  assert.ok(!leaks(files.replace(/"fingerprint": "[0-9a-f]{64}"/g, "")), "落盘的只有加密载荷和指纹字段");
  assert.ok(!leaks(outputs.join("\n")), "输出里没有凭证，也没有完整指纹");
  assert.ok(!outputs.join("\n").includes("payload"));
  ok("账号库和日志无明文凭证，输出只有脱敏字段");
}

// --- 命令行入口 ---
{
  const env2 = fakeEnv(join(tmp, "cli"));
  login(env2, A, "100000009");
  const r = await run(["capture", "--alias", "测试号"], env2.deps);
  assert.equal(r.account.alias, "测试号");
  assert.equal((await run(["list", "--game", "hk4e_cn"], env2.deps)).accounts.length, 1);
  await rejects(run(["switch"], env2.deps), "BAD_ARGS");
  await rejects(run(["list", "--game", "nope"], env2.deps), "INVALID_GAME_BIZ");
  await rejects(run(["list", "--force"], env2.deps), "BAD_ARGS");
  ok("命令行参数和区服检查");
}

// --- 执行器：请求队列走通；只做账号命令；没人来取会报错；超时先返回，之后能查到 ---
{
  const dir = join(tmp, "queue");
  const seen = [];
  const runOne = async (argv) => { seen.push(argv); if (argv[0] === "remove") throw new AccountError("ACCOUNT_NOT_FOUND", "没有"); return { echo: argv }; };
  const fast = { sleep: () => sleep(5) };
  const got = await request(dir, ["list", "--game", "hk4e_cn"], { ...fast, trigger: () => serve(dir, runOne) });
  assert.deepEqual(got.result, { echo: ["list", "--game", "hk4e_cn"] });
  const bad = await request(dir, ["remove", "甲"], { ...fast, trigger: () => serve(dir, runOne) });
  assert.equal(bad.error.code, "ACCOUNT_NOT_FOUND");
  for (const argv of [["runner", "on"], ["uac-free", "on"], ["serve-queue"], ["list", "--store", "C:\\x"], [], [1]]) {
    assert.throws(() => checkArgv(argv), (e) => e.code === "BAD_ARGS", JSON.stringify(argv));
  }
  await rejects(request(dir, ["list"], { ...fast, trigger: async () => {}, startMs: 50 }), "RUNNER_NOT_RESPONDING");
  assert.equal(await serve(dir, runOne), 0, "没人来取的请求已经撤回");
  ok("执行器：请求和结果走文件队列，只做账号命令，任务没响应时撤回请求并报错");

  let release;
  const slow = async (argv) => { await new Promise((r) => { release = r; }); return { echo: argv }; };
  const pending = await request(dir, ["current"], { ...fast, trigger: async () => { serve(dir, slow); }, waitMs: 50 });
  assert.equal(pending.done, false);
  assert.equal(pending.state, "running");
  release();
  assert.deepEqual((await poll(dir, pending.id, { ...fast, waitMs: 2000 })).result, { echo: ["current"] });
  await rejects(poll(dir, pending.id), "REQUEST_NOT_FOUND");
  ok("执行器：超过等待时间先返回 request，之后查得到结果，结果只取一次");
}

// --- 统一入口：包外直接跑；MSIX 里没启用执行器就报错并说怎么启用，启用了走执行器 ---
{
  const dir = join(tmp, "svc");
  const task = { exists: false };
  let pkg = null, svc;
  const win = {
    winTasks: {
      isolation: async () => pkg,
      query: async () => task,
      run: async () => { svc.serveQueue(async (argv) => ({ via: "runner", argv })); return true; },
    },
  };
  const direct = async (argv) => ({ via: "direct", argv });
  svc = createService({ win, dir, env: {}, nodePath: "C:\\node\\node.exe", script: "C:\\pkg\\accounts.mjs" });
  assert.equal((await svc.exec(direct, ["list"])).via, "direct");
  pkg = "Claude_1.0_x64__abc";
  svc = createService({ win, dir, env: {}, nodePath: "C:\\node\\node.exe", script: "C:\\pkg\\accounts.mjs" });
  await rejects(svc.exec(direct, ["list"]), "RUNNER_NOT_ENABLED");
  Object.assign(task, { exists: true, runLevel: "Limited", arguments: '--headless "C:\\node\\node.exe" "C:\\old\\accounts.mjs" serve-queue' });
  await rejects(svc.exec(direct, ["list"]), "RUNNER_NOT_ENABLED", "任务指向旧位置");
  task.arguments = '--headless "C:\\node\\node.exe" "C:\\pkg\\accounts.mjs" serve-queue';
  assert.deepEqual(await svc.exec(direct, ["switch", "甲"]), { via: "runner", argv: ["switch", "甲"] });
  await rejects(svc.exec(direct, ["list", "--store", "D:\\x"]), "BAD_ARGS");
  task.runLevel = "Highest";
  await rejects(svc.exec(direct, ["list"]), "RUNNER_NOT_ENABLED", "执行器不能是提权任务");
  const none = { query: async () => ({ exists: false }) };
  const byEnv = createService({ win: { winTasks: { ...none, isolation: async () => null } }, dir, env: { CLAUDE_CODE_ENTRYPOINT: "claude-desktop" } });
  await rejects(byEnv.exec(direct, ["list"]), "RUNNER_NOT_ENABLED");
  const unknown = createService({ win: { winTasks: { ...none, isolation: async () => { throw new Error("查不了"); } } }, dir, env: {} });
  await rejects(unknown.exec(direct, ["list"]), "RUNNER_NOT_ENABLED");
  ok("统一入口：包外直接跑；MSIX 里（或查不出来时）必须有指向当前位置、普通权限的执行器才走队列");
}

// 要管理员权限的步骤：整段脚本放在命令里传，不运行文件。编码后变成 8/3 倍，Windows 的命令行最长 32767
const accountsScript = readFileSync(join(import.meta.dirname, "win-accounts.ps1"), "utf8");
const uacFreeScript = readFileSync(join(import.meta.dirname, "uac-free.ps1"), "utf8");
{
  const once = (text) => assert.equal(accountsScript.split(text).length, 2, text);
  once("$si.Verb = 'runas'");
  once("-EncodedCommand ");
  assert.doesNotMatch(accountsScript, /-File\b|PSCommandPath/);
  assert.ok(uacFreeScript.length < 10_000, "uac-free.ps1 太长，命令行会放不下");
  ok("要管理员权限的步骤都在命令里传，放得下");
}

// --- Windows：真 PowerShell、真 DPAPI，只写临时测试键 ---
if (process.platform === "win32") {
  const { winRegistry, winProcess, winLauncher, dpapi } = await import("./win.mjs");
  // 只探测，不启动：结果只能是游戏本体的路径（本机没装就是空的）
  for (const biz of ["hk4e_cn", "hk4e_global"]) {
    const found = await winLauncher.detect(GAMES[biz]);
    assert.ok(found.every((p) => p.toLowerCase().endsWith(`\\${GAMES[biz].exe.toLowerCase()}`)), found.join());
  }
  assert.equal(await winLauncher.exists("C:\\bgi-mcp-no-such-file.exe"), false);
  ok("真探测游戏路径：只给出游戏本体，不存在的文件报不存在");
  // 免 UAC 的输入检查（Check 只检查、不要管理员、什么都不改）：有签名的本体才收，进程名、启动参数不对都拒绝
  const uacCheck = (games) => {
    try {
      execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(import.meta.dirname, "uac-free.ps1"), "-Mode", "Check", "-Games", Buffer.from(JSON.stringify(games)).toString("base64")], { stdio: "ignore" });
      return 0;
    } catch (e) { return e.status; }
  };
  const cmd = join(process.env.SystemRoot, "System32", "cmd.exe");
  const unsigned = join(tmp, "cmd.exe");
  writeFileSync(unsigned, randomBytes(4096));
  assert.equal(uacCheck([{ biz: "a", process: "cmd", exe: cmd, args: "" }, { biz: "b", process: "cmd", exe: cmd, args: "-x 1" }]), 0, "两个都合格");
  assert.equal(uacCheck([{ biz: "a", process: "cmd", exe: unsigned, args: "" }]), 4, "没签名");
  assert.equal(uacCheck([{ biz: "a", process: "notepad", exe: cmd, args: "" }]), 4, "进程名和文件名不符");
  assert.equal(uacCheck([{ biz: "a", process: "cmd", exe: cmd, args: "/c calc" }]), 4, "启动参数有不收的字符");
  ok("免 UAC 的输入检查：多个区服都能解析，没签名、名字不符、参数可疑都拒绝");

  // 同样的传法，去掉提权（不弹权限框），并多放行一个只检查的 Check：脚本完整到达、参数和退出码都对
  const plain = accountsScript.replace("$si.Verb = 'runas'", "").replace("-notin 'Install', 'Uninstall'", "-notin 'Check'");
  writeFileSync(join(tmp, "win-accounts.ps1"), plain);
  writeFileSync(join(tmp, "uac-free.ps1"), uacFreeScript);
  const plainRun = (action, input) => JSON.parse(execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(tmp, "win-accounts.ps1"), action], { input: JSON.stringify(input), encoding: "utf8" }));
  const checkGame = (exe) => plainRun("uacfree", { mode: "Check", games: Buffer.from(JSON.stringify([{ biz: "a", process: "cmd", exe, args: "" }])).toString("base64") });
  assert.deepEqual([checkGame(cmd).code, checkGame(unsigned).code], [0, 4]);
  const dummy = join(tmp, "bgi_mcp_test_game.exe");
  copyFileSync(process.execPath, dummy);
  const child = spawn(dummy, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore", windowsHide: true });
  try {
    await new Promise((r, e) => child.once("spawn", r).once("error", e));
    assert.equal(plainRun("close", { name: "bgi_mcp_test_game", graceSec: 1 }).method, "forced");
  } finally { child.kill(); }
  ok("要管理员权限的步骤：整段脚本能传到，参数和退出码都对，能关掉指定的程序");

  const root = `Software\\bgi-mcp-test-${randomBytes(4).toString("hex")}`;
  const key = `${root}\\原神`;
  try {
    await winRegistry.write(key, "adl", { kind: "binary", bytes: A });
    assert.ok((await winRegistry.read(key, "adl")).bytes.equals(A));
    await winRegistry.write(key, "dw", { kind: "dword", value: 0xfffffff0 });
    assert.equal((await winRegistry.read(key, "dw")).value, 0xfffffff0);
    assert.equal(await winRegistry.read(key, "missing"), null);
    assert.equal(await winRegistry.read(`${root}\\nokey`, "adl"), null);
    await winRegistry.write(key, "adl", null);
    assert.equal(await winRegistry.read(key, "adl"), null);
    ok("真注册表：中文键名下任意字节、DWORD 高位原样读写，删除和缺失都对");

    const sealed = await dpapi.protect(A);
    assert.ok(!sealed.includes(A.subarray(0, 64)));
    assert.ok((await dpapi.unprotect(sealed)).equals(A));
    await assert.rejects(dpapi.unprotect(Buffer.concat([sealed.subarray(0, 40), Buffer.alloc(8)])));
    assert.deepEqual(await winProcess.running("bgi-mcp-no-such-process"), []);
    assert.equal((await winProcess.close("bgi_mcp_no_such_process")).method, "none", "没开就不关，也不弹权限框");
    ok("真 DPAPI 加解密往返一致，篡改后解不开；查进程、关进程在进程不存在时什么都不做");

    GAMES.lab_test = { name: "测试游戏", key, process: "bgi-mcp-no-such-process", adl: "adl", uid: "uid", uidType: "binary_utf8_null" };
    const dirW = join(tmp, "win");
    const swW = createSwitcher({ reg: winRegistry, proc: winProcess, cipher: dpapi, store: fileStore(dirW), audit: fileAudit(dirW) });
    await winRegistry.write(key, "adl", { kind: "binary", bytes: A });
    await swW.capture({ biz: "lab_test", alias: "甲" });
    await winRegistry.write(key, "adl", { kind: "binary", bytes: B });
    await swW.capture({ biz: "lab_test", alias: "乙", uid: "200000002" });
    await swW.switchTo("甲", { biz: "lab_test" });
    assert.ok((await winRegistry.read(key, "adl")).bytes.equals(A));
    await swW.switchTo("乙", { biz: "lab_test" });
    assert.ok((await winRegistry.read(key, "adl")).bytes.equals(B));
    assert.equal((await winRegistry.read(key, "uid")).bytes.toString(), "200000002\0");
    assert.ok(!readFileSync(join(dirW, "accounts.json"), "utf8").includes(A.toString("base64")));
    ok("真注册表 + 真 DPAPI 跑完整的保存、切换");
  } finally {
    delete GAMES.lab_test;
    execFileSync("reg.exe", ["delete", `HKCU\\${root}`, "/f"], { stdio: "ignore" });
  }
} else {
  console.log("  跳过：Windows 部分（真注册表、DPAPI）");
}

// --- 切号窗口：四种语言条目和占位符一致；Windows 上在屏幕外打开真窗口，接假命令行，逐个点按钮 ---
{
  const here = dirname(fileURLToPath(import.meta.url));
  const texts = JSON.parse(readFileSync(join(here, "panel-lang.json"), "utf8"));
  const shape = (t) => Object.entries(t).map(([k, v]) => `${k}:${(v.match(/\{\w+\}/g) ?? []).sort().join()}`).sort();
  for (const lang of ["zh-Hant", "en", "ja"]) assert.deepEqual(shape(texts[lang]), shape(texts["zh-Hans"]), lang);
  ok("切号窗口：四种语言的条目和占位符一致");
  if (process.platform === "win32") {
    const out = execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-STA", "-File", join(here, "test-panel.ps1"), "-Node", process.execPath, "-Dir", join(tmp, "panel")], { encoding: "utf8", timeout: 180_000 });
    assert.equal(out.match(/^PASS /gm)?.length, 15, out);
    ok("切号窗口：只开一个、切换、连上 BetterGI、先问再关游戏、没存的号、加号、登错号、改名删除、报错、免 UAC、另一个区服开着、首次打开存入当前的号、区服和语言");
  }
}

await runAddTests(ok);
await runSingleTests(ok, tmp);
await runFilesTests(ok, tmp);
await runSafetyTests(ok, tmp);

rmSync(tmp, { recursive: true, force: true });
console.log(`账号切换：${passed} 项全部通过`);
