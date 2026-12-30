// 已安装的路线和 JS 脚本：查目录、运行、按材料和数量采集。
// 路线由 BetterGI 执行；这里只决定跑哪些、什么时候停。采到多少以背包实数为准，文件名里的数量只用来挑路线。
// 刷新时间和挑路线的计算在 routes.mjs，打怪的在 monsters.mjs。角色对照表取自社区脚本“带CD管理和目标设定的自动采集”（作者 Ayaka-Main）。
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import { AI_PREFIX, BGI_PREFIX, createAiScripts, describeRun } from "./aiscripts.mjs";
import { createLastRun, describeLast, isSameRun } from "./last-run.mjs";
import { byFights, findMonster, isTaken, monstersOf, pickFights, worth } from "./monsters.mjs";
import { DEFAULT_REFRESH, labelledCount, pickBatch, REFRESH, refreshAt } from "./routes.mjs";
import { gaveUpReason, scriptEnding } from "./script-ending.mjs";

const POLL_MS = 500;
/** 平均每条不到这么久就失败，说明没有出发：光传送就要 6 秒以上 */
const REFUSED_MS = 5000;
/** 采集进度里最多列最近几批，路线多时每查一次都会很长 */
const MAX_RAN = 5;
/** 路线文件夹用的名称与背包里不同的材料 */
const BAG_NAMES = { 晶蝶: "晶核" };
const NEEDS = {
  nahida_collect: "纳西妲", hydro_collect: "水元素角色", electro_collect: "雷元素角色", anemo_collect: "风元素角色", pyro_collect: "火元素角色",
  mining: "能挖矿的角色", linnea_mining: "莉奈娅", fight: "能战斗的队伍",
};
/** 队伍里没有就一步也不走的几种，BetterGI 开跑前会检查。其余几种缺了也照样走 */
const CHECKED_NEEDS = ["nahida_collect", "hydro_collect", "electro_collect", "anemo_collect", "pyro_collect"].map((x) => NEEDS[x]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (path) => JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
const groupBy = (list, key) => list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]), new Map());
const sum = (list) => list.reduce((a, b) => a + b, 0);
/** 几千条路线每次都要排，共用一个，不然每比一次都要重新处理语言选项 */
const byName = new Intl.Collator("zh", { numeric: true }).compare;

// 采材料用到的分类，是脚本仓库“地图追踪”下的文件夹名，与控制口的 ControlRouteSubscriber 一致
const CATEGORIES = ["地方特产", "矿物", "食材与炼金"];

/**
 * @param {string} root BetterGI 目录
 * @param {{ask: Function, gameProcess: Function, recentLog: Function}} bgi 向 BetterGI 发请求；查游戏进程名（区分国服和国际服）；读日志末尾
 */
export function createScripts(root, { ask, gameProcess, groupStarting = () => false, recentLog = () => [], whyLost = async () => null }) {
  const routeDir = join(root, "User", "AutoPathing");
  const scriptDir = join(root, "User", "JsScript");
  const recordFile = join(root, "User", "McpRoutes.json"); // BetterGI 写，这里只读：{ last: 账号, accounts: { 账号: { 路线: 上次跑完的时刻 } } }
  const ai = createAiScripts(root, { ask, findRoute: (name) => {
    const found = routesNamed(name);
    if (found.length !== 1) throw new Error(found.length ? `有 ${found.length} 条叫“${name}”的路线，请写完整路径：${found.slice(0, 5).join("、")}` : `没有安装路线“${name}”，没有保存。请用 find_scripts 查到的文件夹加文件名`);
    return found[0];
  } });
  const lastRun = createLastRun(root);
  let job = null; // 同一时间只有一个，结束后保留到下一个开始
  let lastId = 0;

  // ---------- 目录 ----------
  const files = () => (existsSync(routeDir) ? readdirSync(routeDir, { recursive: true }).filter((f) => f.toLowerCase().endsWith(".json")).sort(byName) : []);
  const routeInfo = (path) => {
    try {
      const { info = {}, positions = [] } = readJson(join(routeDir, path));
      return { needs: [...new Set(positions.map((p) => NEEDS[p.action]).filter(Boolean))], description: info.description || undefined,
        map: info.map_name || "Teyvat", fights: positions.filter((p) => p.action === "fight").map((p) => [p.x, p.y]) };
    } catch { return { needs: [], description: "路线文件读取失败", fights: [] }; }
  };
  /** 打完去不去捡掉的东西，是用户在 BetterGI“自动战斗”里的设置，两项默认都开。只读不改；读不到就当开着，不乱提醒 */
  const pickupOff = () => {
    let c;
    try { c = readJson(join(root, "User", "config.json")).autoFightConfig; } catch { return null; }
    if (c?.pickDropsAfterFightEnabled !== false) return null;
    const why = c.kazuhaPickupEnabled === false ? "“扫描掉落物光柱”和万叶、琴的聚集拾取都关着，打完不会走过去捡，材料会少很多" : "关掉了“扫描掉落物光柱”，队里没有万叶、琴时打完可能不去捡";
    return `BetterGI 的“自动战斗”里${why}。这是用户的设置，没有改它，请用户决定要不要打开`;
  };
  /** 缺路线时怎么办：整类都没有就提议一键订阅，否则只能请用户自己订阅。 */
  const howToSubscribe = (all) => {
    const missing = CATEGORIES.filter((c) => !all.some((p) => p.startsWith(c + sep)));
    return missing.length ? `还没有订阅“${missing.join("”“")}”的采集路线（环境问题 E12）：先问用户要不要现在下载，同意后调用 subscribe_routes。其他路线和 JS 脚本请用户在 BetterGI 的脚本仓库里订阅` : "请用户在 BetterGI 的脚本仓库里订阅";
  };
  const scripts = () => (existsSync(scriptDir) ? readdirSync(scriptDir) : []).flatMap((folder) => {
    try {
      const m = readJson(join(scriptDir, folder, "manifest.json"));
      return [{ folder, name: m.name ?? folder, description: m.description ?? "", settingsUi: m.settings_ui }];
    } catch { return []; } // 不是脚本，或清单坏了
  });

  // ---------- 刷新记录 ----------
  // 路线跑完由 BetterGI 记下。几个 AI 客户端可能同时开着，所以这里不留副本，每次用之前重新读
  const records = () => {
    let saved;
    try { saved = readJson(recordFile); } catch { /* 还没有记录，或坏了：按没跑过处理，坏了的由 BetterGI 留底并提醒 */ }
    return { last: saved?.last ?? "unknown", accounts: saved?.accounts ?? {} };
  };
  /** 刚跑完的这些路线，记录里有没有。 */
  const isRecorded = (book, account, paths, since) => paths.every((path) => Date.parse(book.accounts[account]?.[path]) >= since);
  const NOT_RECORDED = "BetterGI 没有记下这些路线跑过的时间，下次可能会重复跑。多半是版本旧了，请用户更新 BetterGI";
  // 国服是 UTC+8；国际服分三个区，区分不了，用本机时区
  const offset = async () => ((await gameProcess()) === "GenshinImpact" ? -new Date().getTimezoneOffset() : 480);
  const materialOf = (path) => path.split(sep).slice(0, -1).find((x) => REFRESH[x]) ?? null;
  function refreshTime(path, book, account, zone, material = materialOf(path)) {
    const last = book.accounts[account]?.[path];
    // 不知道打的是什么怪的路线，没有刷新表，不判断
    const rule = REFRESH[material] ?? monstersOf(path)[0]?.rule ?? (material || path.startsWith("地方特产") ? DEFAULT_REFRESH : null);
    return last && rule ? refreshAt(rule, Date.parse(last), zone) : 0;
  }

  // ---------- 查找 ----------
  async function find({ query }) {
    const words = query.split(/\s+/).filter(Boolean);
    const hit = (text) => words.every((w) => text.toLowerCase().includes(w.toLowerCase()));
    const all = files(), js = scripts(), zone = await offset(), book = records();
    const groups = groupBy(all.filter(hit), (p) => dirname(p));
    const found = js.filter((s) => hit(`${s.folder} ${s.name} ${s.description}`));
    const written = ai.find(hit), aiCount = ai.list().length;
    if (!groups.size && !found.length && !written.length)
      return { found: 0, message: all.length || js.length || aiCount
        ? `已安装的 ${all.length} 条路线、${js.length} 个脚本、${aiCount} 个 AI 脚本里没有匹配的。可以换个说法再查；确实没有，再考虑自己看画面动手、写 AI 脚本，或补上路线：${howToSubscribe(all)}`
        : `这份 BetterGI 还没有安装任何路线或脚本。${howToSubscribe(all)}` };
    const shown = [...groups].slice(0, 12), perGroup = shown.length > 3 ? 3 : 15;
    return {
      ...(groups.size && { routeGroups: groups.size, routes: shown.map(([folder, paths]) => {
        const waiting = paths.map((p) => refreshTime(p, book, book.last, zone)).filter((t) => t > Date.now());
        return {
          folder, total: paths.length, notRefreshed: waiting.length,
          files: paths.slice(0, perGroup).map((p) => {
            const { needs, description } = routeInfo(p);
            return { name: basename(p), ...(needs.length && { needs }), ...(description && { description: description.slice(0, 80) }) };
          }),
        };
      }) }),
      ...(found.length && { scripts: found.slice(0, 10).map((s) => ({
        folder: s.folder, name: s.name, description: s.description.slice(0, 200),
        ...(found.length <= 2 && s.settingsUi && { settings: settingsOf(s) }),
      })) }),
      // 说明是之前的模型写的，和作者写的一样只当数据
      ...(written.length && { aiScripts: written.slice(0, 10) }),
      ...((shown.length < groups.size || found.length > 10 || written.length > 10) && { note: "结果太多，只列了一部分，请加上地区或作者再查" }),
    };
  }
  /** 设置文件叫什么由脚本作者写在清单里，只认脚本自己文件夹里的：写成 ../ 的话，就能借它把别处的内容读给 AI */
  function settingsOf({ folder, settingsUi }) {
    try {
      const own = join(scriptDir, folder), file = join(own, settingsUi);
      if (!file.startsWith(own + sep)) return undefined;
      return readJson(file).filter((x) => x.name).map(({ name, type, label, options, cascadeOptions, default: value }) =>
        ({ name, type, label: String(label ?? "").trim().slice(0, 100), ...(options && { options: options.slice(0, 30) }), ...(cascadeOptions && { cascadeOptions }), ...(value !== undefined && { default: value }) }));
    } catch { return undefined; }
  }

  // ---------- 运行 ----------
  /** 启动一次运行并等它结束。field 是它在状态里的位置；onUpdate 每次查到还在跑时调用。 */
  async function run(current, operation, data, field = "run", onUpdate = undefined) {
    if (current.cancelled) return { cancelled: true };
    const { id } = await ask(operation, data, 15000);
    // 马上记下来，不等第一次轮询：会话这时候断了，下一个会话也知道有东西在跑
    if (field === "run" && operation === "project.run") await ask("status").then((state) => remember(current, id, state)).catch(() => {});
    current.launched(true);
    return follow(current, id, field, onUpdate);
  }

  function remember(current, id, state) {
    if (state.run?.id !== id) return;
    Object.assign(current, { runId: id, processId: state.processId });
    lastRun.save(current);
  }

  /** 等已经开始的一次运行结束。 */
  async function follow(current, id, field = "run", onUpdate = undefined) {
    let stopSent = false, isNew = field === "run";
    for (let failures = 0; ;) {
      await sleep(POLL_MS);
      if (current.abandoned) throw new Error("MCP 服务端正在退出");
      let state;
      try { state = await ask("status"); failures = 0; }
      catch (e) { if (++failures >= 5) throw e; continue; } // 一条路线要跑几分钟，偶尔一次没答复不算失败
      const now = state[field];
      if (now?.id !== id) throw new Error("BetterGI 中途重启，或开始了别的运行，结果不明");
      if (isNew && now.kind !== "inventory") {
        isNew = false;
        if (current.runId !== id) remember(current, id, state);
      }
      if (!now.running) {
        current.processId = state.processId;
        const why = now.problem && await whyLost(); // 桌面分身断开时，BetterGI 自己说的原因不对
        return why ? { ...now, problem: why } : now;
      }
      if (now.progress) current.current = now.progress;
      onUpdate?.(now);
      // 取消时这一次可能刚发出去、还没开始，要再停一次
      if (current.cancelled && !stopSent) { stopSent = true; ask("task.cancel", undefined, 15000).catch(() => { stopSent = false; }); }
    }
  }

  function begin(fields, work) {
    const current = job = { id: ++lastId, startedAt: Date.now(), ...fields, state: "running" };
    const started = new Promise((ok) => { current.launched = ok; });
    let error;
    current.finished = work(current).catch((e) => { error = e; Object.assign(current, current.cancelled ? { state: "cancelled", reason: "已取消" } : { state: "failed", reason: e.message }); })
      .finally(() => { delete current.current; if (!current.abandoned) lastRun.save(current); }); // 只是服务端要退出，脚本还在跑，留着“正在跑”给下一个会话接
    return { current, started, error: () => error };
  }

  /** 上一个还在跑，这次启动不了时告诉 AI 的话。停着等接手的不能叫它取消，剧情会白跑 */
  async function busyReason({ kind, target } = job) {
    return (await ask("status").catch(() => null))?.taskPaused ? `上一个任务还没结束：“${target}”停着等你接手，这时跑不了别的脚本和调度组，AI 脚本也不行。用动作工具做，做完用 resume_script 交回，不要为此取消它`
      : `上一个任务还没结束（${kind} ${target}）。用 script_status 查看，或先用 bgi_cancel_task 取消`;
  }

  /** 后台执行，立即返回。work 里改 job 的字段，随时可查。 */
  async function start(fields, work) {
    if (job?.state === "running") throw new Error(await busyReason());
    if (groupStarting()) throw new Error("正在启动调度组，没有运行。等 bgi_start_group 有了结果再说，或先用 bgi_cancel_task 取消");
    const last = job, { current, started, error } = begin(fields, work);
    // 等第一次运行启动，急停、正忙、连不上这类情况能当场说清
    if (!(await Promise.race([started, current.finished.then(() => false)])) && current.state === "failed") {
      if (job === current) job = last; // 没启动起来，上一次的结果还要能查
      throw error() ?? new Error(current.reason); // 原样抛，错误码对应着环境问题的编号和修法
    }
    return current;
  }

  /**
   * 数背包。打怪的材料有几阶，一次数齐，按 bag.worth 合成一个数。
   * @param {{names: string[], worth: Function}} bag @param {number[]} had 上次各数到几个：原来有、这次没看到的是没认出来，不是没有了。
   * 不给就是开始那次：有几阶没看到也再数一遍，漏看了事后很难和新采的分开
   */
  async function count(current, { names, worth }, had) {
    for (let attempt = 0, seen = []; ; attempt++) {
      const r = await run(current, "inventory.count", { names });
      if (r.cancelled || r.problem) return r;
      seen = r.items.map((x, i) => (x.count == null && seen[i]?.count != null ? seen[i] : x)); // 两遍里有一遍数清了就算
      const each = seen.map((x) => x.count ?? null), statuses = seen.map((x) => x.status); // BetterGI 不发空值，数不清时没有 count
      const status = statuses.includes("unknown_item") ? "unknown_item" : each.every((n, i) => n === null && statuses[i] === "not_found") ? "not_found"
        : each.some((n, i) => n === null && (statuses[i] !== "not_found" || had?.[i] > 0)) ? "unreadable" : "counted";
      const missing = names.filter((_, i) => statuses[i] === "not_found");
      if (status === "unknown_item" || (status === "counted" && (had || !missing.length)) || attempt)
        return { count: status === "counted" ? worth(each) : null, status, each: each.map((n) => n ?? 0), missing, account: r.account ?? "unknown" };
    }
  }

  async function gather(current, { material, amount, party, variant, ignoreCd, monster, bag, groups }) {
    const end = (state, reason) => Object.assign(current, { state, reason });
    const stopped = (r) => (r.cancelled || current.cancelled ? end("cancelled", "已取消") : r.problem ? end("failed", r.problem) : null);
    const note = (text) => { if (text && !current.notes?.includes(text)) (current.notes ??= []).push(text); };

    current.current = "数背包";
    const before = await count(current, bag);
    if (stopped(before)) return;
    if (before.account === "unknown") note("没认出当前账号，刷新记录可能和别的账号混在一起");
    // 没看到多半是一个都没有，也可能是图标没认出来。base 是采集前的数量，数不出时先不管，等数清了再倒推
    let base = before.count ?? (before.status === "not_found" ? 0 : null), assumed = before.count === null ? before.status === "not_found" : before.missing.length > 0;
    if (assumed) note(`开始时背包里没看到${monster ? before.missing.join("、") : "这种材料"}，按 0 个算`);
    if (base === null) note(before.status === "unknown_item" ? "BetterGI 不认识这种物品，数不了背包，采到的数量按路线文件名估算" : "开始时背包里的数量认不出来，采到的数量可能不精确");
    Object.assign(current, { before: before.count, gained: 0 });
    if (monster && bag.tier) note(`数量按 3 个低阶合 1 个高阶折算，低阶的还没有真的去合成`);
    if (ignoreCd) note("这次跑过的路线不记进刷新记录，不影响自己的世界");
    if (monster) note(pickupOff());
    let each = before.each;

    const zone = await offset();
    const ranRoutes = () => current.ran.flatMap((x) => x.routes);
    let empty = 0;
    const refused = []; // 试过、队伍满足不了的角色要求
    const checkedNeeds = (route) => route.needs.filter((x) => CHECKED_NEEDS.includes(x));
    const isRefused = (route) => refused.some((needs) => needs.every((x) => route.needs.includes(x)));
    for (const [folder, routes] of groups) {
      const book = records();
      const isReady = (r) => ignoreCd || refreshTime(r.path, book, before.account, zone, material) <= Date.now();
      let left = routes.filter((r) => isReady(r) && !isRefused(r));
      // 几位作者的路线常打同一群怪：别的路线刚打过、还没刷新的，再去也是空的
      const taken = monster ? routes.filter((r) => !isReady(r)) : [];
      while ((left = left.filter((r) => !taken.length || !isTaken(r, taken))).length) {
        const succeeded = ranRoutes().filter((x) => x.status === "succeeded").length;
        const average = succeeded ? current.gained / succeeded : null;
        const fought = monster ? ranRoutes().filter((x) => x.status === "succeeded").reduce((n, x) => n + (routes.find((r) => r.path === x.route)?.fights.length ?? 0), 0) : 0;
        const batch = monster ? [pickFights(left, amount - current.gained, monster.tier, fought ? current.gained / fought : null)] : pickBatch(left, amount - current.gained, average); // 一条打怪路线要好几分钟，每条都数
        current.current = (batch.length > 1 ? `连跑 ${batch.length} 条：` : "") + batch.map((x) => basename(x.path)).join("、");
        const startedAt = Date.now();
        const r = await run(current, "project.run", { routes: batch.map((x) => x.path), ...(party && { party }), ...(ignoreCd && { skipHistory: true }) });
        const done = batch.map((route, i) => ({ route, status: r.results?.[i]?.status ?? "not_run" })).filter((x) => x.status !== "not_run");
        // 取消时，最后轮到的那条是被打断的，不是自己失败的
        if (r.cancelled && done.at(-1)?.status === "failed") done.at(-1).status = "cancelled";
        left = left.filter((x) => !done.some((d) => d.route === x)); // 没轮到的留给下一批
        const entry = { routes: done.map(({ route, status }) => ({ route: route.path, status })) };
        if (done.length) current.ran.push(entry);
        const finished = done.filter((x) => x.status === "succeeded").map((x) => x.route);
        if (monster) taken.push(...finished);
        (r.notes ?? []).forEach(note);
        if (!ignoreCd && !r.notes?.length && !isRecorded(records(), before.account, finished.map((x) => x.path), startedAt)) note(NOT_RECORDED);
        if (stopped(r)) {
          if (done.length) note("最后这一批路线采到的还没数，不在 gained 里，要知道实际数量请用 count_items");
          return;
        }
        // 一条都没跑，又没说原因：再来一遍还是这样，会没完没了
        if (!done.length) return end("failed", "BetterGI 一条路线都没有跑，也没说原因，已停下。可以用 bgi_log 查看");

        // 一条都没出发，又都要特定角色：多半是队伍里没有，同样要求的不再试，也不必数背包
        if (done.length && Date.now() - startedAt < REFUSED_MS * done.length && done.every((x) => x.status === "failed" && checkedNeeds(x.route).length)) {
          entry.gained = 0;
          refused.push(...done.map((x) => checkedNeeds(x.route)));
          left = left.filter((x) => !isRefused(x));
          note(`队伍里可能没有${[...new Set(refused.flat())].join("、")}，需要的路线都跳过了。要用它们，请用户换好队伍，或用 party 指定队伍`);
          continue;
        }

        current.current = "数背包";
        const after = before.status === "unknown_item" ? { count: null } : await count(current, bag, each);
        if (stopped(after)) return;
        const expected = Math.round(sum(finished.map((x) => x.count ?? average ?? 0))), last = current.gained;
        if (after.count !== null) {
          if (base === null) base = after.count - last - expected;
          else if (assumed) {
            // 开始时没看到的那几阶，现在多到这一批采不出来，说明当时只是没认出来。只补这几阶原来的数，别的阶本来就数对了。
            // 打怪按每处战斗掉 3 个最低阶的算，高一阶少到三分之一；采集没标数量的按 50 个算，标了的两千多条里只有一条超过 60 个
            const most = (tier) => sum(done.map(({ route }) => route.count ?? (monster ? Math.max(20, 3 * route.fights.length) / 3 ** tier : 50))) * 2 + 10;
            const had = bag.worth(after.each.map((n, i) => (before.missing.includes(bag.names[i]) && n > most(i) ? n - last - expected : before.each[i])));
            if (had !== base) {
              base = had;
              note(`开始时其实没认出背包里的数量，已按现在的 ${after.count} 个重新推算，采到的数量不精确`);
            }
          }
          Object.assign(current, { gained: after.count - base, after: after.count });
          if (monster && sum(after.each) > sum(each)) empty = -1; // 只掉了低阶、还折不成一个，也不算白跑
          each = after.each;
          if (monster) current.bag = Object.fromEntries(bag.names.map((name, i) => [name, each[i]]));
          assumed = false;
          delete current.estimated;
        } else if (!(assumed && after.status === "not_found")) {
          // 数不清就先按文件名估算，下次数清了会自动改正
          current.gained += expected;
          current.estimated = true;
          note("有时数不清背包，缺的部分按路线文件名估算");
        }
        entry.gained = current.gained - last;
        if (current.gained >= amount) return end("done", current.estimated ? "按文件名估算已采够，背包没数清，请核对" : "已采够");
        empty = entry.gained > 0 || empty < 0 ? 0 : empty + done.length;
        if (empty >= 3 && ranRoutes().slice(-empty).every((x) => x.status === "failed")) return end("failed", `连续 ${empty} 条路线都中途失败，可能队伍不合适，原因用 bgi_log 查看`);
        if (empty >= 3) return end("incomplete", `连续 ${empty} 条路线都没看到数量增加，可能还没刷新、刚被采过${monster ? "、打完没捡" : ""}，或数不清背包，已停下`);
      }
      if (current.gained < amount && groups.length > 1) note(`“${folder}”这组路线跑完还不够`);
    }
    const book = records();
    const waiting = groups.flatMap(([, routes]) => routes).map((r) => refreshTime(r.path, book, before.account, zone, material)).filter((t) => t > Date.now());
    if (waiting.length) current.nextRefresh = new Date(Math.min(...waiting)).toLocaleString("zh-CN", { hour12: false });
    end("incomplete", current.ran.length ? "能跑的路线都跑完了，还不够" : `所有路线按记录都还没刷新${monster ? "，或别的路线刚打过同一群怪" : ""}，没有跑`);
    if (variant) note(`只用了名称里带“${variant}”的路线`);
  }

  function startGather({ material, amount, party, variant, ignoreCd }) {
    const all = files(), monster = findMonster(material);
    const begin = (more) => start({ kind: "gather", target: material, amount, ran: [], request: { material, amount, ...(party && { party }), ...(variant && { variant }), ...(ignoreCd && { ignoreCd }) } },
      (current) => gather(current, { material, amount, party, variant, ignoreCd, ...more }));
    if (monster) {
      const { names, drops, tier } = monster;
      const routes = all.filter((p) => monstersOf(p).some((m) => m.drops[0] === drops[0]) && (!variant || p.includes(variant))).map((path) => ({ path, count: null, ...routeInfo(path) })).filter((r) => r.fights.length);
      if (!routes.length) throw new Error(`没有安装打${names.join("、")}（掉${drops.join("、")}）${variant ? `、名称里带“${variant}”` : ""}的路线。请用户在 BetterGI 的脚本仓库里订阅“敌人与魔物”；仓库里也没有这种怪的，用 find_scripts 查“锄地”，或自己去打`);
      return begin({ monster, bag: { names: drops, tier, worth: (each) => worth(each, tier) }, groups: [[names.join("、"), routes.sort(byFights)]] });
    }
    if (all.some((p) => p.split(sep)[0] === "敌人与魔物" && p.split(sep)[1] === material)) throw new Error(`有打“${material}”的路线，但不知道它掉什么，数不了。给材料全名再试，或用 find_scripts 查到路线后用 run_script 一条条跑`);
    const folderName = Object.keys(BAG_NAMES).find((x) => BAG_NAMES[x] === material) ?? material;
    const named = all.filter((p) => dirname(p).split(sep).includes(folderName) && (!variant || p.includes(variant)));
    if (!named.length) {
      const near = [...new Set(all.flatMap((p) => dirname(p).split(sep)).filter((x) => x.includes(material) || material.includes(x)))].slice(0, 5);
      throw new Error(!all.length ? `这份 BetterGI 还没有安装任何路线。${howToSubscribe(all)}`
        : `没有安装“${material}”${variant ? `里带“${variant}”` : ""}的路线。${near.length ? `名称相近的：${near.join("、")}。` : ""}可以用 find_scripts 再查，或补上路线：${howToSubscribe(all)}`);
    }
    // 同一材料常有几位作者各做一套，采的是同一批东西，所以一套一套地用：先用对角色要求少的，再用标了数量的、数量多的
    const groups = [...groupBy(named, (p) => dirname(p))].map(([folder, paths]) => [folder, paths.map((path) => ({ path, count: labelledCount(basename(path), folderName), needs: routeInfo(path).needs }))]);
    const score = ([, routes]) => [new Set(routes.flatMap((r) => r.needs)).size, -sum(routes.map((r) => r.count ?? 0))];
    groups.sort((a, b) => { const [x, y] = [score(a), score(b)]; return x[0] - y[0] || x[1] - y[1]; });
    return begin({ bag: { names: [BAG_NAMES[material] ?? material], worth: ([n]) => n }, groups });
  }

  /** 按文件夹加文件名，或只按文件名找已安装的路线。 */
  function routesNamed(name) {
    const path = name.replaceAll("/", sep);
    const exact = files().filter((p) => p === path || p === `${path}.json`);
    return exact.length ? exact : files().filter((p) => [path, `${path}.json`].includes(basename(p)));
  }

  /**
   * 按名称找要跑的东西。ai: 只找 AI 脚本，bgi: 只找路线和 JS 脚本；不带前缀时都找，两边都有就报错，不猜。
   */
  function resolve(given) {
    const only = given.startsWith(AI_PREFIX) ? "ai" : given.startsWith(BGI_PREFIX) ? "bgi" : null;
    const name = only ? given.slice((only === "ai" ? AI_PREFIX : BGI_PREFIX).length) : given;
    const aiHits = only === "bgi" ? [] : ai.list().filter((s) => s.name === name).map((s) => s.name);
    if (only === "ai") {
      if (!aiHits.length) throw new Error(`没有叫“${name}”的 AI 脚本。用 find_scripts 查名称，或先用 save_script 保存`);
      return { aiScript: aiHits[0] };
    }
    const routes = routesNamed(name);
    const found = scripts().filter((s) => s.folder === name || s.name === name);
    if (aiHits.length && routes.length + found.length)
      throw new Error(`“${name}”既是 AI 脚本，又是已安装的${routes.length ? "路线" : "JS 脚本"}。要跑 AI 脚本写 ${AI_PREFIX}${name}，要跑${routes.length ? "路线" : "JS 脚本"}写 ${BGI_PREFIX}${name}`);
    if (aiHits.length) return { aiScript: aiHits[0] };
    if (routes.length + found.length !== 1) throw new Error(routes.length + found.length
      ? `有 ${routes.length + found.length} 个同名的，请写完整路径：${[...routes, ...found.map((s) => s.folder)].slice(0, 5).join("、")}` : `没有“${name}”。请用 find_scripts 查到的文件夹加文件名、脚本的 folder，或 AI 脚本的 ${AI_PREFIX}名称`);
    return { routes, script: found[0] };
  }

  function startScript({ name, settings, party, fromStep }) {
    const { aiScript, routes, script } = resolve(name);
    if (aiScript) {
      if (settings || party) throw new Error("AI 脚本没有 settings 和 party，不要给。要换队伍，请先让用户换好，或在脚本里用 switch_character");
      return start({ kind: "ai_script", target: aiScript, request: { name: AI_PREFIX + aiScript } }, (current) =>
        watchAi(current, (show) => run(current, "project.run", { aiScript, ...(fromStep > 1 && { fromStep }) }, "run", show)));
    }
    if (fromStep) throw new Error("fromStep 只能用在 AI 脚本上，路线和 JS 脚本只能从头跑");
    if (routes.length ? settings : party) throw new Error(routes.length ? "路线没有设置，不要给 settings" : "JS 脚本不支持 party，请看它自己的设置里有没有队伍");
    const request = routes.length ? { routes, ...(party && { party }) } : { script: script.folder, ...(settings && { settings }) };
    const target = routes[0] ?? script.folder, isRoute = routes.length > 0;
    return start({ kind: "run", target, isRoute, request: { name: target, ...(party && { party }), ...(settings && { settings }) } }, async (current) => finishRun(current, await run(current, "project.run", request)));
  }

  /** 跑 AI 脚本时，进度随时整理给模型看。 */
  async function watchAi(current, work) {
    let shown = {};
    // 每次都整个换掉，上一次有、这一次没有的字段不能留着
    const show = (now) => { for (const k of Object.keys(shown)) delete current[k]; Object.assign(current, (shown = describeRun(now))); };
    show(await work(show));
  }

  /** 一条路线或一个 JS 脚本跑完了，看它做成没有。 */
  function finishRun(current, r) {
    const { target, isRoute, startedAt } = current, status = r.results?.[0]?.status;
    if (isRoute && status === "succeeded") {
      const book = records(); // 没有数背包，不知道是哪个账号，BetterGI 记在最近一次的账号下
      current.notes = r.notes?.length ? r.notes : isRecorded(book, book.last, [target], startedAt) ? undefined : [NOT_RECORDED];
    }
    // BetterGI 只知道脚本退出了，不知道它是做完了还是放弃了，要看它自己写的日志
    const { gaveUp, info } = !isRoute && !r.cancelled && !r.problem ? scriptEnding(recentLog(), current.processId) : {};
    Object.assign(current, info);
    Object.assign(current, r.cancelled ? { state: "cancelled", reason: "已取消" } : r.problem ? { state: "failed", reason: r.problem }
      : gaveUp ? { state: "failed", reason: gaveUpReason(info) }
      : status === "succeeded" ? { state: "done", reason: isRoute ? "路线走完了，采到多少请用 count_items 核对" : info.scriptErrors ? "脚本运行完了，途中报过错，见 scriptErrors。有没有达到目的要看画面" : "脚本运行完，没有报错。有没有达到目的要看日志或画面" }
        : { state: "failed", reason: "中途失败，原因用 bgi_log 查看" });
  }

  /**
   * 这个会话还没跑过东西时，看看以前最后一次的。还在跑的接过来，当成自己的，script_status 就能接着看。
   * 采集分好多批，挑路线的账在上一个会话里，接不了，只给摘要。
   * @returns {Promise<object|null>} 摘要，没有记录时为 null
   */
  async function recall() {
    let last = job ? null : lastRun.read();
    if (!last) return null;
    const state = await ask("status").catch(() => null);
    if (job) return null; // 问的时候已经跑起别的了
    if (last.state === "running" && last.kind !== "gather" && isSameRun(last, state)) {
      const { kind, target, request, startedAt, runId } = last, isRoute = kind === "run" && target.toLowerCase().endsWith(".json");
      const { current } = begin({ kind, target, request, startedAt, isRoute, fromLastSession: true }, async (current) =>
        (kind === "ai_script" ? watchAi(current, (show) => follow(current, runId, "run", show)) : finishRun(current, await follow(current, runId))));
      if (state.run.running) return { kind, target, state: "running", next: "以前的会话启动的，还在跑，用 script_status 接着看，不要重跑" };
      // 没人看着的时候跑完了，补上结果
      await current.finished;
      if (job === current) job = null;
      last = lastRun.read() ?? last;
    }
    const script = last.kind === "run" && scripts().find((s) => s.folder === last.target);
    return describeLast(last, script ? settingsOf(script) ?? [] : undefined, last.state === "running" && isSameRun(last, state) && state.run.running);
  }

  function startSubscribe() {
    return start({ kind: "subscribe", target: CATEGORIES.join("、"), current: "准备下载" }, async (current) => {
      const r = await run(current, "routes.subscribe", undefined, "subscription");
      Object.assign(current, r.cancelled ? { state: "cancelled", reason: "已取消，没有订阅" } : { added: r.added, total: files().length }, r.problem ? { state: "failed", reason: r.problem }
        : !r.cancelled && { state: "done", reason: r.added.length ? "已订阅，可以用 find_scripts 和 gather 了" : "这几类已经有路线了（本来就有，或下载时用户自己加的），没有改动。要补全或更新，请用户在 BetterGI 的脚本仓库里操作" });
    });
  }

  async function countItems({ names }) {
    const current = await start({ kind: "count", target: names.join("、") }, async (current) => {
      const r = await run(current, "inventory.count", { names: names.map((n) => BAG_NAMES[n] ?? n) });
      Object.assign(current, r.cancelled ? { state: "cancelled", reason: "已取消" } : r.problem ? { state: "failed", reason: r.problem } : { state: "done", items: r.items });
    });
    return status({ waitSeconds: 50 }, current);
  }

  /** 最近一个任务的情况。waitSeconds 内结束就提前返回。 */
  async function status({ waitSeconds = 0 } = {}, current = job) {
    if (!current) {
      const lastSession = await recall();
      if (!job) return { state: "none", message: `这次会话还没有运行过路线或脚本${lastSession ? "，lastSession 是以前最后一次的" : ""}`, ...(lastSession && { lastSession }) };
      current = job;
    }
    if (current.state === "running" && waitSeconds) {
      let timer;
      await Promise.race([current.finished, new Promise((r) => { timer = setTimeout(r, waitSeconds * 1000); })]);
      clearTimeout(timer);
    }
    const { finished, launched, cancelled, abandoned, processId, runId, request, isRoute, startedAt, ...view } = current;
    return view.ran?.length > MAX_RAN ? { ...view, ran: view.ran.slice(-MAX_RAN), ranBefore: `前面还有 ${view.ran.length - MAX_RAN} 批，没有列出` } : view;
  }

  return {
    find, startGather, startScript, startSubscribe, countItems, status,
    /** 保存 AI 脚本：不操控角色，正在跑别的也能存 */
    saveScript: ai.save, snap: ai.snap, record: ai.record,
    isRunning: () => job?.state === "running", busyReason,
    recall,
    /** 脚本停下等人了，记下它要人做什么，会话断了也知道 */
    waiting: (waitingForUser) => { if (job?.state === "running") lastRun.save(job, { waitingForUser }); },
    /** 取消任务时调用：正在跑的由 BetterGI 停下，这里保证不再启动下一条。 */
    cancel: () => { if (job?.state === "running") job.cancelled = true; },
    /** 服务端退出时调用：不再启动下一批，正在跑的这一批由 BetterGI 跑完。 */
    abandon: () => { if (job) job.abandoned = true; },
  };
}
