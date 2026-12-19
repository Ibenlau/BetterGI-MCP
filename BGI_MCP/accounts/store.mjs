// 账号库：一个 JSON 文件，凭证字段只存加密后的 Base64。写入先写临时文件再改名，不会写坏一半。
// 改动都要先拿锁（同目录下的 accounts.lock），两个命令同时改时后来的直接报错，不排队。
import { appendFileSync, mkdirSync, openSync, closeSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AccountError } from "./core.mjs";

const STALE_MS = 2 * 60 * 1000;
const LAUNCH_STALE_MS = 15 * 60 * 1000;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

export function fileStore(dir) {
  const file = join(dir, "accounts.json");
  const lockFile = join(dir, "accounts.lock");
  return {
    async load() {
      try {
        const data = JSON.parse(readFileSync(file, "utf8"));
        if (!Array.isArray(data.accounts)) throw new Error("格式不对");
        return data;
      } catch (e) {
        if (e.code === "ENOENT") return { version: 1, accounts: [] };
        throw new AccountError("STORE_BROKEN", `账号库读不了（${file}）：${e.message}`);
      }
    },
    async save(data) {
      mkdirSync(dir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify({ ...data, version: 1 }, null, 2));
      renameSync(tmp, file);
    },
    async lock() {
      mkdirSync(dir, { recursive: true });
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          closeSync(openSync(lockFile, "wx"));
          return async () => rmSync(lockFile, { force: true });
        } catch (e) {
          if (e.code !== "EEXIST") throw e;
          let age = 0;
          try { age = Date.now() - statSync(lockFile).mtimeMs; } catch { continue; }
          if (age > STALE_MS) { rmSync(lockFile, { force: true }); continue; }
          throw new AccountError("SWITCH_IN_PROGRESS", "另一个切号或保存正在进行，稍后再试");
        }
      }
      throw new AccountError("SWITCH_IN_PROGRESS", "另一个切号或保存正在进行，稍后再试");
    },
    // 启动锁：从关游戏、换号到看见游戏进程，全程只许一个在做，免得两边同时拉起游戏。
    // 中间可能等用户点权限框，时间长，所以记下进程号：那个进程没了才算残留
    async launchLock() {
      mkdirSync(dir, { recursive: true });
      const f = join(dir, "launch.lock");
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          writeFileSync(f, String(process.pid), { flag: "wx" });
          return async () => rmSync(f, { force: true });
        } catch (e) {
          if (e.code !== "EEXIST") throw e;
          let pid, age;
          try { pid = Number(readFileSync(f, "utf8")); age = Date.now() - statSync(f).mtimeMs; } catch { continue; }
          if (age > LAUNCH_STALE_MS || (pid && !alive(pid))) { rmSync(f, { force: true }); continue; }
          break;
        }
      }
      throw new AccountError("SWITCH_IN_PROGRESS", "另一个切号或启动正在进行，稍后再试");
    },
  };
}

// 审计日志：一行一条 JSON，只有脱敏字段（core 里组好的）
export const fileAudit = (dir) => (event) => {
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, "audit.log"), `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`);
};
