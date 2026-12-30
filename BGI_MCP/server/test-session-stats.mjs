// test-logic.mjs 的一部分：会话统计。先直接调模块核对数字和隐私，再起真的 server.mjs 看有没有落盘。也能单独跑。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanName, createSessionStats } from "./session-stats.mjs";
import { removeTemp } from "./test-temp.mjs";

const root = mkdtempSync(join(tmpdir(), "bgi-mcp-stats-")), dir = join(root, "log", "mcp-summary");
const say = (value) => ({ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) });
try {
  // 客户端报的名称是外来的字，路径、邮箱、长数字都不能进来
  assert.deepEqual(["claude-ai", "Cherry Studio", "通义灵码", " ", undefined, 5].map((x) => cleanName(x)), ["claude-ai", "Cherry Studio", "通义灵码", "没报", "没报", "没报"]);
  for (const bad of ["D:\\zhang\\a.exe", "/home/zhang/x", "https://a.b/c", "me@example.com", "uid 100000001"]) assert.equal(cleanName(bad), "不规范，没记", bad);
  assert.equal(cleanName("a".repeat(500)).length, 40);
  assert.ok(!cleanName("x\ny").includes("\n"), "不能靠换行多造一行");

  const stats = createSessionStats({ root: () => root, profile: "compact", server: "9.9.9" });
  stats.connected({ name: "Cursor", version: "1.2.3" });
  const look = (turnDeg, result) => stats.acted({ kind: "look", turnDeg }, result);
  look(60, { yawErrorDeg: 1.2 });
  look(60, { yawErrorDeg: 40, cameraReset: true });
  look(60, {}); // 没读出来，或中途停下
  stats.acted({ kind: "look", pitchDeg: 10 }, { pitchEstimated: true }); // 只抬头，不算转
  stats.acted({ kind: "sequence", steps: [{ kind: "look", yawDeg: 0 }, { kind: "move" }, { kind: "look", turnDeg: 5 }] }, { steps: [{ kind: "look", yawErrorDeg: 5 }, { kind: "move" }], stopReason: "timeout" });
  stats.called("look", [say({ secret: "UID 100000001 D:\\zhang" }), { type: "image", data: "A".repeat(4096) }]);
  stats.called("observe", [say("失败：x"), say("环境问题 E07：a。修法：b"), say("又是环境问题 E07、环境问题 E99、环境问题 E170")], { code: "game_not_foreground" });
  stats.called("observe", [say("失败")], { code: "timeout" });
  stats.called("move", [say("失败")], new Error("D:\\zhang 读不了"));
  stats.called("bgi_log", [say("日志里写着环境问题 E01")]);
  stats.unknownTool();
  stats.badArgs();
  const out = stats.render();
  for (const s of ["客户端：Cursor 1.2.3；工具档：compact；服务端 9.9.9", "镜头：转 4 次，到位 2，没读出结果 1，自重置 1", "环境码：E07 1 次\n", "图片：回传 1 张，共 0.0 MB，最大 3 KB",
    "look 1；", "observe 2（超时 1，game_not_foreground 1）", "act_sequence 0（超时 1）", "move 1（other 1）", "没有的工具 1 次，参数不对 1 次"]) assert.ok(out.includes(s), `${s}\n${out}`);
  for (const s of ["100000001", "D:", "zhang", "secret", "AAAA"]) assert.ok(!out.includes(s), `不该有 ${s}`);
  stats.flush();
  assert.equal(readFileSync(join(dir, readdirSync(dir)[0]), "utf8"), out);

  // 每个编号都数得到：以后加了编号，这里会提醒跟着改
  const codes = readFileSync(new URL("../setup/README.md", import.meta.url), "utf8").match(/(?<=^\| )E\d\d(?= \|)/gm), every = createSessionStats({ root: () => root, profile: "full", server: "1" });
  every.called("observe", codes.map((id) => say(`环境问题 ${id}：x`)));
  assert.deepEqual(codes.filter((id) => !every.render().includes(`${id} 1 次`)), []);

  // 只留最近 10 份，别的文件不动
  for (let i = 10; i < 30; i++) writeFileSync(join(dir, `mcp-202001${i}-000000-1.txt`), "旧");
  writeFileSync(join(dir, "用户自己的.txt"), "x");
  const next = createSessionStats({ root: () => root, profile: "full", server: "1" });
  next.badArgs();
  next.flush();
  assert.equal(readdirSync(dir).filter((f) => f.startsWith("mcp-")).length, 10);
  assert.ok(existsSync(join(dir, "用户自己的.txt")));
  // 写不了也不能出错
  createSessionStats({ root: () => { throw new Error("没有目录"); }, profile: "full", server: "1" }).badArgs();

  // 真的服务端：没用过工具就不写；用过的，客户端一关就写好
  const other = join(root, "bgi");
  mkdirSync(other);
  writeFileSync(join(other, "BetterGI.exe"), "");
  const session = (...calls) => spawnSync(process.execPath, [join(fileURLToPath(new URL(".", import.meta.url)), "server.mjs"), "--bgi-root", other],
    { input: [["initialize", { clientInfo: { name: "Test Client", version: "7" } }], ...calls].map(([method, params], id) => `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`).join(""), encoding: "utf8", timeout: 30000 });
  const made = () => (existsSync(join(other, "log", "mcp-summary")) ? readdirSync(join(other, "log", "mcp-summary")) : []);
  assert.equal(session(["tools/list"]).status, 0);
  assert.deepEqual(made(), []);
  assert.equal(session(["tools/call", { name: "nope" }], ["tools/call", { name: "get_manual", arguments: { topic: "handoff" } }]).status, 0);
  assert.equal(made().length, 1);
  const saved = readFileSync(join(other, "log", "mcp-summary", made()[0]), "utf8");
  for (const s of ["客户端：Test Client 7；工具档：默认", "get_manual 1", "没有的工具 1 次"]) assert.ok(saved.includes(s), saved);
} finally {
  await removeTemp(root);
}
