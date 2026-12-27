// 跑 PowerShell 助手脚本（win.ps1、加密令牌的那一小段）。
// 每开一个 PowerShell 要 0.2–0.5 秒，还可能编译一次 C#，轮询进程时一个接一个地开太费。所以短活都交给一个一直开着的，
// 闲一会儿自己退出；要等用户点权限框的单独开一个，免得挡住别的。请求和结果只走标准输入输出，不进命令行参数。
import { execFile, spawn } from "node:child_process";
import { join } from "node:path";

const SYSTEM32 = join(process.env.SystemRoot || "C:\\Windows", "System32");
const open = (args) => spawn(join(SYSTEM32, "WindowsPowerShell", "v1.0", "powershell.exe"),
  ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", ...args], { windowsHide: true });

/** 连它带起来的程序一起结束，只结束 PowerShell 会把别的留下 */
function killTree(child) {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  execFile(join(SYSTEM32, "taskkill.exe"), ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true }, () => child.kill());
}

/** PowerShell 5.1 读标准输入的编码不可靠，非 ASCII 一律转成 \uXXXX */
export const asciiJson = (value) => JSON.stringify(value).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** 单独开一个，做完就退出。不抛错：起不来、超时也照样返回，由调用方说清是在做什么 */
export function runPs(args, { input = "", timeoutMs = 30_000 } = {}) {
  return new Promise((done) => {
    const child = open(args), out = { stdout: "", stderr: "" };
    const finish = (code, timedOut = false) => { clearTimeout(timer); done({ code, timedOut, ...out }); };
    // 不等它退干净：带起来的程序可能还占着输出，等下去没有头
    const timer = setTimeout(() => { killTree(child); finish(-1, true); }, timeoutMs);
    for (const name of ["stdout", "stderr"]) child[name].setEncoding("utf8").on("data", (d) => { out[name] += d; });
    child.stdin.on("error", () => {}); // 没起来或提前退出时写不进去，由下面两处报告
    child.on("error", (e) => { out.stderr ||= e.message; finish(-1); });
    child.on("close", (code) => finish(code ?? -1));
    child.stdin.end(input);
  });
}

/**
 * 一直开着的那一个。script 用 -Action serve 跑起来后，每行请求 { id, action, input } 回一行 { id, …结果 } 或 { id, error }。
 * 返回 ask(action, input, timeoutMs)。一次只做一件，所以只交给它马上能做完的。
 * 本程序退出或被结束时，它的标准输入会断开，它就跟着退出，不会留在后台。
 */
export function createPsWorker(script, { idleMs = 30_000 } = {}) {
  let live = null, lastId = 0, queue = Promise.resolve();

  function start() {
    const child = open(["-File", script, "-Action", "serve"]), me = { child, waiting: null, idle: null };
    let text = "", errors = "";
    // 不拦着本程序退出。等结果的时候，由超时的计时器撑着
    for (const x of [child, child.stdin, child.stdout, child.stderr]) x.unref();
    child.stdin.on("error", () => {});
    child.stderr.setEncoding("utf8").on("data", (d) => { errors = (errors + d).slice(-500); });
    child.stdout.setEncoding("utf8").on("data", (d) => {
      const lines = (text += d).split("\n");
      text = lines.pop();
      for (const line of lines) {
        let reply;
        try { reply = JSON.parse(line); } catch { continue; }
        if (reply?.id === me.waiting?.id) me.waiting?.settle(reply);
      }
    });
    const gone = (why) => { if (live === me) live = null; clearTimeout(me.idle); me.waiting?.settle({ error: `PowerShell 没有给出结果（${me.waiting.action}）：${errors.trim() || why}` }); };
    child.on("error", (e) => gone(e.message));
    child.on("close", (code) => gone(`退出码 ${code}`));
    return me;
  }

  const once = (action, input, timeoutMs) => new Promise((ok, fail) => {
    const me = (live ??= start()), id = ++lastId;
    clearTimeout(me.idle);
    const timer = setTimeout(() => {
      if (live === me) live = null; // 卡住的不再用，下一次开新的
      me.waiting.settle({ error: `PowerShell ${timeoutMs / 1000} 秒没有答复（${action}）` });
      killTree(me.child);
    }, timeoutMs);
    me.waiting = { id, action, settle: ({ id: _, error, ...result }) => {
      clearTimeout(timer);
      me.waiting = null;
      if (live === me) me.idle = setTimeout(() => { live = null; me.child.stdin.end(); }, idleMs).unref();
      error ? fail(new Error(error)) : ok(result);
    } };
    me.child.stdin.write(`${asciiJson({ id, action, input })}\n`);
  });

  return (action, input = {}, timeoutMs = 30_000) => {
    const mine = queue.then(() => once(action, input, timeoutMs));
    queue = mine.catch(() => {});
    return mine;
  };
}
