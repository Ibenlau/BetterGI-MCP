// Codex（TOML）、DSH（YAML 补丁）、Claude Code、TRAE 的测试：node BGI_MCP/setup/test-agents.mjs，test.mjs 也会跑它。只写临时文件夹。
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { configure } from "./actions.mjs";
import { codexToml, dshYaml } from "./blocks.mjs";
import { checkClient } from "./checks.mjs";
import { pickTargets } from "./clients.mjs";
import { OK, SERVER, UNKNOWN } from "./common.mjs";
import { setLang } from "./i18n.mjs";
import { main } from "./setup.mjs";
import { undo } from "./undo.mjs";

const tmp = mkdtempSync(join(tmpdir(), "bgi-agents 测试-"));
let passed = 0;
const ok = (name) => { passed++; console.log(`✓ ${name}`); };
const root = join(tmp, "BetterGI 增强版 (1) & 2"), NODE = process.execPath, ARGS = [SERVER, "--bgi-root", root];
const read = (f) => readFileSync(f, "utf8");
const put = (f, text) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); };
const q = JSON.stringify;

function user(name, id, env = {}) {
  const home = join(tmp, name), ctx = { platform: "win32", home, env: { APPDATA: join(home, "AppData", "Roaming"), LOCALAPPDATA: join(home, "AppData", "Local"), ...env } };
  const act = (mode, more) => { const r = configure({ mode, clients: [id], root, ctx, explicitClient: true, ...more }); return { ...r, text: r.lines.join("\n") }; };
  return { ctx, home, install: (more) => act("install", more), uninstall: () => act("uninstall"), check: () => checkClient(id, { root, ctx }) };
}
const status = (u) => [u.check()].flat().map((r) => r.status);

try {
  setLang("zh-Hans");
  put(join(root, "BetterGI.exe"), "");

  // ---------- Codex ----------
  {
    const u = user("codex", "codex"), file = join(u.home, ".codex", "config.toml");
    const theirs = [
      "# 我的配置", 'model = "gpt-5" # 注释 [mcp_servers.bettergi]', 'notes = """', "[mcp_servers.bettergi]", 'command = "骗人的"', '"""', "",
      "[mcp_servers.other]", 'command = "npx"', "args = [", '  "-y", # 说明', '  "a]b",', "]", 'env = { KEY = "SECRET" }', "", '[projects."C:\\\\my dir"]', 'trust_level = "trusted"',
    ].join("\r\n") + "\r\n";
    put(file, theirs);
    let r = u.install();
    assert.ok(r.ok, r.text);
    assert.ok(!r.text.includes("SECRET"), "别的服务的密钥不能打印");
    const block = ["[mcp_servers.bettergi]", `command = ${q(NODE)}`, `args = [${ARGS.map(q).join(", ")}]`, "startup_timeout_sec = 30", "tool_timeout_sec = 120"].join("\r\n");
    assert.equal(read(file), `${theirs}\r\n${block}\r\n`, "原来的一个字都不动，换行也照原样");
    assert.deepEqual([status(u), codexToml.read(read(file)).entry], [[OK], { command: NODE, args: ARGS }]);
    r = u.install();
    assert.match(r.text, /已经|一致|不用/);
    // 用户自己加的字段、环境变量、注释留着；关掉的打开；选过的档位不冲掉
    put(file, read(file).replace(/args = \[[^\n]*bgi-root[^\n]*\r\n/, `args = [${[...ARGS.slice(0, 2), "D:\\旧的", "--profile", "mini"].map(q).join(", ")}]\r\nenabled = false\r\n# 我加的\r\n`) + "\r\n[mcp_servers.bettergi.env]\r\nA = \"1\"\r\n");
    assert.ok(u.install().ok);
    assert.deepEqual(codexToml.read(read(file)).entry, { command: NODE, args: [...ARGS, "--profile", "mini"] });
    for (const kept of ["# 我加的", 'A = "1"', "tool_timeout_sec = 120"]) assert.ok(read(file).includes(kept), kept);
    assert.ok(u.install({ flags: { "--profile": "full", "--image-mode": "file" } }).ok);
    assert.deepEqual(codexToml.read(read(file)).entry.args, [...ARGS, "--profile", "full", "--image-mode", "file"], "明确给了的优先");
    assert.ok(u.uninstall().ok);
    assert.equal(read(file), theirs, "撤销后和原来一字不差，连 .env 一起删");
    assert.match(u.uninstall().text, /没有/);
    assert.ok(readdirSync(dirname(file)).some((f) => f.startsWith("config.toml.bak-")));
    // 看不懂的不碰：写成一行的、写了两份的给用户自己贴；没写完的报错
    for (const [text, want] of [['mcp_servers = { bettergi = { command = "x" } }\n', "manual"], ['[mcp_servers]\nbettergi = { command = "x" }\n', "manual"], ['mcp_servers.bettergi.command = "x"\n', "manual"], ['a = """没写完\n', "error"], ["a = [1, 2\n", "error"], ["随便写的\n", "error"]]) {
      put(file, text);
      r = u.install();
      assert.deepEqual([r.ok, read(file), !!codexToml.read(text)[want]], [false, text, true], text);
      if (want === "manual") { assert.ok(r.text.includes("[mcp_servers.bettergi]"), r.text); assert.deepEqual(status(u), [UNKNOWN]); }
    }
    put(file, "[mcp_servers]\n");
    assert.ok(u.install().ok);
    assert.equal(codexToml.read(read(file)).entry.command, NODE);
    const moved = user("codex-home", "codex", { CODEX_HOME: join(tmp, "别处") });
    assert.equal(pickTargets("codex", { ctx: moved.ctx, explicit: true }).targets[0].file, join(tmp, "别处", "config.toml"));
    ok("Codex：只动自己那一块，用户加的字段和选过的档位留着，撤销一字不差，看不懂的不碰");
  }

  // ---------- DSH ----------
  {
    const u = user("dsh", "dsh"), file = join(u.home, ".dsh", "cordis.patch.yml");
    assert.deepEqual(pickTargets("dsh", { ctx: u.ctx }).targets, [], "没装就跳过");
    mkdirSync(dirname(file), { recursive: true });
    assert.ok(u.install().ok);
    const block = ["- insert:", "    - id: mcp-bettergi", "      name: '@deepseek-ai/dsh-mcp-client'", "      config:", "        serverName: bettergi", "        transport: stdio", `        command: ${q(NODE)}`, `        args: [${[...ARGS, "--image-mode", "small"].map(q).join(", ")}]`, "        toolCallTimeoutMs: 120000", ""].join("\n");
    assert.equal(read(file), block);
    assert.deepEqual(status(u), [OK]);
    assert.ok(u.uninstall().ok);
    assert.equal(read(file).trim(), "[]", "空文件会让 DSH 启动失败，要留一个空列表");
    assert.ok(u.install().ok);
    assert.equal(read(file).trim(), block.trim(), "空列表换成我们的一项");
    const theirs = "# 我的补丁\n- insert:\n    - id: mcp-other\n      name: '@deepseek-ai/dsh-mcp-client'\n      config:\n        serverName: other\n        env:\n          KEY: SECRET\n\n- id: theme\n  config: { a: 1 }\n";
    put(file, theirs);
    const r = u.install();
    assert.ok(r.ok && !r.text.includes("SECRET"));
    assert.equal(read(file), `${theirs}\n${block}`);
    put(file, read(file).replace(q(root), q("D:\\旧的")));
    assert.ok(u.install({ flags: { "--image-mode": "file" } }).ok);
    assert.deepEqual(dshYaml.read(read(file)).entry, { command: NODE, args: [...ARGS, "--image-mode", "file"] });
    assert.ok(read(file).startsWith(theirs));
    assert.ok(u.uninstall().ok);
    assert.equal(read(file), theirs);
    for (const text of ["a: 1\n", `${block}${block}`, `- insert:\n    - id: x\n${block.split("\n").slice(1).join("\n")}`]) {
      put(file, text);
      const bad = u.install();
      assert.deepEqual([bad.ok, read(file)], [false, text], "分不清该动哪几行的不碰");
      assert.ok(bad.text.includes("serverName: bettergi"), bad.text);
    }
    // 换了文件夹再接：用户自己加的超时、env 和注释留着，关掉的打开；写成好几行的认不准，整块换
    const own = block.replace(q(root), q("D:\\旧的")).replace("toolCallTimeoutMs: 120000", "toolCallTimeoutMs: 300000 # 我改的\n        env:\n          P: '1'").replace("      config:", "      disabled: true\n      config:");
    put(file, own);
    assert.ok(u.install().ok);
    assert.equal(read(file), own.replace(q("D:\\旧的"), q(root)).replace("      disabled: true\n", ""));
    put(file, block.replace(/args: .*/, "args:\n          - 旧的"));
    assert.ok(u.install().ok);
    assert.equal(read(file), block);
    // 改成别的看图模式后，重新接入不冲掉
    put(file, "[]\n");
    assert.ok(u.install({ flags: { "--image-mode": "inline" } }).ok && u.install().ok);
    assert.deepEqual(dshYaml.read(read(file)).entry.args.slice(-2), ["--image-mode", "inline"]);
    ok("DSH：默认给小图，补丁文件里只动自己那一项，不留空文件，看不懂的不碰");
  }

  // ---------- Claude Code、TRAE ----------
  {
    const u = user("cc", "claude-code"), file = join(u.home, ".claude.json");
    mkdirSync(u.home, { recursive: true });
    assert.deepEqual(pickTargets("claude-code", { ctx: u.ctx }).targets, [], "用户文件夹谁都有，要 .claude.json 在才算装了");
    put(file, `${JSON.stringify({ numStartups: 3, mcpServers: { bettergi: { type: "stdio", command: "旧", args: [], env: { A: "1" } } }, projects: { x: {} } }, null, 2)}\n`);
    assert.ok(u.install().ok);
    assert.deepEqual(JSON.parse(read(file)), { numStartups: 3, mcpServers: { bettergi: { type: "stdio", command: NODE, args: ARGS, env: { A: "1" } } }, projects: { x: {} } });
    assert.deepEqual(status(u), [OK]);

    const t = user("trae", "trae"), at = join(t.home, "AppData", "Roaming", "Trae CN", "User", "mcp.json"), [intl, solo] = ["Trae", "Trae SOLO CN"].map((x) => join(t.home, "AppData", "Roaming", x, "User", "mcp.json"));
    const none = t.install();
    assert.deepEqual([none.ok, existsSync(join(t.home, "AppData"))], [false, false], "没装时不凭空建文件夹");
    assert.match(none.text, /Raw Config[\s\S]*mcpServers[\s\S]*compact/);
    mkdirSync(dirname(at), { recursive: true });
    const r = t.install();
    assert.match(r.text, /未核实/);
    assert.deepEqual(JSON.parse(read(at)).mcpServers.bettergi.args, [...ARGS, "--profile", "compact"], "TRAE 最多 40 个工具");
    assert.deepEqual(status(t), [OK]);
    assert.deepEqual([intl, solo].map((f) => existsSync(dirname(dirname(f)))), [false, false], "只写装了的那几个");
    for (const f of [intl, solo]) mkdirSync(dirname(f), { recursive: true });
    assert.ok(t.install().ok);
    for (const f of [intl, solo]) assert.deepEqual(JSON.parse(read(f)).mcpServers.bettergi.args.slice(-2), ["--profile", "compact"]);
    ok("Claude Code：留住环境变量和别的内容；TRAE：默认带精简档，国际版、国内版、SOLO 装了哪个写哪个，没装不建文件夹");
  }

  // ---------- 命令行和卸载 ----------
  {
    const u = user("cli", "codex"), out = [];
    const cli = async (...argv) => { out.length = 0; const code = await main([...argv, "--bgi-root", root], { ctx: u.ctx, log: (x) => out.push(x) }); return [code, out.join("\n")]; };
    let [code, text] = await cli("print", "--client", "dsh", "--image-mode", "file");
    assert.deepEqual([code, /cordis\.patch\.yml/.test(text), text.includes('"--image-mode", "file"')], [0, true, true], text);
    [code, text] = await cli("print", "--client", "codex", "--profile", "mini");
    assert.ok(text.includes("[mcp_servers.bettergi]") && text.includes('"--profile", "mini"'), text);
    for (const argv of [["trae", "--image-mode", "small"], ["dsh", "--profile", "compact"]]) { // 多写一个参数，这个客户端默认的那个还在
      [, text] = await cli("print", "--client", ...argv);
      assert.match(text, /"--profile",\s*"compact",\s*"--image-mode",\s*"small"/, text);
    }
    for (const bad of [["--profile", "tiny"], ["--image-mode", "big"]]) assert.equal((await cli("install", ...bad))[0], 2);
    for (const f of [".codex/config.toml", ".dsh/cordis.patch.yml"]) put(join(u.home, f), f.endsWith("toml") ? 'model = "x"\n' : "[]\n");
    assert.equal((await cli("install"))[0], 0);
    await undo({ ctx: u.ctx, svc: { runnerStatus: async () => ({ enabled: false }), uacFree: async () => ({ enabled: false }) }, access: { exists: () => false } });
    assert.deepEqual([read(join(u.home, ".codex", "config.toml")), read(join(u.home, ".dsh", "cordis.patch.yml")).trim()], ['model = "x"\n', "[]"], "卸载时一起收拾");
    assert.ok(!existsSync(join(u.home, ".claude.json")));
    ok("命令行：按客户端的格式打印，参数写错当场说；卸载时一起撤销");
  }
  console.log(`全部通过：${passed} 组`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
