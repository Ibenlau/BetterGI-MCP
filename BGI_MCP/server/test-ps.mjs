// 一直开着的 PowerShell 帮手（ps.mjs）。由 test.mjs 调用，也能单独跑：node test-ps.mjs（只能在 Windows 上跑）
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPsWorker, runPs } from "./ps.mjs";

const dir = mkdtempSync(join(tmpdir(), "bgi-ps-")), script = join(dir, "帮手 'a'.ps1");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const gone = async (...pids) => { for (const end = Date.now() + 10_000; pids.some(alive);) { assert.ok(Date.now() < end, "进程没有退出"); await sleep(50); } };
writeFileSync(script, `param([string] $Action)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
while ($null -ne ($line = [Console]::In.ReadLine())) {
    $r = $line | ConvertFrom-Json
    if ($r.action -eq 'crash') { exit 7 }
    if ($r.action -eq 'fail') { $out = @{ error = 'no luck' } }
    elseif ($r.action -eq 'hang') { $p = Start-Process ping -ArgumentList '-n 60 127.0.0.1' -WindowStyle Hidden -PassThru; [IO.File]::WriteAllText($r.input.file, "$PID $($p.Id)"); Start-Sleep 60 }
    else { $out = @{ text = $r.input.text; pid = $PID } }
    [Console]::Out.WriteLine('some other line')
    $out.id = $r.id
    [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress))
}`);

try {
  await Promise.all([
    (async () => { // 一个进程做完一件接一件，出错的不连累后面的，闲下来自己退出，再用再开
      const ask = createPsWorker(script, { idleMs: 700 });
      const all = await Promise.all(["甲“引号”\n", "b", "c"].map((text) => ask("echo", { text })));
      assert.deepEqual(all.map((r) => r.text), ["甲“引号”\n", "b", "c"]);
      assert.equal(new Set(all.map((r) => r.pid)).size, 1, "几次都是同一个进程");
      await assert.rejects(ask("fail"), /^Error: no luck$/);
      assert.equal((await ask("echo")).pid, all[0].pid);
      await gone(all[0].pid);
      const again = await ask("echo");
      assert.notEqual(again.pid, all[0].pid);
      await assert.rejects(ask("crash"), /没有给出结果（crash）/);
      assert.notEqual((await ask("echo")).pid, again.pid, "中途退出了，下一次开新的");
    })(),
    (async () => { // 太久没答复：连它带起来的程序一起结束，排在后面的照样能做
      const ask = createPsWorker(script, { idleMs: 300 }), file = join(dir, "pids.txt");
      await ask("echo");
      const stuck = assert.rejects(ask("hang", { file }, 3000), /3 秒没有答复（hang）/), after = ask("echo", { text: "ok" });
      await stuck;
      assert.equal((await after).text, "ok");
      await gone(...readFileSync(file, "utf8").split(" ").map(Number));
    })(),
    (async () => { // 单独开一个的也一样
      const t = Date.now(), r = await runPs(["-Command", "$p = Start-Process ping -ArgumentList '-n 60 127.0.0.1' -NoNewWindow -PassThru; [Console]::Out.WriteLine($p.Id); Start-Sleep 60"], { timeoutMs: 3000 });
      assert.deepEqual([r.timedOut, Date.now() - t < 8000], [true, true]);
      await gone(Number(r.stdout.trim().split(/\s/)[0]));
      assert.deepEqual((({ code, stdout }) => [code, stdout])(await runPs(["-Command", "[Console]::Out.Write([Console]::In.ReadToEnd()); exit 3"], { input: "abc" })), [3, "abc"]);
    })(),
    (async () => { // 本程序做完就能退出，不等它；被强行结束时它也跟着退出
      const body = `import { createPsWorker } from ${JSON.stringify(new URL("./ps.mjs", import.meta.url).href)};\nconst r = await createPsWorker(${JSON.stringify(script)})("echo");\nconsole.log(r.pid);\n`;
      writeFileSync(join(dir, "short.mjs"), body); writeFileSync(join(dir, "long.mjs"), `${body}setInterval(() => {}, 1000);`);
      const t = Date.now(), short = spawnSync(process.execPath, [join(dir, "short.mjs")], { encoding: "utf8" });
      assert.deepEqual([short.status, Date.now() - t < 10_000], [0, true]);
      await gone(Number(short.stdout));
      const long = spawn(process.execPath, [join(dir, "long.mjs")]), pid = Number(await new Promise((r) => long.stdout.once("data", r)));
      assert.ok(alive(pid));
      long.kill();
      await gone(pid);
    })(),
  ]);
} finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log("PowerShell 帮手：全部通过");
