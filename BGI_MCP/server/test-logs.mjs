// test-logic.mjs 的一部分：从末尾往前读日志。也能单独跑：node test-logs.mjs
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBgi } from "./bgi.mjs";
import { lastTaskState, taskState } from "./task-log.mjs";
import { createLogs, fitEntries, linesBack, parseLog } from "./logs.mjs";

const root = mkdtempSync(join(tmpdir(), "bgi-logs-"));
try {
  const dir = join(root, "log"), file = (day) => join(dir, `better-genshin-impact${day}.log`);
  const L = (pid, m, level = "INF") => `[10:00:00.000] [${level}] [Primary:S1:P${pid}:T1] A.B.任务\r\n${m}\r\n\r\n`;
  assert.deepEqual([[...createLogs(dir).back()], createLogs(dir).tail()], [[], []], "还没有日志");
  mkdirSync(dir);

  // 一小块一小块往前读，和整个读进来一样：跨块、跨文件、多行正文、汉字都不能断
  const first = L(1, "昨天的") + L(2, "别的进程\r\n第二行\r\n[不是开头] 第三行") + L(1, "x".repeat(300));
  const second = L(1, "正文里的 [10:00:00.000] [INF] 不算开头\r\n点燃三座火炬") + L(1, "找不到\r\n文件", "ERR") + L(1, "最后一条");
  writeFileSync(file(20260101), L(1, "前天的")); writeFileSync(file(20260102), first); writeFileSync(file(20260103), second);
  for (const chunk of [1, 7, 64, 97, 1 << 20]) assert.deepEqual([...createLogs(dir, { chunk }).back()].reverse(), parseLog(first + second), `每块 ${chunk} 字节`);
  assert.equal(Buffer.concat([...linesBack(file(20260103), { chunk: 50 })].reverse()).toString(), second);

  // 只读要用的：够了就停，后面的不看
  const logs = createLogs(dir, { chunk: 64 }), seen = [];
  for (const e of logs.back()) { seen.push(e.message); if (seen.length === 2) break; }
  assert.deepEqual(seen, ["最后一条", "找不到\n文件"]);
  assert.deepEqual(logs.tail(120).map((e) => e.message), ["最后一条"], "开头那条不全的不要");

  // bgi_log：默认最近一天，新的在后；找够了就说明更早的没有看
  const { log } = createBgi(root);
  assert.deepEqual((({ file, note, entries }) => [file.slice(-12), note, entries.map((e) => e.message)])(log({ lines: 2 })), ["20260103.log", "只找了最后 2 条，更早的没有看", ["找不到\n文件", "最后一条"]]);
  assert.deepEqual((({ note, entries }) => [note, entries.length])(log({ level: "ERR" })), [undefined, 1]);
  assert.deepEqual(log({ date: "20260102", contains: "别的" }).entries.map((e) => e.pid), [2]);
  assert.throws(() => log({ date: "20250101" }), /没有 20250101 的日志/);

  // 给模型看的有上限：一条太长就截，合起来太长就丢最旧的
  const big = fitEntries(Array.from({ length: 300 }, (_, i) => ({ time: String(i), message: "字".repeat(5000) })));
  assert.ok(JSON.stringify(big).length < 20000 && big.length > 10 && big[0].time === "0");
  assert.match(big[0].message, /…（还有 4400 字）$/);
  assert.deepEqual(fitEntries([{ message: "短" }]), [{ message: "短" }]);

  // 启动以后新写的：每次只读多出来的，写到一半的、过了零点换了文件的都接得上
  const now = logs.fromNow(), messages = () => now().map((e) => e.message);
  assert.deepEqual(messages(), []);
  const bytes = Buffer.from(L(1, "点燃火炬")), at = bytes.indexOf(Buffer.from("燃")) + 1;
  appendFileSync(file(20260103), bytes.subarray(0, at)); messages();
  appendFileSync(file(20260103), bytes.subarray(at));
  assert.deepEqual(messages(), ["点燃火炬"], "汉字写到一半也不能坏");
  writeFileSync(file(20260104), L(1, "过了零点"));
  assert.deepEqual([messages(), messages()], [["点燃火炬", "过了零点"], ["点燃火炬", "过了零点"]]);

  // 官方版没有控制口，往前找到最近一次启动为止，结论和从头看一样
  const words = ['配置组 "甲" 加载完成，共1个脚本', '配置组 "乙" 加载完成，共1个脚本', '→ "任务启动！"', '→ "任务结束"', '任务中断:"取消"', "别的"];
  let random = 7;
  const next = (n) => (random = (random * 48271) % (2 ** 31 - 1)) % n;
  for (let i = 0; i < 3000; i++) {
    const entries = Array.from({ length: next(9) }, () => ({ pid: next(4) ? 1 : 2, time: String(next(100)), message: words[next(words.length)] }));
    assert.deepEqual(lastTaskState([...entries].reverse(), 1), taskState(entries, 1), JSON.stringify(entries));
  }
  let read = 0;
  const long = function* () { yield { pid: 1, time: "2", message: words[2] }; yield { pid: 1, time: "1", message: words[0] }; for (;;) { read++; yield { pid: 1, time: "0", message: "更早的" }; } };
  assert.deepEqual([lastTaskState(long(), 1).group, read], ["甲", 0], "找到就停");
} finally { rmSync(root, { recursive: true, force: true }); }
