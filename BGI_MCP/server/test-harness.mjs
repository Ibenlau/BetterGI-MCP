// test.mjs 用的假 BetterGI、假控制口和 MCP 客户端，本身不含测试。
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createServer } from "node:net";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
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
export function fakeControl(name, handlers) {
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

/** 在临时目录里编译假程序、摆好目录和服务端副本。之后本进程和它起的服务端只认这个目录里的程序，管道名带随机后缀。 */
export function prepareFiles() {
  const tmp = mkdtempSync(join(tmpdir(), "bgi-mcp-test-"));
  Object.assign(process.env, { BGI_MCP_TEST_SCOPE: tmp, BGI_MCP_TEST_PIPE_SUFFIX: `test-${randomUUID()}` });
  const root = join(tmp, "假 BetterGI's dir"); // 故意带中文、空格和单引号
  const srv = join(tmp, "server");
  const inRoot = `$_.Path -eq '${join(root, "BetterGI.exe").replaceAll("'", "''")}'`; // 只认临时目录里的假程序
  const cleanUp = async () => {
    ps(["-Command", `Get-Process BetterGI -ErrorAction SilentlyContinue | Where-Object { ${inRoot} } | Stop-Process -Force; exit 0`]);
    await new Promise((r) => setTimeout(r, 500));
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  };
  return { tmp, root, srv, ps, inRoot, cleanUp, build: () => {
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
    cpSync(join(here, "..", "setup"), join(tmp, "setup"), { recursive: true }); // 修法的中英文案在那边
    const helper = readFileSync(join(srv, "win.ps1"), "utf8");
    assert.ok(helper.includes(" -Verb RunAs"));
    writeFileSync(join(srv, "win.ps1"), helper.replace(" -Verb RunAs", ""));
  } };
}

/** 起一个 MCP 服务端并连上。lastId 是最近一次请求的编号，取消时用。 */
export function connect(srv, args) {
  const server = spawn(process.execPath, [join(srv, "server.mjs"), ...args], { stdio: ["pipe", "pipe", "inherit"] });
  const pending = new Map();
  let id = 0;
  createInterface({ input: server.stdout }).on("line", (l) => { const m = JSON.parse(l); pending.get(m.id)?.(m); });
  const rpc = (method, params) => new Promise((r) => { pending.set(++id, r); server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
  const call = async (name, args) => (await rpc("tools/call", { name, arguments: args })).result;
  const until = async (condition) => { for (const end = Date.now() + 15000; !condition();) { assert.ok(Date.now() < end, "等待超时"); await new Promise((r) => setTimeout(r, 10)); } };
  const data = (r) => { assert.ok(!r.isError, r.content[0].text); return JSON.parse(r.content[0].text); };
  return { server, rpc, call, until, data, lastId: () => id };
}
