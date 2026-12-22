// 手动测截图工具的往返耗时（Windows，仓库根目录）：node bench/observe.mjs
// 加 --wait 再测一次带 3 秒等待的序列。默认每组预热 2 次、测 30 次，等待共约 96 秒。
// 试跑：node bench/observe.mjs --wait --samples 5。用相同的机器和 Node 版本比较，不设性能门槛。
// 真正的 MCP 服务端走 stdio 和命名管道。模拟端每次只回一张预生成的 PNG，
// 计时包括模拟端序列化和客户端解析，不含游戏、截图、拼图、图像编码或模型耗时。
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { deflateSync } from "node:zlib";
import { controlPipe } from "../BGI_MCP/server/control.mjs";

const { values } = parseArgs({ options: { wait: { type: "boolean" }, samples: { type: "string", default: "30" } } });
const samples = Number(values.samples);
assert(/^[1-9]\d*$/.test(values.samples) && samples <= 1000, "--samples must be an integer from 1 to 1000");
assert.equal(process.platform, "win32", "Requires Windows named pipes and Windows PowerShell");
const warmups = 2;

// 固定种子的 RGB 图，顶部纯色，其余噪声。生成和压缩都在计时之外。
function png(width, height) {
  function chunk(name, bytes) {
    const out = Buffer.alloc(bytes.length + 12);
    out.writeUInt32BE(bytes.length);
    out.write(name, 4);
    bytes.copy(out, 8);
    let crc = -1;
    for (const byte of out.subarray(4, -4)) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    out.writeUInt32BE(~crc >>> 0, out.length - 4);
    return out;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const stride = 1 + width * 3;
  const pixels = Buffer.alloc(height * stride);
  let seed = 0x12345678;
  for (let y = 0; y < height; y++) {
    for (let x = 1; x < stride; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      pixels[y * stride + x] = y < height / 3 ? (x % 3 === 1 ? 180 : 40) : seed >>> 24;
    }
  }
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]);
}

// 每次只发一个请求。模拟端和客户端共用同一个单调时钟。
let trial, child, failure;
const sockets = new Set();
function fail(error) {
  failure ??= error;
  child?.kill();
}

async function reply(socket, input, run) {
  assert.equal(input.length, 5 + input.readUInt32LE());
  assert.equal(input[4], 1);
  const req = JSON.parse(input.toString("utf8", 5));
  assert.equal(req.version, 2);
  run.seen.push(req.operation);
  let data;
  if (req.operation === "status") {
    data = { processId: process.pid, taskRunning: false };
  } else {
    assert.equal(req.operation, "frame");
    const { frames, seconds } = req.data;
    run.request = req.data;
    if (run.wait) {
      const start = performance.now();
      await sleep(seconds * 1000, undefined, { ref: false });
      run.waitMs = performance.now() - start;
    }
    data = {
      frameId: run.id, ageMs: 1, foreground: true, taskRunning: false, gameWidth: 1920, gameHeight: 1080,
      image: run.image, mimeType: "image/png", state: { scene: "world", yawDeg: 90 },
      frameSeconds: frames === 1 ? [0] : Array.from({ length: frames }, (_, i) => i * seconds / (frames - 1)),
    };
  }
  const body = Buffer.from(JSON.stringify({ version: 2, requestId: req.requestId, operation: "response", success: true, data }));
  assert(body.length <= 1 << 20, "Frame exceeds the control pipe limit");
  const head = Buffer.alloc(5);
  head.writeUInt32LE(body.length);
  head[4] = 1;
  socket.end(Buffer.concat([head, body]));
}

const backend = createServer((socket) => {
  const run = trial;
  sockets.add(socket);
  socket.on("close", () => sockets.delete(socket));
  socket.on("error", fail);
  let input = Buffer.alloc(0);
  socket.on("data", function receive(chunk) {
    input = Buffer.concat([input, chunk]);
    if (input.length < 5 || input.length < 5 + input.readUInt32LE()) return;
    socket.off("data", receive);
    reply(socket, input, run).catch(fail);
  });
});

async function benchmark() {
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function rpc(method, params) {
    const timer = setTimeout(() => fail(new Error("Timed out: " + method)), 30000);
    try {
      const start = performance.now();
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) + "\n");
      const line = await lines.next();
      if (failure) throw failure;
      assert(!line.done, "MCP server closed stdout");
      const msg = JSON.parse(line.value);
      const total = performance.now() - start;
      assert.equal(msg.jsonrpc, "2.0");
      assert.equal(msg.id, id);
      assert(msg.result && !msg.error && !msg.result.isError, line.value.slice(0, 250));
      return { result: msg.result, total };
    } finally {
      clearTimeout(timer);
    }
  }
  const { result: init } = await rpc("initialize", {
    protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "bench", version: "1" },
  });
  assert(init.capabilities.tools);
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');

  const rows = [];
  function percentiles(times) {
    times.sort((a, b) => a - b);
    return [0.50, 0.95].map((p) => times[Math.ceil(p * times.length) - 1].toFixed(3)).join(" / ");
  }
  async function measure(name, bytes, wait = false) {
    const sequence = name === "observe_sequence";
    const expected = sequence ? { grid: false, maxWidth: 1920, frames: 6, seconds: 3 }
      : { grid: false, maxWidth: 1536, frames: 1, seconds: 0 };
    const image = bytes.toString("base64");
    const totals = [], outside = [];
    for (let i = 0; i < warmups + samples; i++) {
      trial = { id: id + 1, seen: [], image, wait, waitMs: 0 };
      const { result, total } = await rpc("tools/call", { name, arguments: { grid: false } });
      assert.deepEqual(trial.seen, ["status", "frame"]);
      assert.deepEqual(trial.request, expected);
      assert.equal(result.content.length, 2);
      const [picture, metadata] = result.content;
      assert(picture.type === "image" && picture.mimeType === "image/png" && picture.data === image, "Unexpected image");
      assert.equal(metadata.type, "text");
      const info = JSON.parse(metadata.text);
      assert.equal(info.frameId, trial.id);
      assert.deepEqual(info.frameSeconds, sequence ? [0, 0.6, 1.2, 1.8, 2.4, 3] : undefined);
      // 检查模拟端确实等待了指定时长，允许系统定时器稍微提前唤醒。
      if (wait) assert(trial.waitMs >= expected.seconds * 1000 - 50 && trial.waitMs <= total, "Invalid mock wait");
      else assert.equal(trial.waitMs, 0);
      if (i < warmups) continue;
      totals.push(total);
      // 先逐次减去实际等待（含定时器偏差），再分别取分位数。
      outside.push(total - trial.waitMs);
    }
    rows.push({ tool: name, pngBytes: bytes.length, timer: wait ? "3s" : "off",
      "total p50 / p95": percentiles(totals), "outside wait p50 / p95": percentiles(outside) });
  }
  const medium = png(384, 216);
  for (const bytes of [png(96, 54), medium, png(768, 432)]) {
    await measure("observe", bytes);
    await measure("observe_sequence", bytes);
  }
  if (values.wait) await measure("observe_sequence", medium, true);
  return rows;
}

// 只复制模块。临时 win.ps1 只报告模拟进程和随机管道，不枚举或操作真实进程。
const tempRoot = realpathSync(tmpdir());
const tmp = mkdtempSync(join(tempRoot, "bgi-observe-"));
const sid = "bench-" + randomUUID();
const abort = () => fail(new Error("Interrupted"));
let closed, exit, rows;
try {
  for (const dir of ["server", "setup"]) {
    const src = fileURLToPath(new URL("../BGI_MCP/" + dir + "/", import.meta.url));
    mkdirSync(join(tmp, dir));
    for (const file of readdirSync(src, { withFileTypes: true })) {
      if (file.isFile() && file.name.endsWith(".mjs")) copyFileSync(join(src, file.name), join(tmp, dir, file.name));
    }
  }
  const exe = join(tmp, "BetterGI.exe");
  writeFileSync(exe, "");
  const identity = { sid, processes: [{ pid: process.pid, path: exe, name: "BetterGI" }] };
  writeFileSync(join(tmp, "server", "identity.json"), JSON.stringify(identity));
  writeFileSync(join(tmp, "server", "win.ps1"),
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8\nGet-Content -Raw -Encoding UTF8 -LiteralPath "$PSScriptRoot\\identity.json"\n');
  backend.listen(controlPipe(sid, true));
  await once(backend, "listening");
  backend.on("error", fail);
  process.once("SIGINT", abort);
  child = spawn(process.execPath, [join(tmp, "server", "server.mjs"), "--bgi-root", tmp, "--lab"],
    { cwd: tmp, windowsHide: true, stdio: ["pipe", "pipe", "inherit"] });
  closed = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
  child.on("error", fail);
  child.stdin.on("error", fail);
  console.log("Node", process.version, "| ms | samples per case =", samples, "| warm-ups =", warmups);
  if (values.wait) console.log("Timer case adds about", (samples + warmups) * 3, "seconds.");
  rows = await benchmark();
} finally {
  if (child) {
    child.stdin.end();
    const timeout = setTimeout(() => fail(new Error("MCP server did not exit")), 2000);
    exit = await closed;
    clearTimeout(timeout);
  }
  for (const socket of sockets) socket.destroy();
  backend.close();
  process.removeListener("SIGINT", abort);
  assert.equal(dirname(realpathSync(tmp)), tempRoot);
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
if (failure) throw failure;
assert.equal(exit.code, 0, "MCP server exited with " + (exit.signal ?? exit.code));
console.table(rows);
