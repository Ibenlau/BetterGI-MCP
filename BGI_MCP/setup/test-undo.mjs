// 卸载前收尾的测试：node BGI_MCP/setup/test-undo.mjs。只写临时文件夹；计划任务用假的，不碰真的。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SERVER } from "./common.mjs";
import { CLIENTS } from "./clients.mjs";
import { LANGS, MESSAGES, setLang } from "./i18n.mjs";
import { oldSwitcher, undo as realUndo } from "./undo.mjs";

const tmp = mkdtempSync(join(tmpdir(), "bgi-undo 测试-"));
const undo = (opts) => realUndo({ access: noAccess, ...opts });
let passed = 0;
const ok = (name) => { passed++; console.log(`✓ ${name}`); };
const platform = process.platform;
const contextOf = (name) => {
  const home = join(tmp, name);
  return { platform, home, env: { APPDATA: join(home, "Roaming"), LOCALAPPDATA: join(home, "Local") } };
};
const put = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, typeof text === "string" ? text : JSON.stringify(text, null, 2)); };
const entry = (server) => ({ command: "node", args: [server, "--bgi-root", "x"] });
const fileOf = (id, ctx) => CLIENTS[id].targets(ctx)[0].file;
const noAccess = { exists: () => false };
const none = { runnerStatus: async () => ({ enabled: false }), uacFree: async () => ({ enabled: false }) };

try {
  setLang("zh-Hans");
  {
    const ctx = contextOf("a"), cursor = fileOf("cursor", ctx), anti = fileOf("antigravity", ctx);
    put(cursor, { theme: "dark", mcpServers: { other: { command: "x" }, bettergi: entry(SERVER) } });
    const elsewhere = { mcpServers: { bettergi: entry(join(tmp, "另一份", "server.mjs")) } };
    put(anti, elsewhere);
    assert.deepEqual(await undo({ ctx, svc: none }), { done: ["Cursor 里的接入"], failed: [] });
    assert.deepEqual(JSON.parse(readFileSync(cursor, "utf8")), { theme: "dark", mcpServers: { other: { command: "x" } } });
    assert.deepEqual(JSON.parse(readFileSync(anti, "utf8")), elsewhere);
    assert.deepEqual(await undo({ ctx, svc: none }), { done: [], failed: [] });
    ok("只撤指向这个文件夹的接入，别的服务和另一份 BetterGI 的都不动；再跑一次什么也不做");
  }
  {
    const ctx = contextOf("b");
    assert.deepEqual(await undo({ ctx, svc: none }), { done: [], failed: [] });
    assert.ok(!existsSync(ctx.home));
    ok("没装 AI 客户端：不新建任何文件");
  }
  {
    const ctx = contextOf("c"), cursor = fileOf("cursor", ctx);
    put(cursor, "{ 坏了，和我们没关系");
    assert.deepEqual(await undo({ ctx, svc: none }), { done: [], failed: [] });
    const broken = `{ "mcpServers": { "bettergi": ${JSON.stringify(entry(SERVER))}, }`;
    put(cursor, broken);
    const r = await undo({ ctx, svc: none });
    assert.equal(r.failed.length, 1);
    assert.match(r.failed[0], /^Cursor 里的接入：/);
    assert.equal(readFileSync(cursor, "utf8"), broken);
    ok("配置文件坏了：里面有我们的才报，原文件不碰");
  }
  {
    const calls = [];
    const svc = (runner, uac, off) => ({
      runnerStatus: async () => runner, runner: async (s) => { calls.push(`runner ${s}`); return { removed: true }; },
      uacFree: async (s) => { if (s === "status") return { enabled: uac }; calls.push(`uac ${s}`); return off(); },
    });
    const ctx = contextOf("d");
    assert.equal((await undo({ ctx, svc: svc({ enabled: true, ok: true }, true, () => ({ enabled: false })) })).done.length, 2);
    assert.deepEqual(calls.splice(0), ["runner off", "uac off"]);
    // 执行器指向另一个文件夹：是另一份在用
    assert.deepEqual(await undo({ ctx, svc: svc({ enabled: true, ok: false }, false) }), { done: [], failed: [] });
    assert.deepEqual(calls, []);
    const denied = await undo({ ctx, svc: svc({ enabled: false }, true, () => { throw new Error("权限弹窗被取消了，什么也没改"); }) });
    assert.deepEqual(denied, { done: [], failed: ["“不再弹框”的管理员任务：权限弹窗被取消了，什么也没改"] });
    // 新装的没有切号器，不碰这两样；老用户升级后留着的那份，用它自己来撤
    const old = join(tmp, "老切号器");
    assert.equal(await oldSwitcher(old), null);
    assert.deepEqual(await undo({ ctx, svc: await oldSwitcher(old) }), { done: [], failed: [] });
    put(join(old, "win.mjs"), 'export const mine = "win";');
    put(join(old, "service.mjs"), `import * as win from "./win.mjs";\nexport const createService = (o) => ({ runnerStatus: async () => ({ enabled: true, ok: o.win.mine === win.mine }), runner: async () => ({ removed: true }), uacFree: async () => ({ enabled: false }) });`);
    assert.deepEqual(await undo({ ctx, svc: await oldSwitcher(old) }), { done: ["账号执行器的计划任务"], failed: [] });
    ok("计划任务：自己的才删，权限框点了“否”会说清楚");
  }
  {
    const ctx = contextOf("f");
    const settings = (deletable) => { let left = true, asked = 0; return { exists: () => left, remove: () => { asked++; left = !deletable; }, asked: () => asked }; };
    const mine = settings(true);
    assert.deepEqual(await undo({ ctx, svc: none, access: mine }), { done: ["给 AI 的权限设置"], failed: [] });
    assert.deepEqual(await undo({ ctx, svc: none, access: mine }), { done: [], failed: [] });
    assert.equal(mine.asked(), 1);
    assert.deepEqual(await undo({ ctx, svc: none, access: settings(false) }), { done: [], failed: ["给 AI 的权限设置：要在弹出的权限框里点“是”才能删"] });
    ok("给 AI 的权限设置：有才弹框删掉，再跑一次不弹；没点“是”会说清楚");
  }
  {
    const keys = Object.keys(MESSAGES["zh-Hans"]).filter((k) => k.startsWith("undo."));
    for (const lang of LANGS) for (const k of keys) assert.ok(MESSAGES[lang][k], `${lang} 缺 ${k}`);
    if (platform !== "win32") { // Windows 上会去查真的计划任务，不在这里跑
      const ctx = contextOf("e");
      put(fileOf("cursor", ctx), { mcpServers: { bettergi: entry(SERVER) } });
      const r = spawnSync(process.execPath, [fileURLToPath(new URL("./undo.mjs", import.meta.url)), "--lang", "en"], { encoding: "utf8", env: { ...process.env, HOME: ctx.home } });
      assert.deepEqual(JSON.parse(r.stdout.trim().split("\n").at(-1)), { done: ["The connection in Cursor"], failed: [] }, r.stderr);
    }
    ok("命令行：最后一行是更新程序要的 JSON，两种语言都有文案");
  }
  console.log(`全部通过：${passed} 组`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
