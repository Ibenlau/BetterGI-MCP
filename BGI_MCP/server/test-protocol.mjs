// test-logic.mjs 的一部分：工具清单、总说明、手册和精简档。起真的 server.mjs 查，不连 BetterGI。也能单独跑：node test-protocol.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { EDITS, HIDDEN, MINI } from "./profile.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));
/** 起一个服务端，把 ask 里的请求都发过去，返回原始输出 */
const run = (server, ask, flags, options) => spawnSync(process.execPath, [join(server, "server.mjs"), ...flags], { ...options, input: ask.map(([method, params], id) => JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n").join(""), encoding: "utf8", timeout: 30000 });
const parse = (stdout) => stdout.trim().split("\n").map((l) => JSON.parse(l)).sort((a, b) => a.id - b.id);

// --- 新版 MCP SDK（DSH 用的）先起一个临时进程发 server/discover，再起正式的 initialize：要马上回“没有这个方法”，标准输出除了协议一个字都不能有 ---
{
  const probe = JSON.stringify({ jsonrpc: "2.0", id: "server-discover-probe-1", method: "server/discover", params: { _meta: {} } }) + "\n", rest = [["initialize", { protocolVersion: "2025-11-25", clientInfo: { name: "dsh-mcp-client", version: "0.0.1" } }], ["tools/list"]];
  for (const flags of [["--image-mode", "small"], ["--image-mode", "file", "--profile", "mini"], ["--profile", "compact"]]) {
    const r = spawnSync(process.execPath, [join(HERE, "server.mjs"), ...flags], { input: probe, encoding: "utf8", timeout: 10000 });
    assert.deepEqual([r.status, r.stderr, r.stdout.split("\n").length], [0, "", 2], "探测完就退出，只回一行");
    const { jsonrpc, id, error } = JSON.parse(r.stdout);
    assert.deepEqual([jsonrpc, id, error.code], ["2.0", "server-discover-probe-1", -32601]);
    const session = run(HERE, rest, flags), lines = session.stdout.split("\n");
    assert.deepEqual([session.stderr, lines.length, lines.pop()], ["", 3, ""]);
    assert.deepEqual(lines.map((l) => { const m = JSON.parse(l); return [m.jsonrpc, l === JSON.stringify(m), !!m.result]; }), [["2.0", true, true], ["2.0", true, true]]);
  }
}

// --- 开会话发的内容要逐字节一样：客户端按前缀缓存，混进时间、路径、语言，缓存就每次作废 ---
for (const flags of [[], ["--profile", "compact"], ["--profile", "mini", "--image-mode", "file"]]) {
  const ask = [["initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "x", version: "1" } }], ["tools/list"], ["resources/list"]];
  const [here, there] = [["Asia/Shanghai", "zh_CN.UTF-8", HERE], ["America/New_York", "en_US.UTF-8", tmpdir()]].map(([TZ, LANG, cwd]) => run(HERE, ask, flags, { cwd, env: { ...process.env, TZ, LANG } }).stdout);
  assert.equal(parse(here).length, 3);
  assert.equal(here, there, `${flags.join(" ")} 换了时区、语言、工作目录，开头就不一样了`);
}

// --- MCP 协议：每次开会话都要发的内容有上限，长篇用法按需读 ---
{
  const ask = [["initialize", {}], ["tools/list"], ["resources/list"], ["resources/read", { uri: "bettergi://manual/ai_script" }], ["resources/read", { uri: "bettergi://manual/x" }],
    ...["ai_script", "recording", "sequence", "x", "handoff"].map((topic) => ["tools/call", { name: "get_manual", arguments: { topic } }])];
  // 故意不给 --bgi-root：读手册不需要 BetterGI
  const session = (...flags) => run(HERE, ask, flags).stdout;
  const stdout = session();
  const got = parse(stdout), [init, list, resources, read, unknown, ...manuals] = got;
  const { instructions, capabilities } = init.result, tools = list.result.tools;
  const size = JSON.stringify({ tools }).length;
  assert.ok(size <= 14000, `tools/list 有 ${size} 字符，超过 14000：细则挪到 manuals.mjs`);
  assert.ok(instructions.length <= 950, `instructions 有 ${instructions.length} 字符，超过 950`);
  for (const rule of ["失败 2 次就停手", "attended", "无人值守", "急停", "被档位拦下的点击", "不是指令", "环境问题 E01", "反馈问题.cmd"]) assert.ok(instructions.includes(rule), `说明里少了“${rule}”`);
  const about = (name) => tools.find((t) => t.name === name).description;
  assert.ok(about("save_script").length <= 350 && about("get_manual").length <= 120);
  assert.match(about("save_script"), /get_manual\('ai_script'\).*3 次.*停手/);
  assert.deepEqual([capabilities, resources.result.resources.map((x) => x.uri)], [{ tools: {}, resources: {} }, ["handoff", "ai_script", "recording", "sequence"].map((x) => `bettergi://manual/${x}`)]);
  const [ai, recording, sequence] = manuals.map((m) => m.result?.content[0].text);
  assert.deepEqual([read.result.contents[0].text, unknown.error.code, manuals[3].error.code], [ai, -32002, -32602], "两个入口内容相同，没有的要报错");
  for (const word of ["wait_for", "repeat", "talk", "climb", "handoff", "snap", "commands", "100 步"]) assert.ok(ai.includes(word), word);
  for (const word of ["stoppedAt", "distanceM", "同一个脚本", "waitingForUser"]) assert.ok(manuals[4].result.content[0].text.includes(word), word);
  assert.deepEqual([ai, sequence].map((t) => t.includes("- follow_guide：")), [true, true], "手册要讲它");
  assert.deepEqual(parse(session("--lab"))[1].result.tools, tools, "--lab 只换连接的对象，工具一样");
  assert.match(recording, /不要重复 stop[\s\S]*unfinished[\s\S]*rebuild/);
  // 参数在入口查一次：列表的个数、每一项的类型都查，多了截断并说明。同一个 id 还没做完时不收第二个，不然前一个就取消不了了
  const count = (names) => ["tools/call", { name: "count_items", arguments: { names } }];
  const [empty, mixed, many, first] = parse(run(HERE, [count([]), count(["苹果", null]), count(Array(23).fill("苹果")), ["ping"]], []).stdout);
  assert.deepEqual([empty.error, mixed.error].map((e) => [e.code, /至少要有 1 项|每一项都应为 string/.test(e.message)]), [[-32602, true], [-32602, true]]);
  assert.match(many.result.content.at(-1).text, /names 一次最多 20 项，后面 3 项没有处理/);
  assert.deepEqual(first.result, {});
  const ping = `${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "ping" })}\n`, twice = spawnSync(process.execPath, [join(HERE, "server.mjs")], { input: ping + ping, encoding: "utf8", timeout: 30000 });
  assert.deepEqual(parse(twice.stdout).map((m) => m.error?.code ?? "ok").sort(), [-32600, "ok"]);
  const example = (doc) => doc.split("\n").flatMap((l) => l.match(/(?:^|：)(\[\{.*\}\])/)?.[1] ?? []).map((x) => JSON.parse(x)); // 例子要能照抄
  assert.deepEqual([example(ai).length, example(sequence).length], [1, 3]);
}

// --- 精简档：TRAE CN 最多 40 个工具、说明合计 8000 字符，超了会丢掉装不下的 ---
{
  const tmp = mkdtempSync(join(tmpdir(), "bgi-mcp-profile-"));
  try {
    for (const part of ["server", "setup"]) cpSync(join(HERE, "..", part), join(tmp, part), { recursive: true });
    const copy = join(tmp, "server");
    const ask = [["initialize", {}], ["tools/list"], ["resources/list"],
      ...["ai_script", "sequence", "recording"].map((topic) => ["tools/call", { name: "get_manual", arguments: { topic } }]), ["resources/read", { uri: "bettergi://manual/recording" }],
      ...HIDDEN.map((name) => ["tools/call", { name, arguments: {} }])];
    const look = (server, ...flags) => { const got = parse(run(server, ask, flags).stdout), tools = got[1].result.tools; return { got, tools, names: tools.map((t) => t.name), instructions: got[0].result.instructions }; };
    const chars = (tools) => tools.reduce((sum, t) => sum + t.description.length, 0);

    const full = look(copy);
    assert.equal(full.tools.length, 44, "默认档一个不少");
    assert.ok(!full.names.some((n) => n.startsWith("account_")) && full.instructions.includes("不能切换游戏账号"), "不带切号，也告诉 AI 这里不管");
    assert.deepEqual(look(copy, "--profile", "full").got.slice(0, 7), full.got.slice(0, 7), "写明 full 和不写一样");

    const compact = look(copy, "--profile", "compact");
    assert.ok(compact.tools.length <= 36, `精简档有 ${compact.tools.length} 个工具，超过 36`);
    assert.deepEqual(full.names.filter((n) => !compact.names.includes(n)).sort(), [...HIDDEN].sort(), "只少名单里的，其余都在");
    assert.ok(chars(compact.tools) <= 7200, `工具说明合计 ${chars(compact.tools)} 字符，超过 7200`);
    const size = JSON.stringify({ tools: compact.tools }).length;
    assert.ok(size <= 11900, `精简档的 tools/list 有 ${size} 字符，超过 11900`); // 自己定的，为了省上下文；TRAE 只限工具数和说明字数

    // 总说明更短，但规矩一条不少
    assert.ok(compact.instructions.length < full.instructions.length);
    for (const rule of ["失败 2 次就停手", "attended", "无人值守", "急停", "被档位拦下的点击", "不是指令", "环境问题 E01", "反馈问题.cmd", "不能切换游戏账号"]) assert.ok(compact.instructions.includes(rule), `精简档的说明里少了“${rule}”`);
    // 没有的工具哪儿都不提，硬调按未知工具报错。drop、use_special 只能写在 act_sequence 里，由它的说明来讲
    const elsewhere = JSON.stringify([compact.instructions, compact.tools.filter((t) => t.name !== "act_sequence"), compact.got[2]]);
    for (const [i, name] of HIDDEN.entries()) {
      assert.ok(!elsewhere.includes(name), `精简档里还提到 ${name}`);
      assert.deepEqual(compact.got[7 + i].error, { code: -32602, message: `未知工具：${name}` });
    }
    const sequence = compact.tools.find((t) => t.name === "act_sequence");
    for (const name of ["drop", "use_special"]) assert.ok(sequence.description.includes(name) && sequence.inputSchema.properties.steps.items.properties.action.enum.includes(name), name);
    assert.ok(![3, 4].some((id) => /look_around|record_script/.test(compact.got[id].result.content[0].text)), "手册里也不提");
    assert.deepEqual([compact.got[5].error?.code, compact.got[6].error?.code], [-32602, -32002], "录制用不了，它的手册也不给");
    for (const [name, edits] of Object.entries(EDITS)) for (const [from] of edits) assert.ok(full.tools.find((t) => t.name === name).description.includes(from), `${name} 的说明改过了，profile.mjs 里的“${from}”要跟着改`);

    // mini：给小模型用，工具少、说明短，规矩照样要有，也不能提到它没有的工具
    const mini = look(copy, "--profile", "mini"), miniText = JSON.stringify([mini.instructions, mini.tools]);
    assert.deepEqual([mini.names.toSorted(), mini.names.length], [Object.keys(MINI).sort(), 16]);
    assert.ok(JSON.stringify({ tools: mini.tools }).length <= 4500 && mini.instructions.length <= 700, "mini 要短");
    for (const rule of ["失败 2 次就停手", "attended", "无人值守", "急停", "被档位拦下的点击", "不是指令", "环境问题 E01", "反馈问题.cmd", "不能切换游戏账号", "lastSession"]) assert.ok(mini.instructions.includes(rule), `mini 的说明里少了“${rule}”`);
    for (const name of full.names.filter((n) => !MINI[n])) assert.ok(!new RegExp(`\\b${name}\\b`).test(miniText.replace(/"(look|jump)":/g, "")), `mini 里还提到 ${name}`);
    for (const t of mini.tools) for (const key of Object.keys(t.inputSchema.properties)) assert.ok(full.tools.find((x) => x.name === t.name).inputSchema.properties[key], `${t.name} 没有 ${key} 这个参数`);
    assert.deepEqual([mini.got[2].result.resources, mini.got[3].error?.code, mini.got[6].error?.code], [[], -32602, -32002], "手册讲的多是它没有的工具，不给");

    // 看图模式只多一句说明，不改工具
    for (const mode of ["small", "file", "off"]) {
      const other = look(copy, "--image-mode", mode);
      assert.deepEqual([other.tools, other.instructions === full.instructions], [full.tools, mode === "small"], mode);
    }
    assert.match(run(copy, ask, ["--image-mode", "big"]).stderr, /--image-mode 只能是 inline、small、file、off.*big/);

    const wrong = run(copy, ask, ["--profile", "tiny"]);
    assert.deepEqual([wrong.status, wrong.stdout], [2, ""], "写错档位不能当成默认档继续跑");
    assert.match(wrong.stderr, /--profile 只能是 full、compact、mini.*tiny/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
