// 多账号切换离线测试共用的假环境：内存里的假注册表、假进程、假加密、假日志，Linux 也能跑
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { AccountError, GAMES } from "./core.mjs";
import { fileAudit, fileStore } from "./store.mjs";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const rejects = async (p, code) => { await assert.rejects(p, (e) => { assert.equal(e.code, code, e.message); return true; }); };

export function fakeEnv(dir) {
  const values = new Map();
  const reg = {
    failOn: null, delay: 0, writes: 0,
    async read(key, name) { await sleep(reg.delay); return values.get(`${key}|${name}`) ?? null; },
    async write(key, name, entry) {
      await sleep(reg.delay);
      reg.writes++;
      if (reg.failOn && reg.failOn(name)) { reg.failOn = null; throw new Error("模拟写入失败"); } // 只失败一次，回滚能写进去
      if (entry == null) values.delete(`${key}|${name}`); else values.set(`${key}|${name}`, entry);
    },
  };
  // closeMode：graceful 正常关掉；cancel 用户取消权限框；stubborn 关不掉。关游戏时游戏把最新的登录态写进注册表（onClose）
  const proc = {
    pids: [], otherPids: [], closeMode: "graceful", closes: 0, onClose: null, // pids 是米哈游版，otherPids 是 HoYoverse 版
    async running(name) { return name === GAMES.hk4e_global.process ? proc.otherPids : proc.pids; },
    async close(name) {
      proc.closes++;
      if (proc.closeMode === "cancel") throw new AccountError("CLOSE_CANCELLED", "取消了");
      if (proc.closeMode === "stubborn") return { method: "forced" };
      if (name === GAMES.hk4e_global.process) { proc.otherPids = []; return { method: "graceful" }; }
      proc.onClose?.();
      proc.pids = [];
      return { method: "graceful" };
    },
  };
  // 假加密：异或一个固定掩码再加头，足够证明落盘的不是明文
  const mask = (b) => Buffer.from(b.map((x, i) => x ^ ((i * 31 + 7) & 0xff)));
  const cipher = {
    async protect(b) { return Buffer.concat([Buffer.from("ENC1"), mask(b)]); },
    async unprotect(b) { if (b.subarray(0, 4).toString() !== "ENC1") throw new Error("bad"); return mask(b.subarray(4)); },
  };
  // 时钟一格一格走，工具记的时间和 UidInfo 的修改时间谁先谁后是确定的
  let clock = Date.parse("2026-12-17T00:00:00Z");
  const tick = () => ++clock;
  const uidHint = { uid: null, mtimeMs: 0, loggedOut: false, outdated: false,
    async lastLogin() { return uidHint.uid == null ? null : { text: uidHint.uid, mtimeMs: uidHint.mtimeMs, loggedOut: uidHint.loggedOut, outdated: uidHint.outdated }; } };
  // 假启动：files 是磁盘上存在的文件；启动成功后游戏进程出现（silent 时不出现）
  // 假游戏日志：每次启动游戏重写（gen 加 1）。enter() 是进到游戏里
  const gameLog = {
    gen: 0, text: "",
    async read(_, c) {
      if (!c) return { cursor: { gen: gameLog.gen, off: gameLog.text.length }, text: "" };
      const from = c.gen === gameLog.gen ? c.off : 0;
      return { cursor: { gen: gameLog.gen, off: gameLog.text.length }, text: gameLog.text.slice(from) };
    },
    enter() { gameLog.text += "[t] PlayerModule OnPostEnterSceneRsp\n"; },
  };
  const launcher = {
    candidates: [], files: new Set(), started: [], cancel: false, silent: false, beforeStart: null, // beforeStart：模拟停在权限框上
    async detect() { return launcher.candidates; },
    async exists(p) { return launcher.files.has(p); },
    async start(o) {
      await launcher.beforeStart?.();
      if (launcher.cancel) throw new AccountError("LAUNCH_CANCELLED", "取消了");
      launcher.started.push(o);
      if (!launcher.silent) { if (o.biz === "hk4e_global") proc.otherPids = [999]; else proc.pids = [999]; gameLog.gen++; gameLog.text = "[t] start\n"; }
    },
    async toFront() { if (launcher.frontFails) throw new Error("放不到前面"); return true; },
  };
  // 登录文件夹：dir → [{name, bytes}]。failWrite：写到一半失败一次
  const files = {
    dirs: new Map(), failWrite: false,
    async read(d) { return files.dirs.get(d) ?? []; },
    async write(d, entries) {
      if (files.failWrite) { files.failWrite = false; files.dirs.set(d, entries.slice(0, 1)); throw new Error("模拟写入失败"); }
      files.dirs.set(d, entries);
    },
  };
  const store = fileStore(dir);
  const audit = fileAudit(dir);
  return {
    values, reg, proc, cipher, uidHint, launcher, gameLog, files, store, audit, tick,
    deps: { reg, proc, cipher, uidHint, launcher, gameLog, files, store, audit, sleep: async () => {}, now: () => new Date(tick()).toISOString() },
  };
}

export const g = GAMES.hk4e_cn;
// 在游戏里登录并进到游戏：登录态写进注册表，游戏把 UID 记进 UidInfo.txt（带换行也要认）。Last UID 键米哈游版不会改
export const login = (env, bytes, uid) => {
  env.values.set(`${g.key}|${g.adl}`, { kind: "binary", bytes });
  env.uidHint.uid = uid ? `${uid}\r\n` : null;
  env.uidHint.mtimeMs = env.tick();
  env.uidHint.loggedOut = false;
};
// 只在登录框登了号就退出、没进游戏：注册表里换了新登录态，UidInfo 没动
export const loginOnly = (env, bytes) => env.values.set(`${g.key}|${g.adl}`, { kind: "binary", bytes });
// 在游戏里退出登录、用“登录其他账号”登了别的号，没进游戏：游戏日志里退出登录在最后一次进游戏之后
export const logoutLoginOnly = (env, bytes) => { loginOnly(env, bytes); env.uidHint.loggedOut = true; };
export const adlNow = (env) => env.values.get(`${g.key}|${g.adl}`)?.bytes;

// 登录态里故意放不合法的 UTF-8 字节，转成文本再转回来就会坏
export const A = Buffer.concat([Buffer.from([0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28]), randomBytes(2048)]);
export const B = Buffer.concat([Buffer.from([0x80, 0x00, 0xff]), randomBytes(1500)]);
export const C = randomBytes(900);
export const B2 = randomBytes(1300); // B 玩过一局后被游戏刷新的登录态
