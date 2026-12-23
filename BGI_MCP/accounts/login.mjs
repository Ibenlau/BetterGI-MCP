// 游戏把登录态存在哪：读出、写回、清掉、回滚。core.mjs 只认一串字节，不管它来自哪里。
// 米哈游版：注册表里的一个二进制值（g.adl）。
// HoYoverse 版：游戏目录下的 HoYoPass 文件夹（g.loginDir），整个文件夹当成一份。2026-12-19 实测：日志里自动登录成功，注册表里却没有那个旧值；
//   同样的情况见 moesnow/March7thAssistant#1587（星铁国际服，只放回这个文件夹就能换号）。
//   文件是内存映射写入的，修改时间不会变，只能比内容。
import { dirname, join } from "node:path";
import { AccountError } from "./errors.mjs";

// 名字只能是文件夹里面的相对路径，除此之外 Windows 上能有的文件名都收（空格、中文、以点开头的）。
// 存和换回用同一条规则：存得进去的一定换得回来，换不回来的当场就说
const inFolder = (name) => name.split("/").every((part) => /^[^\\/:*?"<>|\0-\x1f]*[^\\/:*?"<>|\0-\x1f. ]$/.test(part)); // 末尾的点和空格 Windows 会去掉，“..”也在内
const checkNames = (files) => {
  const bad = files.find((f) => !inFolder(f.name));
  if (bad) throw new AccountError("LOGIN_FILES_INVALID", `登录记录里有一个文件名不能用（${bad.name}），没有继续。登录状态没有改动`);
  return files;
};

// 打包成固定顺序的 JSON，同样的内容得到同样的字节
export const packFiles = (entries) => Buffer.from(JSON.stringify({ v: 1, files: [...checkNames(entries)].sort((a, b) => (a.name < b.name ? -1 : 1)).map((f) => ({ name: f.name, b64: f.bytes.toString("base64") })) }));
export function unpackFiles(bytes) {
  const { v, files } = JSON.parse(bytes.toString("utf8"));
  if (v !== 1 || !files.length) throw new Error("存下的登录文件格式不对");
  return checkNames(files).map((f) => ({ name: f.name, bytes: Buffer.from(f.b64, "base64") }));
}

// files.read(dir) → [{name, bytes}]（没有时是空数组）；files.write(dir, entries) 让文件夹里正好是这些文件
// exeOf(biz, data) → 游戏本体路径，找不到是 undefined
export function createLogin({ reg, files, exeOf }) {
  const dirOf = async (g, biz, data) => {
    const exe = await exeOf(biz, data);
    return exe && join(dirname(exe.replaceAll("\\", "/")), g.loginDir);
  };
  // 原样的一份，回滚用
  async function raw(g, biz, data) {
    if (!g.loginDir) return reg.read(g.key, g.adl);
    const dir = await dirOf(g, biz, data);
    return dir ? files.read(dir) : [];
  }
  async function restore(g, biz, data, before) {
    if (!g.loginDir) return reg.write(g.key, g.adl, before ?? null);
    const dir = await dirOf(g, biz, data);
    if (!dir) throw new AccountError("GAME_PATH_UNKNOWN", `找不到${g.name}的游戏本体，登录记录就在它的目录里：用 profile --exe 设置 ${g.exe} 的完整路径`);
    return files.write(dir, before);
  }
  async function read(g, biz, data) {
    const r = await raw(g, biz, data);
    if (g.loginDir) return r.length ? packFiles(r) : null;
    return r && r.kind === "binary" && r.bytes.length ? r.bytes : null;
  }
  // bytes 为 null 是清掉
  const write = (g, biz, data, bytes) => restore(g, biz, data, g.loginDir ? (bytes ? unpackFiles(bytes) : []) : bytes && { kind: "binary", bytes });
  return { raw, read, write, restore };
}
