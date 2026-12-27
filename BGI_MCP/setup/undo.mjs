// 卸载前的收尾，由更新程序调用（installer/src/Uninstaller.cs）：撤掉留在程序文件夹外面的东西。
//   node undo.mjs [--lang zh-Hans]
// 撤四样：AI 客户端配置里指向这个文件夹的接入、账号执行器任务、“不再弹框”的管理员任务、给 AI 的权限设置。后两样有就各弹一次权限框。
// 接入和执行器指向别的文件夹的不动，那是另一份 BetterGI 在用。“不再弹框”整台电脑只有一份，启用着就撤。
// 权限设置（MCP 页的档位、“允许 AI 启动带命令的配置组”）按 Windows 用户存，不分是哪一份 BetterGI。所有用户的一起删，
// 免得重装后又自己生效；还有另一份在用的，它会回到最严的一档，要重新选。
// 第二、三样是 v0.4–v0.6 自带的切号器建的。新版不带切号器，老用户升级后它还留在 BGI_MCP/accounts 里：在就用它自己来撤，不在就不碰这两样。
// 存过的账号都留着。
// 结果是标准输出最后一行的 JSON：{ done, failed }，都是给人看的短句；没有要撤的，两个都是空的。
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { HERE, KEY, SERVER, context, isObj, samePath } from "./common.mjs";
import { CLIENTS, CLIENT_IDS, afterText, launchOf, pickTargets, targetName } from "./clients.mjs";
import { configure } from "./actions.mjs";
import { readConfig } from "./config.mjs";
import { pickLang, setLang, systemLocale, t, takeLang } from "./i18n.mjs";

/** 这份配置里的接入是不是指向这个文件夹。配置坏了读不出时，看原文里有没有我们的路径 */
function isOurs(c, file, { platform }, server) {
  const cfg = readConfig(file, c);
  if (cfg.error || cfg.manual) {
    let raw = "";
    try { raw = readFileSync(file, "utf8").toLowerCase(); } catch { /* 读不了就当没有 */ }
    return raw.includes(JSON.stringify(server).slice(1, -1).toLowerCase());
  }
  const e = cfg.data[c.section ?? "mcpServers"]?.[KEY];
  return isObj(e) && launchOf(c, e).args.some((a) => samePath(a, server, platform));
}

// 和 BetterGI 的 AiAccessRegistry.cs 一致。开发用的隔离模式存在旁边的 Lab 里，不动它
const ACCESS_KEY = "HKLM\\SOFTWARE\\BetterGI-MCP\\Access";

/** 给 AI 的权限设置。普通权限只能看，删要管理员权限：只让系统自带的 reg.exe 提权，不提权运行这个文件夹里的东西 */
export const accessSettings = {
  exists: () => {
    const r = spawnSync(join(system32(), "reg.exe"), ["query", ACCESS_KEY, "/reg:64"], { stdio: "ignore", windowsHide: true });
    if (r.error) throw r.error;
    return r.status === 0;
  },
  remove: () => spawnSync(join(system32(), "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command",
    `Start-Process -FilePath '${join(system32(), "reg.exe")}' -ArgumentList 'delete ${ACCESS_KEY} /f /reg:64' -Verb RunAs -WindowStyle Hidden -Wait`], { stdio: "ignore", windowsHide: true }),
};
const system32 = () => join(process.env.SystemRoot ?? "C:\\Windows", "System32");

/** 老版本留下的切号器。没有就是 null */
export async function oldSwitcher(dir = join(HERE, "..", "accounts")) {
  const files = ["service.mjs", "win.mjs"].map((f) => join(dir, f));
  if (!files.every((f) => existsSync(f))) return null;
  const [{ createService }, win] = await Promise.all(files.map((f) => import(pathToFileURL(f).href)));
  return createService({ win });
}

/** ctx、server、svc、access 只给测试换成假的。svc、access 为 null 表示这个系统上没有 */
export async function undo({ ctx = context(), server = SERVER, svc, access = ctx.platform === "win32" ? accessSettings : null } = {}) {
  const done = [], failed = [];
  const step = async (what, work) => {
    try { if (await work()) done.push(what); } catch (e) { failed.push(t("undo.failed", { what, msg: e.message })); }
  };
  for (const id of CLIENT_IDS) {
    for (const tg of pickTargets(id, { ctx, explicit: false }).targets) {
      const c = CLIENTS[id];
      if (!isOurs(c, tg.file, ctx, server)) continue;
      await step(t("undo.client", { name: targetName(c, tg) }), () => {
        const r = configure({ mode: "uninstall", clients: [id], configPath: tg.file, ctx, explicitClient: true });
        if (!r.ok) throw new Error(r.lines.join("\n"));
        if (c.moved?.(tg.file)) throw new Error(afterText(c, tg.file)); // 它自己数据里的那一份删不到
        return true;
      });
    }
  }
  if (svc === undefined && ctx.platform === "win32") {
    try { svc = await oldSwitcher(); } catch (e) { failed.push(t("undo.failed", { what: t("undo.runner"), msg: e.message })); } // 它坏了也接着撤别的
  }
  if (svc) {
    await step(t("undo.runner"), async () => {
      const s = await svc.runnerStatus();
      return s.enabled && s.ok && (await svc.runner("off")).removed;
    });
    await step(t("undo.uacFree"), async () => (await svc.uacFree("status")).enabled && Boolean(await svc.uacFree("off")));
  }
  if (access) {
    await step(t("undo.access"), () => {
      if (!access.exists()) return false;
      access.remove();
      if (access.exists()) throw new Error(t("undo.needAdmin"));
      return true;
    });
  }
  return { done, failed };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  setLang(pickLang(takeLang(process.argv.slice(2)).lang ?? systemLocale()));
  process.stdout.write(`${JSON.stringify(await undo())}\n`);
}
