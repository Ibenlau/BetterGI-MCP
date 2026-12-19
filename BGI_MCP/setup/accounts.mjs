// 菜单第 7 项：多账号切换的可选设置和加新号。真正干活的是 ../accounts，这里只管问和显示。
//   允许 AI 切换账号：总开关，默认关，关着时 AI 看不到切号工具（见 ../server/account-tools.mjs）。
//   账号执行器：应用商店（MSIX）版 AI 客户端（如 Claude 桌面版）启动的程序看到的是私有注册表，切号要交给它。普通权限的计划任务。
//   免 UAC：替用户关游戏、开游戏时不弹权限框。启用、卸载各弹一次。
import { confirm } from "./menu.mjs";
import { t } from "./i18n.mjs";
import { aiSwitchOn, setAiSwitch } from "../server/account-tools.mjs";

export const loadAccounts = async () => {
  const [{ createService }, win] = await Promise.all([import("../accounts/service.mjs"), import("../accounts/win.mjs")]);
  return createService({ win });
};

// 第 1 项：允许 AI 切换账号。商店版客户端还要执行器，没启用就顺带问一次
async function aiFlow(svc, { ask, log }, file) {
  if (aiSwitchOn(file)) { setAiSwitch(false, file); log(t("acc.aiOff")); return; }
  if (!await confirm(ask, t("acc.aiConfirm"))) { log(t("cancelled")); return; }
  setAiSwitch(true, file);
  const r = await svc.runnerStatus();
  if (!(r.enabled && r.ok) && await confirm(ask, t("acc.askRunner"))) await runnerOn(svc, log);
  log(t("acc.aiOn"));
}

async function runnerOn(svc, log) {
  const r = await svc.runner("on");
  log(t("acc.done"));
  for (const w of r.warnings ?? []) log(w);
}

// 第 6 项：加新号，一次做完。游戏开着、当前号没存过时先问，同意了再带上对应参数重来
async function addFlow(svc, { ask, log }) {
  const alias = (await ask(t("acc.askAlias"))).trim();
  if (!alias) { log(t("cancelled")); return; }
  const { run } = await import("../accounts/accounts.mjs");
  const stages = { closing: "acc.closing", launching: "acc.launching", waiting: "acc.waiting", saving: "acc.saving" };
  const flags = [];
  for (;;) {
    try {
      const r = await svc.exec((argv, deps) => run(argv, deps, { onProgress: (s) => stages[s] && log(t(stages[s])) }), ["add", "--alias", alias, ...flags]);
      if (r.added) log(t("acc.added", { alias: r.account.alias, uid: r.account.uid ? ` (UID ${r.account.uid})` : "" }));
      else if (r.cancelled) log(t("acc.addCancelled", { restored: r.restored ? t("acc.restored", { alias: r.restored }) : "" }));
      else log(t("acc.timedOut", { note: r.note }));
      return;
    } catch (e) {
      if (e.code === "GAME_RUNNING" && !flags.includes("--force-close")) {
        if (!await confirm(ask, t("acc.closeConfirm"))) { log(t("cancelled")); return; }
        flags.push("--force-close");
      } else if (e.code === "UNSAVED_LOGIN" && !flags.includes("--discard-unsaved")) {
        if (!await confirm(ask, t("acc.discardConfirm", { msg: e.message }))) { log(t("cancelled")); return; }
        flags.push("--discard-unsaved");
      } else throw e;
    }
  }
}

async function statusLine(svc, file) {
  const [r, u] = await Promise.all([svc.runnerStatus(), svc.uacFree("status")]);
  return {
    ai: aiSwitchOn(file) ? t("acc.on") : t("acc.off"),
    runner: !r.enabled ? t("acc.off") : r.ok ? t("acc.on") : t("acc.stale"),
    uac: u.enabled ? t("acc.on") : t("acc.off"),
  };
}

const gameLines = (games) => games.map((g) => `    ${t(`acc.${g.game_biz ?? g.biz}`)}: ${g.exe_path ?? g.exe}${(g.launch_args ?? g.args) ? `  ${g.launch_args ?? g.args}` : ""}`).join("\n");

// svc、file 只给测试换成假的
export async function accountsMenu({ ask, log }, { svc, file } = {}) {
  if (!svc && process.platform !== "win32") { log(t("acc.notWindows")); return; }
  svc ??= await loadAccounts();
  log(t("acc.title", await statusLine(svc, file)));
  const a = await ask(t("acc.prompt"));
  if (!a) return;
  try {
    if (a === "1") {
      await aiFlow(svc, { ask, log }, file);
    } else if (a === "2") {
      await runnerOn(svc, log);
    } else if (a === "3") {
      await svc.runner("off");
      log(t("acc.done"));
    } else if (a === "4") {
      const plan = await svc.uacFreePlan();
      if (!plan.games.length) { log(t("acc.noGame")); return; }
      if (!await confirm(ask, t("acc.uacConfirm", { games: gameLines(plan.games) }))) { log(t("cancelled")); return; }
      const r = await svc.uacFree("on");
      log(t("acc.uacDone", { games: gameLines(r.games) }));
    } else if (a === "5") {
      if (!await confirm(ask, t("acc.uacOffConfirm"))) { log(t("cancelled")); return; }
      await svc.uacFree("off");
      log(t("acc.done"));
    } else if (a === "6") {
      await addFlow(svc, { ask, log });
    } else {
      log(t("acc.noSuch", { a }));
    }
  } catch (e) {
    log(t("acc.failed", { msg: e.message, code: e.code ?? "INTERNAL" }));
  }
}
