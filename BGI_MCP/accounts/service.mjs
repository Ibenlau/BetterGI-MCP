// 命令行、MCP、接入工具共用的入口：判断要不要绕道执行器，管理执行器和免 UAC 的启用、卸载。
// 只在 Windows 上用；离线测试把 win 换成假的。
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AccountError, GAMES, createSwitcher } from "./core.mjs";
import { RUNNER_TASK, request, serve } from "./runner.mjs";
import { fileAudit, fileStore } from "./store.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = join(HERE, "data");
export const CLI_SCRIPT = join(HERE, "accounts.mjs");

const lower = (s) => String(s ?? "").toLowerCase();

// win：win.mjs 导出的那一组。dir：数据目录。nodePath：执行器任务用哪个 node（默认就是当前这个）
export function createService({ win, dir = DATA_DIR, nodePath = process.execPath, script = CLI_SCRIPT, env = process.env }) {
  const deps = () => ({ reg: win.winRegistry, proc: win.winProcess, uidHint: win.winUidHint, gameLog: win.winGameLog, launcher: win.winLauncher, files: win.winFiles, cipher: win.dpapi, store: fileStore(dir), audit: fileAudit(dir) });
  let isolation;
  // 应用商店（MSIX）版客户端：祖先进程里有包身份。中间有进程已退出时链会断，所以 Claude 桌面版代跑的命令再按环境变量认一次。
  // 认错成“隔离”只是要先启用执行器；认错成“不隔离”会写错注册表，所以查不出来也按隔离算
  const isolated = async () => (isolation ??= (async () => {
    if (env.CLAUDE_CODE_ENTRYPOINT === "claude-desktop") return "claude-desktop";
    try { return await win.winTasks.isolation(); } catch { return "unknown"; }
  })());

  async function runnerStatus() {
    const t = await win.winTasks.query(RUNNER_TASK);
    if (!t.exists) return { enabled: false };
    const want = `"${lower(script)}" serve-queue`; // node 可以不同（命令行和 MCP 可能用的不是同一个），脚本位置决定数据目录，必须对
    const ok = lower(t.arguments).endsWith(want) && t.runLevel !== "Highest";
    return { enabled: true, ok, ...(ok ? {} : { note: "执行器任务指向的位置和现在不一样（可能移动过文件夹），重新启用一次" }) };
  }

  // 直接跑，或者（MSIX 客户端里）交给执行器任务。waitMs 到了还没完，返回 {pending:true, request}
  async function exec(run, argv, { waitMs = 10 * 60_000 } = {}) {
    const pkg = await isolated();
    if (!pkg) return run(argv, deps());
    if (argv.includes("--store")) throw new AccountError("BAD_ARGS", "这个客户端里命令要交给执行器，执行器的数据目录是固定的，不能用 --store");
    const st = await runnerStatus();
    if (!st.enabled || !st.ok) {
      throw new AccountError("RUNNER_NOT_ENABLED", "这个 AI 客户端是应用商店（MSIX）版，它启动的程序看到的是一份私有注册表，切号写进去游戏看不到。"
        + "需要先启用“账号执行器”（普通权限的计划任务，不提权）：双击接入工具，选“多账号切换”里的启用执行器；或在自己打开的 PowerShell 里运行 node accounts.mjs runner on", { isolated_by: "msix", ...(st.note ? { note: st.note } : {}) });
    }
    const got = await request(dir, argv, { trigger: async () => { if (!(await win.winTasks.run(RUNNER_TASK))) throw new AccountError("RUNNER_NOT_RESPONDING", "叫不醒执行器任务，重新启用一次执行器"); }, waitMs });
    if (!got.done) return { pending: true, request: got.id, state: got.state };
    if (got.error) throw new AccountError(got.error.code, got.error.message, got.error.details);
    return got.result;
  }

  // 执行器任务本身：在包外处理队列
  const serveQueue = (run) => serve(dir, (argv) => run(argv, deps()));

  async function runner(sub) {
    if (sub === "status") return { runner: await runnerStatus(), isolated: Boolean(await isolated()) };
    if (sub === "on") {
      await win.winTasks.installRunner(RUNNER_TASK, { node: nodePath, script });
      const warn = /[\\/]appdata[\\/]/i.test(dir) ? ["数据目录在 AppData 下：应用商店版客户端会把 AppData 换成私有副本，执行器可能收不到请求。把整个文件夹放到别处（比如 D:\\BetterGI-MCP）再启用"] : [];
      return { runner: await runnerStatus(), ...(warn.length ? { warnings: warn } : {}) };
    }
    if (sub === "off") return { removed: (await win.winTasks.uninstallRunner(RUNNER_TASK)).removed };
    throw new AccountError("BAD_ARGS", "runner 后面写 on、off 或 status");
  }

  // 免 UAC 会登记哪些游戏本体：设置过的路径优先，没设置用探测到的
  async function uacFreePlan() {
    const s = createSwitcher(deps());
    const games = [], skipped = [];
    for (const [biz, g] of Object.entries(GAMES)) {
      const p = await s.profile({ biz });
      const exe = p.profile?.exe_path ?? p.detected_exe_paths[0];
      if (!exe) { skipped.push({ game_biz: biz, reason: "找不到游戏本体" }); continue; }
      const args = p.profile?.launch_args ?? "";
      if (!/^[A-Za-z0-9 _=.:-]*$/.test(args)) { skipped.push({ game_biz: biz, reason: "启动参数里有免 UAC 模式不接受的字符" }); continue; }
      games.push({ biz, process: g.process, exe, args });
    }
    return { games, skipped };
  }

  // 免 UAC：按 uacFreePlan 登记。启用、卸载各弹一次权限框
  async function uacFree(sub) {
    const registered = win.uacFreeGames();
    const tasks = {};
    for (const biz of Object.keys(registered)) {
      const [c, s] = await Promise.all([win.winTasks.query(`GameClose-${biz}`), win.winTasks.query(`GameStart-${biz}`)]);
      tasks[biz] = { exe_path: registered[biz].exe, launch_args: registered[biz].args, tasks_present: c.exists && s.exists };
    }
    if (sub === "status") return { enabled: Object.keys(registered).length > 0, games: tasks };
    if (sub === "off") {
      const r = await win.winTasks.uacFree("Uninstall");
      if (r.cancelled) throw new AccountError("UAC_CANCELLED", "权限弹窗被取消了，什么也没改");
      if (r.code !== 0) throw new AccountError("UAC_FREE_FAILED", `卸载没有成功（代码 ${r.code}）`);
      return { enabled: false };
    }
    if (sub !== "on") throw new AccountError("BAD_ARGS", "uac-free 后面写 on、off 或 status");
    const { games, skipped } = await uacFreePlan();
    if (!games.length) throw new AccountError("GAME_PATH_UNKNOWN", "一个游戏本体都没找到：先开一次游戏，或用 profile --exe 设置路径", { skipped });
    const r = await win.winTasks.uacFree("Install", games);
    if (r.cancelled) throw new AccountError("UAC_CANCELLED", "权限弹窗被取消了，没有启用");
    const why = { 2: "没拿到管理员权限", 3: "弹窗里登录的是另一个账户，任务会跑在错的用户下：请用自己的管理员账户启用", 4: "游戏路径、参数或数字签名没通过检查", 5: "写任务或目录时出错" };
    if (r.code !== 0) throw new AccountError("UAC_FREE_FAILED", `没有启用：${why[r.code] ?? `代码 ${r.code}`}`);
    return { enabled: true, games: games.map(({ biz, exe, args }) => ({ game_biz: biz, exe_path: exe, launch_args: args })), ...(skipped.length ? { skipped } : {}) };
  }

  return { exec, serveQueue, runner, runnerStatus, uacFree, uacFreePlan, isolated };
}
