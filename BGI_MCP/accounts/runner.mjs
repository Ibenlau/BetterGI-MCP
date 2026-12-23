// 执行器的请求队列。Claude 桌面版这类 MSIX 客户端里，它启动的进程（包括 MCP 服务）读写的是私有的注册表副本，
// 切号写进去游戏看不到（2026-12-17 实测）。所以在这类客户端里，账号动作交给任务计划程序里的“执行器”任务，
// 在包外、以同一个用户的普通权限执行。
// 请求和结果是数据目录 queue 里的文件。不放 AppData：MSIX 也会虚拟化 AppData。
// 执行器只做账号命令：不接受 --store（数据目录固定），也不接受启用、卸载任务这类设置命令。不提权。
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AccountError } from "./core.mjs";
import { writeAtomic } from "./store.mjs";

export const RUNNER_TASK = "AccountsRunner";
export const RUNNER_COMMANDS = new Set(["overview", "list", "current", "capture", "unsaved", "save-unsaved", "add", "switch", "launch", "profile", "edit", "remove", "clear"]);
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const STALE_REQUEST_MS = 60 * 60 * 1000;
const STALE_RESULT_MS = 24 * 60 * 60 * 1000;
const STALE_WORK_MS = 20 * 60 * 1000; // 执行器任务最多跑 15 分钟（win-accounts.ps1），再久就是被打断了

const queueDir = (dir) => join(dir, "queue");
const files = (dir, id) => {
  const q = queueDir(dir);
  return { req: join(q, `req-${id}.json`), work: join(q, `work-${id}.json`), res: join(q, `res-${id}.json`) };
};
// 队列里的文件随时会被别的执行器改名、删掉，或被杀毒软件占着：单个文件出错就跳过
const ageOf = (file) => { try { return Date.now() - statSync(file).mtimeMs; } catch { return 0; } };
const drop = (file) => { try { rmSync(file, { force: true }); } catch { /* 下次清理再删 */ } };
// 执行到一半被打断的请求（超过时限、关机）：写成失败结果，不然永远是“执行中”
async function expireWork(f) {
  if (ageOf(f.work) <= STALE_WORK_MS) return;
  if (!existsSync(f.res)) {
    await writeAtomic(f.res, JSON.stringify({ error: { code: "REQUEST_INTERRUPTED", message: "账号执行器做到一半被打断了（超过时限，或者电脑关机、休眠），不确定做完没有。先看看现在登录的是哪个号，再决定要不要重来" } }));
  }
  drop(f.work);
}

export function checkArgv(argv) {
  if (!Array.isArray(argv) || !argv.length || argv.some((a) => typeof a !== "string")) throw new AccountError("BAD_ARGS", "请求格式不对");
  if (!RUNNER_COMMANDS.has(argv[0])) throw new AccountError("BAD_ARGS", `执行器不做 ${argv[0]}，只做账号命令`);
  if (argv.includes("--store")) throw new AccountError("BAD_ARGS", "执行器的数据目录是固定的，不接受 --store");
}

// 提交一个请求并等结果。trigger() 负责叫醒执行器任务。
// 等到 waitMs 还没完就返回 done:false 和 id，之后用 poll 查。startMs 内执行器都没来取，多半任务坏了
export async function request(dir, argv, { trigger, waitMs = 50_000, startMs = 15_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  checkArgv(argv);
  const id = randomUUID();
  const f = files(dir, id);
  mkdirSync(queueDir(dir), { recursive: true });
  await writeAtomic(f.req, JSON.stringify({ id, argv, at: new Date().toISOString() }));
  try { await trigger(); } catch (e) { rmSync(f.req, { force: true }); throw e; }
  const deadline = Date.now() + waitMs, startBy = Date.now() + startMs;
  for (;;) {
    const got = await poll(dir, id);
    if (got.done) return got;
    if (got.state === "queued" && Date.now() >= startBy) {
      try { rmSync(f.req); } catch { continue; } // 刚好被取走了
      throw new AccountError("RUNNER_NOT_RESPONDING", "执行器任务没有响应：可能被删了、被禁用了，或者指向的位置不对。重新启用一次执行器");
    }
    if (Date.now() >= deadline) return got;
    await sleep(300);
  }
}

// 查一个请求：done:true 带 result 或 error（取走后删除结果文件）；还没完是 done:false 和 state（queued 排队、running 执行中）
export async function poll(dir, id, { waitMs = 0, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (typeof id !== "string" || !ID.test(id)) throw new AccountError("BAD_ARGS", "request 格式不对");
  const f = files(dir, id);
  const end = Date.now() + waitMs;
  for (;;) {
    if (existsSync(f.res)) {
      const out = JSON.parse(readFileSync(f.res, "utf8"));
      drop(f.res);
      return { id, done: true, ...out };
    }
    await expireWork(f).catch(() => {}); // 写不了就下次再说
    // 按请求走的顺序查（req → work → res），中间被取走也不会漏看
    const state = existsSync(f.req) ? "queued" : existsSync(f.work) ? "running" : null;
    if (!state) {
      if (existsSync(f.res)) continue; // 刚写完
      throw new AccountError("REQUEST_NOT_FOUND", "找不到这个请求：可能结果已经取过了，或者已过期");
    }
    if (Date.now() >= end) return { id, done: false, state };
    await sleep(300);
  }
}

// 取走一个请求，返回它的内容；别的执行器先拿走了是 null。
// 不能靠改名来抢：Windows 是先打开文件再改名，两个进程同时改同一个文件会都成功，请求就做了两遍（2026-12-23 压测发现）。
// 只有一个能建出 work；建出来以后 req 已经没了，说明别人刚做完，或者提交的人撤回了
function claim(f) {
  let text;
  try { text = readFileSync(f.req, "utf8"); writeFileSync(f.work, text, { flag: "wx" }); } catch { return null; }
  try { rmSync(f.req); return text; } catch { drop(f.work); return null; }
}

// 执行器任务的主体：把队列里的请求一个个取走（几个执行器同时跑也不会重复做）、执行、写回结果，
// 直到队列空了才退出。顺手清掉过期的请求、没人取的结果、做到一半被打断的。write：写结果，测试时换掉
export async function serve(dir, runOne, { write = writeAtomic } = {}) {
  const q = queueDir(dir);
  mkdirSync(q, { recursive: true });
  for (const name of readdirSync(q)) {
    const age = ageOf(join(q, name));
    if ((name.startsWith("req-") && age > STALE_REQUEST_MS) || (name.startsWith("res-") && age > STALE_RESULT_MS) || (name.endsWith(".tmp") && age > STALE_REQUEST_MS)) drop(join(q, name));
    else if (/^work-.+\.json$/.test(name) && ID.test(name.slice(5, -5))) await expireWork(files(dir, name.slice(5, -5))).catch(() => {});
  }
  let handled = 0;
  for (let round = 0; round < 1000; round++) {
    const pending = readdirSync(q).filter((n) => /^req-.+\.json$/.test(n) && ID.test(n.slice(4, -5))).sort();
    if (!pending.length) break;
    for (const name of pending) {
      const id = name.slice(4, -5);
      const f = files(dir, id);
      const text = claim(f);
      if (text === null) continue;
      let out;
      try {
        const { argv } = JSON.parse(text);
        checkArgv(argv);
        out = { result: await runOne(argv) };
      } catch (e) {
        out = { error: { code: e.code ?? "INTERNAL", message: e.message, ...(e.details ? { details: e.details } : {}) } };
      }
      try { await write(f.res, JSON.stringify(out)); } catch { continue; } // 重试过还是写不了：work 留着，到时限会变成失败结果；后面的请求照做
      drop(f.work);
      handled++;
    }
  }
  return handled;
}
