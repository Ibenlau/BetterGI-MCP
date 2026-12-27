// Kilo Code 和 5ire 的测试：node BGI_MCP/setup/test-kilo-5ire.mjs，test.mjs 也会跑它。只写临时文件夹。
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { collectBackups, configure, desiredEntry, doRestore } from "./actions.mjs";
import { checkClient } from "./checks.mjs";
import { CLIENTS, pickTargets } from "./clients.mjs";
import { BAD, OK, SERVER, UNKNOWN } from "./common.mjs";
import { parseConfigText, stripJsonc } from "./config.mjs";
import { gui } from "./gui.mjs";
import { LANGS, MESSAGES, setLang } from "./i18n.mjs";
import { main } from "./setup.mjs";
import { undo } from "./undo.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "bgi-kilo 测试-"));
let passed = 0;
const ok = (name) => { passed++; console.log(`✓ ${name}`); };
const root = join(tmp, "BetterGI 增强版 (1) & 2");
const NODE = process.execPath, ARGS = [SERVER, "--bgi-root", root];
const read = (f) => readFileSync(f, "utf8"), json = (f) => JSON.parse(read(f));
const put = (f, text) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, typeof text === "string" ? text : `${JSON.stringify(text, null, 2)}\n`); };
const baks = (f) => readdirSync(dirname(f)).filter((n) => n.startsWith(`${f.slice(dirname(f).length + 1)}.bak-`));
const none = { runnerStatus: async () => ({ enabled: false }), uacFree: async () => ({ enabled: false }) };

/** 一个假的 Windows 用户，和对某个客户端的几种操作。 */
function user(name, id) {
  const home = join(tmp, name), ctx = { platform: "win32", home, env: { APPDATA: join(home, "AppData", "Roaming"), LOCALAPPDATA: join(home, "AppData", "Local") } };
  const act = (mode, more) => { const r = configure({ mode, clients: [id], root, ctx, explicitClient: true, ...more }); return { ...r, text: r.lines.join("\n") }; };
  return {
    ctx,
    install: (more) => act("install", more),
    uninstall: () => act("uninstall"),
    check: () => checkClient(id, { root, ctx }),
    backups: () => collectBackups({ clients: [id], ctx }),
    undo: () => undo({ ctx, svc: none, access: { exists: () => false } }),
    gui: (...argv) => gui([...argv, "--bgi-root", root, "--lang", "zh-Hans"], { ctx }),
    state: async function () { return (await this.gui("state")).clients.find((c) => c.id === id); },
  };
}

try {
  setLang("zh-Hans");
  put(join(root, "BetterGI.exe"), "");

  // ---------- Kilo Code ----------
  const kiloEntry = { type: "local", command: [NODE, ...ARGS] };
  {
    const u = user("kilo-a", "kilo"), file = join(u.ctx.home, ".config", "kilo", "kilo.json");
    assert.deepEqual(pickTargets("kilo", { ctx: u.ctx }).targets, [], "没装就跳过");
    assert.equal((await u.state()).state, "missing");
    mkdirSync(dirname(file), { recursive: true });
    assert.equal((await u.state()).state, "off");
    assert.match(u.install({ dryRun: true }).text, /只看不写/);
    assert.ok(!existsSync(file));
    let r = u.install();
    assert.ok(r.ok, r.text);
    assert.deepEqual(json(file), { mcp: { bettergi: kiloEntry } });
    assert.deepEqual(u.check().map((c) => c.status), [OK]);
    assert.deepEqual([(await u.state()).state, (await u.state()).connected], ["ok", true]);

    const before = { $schema: "https://app.kilo.ai/config.json", model: "a/b", mcp: { other: { type: "remote", url: "https://example.invalid" } }, provider: { x: { options: { apiKey: "sk-KILO-1" } } } };
    put(file, before);
    const original = read(file);
    r = u.install();
    assert.ok(r.ok && !r.text.includes("sk-KILO-1"), r.text);
    assert.deepEqual(json(file), { ...before, mcp: { ...before.mcp, bettergi: kiloEntry } }, "其他项不变");
    assert.equal(baks(file).length, 1);
    assert.equal(read(join(dirname(file), baks(file)[0])), original);
    assert.match(u.install().text, /已经接好了/);
    assert.equal(baks(file).length, 1, "没改动就不备份");
    assert.ok(u.uninstall().ok);
    assert.equal(read(file), original, "撤销后一字不差");
    const list = u.backups();
    assert.deepEqual(list.map((b) => b.about.has), [true, false], "认得出备份里有没有 bettergi");
    assert.ok(doRestore(list[0]).ok);
    assert.deepEqual(json(file).mcp.bettergi, kiloEntry);
    ok("Kilo Code：接入、重复接入、撤销、还原，其他项不变，写法是 mcp 里 command 一个数组");

    const moved = json(file);
    moved.mcp.bettergi = { type: "local", command: [NODE, SERVER, "--bgi-root", join(tmp, "别处")], enabled: false, timeout: 60000 };
    put(file, moved);
    const [bad] = u.check();
    assert.deepEqual([bad.status, bad.code], [BAD, "E15"]);
    assert.match(bad.detail, /BetterGI 目录是/);
    assert.equal((await u.state()).state, "other");
    assert.ok(u.install().ok);
    assert.deepEqual(json(file).mcp.bettergi, { ...kiloEntry, enabled: true, timeout: 60000 }, "改成现在这份并打开，用户加的字段留着");
    assert.deepEqual(await u.undo(), { done: ["Kilo Code 里的接入"], failed: [] });
    assert.deepEqual(json(file).mcp, before.mcp);
    put(file, '{"mcp": []}');
    assert.match(u.install().text, /里面的 mcp 不是 \{ \} 对象/);
    assert.equal(read(file), '{"mcp": []}');
    ok("Kilo Code：指向别处能查出来、能改回来，卸载收尾会撤掉，坏配置不碰");
  }

  // ---------- kilo.jsonc：能读注释，带注释的一个字都不改 ----------
  {
    const parsed = (s) => parseConfigText(s, CLIENTS.kilo);
    const tricky = '{\r\n  // 说明 "引号" {\r\n  "url": "https://a.b//c", /* 多行\r\n , } */ "s": "\\"// 不是注释 ,}",\r\n  "list": [1, 2, ],\r\n}\r\n';
    assert.deepEqual(parsed(tricky).data, { url: "https://a.b//c", s: '"// 不是注释 ,}', list: [1, 2] });
    assert.equal(parsed(tricky).comments, true);
    assert.equal(stripJsonc(tricky).text.length, tricky.length, "只换成空格，行号不变");
    assert.equal(parsed('{"u": "http://x", "s": "/* 不是 */"}').comments, false, "字符串里的不算注释");
    assert.match(parsed('{\n// a\n"x": tru\n}').error, /不是合法的 JSON/);
    for (const s of ["[,]", '{"a": [1,,]}', "{,}", '{"a": 1 /* 没写完 }']) assert.ok(parsed(s).error, s);
    assert.ok(parseConfigText('{"a": 1,}').error && parseConfigText("{} // a").error, "别的客户端照旧按普通 JSON 读");
    ok("JSONC：注释、多余的逗号都能读，字符串里的 // 和 /* 不会认错，坏的照样报错");

    const u = user("kilo-b", "kilo"), file = join(u.ctx.home, ".config", "kilo", "kilo.jsonc"), plain = join(dirname(file), "kilo.json");
    put(file, '{\n  "$schema": "https://app.kilo.ai/config.json",\n}\n');
    assert.ok(u.install().ok, "Kilo 自己建的 kilo.jsonc 没有注释，直接改");
    assert.deepEqual(json(file), { $schema: "https://app.kilo.ai/config.json", mcp: { bettergi: kiloEntry } });
    assert.ok(!existsSync(plain), "有 kilo.jsonc 就不另建 kilo.json");
    const backup = u.backups()[0].path;

    const commented = '{\n  // 我的模型，别删\n  "model": "a/b", /* 备注 */\n  "mcp": {\n    "other": { "type": "remote", "url": "https://example.invalid" }, // sk-KILO-2\n  },\n}\n';
    put(file, commented);
    const files = readdirSync(dirname(file));
    let r = u.install();
    assert.equal(r.ok, false);
    assert.match(r.text, /这个文件里有注释，自动改会弄丢注释/);
    assert.ok(!r.text.includes("sk-KILO-2") && !r.text.includes("我的模型"), "不带出原文");
    assert.deepEqual(JSON.parse(r.text.slice(r.text.indexOf("{\n"))), { mcp: { bettergi: kiloEntry } }, "给出能直接复制的一段");
    assert.equal(read(file), commented);
    assert.deepEqual(readdirSync(dirname(file)), files, "不改就不备份，也不留临时文件");
    assert.deepEqual([(await u.state()).state, u.check()[0].status], ["comments", BAD]);
    const copy = await u.gui("print", "kilo");
    assert.deepEqual([JSON.parse(copy.json), copy.file], [{ mcp: { bettergi: kiloEntry } }, file]);

    // 用户照提示粘贴进去以后
    const pasted = commented.replace("// sk-KILO-2\n", `// sk-KILO-2\n    "bettergi": ${JSON.stringify(kiloEntry)}, // 自己加的\n`);
    put(file, pasted);
    assert.equal(u.check()[0].status, OK);
    assert.equal((await u.state()).state, "ok");
    r = u.install();
    assert.ok(r.ok && /已经接好了/.test(r.text), r.text);
    r = u.uninstall();
    assert.equal(r.ok, false);
    assert.match(r.text, /删掉 "mcp" 里的 "bettergi" 这一项/);
    const left = await u.undo();
    assert.deepEqual([left.done, left.failed.length], [[], 1]);
    assert.equal(read(file), pasted, "撤销和卸载收尾也不碰带注释的文件");

    // 还原是整份换回去，不经过解析，注释一个不少
    assert.ok(doRestore(u.backups().find((b) => b.path === backup)).ok);
    const kept = u.backups().find((b) => read(b.path) === pasted);
    assert.ok(kept?.about.usable && kept.about.has, "带注释的备份认得出");
    assert.ok(doRestore(kept).ok);
    assert.equal(read(file), pasted);
    ok("kilo.jsonc：没注释直接改；带注释的一字不动，给出可复制的一段；粘贴后认得出；还原不丢注释");
  }
  {
    const u = user("kilo-c", "kilo"), dir = join(u.ctx.home, ".config", "kilo"), file = join(dir, "kilo.jsonc"), plain = join(dir, "kilo.json");
    const stale = { type: "local", command: [NODE, SERVER, "--bgi-root", join(tmp, "别处")] };
    put(plain, { model: "a/b" });
    put(file, {});
    assert.ok(u.install().ok);
    assert.deepEqual([json(plain).mcp, baks(plain).length], [undefined, 0], "两个都在时只往 kilo.jsonc 里写");
    put(plain, { mcp: { bettergi: stale } });
    assert.equal((await u.state()).state, "ok", "两个都有这一项时以 kilo.jsonc 为准");
    assert.ok(u.uninstall().ok);
    assert.deepEqual([json(file).mcp, json(plain).mcp], [{}, {}], "撤销时两个都要删，不然 Kilo 还会读到");

    // 先接入时只有 kilo.json，后来 Kilo 自己建了 kilo.jsonc，或用户在里面写了注释：生效的还是 kilo.json 那一项
    for (const text of ["", "{}", "{\n  // 我的模型\n  \"model\": \"a/b\"\n}\n"]) {
      const why = JSON.stringify(text);
      put(file, text);
      put(plain, { mcp: { bettergi: kiloEntry } });
      assert.deepEqual([(await u.state()).state, (await u.state()).connected, u.check().map((c) => c.status)], ["ok", true, [OK]], why);
      assert.match(u.install().text, /已经接好了/, why);
      put(plain, { mcp: { bettergi: stale } });
      assert.equal((await u.state()).state, "other", why);
      assert.ok(u.install().ok, why);
      assert.deepEqual([json(plain).mcp.bettergi, read(file)], [kiloEntry, text], "在它原来的地方改，不动 kilo.jsonc");
      assert.ok(u.uninstall().ok, why);
      assert.deepEqual([json(plain).mcp, read(file), (await u.state()).connected], [{}, text, false], why);
    }
    put(plain, { mcp: { bettergi: kiloEntry } });
    put(file, "{ 坏了");
    assert.equal((await u.state()).state, "broken", "kilo.jsonc 坏了照样要说");
    ok("Kilo Code：kilo.json 和 kilo.jsonc 都在时，写一个，撤两个；接在 kilo.json 里的，不会因为多了个 kilo.jsonc 就当成没接");
  }

  // ---------- 5ire ----------
  const fiveEntry = { command: NODE, args: ARGS, isActive: true };
  /** 照 5ire v0.15.4 的 src/utils/command-line.ts 读一行全加了引号的命令。 */
  const parseLine = (s) => [...s.matchAll(/"((?:\\[\\"]|[^"])*)"/g)].map((m) => m[1].replace(/\\([\\"])/g, "$1"));
  {
    const u = user("five-a", "5ire"), file = join(u.ctx.env.APPDATA, "5ire", "mcp.json");
    assert.equal((await u.state()).state, "missing");
    assert.ok(pickTargets("5ire", { ctx: { ...u.ctx, platform: "linux" } }).unknown, "只知道 Windows 上的位置");
    const before = { mcpServers: { other: { command: "x", env: { KEY: "sk-FIVE-1" }, isActive: false } } };
    put(file, before);
    const original = read(file);
    let r = u.install();
    assert.ok(r.ok && !r.text.includes("sk-FIVE-1"), r.text);
    assert.match(r.text, /这个位置未核实/);
    assert.deepEqual(json(file), { mcpServers: { ...before.mcpServers, bettergi: fiveEntry } });
    assert.deepEqual([u.check()[0].status, (await u.state()).state], [OK, "ok"]);
    // 5ire 打开后会改写这一项，加上自己的字段
    put(file, { mcpServers: { bettergi: { name: "bettergi", ...fiveEntry, approvalPolicy: "once" } } });
    assert.match(u.install().text, /已经接好了/);
    put(file, { mcpServers: { bettergi: { ...fiveEntry, isActive: false, approvalPolicy: "once" } } });
    assert.ok(u.install().ok);
    assert.deepEqual(json(file).mcpServers.bettergi, { ...fiveEntry, approvalPolicy: "once" }, "重新接入会打开，用户选的审批方式留着");
    assert.ok(u.uninstall().ok);
    assert.deepEqual(json(file), { mcpServers: {} });
    const first = u.backups().at(-1);
    assert.ok(doRestore(first).ok);
    assert.equal(read(file), original);
    assert.ok(u.install().ok);
    assert.deepEqual(await u.undo(), { done: ["5ire 里的接入"], failed: [] });
    assert.equal(read(file), original);
    put(file, "{ 坏了");
    assert.deepEqual([u.install().ok, read(file), u.check()[0].code], [false, "{ 坏了", "E15"]);
    ok("5ire：接入、重复接入、撤销、还原、体检、卸载收尾，其他项不变，坏配置不碰");
  }
  {
    const u = user("five-b", "5ire"), file = join(u.ctx.env.APPDATA, "5ire", "mcp.json"), store = join(dirname(file), "Stories", "legacy-data-migrator.store");
    const hex = (s) => Buffer.from(s).toString("hex");
    put(file, { mcpServers: { bettergi: fiveEntry } });
    put(store, hex("migrated collections documents")); // v0.15.2：还没搬 MCP 设置
    assert.equal(u.check()[0].status, OK);
    put(store, hex("migrated collections serversConfig total"));
    const text = read(file);
    const [c] = u.check();
    assert.deepEqual([c.status, c.code], [UNKNOWN, undefined], "它不读这个文件了，不能说正常");
    assert.match(c.next, /“工具”页/);
    let r = u.install();
    assert.equal(r.ok, false);
    assert.match(r.text, /只在第一次打开时读配置文件/);
    assert.equal(read(file), text, "写了也没用，就不写");
    assert.deepEqual(parseLine(r.text.split("\n").at(-1)), [NODE, ...ARGS], "给出能直接粘贴的命令，路径带空格也不会断开");
    assert.ok(configure({ mode: "install", clients: ["5ire"], root, ctx: u.ctx }).ok, "没点名要接它时，不算失败");
    assert.deepEqual([(await u.state()).state, (await u.state()).connected], ["moved", false]);
    assert.deepEqual(parseLine((await u.gui("print", "5ire")).json), [NODE, ...ARGS]);
    for (const p of ["D:\\", "\\\\nas\\共享 文件夹\\BetterGI", "C:\\a b\\c"]) assert.equal(parseLine(CLIENTS["5ire"].snippet({ command: p, args: [] }))[0], p);
    const left = await u.undo();
    assert.deepEqual([left.done, left.failed.length], [[], 1]);
    assert.match(left.failed[0], /^5ire 里的接入：.*在那里删掉 bettergi/);
    assert.deepEqual(json(file), { mcpServers: {} });
    assert.match(u.uninstall().text, /本来就没有接入[\s\S]*在那里删掉 bettergi/);
    ok("5ire v0.15.3 以上搬走设置后：不假装接好，给出要粘贴的命令，撤销时说清去哪删");
  }

  // ---------- 命令行、窗口和文案 ----------
  {
    const u = user("cli", "kilo"), out = [];
    const go = (...argv) => { out.length = 0; return main([...argv, "--bgi-root", root, "--lang", "zh-Hans"], { ctx: u.ctx, log: (s) => out.push(s) }); };
    const kilo = join(u.ctx.home, ".config", "kilo", "kilo.jsonc"), five = join(u.ctx.env.APPDATA, "5ire", "mcp.json");
    put(kilo, {});
    put(five, "");
    assert.equal(await go("install"), 0, out.join("\n"));
    assert.deepEqual([json(kilo).mcp.bettergi, json(five).mcpServers.bettergi], [kiloEntry, fiveEntry], "不写 --client 时，装了的都接");
    assert.equal(await go("uninstall", "--client", "5ire"), 0);
    assert.deepEqual([json(kilo).mcp.bettergi, json(five).mcpServers.bettergi], [kiloEntry, undefined]);
    assert.equal(await go("restore", "--backup", u.backups()[0].path), 0, out.join("\n"));
    assert.deepEqual(json(kilo), {});
    assert.equal(desiredEntry("claude", root).type, undefined, "别的客户端的写法不变");

    const panel = JSON.parse(read(join(HERE, "panel-lang.json")));
    for (const lang of LANGS) {
      for (const k of ["help", "install.none", "menu.items"]) for (const n of k === "help" ? ["Kilo Code", "5ire", "kilo"] : ["Kilo Code", "5ire"]) assert.ok(MESSAGES[lang][k].includes(n), `${lang}.${k} 少了 ${n}`);
      for (const k of ["client.comments", "client.moved", "copyCommand", "done.copied.comments", "done.copied.moved"]) assert.ok(panel[lang][k]?.trim(), `${lang}.${k}`);
      for (const [k, button] of [["client.comments", "copy"], ["client.moved", "copyCommand"]]) assert.ok(panel[lang][k].includes(panel[lang][button]), `${lang}.${k} 里的按钮名对不上`);
      assert.ok(MESSAGES[lang]["cfg.movedNext"].includes(panel[lang].copyCommand), `${lang} 体检里的按钮名对不上`);
    }
    ok("Kilo Code、5ire：命令行能接能撤，两种语言都写到，提到的按钮名和窗口一致");
  }
  console.log(`全部通过：${passed} 组`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
