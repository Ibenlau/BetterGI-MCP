// Windows 上的注册表、进程、DPAPI 适配，全部经 win-accounts.ps1。凭证只走标准输入输出（Base64），不进命令行参数。
import { execFile, spawn } from "node:child_process";
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AccountError, loggedOutSinceEnter, uidInfoOutdated } from "./core.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "win-accounts.ps1");
const POWERSHELL = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

// PowerShell 5.1 读标准输入的编码不可靠，非 ASCII 一律转成 \uXXXX
const asciiJson = (obj) => JSON.stringify(obj).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

export function ps(action, input, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(POWERSHELL, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT, action], { windowsHide: true });
    let out = "";
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (d) => { out += d; });
    child.stderr.resume();
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", () => {
      clearTimeout(timer);
      let res;
      try { res = JSON.parse(out.trim().split(/\r?\n/).pop()); } catch { return reject(new Error(`PowerShell 没有给出结果（${action}）`)); }
      if (res.error) return reject(new Error(res.error));
      resolve(res);
    });
    child.stdin.end(asciiJson(input));
  });
}

export const winRegistry = {
  async read(key, name) {
    const { entry } = await ps("read", { key, name });
    if (!entry) return null;
    if (entry.kind === "binary") return { kind: "binary", bytes: Buffer.from(entry.b64, "base64") };
    if (entry.kind === "dword") return { kind: "dword", value: entry.value };
    return { kind: entry.kind };
  },
  async write(key, name, entry) {
    const wire = entry == null ? null
      : entry.kind === "binary" ? { kind: "binary", b64: entry.bytes.toString("base64") }
      : { kind: entry.kind, value: entry.value };
    await ps("write", { key, name, entry: wire });
  },
};

// HoYoverse 版的登录文件夹（在游戏目录里，见 login.mjs）。文件很小，正常只有几十 KB
const listFiles = (dir, sub = "") => (existsSync(join(dir, sub)) ? readdirSync(join(dir, sub), { withFileTypes: true }) : []).flatMap((e) => {
  const name = sub ? `${sub}/${e.name}` : e.name;
  return e.isDirectory() ? listFiles(dir, name) : e.isFile() ? [name] : [];
});
const filesError = (e) => (["EPERM", "EACCES", "EBUSY"].includes(e.code)
  ? new AccountError("LOGIN_FILES_DENIED", "读写不了游戏目录里的登录记录：可能游戏或启动器还占着它，或者游戏装在要管理员权限的目录（如 Program Files）") : e);
export const winFiles = {
  async read(dir) {
    try { return listFiles(dir).map((name) => ({ name, bytes: readFileSync(join(dir, name)) })); } catch (e) { throw filesError(e); }
  },
  async write(dir, entries) {
    try {
      for (const name of listFiles(dir)) if (!entries.some((f) => f.name === name)) rmSync(join(dir, name));
      for (const f of entries) {
        mkdirSync(dirname(join(dir, f.name)), { recursive: true });
        writeFileSync(join(dir, f.name), f.bytes);
      }
    } catch (e) { throw filesError(e); }
  },
};

// 控制口的管道名里有当前用户的 SID
export const userSid = () => new Promise((resolve, reject) => {
  execFile(join(process.env.SystemRoot || "C:\\Windows", "System32", "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { windowsHide: true, timeout: 10_000 }, (e, out) => {
    const sid = String(out).match(/S-1-[\d-]+/)?.[0];
    if (sid) resolve(sid); else reject(e ?? new Error("查不到当前用户的 SID"));
  });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (file) => JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));

// 免 UAC（可选）：启用后 %ProgramData%\BetterGI-MCP 里有两个专职任务用的脚本，game-control.json 记着每个区服登记的
// 游戏本体和启动参数。任务本身不读这个文件（路径写死在任务里），这里只用它判断任务和当前要开的游戏对不对得上
export const UAC_FREE_DIR = join(process.env.ProgramData || "C:\\ProgramData", "BetterGI-MCP");
export const uacFreeGames = () => { try { return readJson(join(UAC_FREE_DIR, "game-control.json")).games ?? {}; } catch { return {}; } };
const taskRun = async (name) => (await ps("task-run", { name })).ok === true;
const taskStatus = (action, processName, since) => {
  try {
    const s = readJson(join(UAC_FREE_DIR, "status", `${action}-${processName}.json`));
    return Date.parse(s.at) >= since - 2000 ? s : null;
  } catch { return null; }
};

export const winProcess = {
  async running(name) { return [].concat((await ps("procs", { name })).pids ?? []); },
  // 先请窗口关闭（游戏自己保存退出），15 秒没退再强制结束。启用了免 UAC 就交给专职任务；
  // 没启用、任务没了或没关掉，就自己做：游戏是管理员权限，这边不是时会弹一次权限框，等用户点
  async close(name, biz) {
    const reg = biz ? uacFreeGames()[biz] : null;
    let note;
    if (reg && reg.process === name) {
      const since = Date.now();
      if (await taskRun(`GameClose-${biz}`)) {
        for (let i = 0; i < 40; i++) {
          await sleep(1000);
          if (!(await winProcess.running(name)).length) {
            // 游戏退出和任务写下结果之间有一点间隔
            let s = taskStatus("Close", name, since);
            for (let k = 0; !s && k < 10; k++) { await sleep(300); s = taskStatus("Close", name, since); }
            return { method: s?.method ?? "unknown", via: "task" };
          }
        }
        note = "免 UAC 任务没能关掉游戏（开着的可能不是启用时登记的那一份游戏），改用权限弹窗";
      } else note = "免 UAC 任务不可用（可能被删了），改用权限弹窗";
    }
    const r = await ps("close", { name, graceSec: 15 }, 240_000);
    if (r.cancelled) throw new AccountError("CLOSE_CANCELLED", "管理员权限弹窗被取消了，游戏没有关，号也没切");
    return { method: r.method, via: r.elevated ? "uac" : "direct", ...(note ? { note } : {}) };
  },
};

const cacheFile = (game, name) => join(process.env.USERPROFILE || homedir(), "AppData", "LocalLow", game.cacheDir, name);

// 游戏登录时自己写的 UidInfo.txt（LocalLow 下）和它的修改时间，读不到就是 null。
// loggedOut、outdated：从同目录的游戏日志看出来的，见 uid.mjs（日志读不到当没有）
export const winUidHint = {
  async lastLogin(game) {
    if (!game.cacheDir) return null;
    let hint;
    try {
      const file = cacheFile(game, "UidInfo.txt");
      hint = { text: readFileSync(file, "utf8"), mtimeMs: statSync(file).mtimeMs };
    } catch { return null; }
    const log = (name) => { try { return readFileSync(cacheFile(game, name), "latin1"); } catch { return ""; } };
    const text = log("output_log.txt");
    hint.loggedOut = loggedOutSinceEnter(text);
    hint.outdated = uidInfoOutdated(text, hint.mtimeMs, log("output_log.txt.last"));
    return hint;
  },
};

// 游戏日志 output_log.txt 新写的部分，给加号流程等“进到游戏里”用（每 1.5 秒一次，只读新增，不读全文）。
// cursor 为 null 时只返回当前末尾。游戏每次启动会重写日志：文件变小或开头变了就从头读。
// 不看创建时间：NTFS 的文件名隧道会让马上重建的同名文件沿用旧的创建时间
const LOG_HEAD = 256, LOG_MAX = 4 * 1024 * 1024;
const readAt = (fd, pos, len) => { const b = Buffer.alloc(len); return b.subarray(0, readSync(fd, b, 0, len, pos)).toString("latin1"); };
export const winGameLog = {
  async read(game, cursor) {
    let fd;
    try { fd = openSync(cacheFile(game, "output_log.txt"), "r"); } catch { return { cursor: cursor ?? { offset: 0, head: "" }, text: "" }; }
    try {
      const size = fstatSync(fd).size;
      const head = readAt(fd, 0, Math.min(LOG_HEAD, size));
      if (!cursor) return { cursor: { offset: size, head }, text: "" };
      const from = size < cursor.offset || !head.startsWith(cursor.head) ? 0 : cursor.offset;
      const start = Math.max(from, size - LOG_MAX);
      return { cursor: { offset: size, head }, text: readAt(fd, start, size - start) };
    } finally { closeSync(fd); }
  },
};

// 启用了免 UAC、而且要开的正是登记的那一份游戏（路径和启动参数都一样），就交给专职任务；
// 否则自己启动：游戏要管理员权限，会弹 UAC，等用户点，最多 3 分钟。参数是给测试换掉的
export const createStart = ({ games = uacFreeGames, run = taskRun, status = taskStatus, shell = ps, wait = sleep } = {}) => async ({ exe, args, cwd, biz }) => {
  const reg = biz ? games()[biz] : null;
  let note, stale = false;
  if (reg) {
    if (reg.exe.toLowerCase() === exe.toLowerCase() && (reg.args ?? "") === (args ?? "")) {
      const since = Date.now();
      if (await run(`GameStart-${biz}`)) {
        // 任务先核对签名再启动，做完写下结果，一般一两秒。最多等 15 秒，等不到就当它还在启动，由调用方看进程
        let s = null;
        for (let i = 0; !s && i < 50; i++) { await wait(300); s = status("Start", reg.process, since); }
        if (!s || ["started", "already_running"].includes(s.method)) return { via: "task" };
        stale = s.method === "signature_mismatch";
        note = stale ? "游戏的数字签名和启用免 UAC 时登记的不一样（多半是游戏更新换了签名证书），这次改用权限弹窗。请重新启用一次免 UAC，以后就不再弹框"
          : "免 UAC 任务没能启动游戏，这次改用权限弹窗";
      } else note = "免 UAC 任务不可用（可能被删了），改用权限弹窗";
    } else note = "游戏路径或启动参数和启用免 UAC 时登记的不一样，这次用权限弹窗；要免弹窗，重新启用一次免 UAC";
  }
  // uac_free_stale：切号小窗口据此提示重新启用
  const extra = { ...(note ? { note } : {}), ...(stale ? { uac_free_stale: true } : {}) };
  const r = await shell("start", { exe, args, cwd }, 180_000);
  if (r.cancelled) throw new AccountError("LAUNCH_CANCELLED", `管理员权限弹窗被取消了，游戏没有启动${stale ? `。${note}` : ""}`, stale ? extra : undefined);
  return { via: "shell", ...extra };
};

export const winLauncher = {
  // 候选路径：① 游戏上次运行时日志里记的本体目录（最准）；② 官方启动器（国服米哈游启动器、国际服 HoYoPlay）安装目录下的默认游戏目录。是否存在由调用方核对
  async detect(game) {
    const out = [];
    try {
      const log = readFileSync(cacheFile(game, "output_log.txt"), "utf8");
      const hits = [...log.matchAll(new RegExp(`([A-Za-z]:[\\\\/][^\\r\\n"]*?)[\\\\/]${game.process}_Data`, "g"))];
      if (hits.length) out.push(join(hits.at(-1)[1], game.exe));
    } catch { /* 没开过游戏就没有日志 */ }
    if (game.hyp) {
      try {
        const { path } = await ps("hyp", { key: game.hyp.key });
        if (path) out.push(join(path, game.hyp.dir, game.exe));
      } catch { /* 没装这个启动器 */ }
    }
    return out;
  },
  async exists(p) { try { return statSync(p).isFile(); } catch { return false; } },
  start: createStart(),
  // 刚启动的游戏放到最前面：由后台启动时，Windows 会让它留在别的窗口后面（2026-12-19 实测）。最多等窗口 20 秒
  async toFront(game) { return (await ps("front", { name: game.process, waitSec: 20 }, 40_000)).front; },
};

// 计划任务：查询、叫醒、注册执行器、启用或卸载免 UAC。全部只动 \BetterGI-MCP\ 这个文件夹
export const winTasks = {
  // 祖先进程里有 MSIX 包身份就返回包名：这时注册表是私有副本
  async isolation() { return (await ps("isolation", {})).package ?? null; },
  query: (name) => ps("task-query", { name }),
  run: taskRun,
  installRunner: (name, { node, script }) => ps("runner-install", { name, node, script }),
  uninstallRunner: (name) => ps("runner-uninstall", { name }),
  // games：[{biz, process, exe, args}]。会弹一次权限框；返回 {cancelled} 或 {code}
  uacFree: (mode, games = []) => ps("uacfree", { mode, games: games.length ? Buffer.from(JSON.stringify(games)).toString("base64") : "" }, 240_000),
};

// DPAPI，作用域是当前 Windows 用户：换电脑、换用户都解不开
export const dpapi = {
  async protect(bytes) { return Buffer.from((await ps("protect", { b64: bytes.toString("base64") })).b64, "base64"); },
  async unprotect(bytes) { return Buffer.from((await ps("unprotect", { b64: bytes.toString("base64") })).b64, "base64"); },
};
