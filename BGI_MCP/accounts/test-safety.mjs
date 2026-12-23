// 出错、并发、被打断时不弄丢、不弄混登录态的离线测试（2026-12-23 审计发现的几处）。由 test.mjs 调用。
// 前面全用假环境，Linux 也能跑；最后一段只在 Windows 上跑：免 UAC 的脚本配假的计划任务命令，不提权、不建任务
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs, { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { GAMES, createSwitcher, sha256 } from "./core.mjs";
import { poll, request, serve } from "./runner.mjs";
import { fileStore, writeAtomic } from "./store.mjs";
import { A, B, B2, C, adlNow, fakeEnv, login, loginOnly, rejects, sleep } from "./test-fake.mjs";
import { createStart } from "./win.mjs";

const eperm = () => Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
const aged = (file, minutes) => { const t = new Date(Date.now() - minutes * 60_000); utimesSync(file, t, t); };

async function changeTests(ok, tmp) {
  // 登着甲，另存了乙
  const setup = async (name) => {
    const dir = join(tmp, name), e = fakeEnv(dir), s = createSwitcher(e.deps);
    login(e, B, "100000002"); await s.capture({ alias: "乙" });
    login(e, A, "100000001"); await s.capture({ alias: "甲" });
    const disk = () => JSON.parse(readFileSync(join(dir, "accounts.json"), "utf8"));
    const jia = () => disk().accounts.find((a) => a.alias === "甲").fingerprint;
    return { e, s, disk, jia };
  };
  for (const [name, change] of [["switch", (s) => s.switchTo("乙")], ["clear", (s) => s.clear()]]) {
    {
      const { e, s, disk } = await setup(`save-fails-${name}`);
      const save = e.store.save, before = disk(), writes = e.reg.writes;
      e.store.save = async () => { throw eperm(); };
      await assert.rejects(change(s), { code: "EPERM" });
      e.store.save = save;
      assert.ok(adlNow(e).equals(A) && e.reg.writes === writes, "账号库存不了，注册表就不能动");
      assert.deepEqual(disk(), before);
      assert.equal((await s.current()).account.alias, "甲");
    }
    {
      const { e, s, disk } = await setup(`undo-${name}`);
      const before = disk();
      e.reg.failOn = () => true;
      await assert.rejects(change(s), (x) => x.code === "REGISTRY_WRITE_FAILED" && x.details.rolled_back);
      assert.ok(adlNow(e).equals(A));
      assert.deepEqual(disk(), before, "注册表恢复了，账号库里的记号也撤掉");
      loginOnly(e, B2);
      assert.equal((await s.current()).account.alias, "甲", "照样按 UID 认得出");
    }
    {
      // 登录态换掉以后程序就断了（后面的写入、回滚都没做成）：旧的 UidInfo 不能再把别的号认成甲
      const { e, s, jia } = await setup(`killed-${name}`);
      const write = e.reg.write;
      let n = 0;
      e.reg.write = async (...a) => { if (n++) throw new Error("断了"); await write(...a); if (name === "clear") throw new Error("断了"); };
      await assert.rejects(change(s), (x) => x.code === "REGISTRY_WRITE_FAILED" && x.details.rolled_back === false);
      e.reg.write = write;
      loginOnly(e, C); // 游戏在登录界面刷新了登录态，还没进游戏
      assert.notEqual((await s.current()).account?.alias, "甲");
      await s.switchTo("乙", { discardUnsaved: true });
      assert.equal(jia(), sha256(A), "甲的存档没被别的号盖掉");
      await s.switchTo("甲");
      assert.ok(adlNow(e).equals(A));
    }
  }
  ok("切号、清除：账号库存不了就不动注册表；写失败两边一起恢复；中途断掉也不会把别的号存进旧号");

  const biz = "hk4e_global", exe = "D:\\G\\GenshinImpact.exe", dir = join(tmp, "read-locked");
  const e = fakeEnv(dir), s = createSwitcher(e.deps), read = e.files.read, held = [];
  Object.assign(e.launcher, { candidates: [exe], files: new Set([exe]) });
  e.files.dirs.set(join("D:/G", GAMES[biz].loginDir), [{ name: "a", bytes: A }]);
  Object.assign(e.uidHint, { uid: "800000001", mtimeMs: e.tick() });
  e.files.read = async (d) => { held.push(existsSync(join(dir, "accounts.lock"))); return read(d); };
  await s.capture({ biz });
  assert.ok(held.length && held.every(Boolean));
  const release = await e.store.lock();
  held.length = 0;
  await rejects(s.capture({ biz }), "SWITCH_IN_PROGRESS");
  assert.equal(held.length, 0, "别的命令正在写时不去读");
  await release();
  ok("保存账号：拿到锁以后才读登录文件");
}

async function lockTests(ok, tmp) {
  const dir = join(tmp, "locks"), store = fileStore(dir);
  for (const [name, take] of [["accounts.lock", () => store.lock()], ["launch.lock", () => store.launchLock()]]) {
    const file = join(dir, name);
    const first = await take();
    aged(file, 5);
    await rejects(take(), "SWITCH_IN_PROGRESS"); // 进程还在，可能停在权限框上
    aged(file, 16);
    const second = await take();
    const text = readFileSync(file, "utf8");
    await first();
    assert.equal(readFileSync(file, "utf8"), text, "先前那个结束时不能删掉后来的锁");
    await rejects(take(), "SWITCH_IN_PROGRESS");
    await second();
    assert.ok(!existsSync(file));
    writeFileSync(file, "999999999 dead");
    await (await take())(); // 那个进程早没了
    writeFileSync(file, ""); // 旧版留下的，没有进程号
    await rejects(take(), "SWITCH_IN_PROGRESS");
    aged(file, 3);
    await (await take())();
  }
  ok("锁：只删自己的；拿锁的进程还在就不抢，没了马上清掉");

  const file = join(dir, "x.json");
  let n = 0;
  await writeAtomic(file, "1", (...a) => { if (n++ < 2) throw eperm(); renameSync(...a); });
  assert.deepEqual([readFileSync(file, "utf8"), n], ["1", 3]);
  await assert.rejects(writeAtomic(file, "2", () => { throw Object.assign(new Error("满了"), { code: "ENOSPC" }); }), { code: "ENOSPC" });
  assert.deepEqual([readFileSync(file, "utf8"), readdirSync(dir)], ["1", ["x.json"]], "旧文件还在，不留临时文件");
  ok("写文件：短暂被占用会重试，真写不了时旧文件不动");
}

async function queueTests(ok, tmp) {
  const dir = join(tmp, "queue-safety"), q = join(dir, "queue");
  mkdirSync(q, { recursive: true });
  const echo = async (argv) => ({ echo: argv[1] });
  const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const at = (kind, n) => join(q, `${kind}-${id(n)}.json`);
  const put = (n) => writeFileSync(at("req", n), JSON.stringify({ id: id(n), argv: ["edit", String(n)] }));

  // 查不到、删不掉的文件：跳过，后面的请求照做
  symlinkSync(join(tmp, "no-such-dir"), join(q, "req-gone"), "junction");
  mkdirSync(join(q, "req-dir"));
  aged(join(q, "req-dir"), 120);
  put(1);
  assert.equal(await serve(dir, echo), 1);
  assert.equal((await poll(dir, id(1))).result.echo, "1");
  rmSync(join(q, "req-dir"), { recursive: true });
  rmSync(join(q, "req-gone"), { force: true, recursive: true });

  for (let n = 10; n < 30; n++) put(n);
  const done = [];
  const slow = async (argv) => { await sleep(1); done.push(argv[1]); return echo(argv); };
  await Promise.all([serve(dir, slow), serve(dir, slow), serve(dir, slow)]);
  assert.deepEqual([done.length, new Set(done).size], [20, 20], "每个只做一次");
  for (let n = 10; n < 30; n++) assert.equal((await poll(dir, id(n))).result.echo, String(n));

  put(7);
  writeFileSync(at("work", 7), "{}");
  assert.equal(await serve(dir, echo), 0, "别的执行器已经占住的不再做");
  rmSync(at("work", 7));
  rmSync(at("req", 7));

  put(2); put(3);
  assert.equal(await serve(dir, echo, { write: async (file, text) => { if (file === at("res", 2)) throw eperm(); return writeAtomic(file, text); } }), 1);
  assert.equal((await poll(dir, id(3))).result.echo, "3");
  assert.equal((await poll(dir, id(2))).state, "running");
  ok("执行器：单个文件删不掉、写不了都不退出，几个执行器同时跑也只做一次");

  // 正好在查的当口被取走、做完
  const real = fs.existsSync;
  const during = async (steps, fn) => {
    fs.existsSync = (p) => { const seen = real(p); if (/(req|work)-[^\\/]+$/.test(p)) steps.shift()?.(); return seen; };
    syncBuiltinESMExports();
    try { return await fn(); } finally { fs.existsSync = real; syncBuiltinESMExports(); }
  };
  const take = () => renameSync(at("req", 4), at("work", 4));
  const finish = () => { writeFileSync(at("res", 4), '{"result":4}'); rmSync(at("work", 4)); };
  put(4);
  assert.equal((await during([take], () => poll(dir, id(4)))).done, false, "第一眼之后被取走");
  assert.equal((await during([finish], () => poll(dir, id(4)))).result, 4, "第一眼之后做完了");
  ok("执行器：查的当口请求被取走或做完，不误报找不到");

  aged(at("work", 2), 19);
  assert.equal((await poll(dir, id(2))).state, "running");
  aged(at("work", 2), 21);
  assert.equal((await poll(dir, id(2))).error.code, "REQUEST_INTERRUPTED");
  await rejects(poll(dir, id(2)), "REQUEST_NOT_FOUND");
  writeFileSync(at("work", 5), "{}");
  aged(at("work", 5), 21);
  await serve(dir, echo);
  assert.ok(existsSync(at("res", 5)) && !existsSync(at("work", 5)), "清理时也会处理");
  assert.equal((await poll(dir, id(5))).error.code, "REQUEST_INTERRUPTED");
  // 排队很久才被取走的，从取走时算起
  put(6);
  aged(at("req", 6), 30);
  let state;
  await serve(dir, async (argv) => { await serve(dir, echo); state = (await poll(dir, id(6))).state; return echo(argv); });
  assert.equal(state, "running");
  assert.equal((await poll(dir, id(6))).result.echo, "6");
  assert.deepEqual((await request(dir, ["edit", "7"], { trigger: () => serve(dir, echo) })).result, { echo: "7" });
  assert.deepEqual(readdirSync(q), []);
  ok("执行器：做到一半被打断，超过 20 分钟报失败，不会一直显示执行中");
}

async function startTests(ok, tmp) {
  const exe = "D:\\Games\\YuanShen.exe", o = { exe, args: "", cwd: "D:\\Games", biz: "hk4e_cn" };
  const start = (statuses, { cancelled = false } = {}) => {
    const calls = [];
    return { calls, run: createStart({
      games: () => ({ hk4e_cn: { process: "YuanShen", exe, args: "" } }),
      run: async (name) => { calls.push(name); return true; },
      status: (...a) => { assert.deepEqual(a.slice(0, 2), ["Start", "YuanShen"]); return statuses.shift() ?? null; },
      shell: async (action) => { calls.push(action); return { cancelled }; },
      wait: async () => {},
    }) };
  };
  const good = start([null, null, { method: "started" }]);
  assert.deepEqual([await good.run(o), good.calls], [{ via: "task" }, ["GameStart-hk4e_cn"]]);
  const silent = start([]);
  assert.deepEqual([await silent.run(o), silent.calls.length], [{ via: "task" }, 1], "没写结果：由后面看进程决定，不重复启动");
  const mismatch = start([null, { method: "signature_mismatch" }]);
  const r = await mismatch.run(o);
  assert.deepEqual([r.via, r.uac_free_stale, mismatch.calls], ["shell", true, ["GameStart-hk4e_cn", "start"]]);
  assert.match(r.note, /重新启用一次免 UAC/);
  await assert.rejects(start([{ method: "signature_mismatch" }], { cancelled: true }).run(o), (x) => x.code === "LAUNCH_CANCELLED" && /重新启用/.test(x.message) && x.details.uac_free_stale);
  assert.deepEqual((await start([{ method: "failed" }]).run(o)).uac_free_stale, undefined);

  // 整条走一遍：切号加启动，提示要带到结果里
  const e = fakeEnv(join(tmp, "stale-signature")), s = createSwitcher(e.deps);
  Object.assign(e.launcher, { candidates: [exe], files: new Set([exe]) });
  login(e, B, "100000002"); await s.capture({ alias: "乙" });
  login(e, A, "100000001"); await s.capture({ alias: "甲" });
  const viaTask = start([{ method: "signature_mismatch" }]).run;
  e.launcher.start = async (x) => { const how = await viaTask(x); e.proc.pids = [9]; return how; };
  const { launch } = await s.switchTo("乙", { launch: true });
  assert.ok(launch.launched && launch.uac_free_stale && /重新启用/.test(launch.note));
  ok("游戏换了签名证书：免 UAC 启动不了就改用权限弹窗，并提示重新启用一次");
}

// uac-free.ps1 真跑一遍，计划任务命令、权限设置换成假的，%ProgramData% 指到临时目录
function uacScriptTests(ok, tmp) {
  const dir = join(tmp, "uac"), ctl = join(dir, "ctl");
  mkdirSync(join(ctl, "status"), { recursive: true });
  const src = readFileSync(join(import.meta.dirname, "uac-free.ps1"), "utf8").replaceAll("\r\n", "\n");
  const swap = (text, from, to) => { assert.equal(text.split(from).length, 2, from); return text.replace(from, () => to); };
  writeFileSync(join(ctl, "game-control.ps1"), src.split("$ControlScript = @'\n")[1].split("\n'@\n")[0]);
  writeFileSync(join(dir, "install.ps1"), swap(swap(src, "(New-Object Security.Principal.WindowsPrincipal $me).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)", "$true"),
    "            Lock-Task $pair[0]\n", "            if ($global:failAt -eq $pair[0]) { throw 'simulated' }\n"));
  const exe = join(dir, "bgi_mcp_test_game.exe");
  copyFileSync(join(process.env.SystemRoot, "System32", "cmd.exe"), exe);
  writeFileSync(join(dir, "bgi_mcp_unsigned.exe"), "x");
  writeFileSync(join(dir, "drive.ps1"), `param([string]$Dir)
$ErrorActionPreference = 'Stop'
$env:ProgramData = Join-Path $Dir 'pd'
$root = Join-Path $env:ProgramData 'BetterGI-MCP'
$global:tasks = @()
function Get-ScheduledTask { $global:tasks | ForEach-Object { [pscustomobject]@{ TaskName = $_ } } }
function Unregister-ScheduledTask { param($TaskPath, $TaskName, [switch]$Confirm) $global:tasks = @($global:tasks | Where-Object { $_ -ne $TaskName }) }
function Register-ScheduledTask { param($TaskPath, $TaskName, $Action, $Principal, $Settings, $Description, [switch]$Force) $global:tasks += $TaskName }
function New-ScheduledTaskAction {}
function New-ScheduledTaskPrincipal {}
function New-ScheduledTaskSettingsSet {}
function Set-Acl {}
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
function Try-It([string]$Mode, [string]$Name, [string]$Sid, [string]$FailAt = '') {
    $global:failAt = $FailAt
    $list = ConvertTo-Json @(@{ biz = 'a'; process = $Name; exe = (Join-Path $Dir ($Name + '.exe')); args = '' })
    & (Join-Path $Dir 'install.ps1') -Mode $Mode -UserSid $Sid -Games ([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($list)))
    @{ code = $LASTEXITCODE; tasks = ($global:tasks -join ','); folder = (Test-Path -LiteralPath (Join-Path $root 'game-control.json')); root = (Test-Path -LiteralPath $root) }
}
$out = [ordered]@{}
$out.first = Try-It 'Install' 'bgi_mcp_test_game' $sid
$out.unsigned = Try-It 'Install' 'bgi_mcp_unsigned' $sid
$out.otherUser = Try-It 'Install' 'bgi_mcp_test_game' 'S-1-5-21-1'
$out.again = Try-It 'Install' 'bgi_mcp_test_game' $sid
$out.halfway = Try-It 'Install' 'bgi_mcp_test_game' $sid 'GameStart-a'
$out.back = Try-It 'Install' 'bgi_mcp_test_game' $sid
$out.off = Try-It 'Uninstall' 'bgi_mcp_test_game' $sid

# The control script itself, with a real but hidden start of a copy of cmd.exe that ends at once
$exe = Join-Path $Dir 'bgi_mcp_test_game.exe'
$signer = (Get-AuthenticodeSignature -LiteralPath $exe).SignerCertificate.Thumbprint
$status = Join-Path $Dir 'ctl\\status\\Start-bgi_mcp_test_game.json'
$global:held = $null
function Start-Process { param($FilePath, $WorkingDirectory, $ArgumentList)
    $global:held = $false
    try { [IO.File]::Open($FilePath, 'Open', 'ReadWrite', 'ReadWrite').Dispose() } catch { $global:held = $true }
    $p = Microsoft.PowerShell.Management\\Start-Process -FilePath $FilePath -ArgumentList $ArgumentList -WindowStyle Hidden -PassThru -Wait
    $global:exit = $p.ExitCode
}
function Start-Fixed([string]$With) {
    & (Join-Path $Dir 'ctl\\game-control.ps1') -Action Start -Process bgi_mcp_test_game -Exe $exe -GameArgs '/c exit 7' -Signer $With
    ([IO.File]::ReadAllText($status) | ConvertFrom-Json).method
}
$out.mismatch = Start-Fixed ('0' * 40)
$out.notStarted = $null -eq $global:held
$out.started = Start-Fixed $signer
$out.held = $global:held
$out.exit = $global:exit
[IO.File]::Open($exe, 'Open', 'ReadWrite', 'None').Dispose() # let go afterwards
$busy = [IO.File]::Open($exe, 'Open', 'ReadWrite', 'ReadWrite')
$out.busy = Start-Fixed $signer
$busy.Dispose()
[Console]::Out.WriteLine(($out | ConvertTo-Json -Depth 4 -Compress))
`);
  const out = JSON.parse(execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(dir, "drive.ps1"), "-Dir", dir], { encoding: "utf8", windowsHide: true, timeout: 60_000 }).trim().split(/\r?\n/).pop());
  const on = (code) => ({ code, tasks: "GameClose-a,GameStart-a", folder: true, root: true }), off = (code) => ({ code, tasks: "", folder: false, root: false });
  assert.deepEqual([out.first, out.unsigned, out.otherUser, out.again], [on(0), on(4), on(3), on(0)], "检查没通过时，原来启用的还能用");
  assert.deepEqual([out.halfway, out.back, out.off], [off(5), on(0), off(0)], "装到一半出错，不留下任务");
  ok("免 UAC 重新启用：先检查完再换掉旧的；中途出错清理干净");
  assert.deepEqual([out.mismatch, out.notStarted], ["signature_mismatch", true]);
  assert.deepEqual([out.started, out.held, out.exit], ["started", true, 7], "从验签到启动，别的程序写不了游戏文件，游戏照样能启动");
  assert.equal(out.busy, "failed", "有程序正开着它写，就不启动");
  ok("免 UAC 启动：验签到启动之间占住游戏文件，别的程序换不掉");
}

export async function runSafetyTests(ok, tmp) {
  await changeTests(ok, tmp);
  await lockTests(ok, tmp);
  await queueTests(ok, tmp);
  await startTests(ok, tmp);
  if (process.platform === "win32") uacScriptTests(ok, tmp);
}
