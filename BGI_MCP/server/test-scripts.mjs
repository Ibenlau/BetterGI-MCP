// test.mjs 的一部分：现成脚本，即采集、运行、取消和数背包。t 是 test.mjs 传来的假 BetterGI 和 MCP 客户端，不能单独跑。
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export async function testScripts({ root, control, state, call, data, until }) {
  // --- 现成脚本 ---
  const route = (path, actions = []) => { const f = join(root, "User", "AutoPathing", path); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify({ info: {}, positions: actions.map((action) => ({ action })) })); };
  assert.match(data(await call("find_scripts", { query: "风车菊" })).message, /还没有安装任何路线/);
  assert.match((await call("gather", { material: "风车菊", amount: 5 })).content[0].text, /还没有安装任何路线/);
  const A = "地方特产\\蒙德\\风车菊\\甲", B = "地方特产\\蒙德\\风车菊\\乙";
  for (const n of [3, 12, 8]) route(join(A, `${n}-风车菊-${n}个.json`));
  route(join(B, "1-风车菊-30个.json"), ["anemo_collect"]);
  route("地方特产\\璃月\\清心\\甲\\1-清心-5个.json");
  route("食材与炼金\\晶蝶\\甲\\1-晶蝶-4个.json");
  route("食材与炼金\\苹果\\甲\\苹果1.json"); route("食材与炼金\\苹果\\甲\\苹果2.json"); route("食材与炼金\\苹果\\甲\\苹果3.json"); route("食材与炼金\\苹果\\甲\\苹果4.json");
  const js = join(root, "User", "JsScript", "Fishing");
  mkdirSync(js, { recursive: true });
  writeFileSync(join(js, "manifest.json"), JSON.stringify({ name: "自动钓鱼", description: "钓鱼", settings_ui: "settings.json" }));
  writeFileSync(join(js, "settings.json"), JSON.stringify([{ name: "area", type: "select", label: "地区", options: ["蒙德"], default: "蒙德" }, { type: "separator" }]));
  // 清单里的设置文件指到了别处
  for (const [folder, file] of [["Up", "../Fishing/settings.json"], ["Full", join(js, "settings.json")]]) {
    mkdirSync(join(js, "..", folder));
    writeFileSync(join(js, "..", folder, "manifest.json"), JSON.stringify({ name: "借读", settings_ui: file }));
  }

  const found = data(await call("find_scripts", { query: "风车菊 蒙德" }));
  assert.deepEqual(found.routes.map((r) => [r.folder, r.total, r.notRefreshed]), [[B, 1, 0], [A, 3, 0]].sort((x, y) => x[0].localeCompare(y[0], "zh")));
  assert.deepEqual(found.routes.find((r) => r.folder === B).files[0].needs, ["风元素角色"]);
  assert.deepEqual(data(await call("find_scripts", { query: "钓鱼" })).scripts[0].settings, [{ name: "area", type: "select", label: "地区", options: ["蒙德"], default: "蒙德" }]);
  assert.deepEqual(data(await call("find_scripts", { query: "借读" })).scripts.map((s) => [s.folder, s.settings]), [["Full", undefined], ["Up", undefined]], "只读脚本自己文件夹里的");
  assert.match(data(await call("find_scripts", { query: "没有的东西" })).message, /没有匹配的/);

  // 模拟 BetterGI：一次运行要查两回状态才结束。bag 是背包，yields 是每条路线实际采到的
  const game = { bag: {}, yields: {}, fail: new Set(), unknown: new Set(), ran: [], batches: [], counts: 0, hold: false, account: "AAA" };
  const begin = (kind, finishRun) => { if (game.stopped) throw Object.assign(new Error("用户已急停，没有运行"), { code: "user_stopped" }); assert.ok(!state.run?.running, "上一次还没结束"); state.run = { id: (state.run?.id ?? 0) + 1, kind, running: true, cancelled: false }; state.taskRunning = true; state.polls = 0; state.finishRun = finishRun; return state.run; };
  // 和真的一样：路线跑完，由 BetterGI 记在最近认出的账号下
  const recordRoutes = (results = []) => {
    const file = join(root, "User", "McpRoutes.json"), book = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { accounts: {} };
    for (const { name, status } of results) if (status === "succeeded") (book.accounts[game.account] ??= {})[name] = new Date().toISOString();
    writeFileSync(file, JSON.stringify({ ...book, last: game.account }));
  };
  const finishRun = (extra) => { if (state.run.kind === "pathing") recordRoutes(extra.results); state.run = { ...state.run, running: false, ...extra }; state.taskRunning = false; };
  Object.assign(control.handlers, {
    status: () => { if (state.run?.running && !game.hold && ++state.polls > 1) finishRun(state.finishRun()); return state; },
    "inventory.count": ({ names }) => begin("inventory", () => { game.counts++; return { account: game.account, items: names.map((name) => game.unknown.has(name) ? { name, count: null, status: "unknown_item" } : name in game.bag ? game.bag[name] === "?" ? { name, count: null, status: "unreadable" } : { name, count: game.bag[name], status: "counted" } : { name, count: null, status: "not_found" }) }; }),
    "project.run": (request) => begin(request.aiScript ? "ai_script" : request.script ? "javascript" : "pathing", () => {
      const names = request.routes ?? [request.aiScript ?? request.script];
      game.request = request; game.batches.push(names.length);
      return { results: names.map((name) => {
        game.ran.push(name);
        if (game.fail.has(name)) return { name, status: "failed" };
        for (const [item, n] of Object.entries(game.yields[name] ?? {})) if (game.bag[item] !== "?") game.bag[item] = (game.bag[item] ?? 0) + n;
        return { name, status: "succeeded" };
      }) };
    }),
    "task.cancel": () => { const wasRunning = state.taskRunning; if (state.run?.running) finishRun({ cancelled: true, results: game.cancelled ?? [{ name: "", status: "failed" }] }); state.taskRunning = false; return { wasRunning, stopped: true }; },
  });
  const settle = async () => { let r; do r = data(await call("script_status", { waitSeconds: 50 })); while (r.state === "running"); return r; };
  const gather = async (args) => { Object.assign(game, { ran: [], batches: [], counts: 0 }); const r = await call("gather", args); assert.equal(data(r).state, "running", "要立即返回"); return settle(); };
  const A8 = join(A, "8-风车菊-8个.json"), A12 = join(A, "12-风车菊-12个.json"), A3 = join(A, "3-风车菊-3个.json"), B1 = join(B, "1-风车菊-30个.json");

  game.bag = { 风车菊: 10 };
  Object.assign(game.yields, { [A8]: { 风车菊: 5 }, [A12]: { 风车菊: 12 }, [A3]: { 风车菊: 3 }, [B1]: { 风车菊: 30 } });
  // 要 7 个：先跑标 8 个的，实际只有 5 个；再为缺的 2 个跑标 3 个的，够了就停
  let got = await gather({ material: "风车菊", amount: 7, party: "采集队" });
  assert.deepEqual([got.state, got.before, got.after, got.gained], ["done", 10, 18, 8]);
  assert.deepEqual(game.ran, [A8, A3], "以背包实数为准，不相信文件名");
  assert.deepEqual(got.ran, [{ routes: [{ route: A8, status: "succeeded" }], gained: 5 }, { routes: [{ route: A3, status: "succeeded" }], gained: 3 }]);
  assert.deepEqual(game.request, { routes: [A3], party: "采集队" });
  assert.equal(data(await call("find_scripts", { query: "风车菊 甲" })).routes[0].notRefreshed, 2);

  // 跑过的没刷新，只剩 12 个那条；这组不够再用要风元素角色的那组
  got = await gather({ material: "风车菊", amount: 20 });
  assert.deepEqual([got.state, got.gained, game.ran], ["done", 42, [A12, B1]]);
  got = await gather({ material: "风车菊", amount: 1 });
  assert.deepEqual([got.state, game.ran.length], ["incomplete", 0], "都没刷新时不能白跑");
  assert.match(got.reason, /没刷新/); assert.ok(got.nextRefresh);
  // 换账号后重新算
  game.account = "BBB";
  game.fail.add(A3);
  got = await gather({ material: "风车菊", amount: 3 });
  assert.deepEqual([game.ran, got.state], [[A3, A8], "done"], "失败的换下一条");
  game.fail.clear();
  got = await gather({ material: "风车菊", amount: 3 });
  assert.deepEqual(game.ran, [A3], "没跑完的路线不能记成已采");
  const saved = JSON.parse(readFileSync(join(root, "User", "McpRoutes.json"), "utf8"));
  assert.deepEqual([Object.keys(saved.accounts.AAA).length, Object.keys(saved.accounts.BBB).length], [4, 2]);

  // 背包里本来没有；采不到就停；数字认不出、不认识的物品都不能瞎跑
  game.yields["地方特产\\璃月\\清心\\甲\\1-清心-5个.json"] = { 清心: 5 };
  got = await gather({ material: "清心", amount: 5 });
  assert.deepEqual([got.state, got.before, got.gained], ["done", null, 5]);
  assert.match(got.notes.join(), /按 0 个算/);
  game.yields["食材与炼金\\晶蝶\\甲\\1-晶蝶-4个.json"] = { 晶核: 300 };
  got = await gather({ material: "晶核", amount: 4 });
  assert.deepEqual([got.state, got.gained], ["done", 4], "没看到不等于没有，不能把原有的算成新采的");
  assert.match(got.notes.join(), /重新推算/);
  game.bag.苹果 = 1;
  got = await gather({ material: "苹果", amount: 5 });
  assert.deepEqual([got.state, game.ran.length], ["incomplete", 3], "连续三条采不到就停");
  // 数不清背包不能一票否决：按文件名估算，并说明是估算；后来数清了就以实数为准
  game.account = "CCC"; game.bag.风车菊 = "?";
  got = await gather({ material: "风车菊", amount: 3 });
  assert.deepEqual([got.state, got.gained, got.estimated, game.ran], ["done", 3, true, [A3]]);
  assert.match(got.reason, /估算/);
  game.unknown.add("风车菊");
  got = await gather({ material: "风车菊", amount: 8 });
  assert.deepEqual([got.state, got.estimated, game.ran], ["done", true, [A8]]);
  assert.match(got.notes.join(), /不认识这种物品/);

  // 缺得多：连着跑几条才数一次；中间有失败的，照样接着跑、按实数补
  const N = [6, 5, 4, 3].map((n) => `食材与炼金\\树莓\\甲\\${n}-树莓-${n}个.json`);
  for (const [i, f] of N.entries()) { route(f); game.yields[f] = { 树莓: 6 - i }; }
  game.unknown.clear(); game.bag.树莓 = 100; game.fail.add(N[1]);
  got = await gather({ material: "树莓", amount: 13 });
  assert.deepEqual([got.state, got.gained, game.batches, game.counts], ["done", 13, [3, 1], 3], "三条连跑只数一次");
  assert.deepEqual(got.ran.map((x) => [x.routes.map((y) => y.status), x.gained]), [[["succeeded", "failed", "succeeded"], 9], [["succeeded"], 4]]);
  game.fail.clear();
  // 没标数量：先跑一条，按实际采到的估后面要几条
  const M = [1, 2, 3, 4].map((n) => `食材与炼金\\松茸\\甲\\松茸${n}.json`);
  for (const f of M) { route(f); game.yields[f] = { 松茸: 4 }; }
  game.bag.松茸 = 0;
  got = await gather({ material: "松茸", amount: 11 });
  assert.deepEqual([got.state, got.gained, game.batches, game.counts], ["done", 12, [1, 2], 3]);

  // 一批里取消：跑完的记成已采，被打断和没轮到的不记
  const K = [9, 8, 7].map((n) => `食材与炼金\\竹笋\\甲\\${n}-竹笋-${n}个.json`);
  K.forEach((f) => route(f));
  game.bag.竹笋 = 0; game.cancelled = [{ name: K[0], status: "succeeded" }, { name: K[1], status: "failed" }, { name: K[2], status: "not_run" }];
  data(await call("gather", { material: "竹笋", amount: 24 }));
  await until(() => state.run?.kind === "pathing" && state.run.running);
  game.hold = true;
  data(await call("bgi_cancel_task"));
  game.hold = false;
  got = await settle();
  assert.deepEqual([got.state, got.ran.at(-1).routes], ["cancelled", [{ route: K[0], status: "succeeded" }, { route: K[1], status: "cancelled" }]]);
  const recorded = Object.keys(JSON.parse(readFileSync(join(root, "User", "McpRoutes.json"), "utf8")).accounts.CCC);
  assert.deepEqual(K.map((f) => recorded.includes(f)), [true, false, false]);
  delete game.cancelled;

  // 取消：正在跑的停下，也不再跑下一条，不记成已采
  game.ran = [];
  data(await call("gather", { material: "苹果", amount: 5 }));
  await until(() => state.run?.kind === "pathing" && state.run.running);
  game.hold = true;
  assert.match((await call("gather", { material: "苹果", amount: 5 })).content[0].text, /还没结束/);
  assert.match((await call("bgi_start_group", { name: "测试组" })).content[0].text, /还没结束/);
  assert.equal(data(await call("bgi_cancel_task")).cancelled, true);
  game.hold = false;
  assert.equal(data(await call("script_status")).state, "cancelled", "取消返回后进度就应当已收尾");
  got = await settle();
  const runsAfterCancel = state.run.id;
  await new Promise((r) => setTimeout(r, 1500));
  assert.deepEqual([got.state, state.run.id, game.ran.length], ["cancelled", runsAfterCancel, 0]);
  assert.equal(got.ran.at(-1).routes[0].status, "cancelled");
  assert.match(got.notes.join(), /还没数/, "中断的路线可能已经采到一些，不能让人以为是 0");
  assert.equal(Object.keys(JSON.parse(readFileSync(join(root, "User", "McpRoutes.json"), "utf8")).accounts.CCC).length, recorded.length, "取消的不能记成已采");

  // 单独运行
  data(await call("run_script", { name: "自动钓鱼", settings: { area: "蒙德" } }));
  got = await settle();
  assert.deepEqual([got.state, game.request], ["done", { script: "Fishing", settings: { area: "蒙德" } }]);
  // 脚本自己报错退出：BetterGI 当它跑完了，要从日志里看出来没做完，说清停在哪、还差几米
  const say = (level, source, message) => appendFileSync(join(root, "log", readdirSync(join(root, "log")).filter((f) => /^better-genshin-impact\d{8}\.log$/.test(f)).sort().at(-1)), `[23:59:59.000] [${level}] [Primary:S1:P${state.processId}:T1] X.${source}\r\n${message}\r\n\r\n`);
  data(await call("run_script", { name: "自动钓鱼" }));
  say("INF", "TaskRunner", '→ "任务启动！"');
  for (const text of ["与希诺宁对话", "5"]) say("INF", "Log", `正在匹配任务区文本: "${text}"`);
  say("ERR", "Log", "同一任务描述已重试2次，结束流程");
  const early = await settle();
  assert.deepEqual([early.state, early.scriptErrors, early.stoppedAt], ["failed", ["同一任务描述已重试2次，结束流程"], { questText: "与希诺宁对话", distanceM: 5 }]);
  assert.match(early.reason, /没有做完[\s\S]*约 5 米/);
  data(await call("run_script", { name: "苹果1.json" }));
  assert.equal((await settle()).target, "食材与炼金\\苹果\\甲\\苹果1.json");
  // 脚本一停就附上当前画面，省一趟 observe。同一次只附一回；走完的路线、采集、取消的不附；截不到、半天截不出来都照旧只给文字
  mkdirSync(join(root, "User", "McpScripts"));
  writeFileSync(join(root, "User", "McpScripts", "对话.json"), JSON.stringify({ steps: [] }));
  const ended = async () => { let r; do r = await call("script_status", { waitSeconds: 50 }); while (data(r).state === "running"); return r.content.map((c) => c.type).join(); };
  const run = async (name) => { data(await call("run_script", { name })); return ended(); }, WITH_FRAME = "text,image,text", { frame } = control.handlers;
  assert.deepEqual([await run("自动钓鱼"), await ended(), await run("ai:对话"), await ended()], [WITH_FRAME, "text", WITH_FRAME, "text"]);
  assert.equal(await run("苹果1.json"), "text");
  game.fail.add("食材与炼金\\苹果\\甲\\苹果1.json"); game.fail.add("对话");
  assert.deepEqual([await run("苹果1.json"), await run("ai:对话")], [WITH_FRAME, WITH_FRAME], "半路失败的都要看");
  game.fail.clear();
  data(await call("gather", { material: "苹果", amount: 1 }));
  assert.equal(await ended(), "text");
  game.hold = true;
  data(await call("run_script", { name: "ai:对话" }));
  data(await call("bgi_cancel_task"));
  game.hold = false;
  assert.equal(await ended(), "text");
  control.handlers.frame = () => { throw Object.assign(new Error("截不到"), { code: "capture_failed" }); };
  assert.equal(await run("ai:对话"), "text");
  control.handlers.frame = () => new Promise(() => {});
  const asked = Date.now();
  assert.equal(await run("ai:对话"), "text");
  assert.ok(Date.now() - asked < 9000, "画面最多等几秒，不能把进度也拖住");
  control.handlers.frame = frame;
  assert.match((await call("run_script", { name: "..\\..\\config" })).content[0].text, /没有“/);
  const counted = data(await call("count_items", { names: ["风车菊", "薄荷"] }));
  assert.deepEqual([counted.state, counted.items[1]], ["done", { name: "薄荷", count: null, status: "not_found" }]);
  game.stopped = true;
  for (const [tool, args] of [["gather", { material: "苹果", amount: 5 }], ["run_script", { name: "自动钓鱼" }], ["count_items", { names: ["苹果"] }]]) {
    const refusedRun = await call(tool, args);
    assert.deepEqual([refusedRun.isError, refusedRun.content[0].text], [true, "失败：用户已急停，没有运行"], "急停要当场说清");
    assert.match(refusedRun.content[1]?.text ?? "", /^环境问题 E10：.+修法：/, `${tool} 要带编号和修法`);
  }
  assert.ok(!("code" in data(await call("script_status"))), "错误码不给模型看");
  game.stopped = false;
}
