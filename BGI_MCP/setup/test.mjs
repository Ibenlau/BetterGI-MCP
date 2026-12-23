// 接入和体检工具的测试：node BGI_MCP/setup/test.mjs
// 只用 Node 自带模块，Linux、Windows 都能跑。全部在临时目录里做，不碰真实的用户目录：
// 子进程的 HOME、USERPROFILE、APPDATA、LOCALAPPDATA 都指向临时目录，Claude Desktop 的配置一律用 --config 指到临时目录。
// 备份失败、写完读回不对这类故障，在进程内把文件操作换成会出错的版本来模拟。
// 临时目录的路径特意带中文和空格。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import "./test-undo.mjs"; // 卸载前收尾的测试，先跑它
import "./test-cherry.mjs"; // Cherry Studio 导入链接的测试

const HERE = dirname(fileURLToPath(import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "bgi-setup-"));
const inTmp = (p) => !relative(tmp, p).startsWith("..");
let passed = 0;
const ok = (name) => { passed++; console.log(`✓ ${name}`); };

try {
  // 模拟发布包：BetterGI.exe 在包的根目录，本工具在 BGI_MCP/setup，服务端在 BGI_MCP/server
  const pkg = join(tmp, "我的 游戏工具", "BetterGI 增强版");
  mkdirSync(join(pkg, "User", "AutoPathing", "地方特产", "蒙德"), { recursive: true });
  writeFileSync(join(pkg, "BetterGI.exe"), "");
  writeFileSync(join(pkg, "User", "AutoPathing", "地方特产", "蒙德", "风车菊 3个.json"), "{}");
  cpSync(HERE, join(pkg, "BGI_MCP", "setup"), { recursive: true, filter: (s) => !/test[^/\\]*\.mjs$/.test(s) });
  cpSync(join(HERE, "..", "server"), join(pkg, "BGI_MCP", "server"), { recursive: true });
  const tool = join(pkg, "BGI_MCP", "setup", "setup.mjs");
  const server = join(pkg, "BGI_MCP", "server", "server.mjs");

  const home = join(tmp, "用户 目录");
  const userEnv = (h) => ({ ...process.env, HOME: h, USERPROFILE: h, APPDATA: join(h, "AppData", "Roaming"), LOCALAPPDATA: join(h, "AppData", "Local") });
  const env = userEnv(home);
  const run = (...args) => {
    const r = spawnSync(process.execPath, [tool, "--lang", "zh-Hans", ...args], { env, encoding: "utf8", timeout: 60000 });
    return { code: r.status, out: r.stdout + r.stderr };
  };

  // 先确认默认位置全都落在临时目录里，再往下跑
  const setup = await import(pathToFileURL(tool).href);
  setup.setLang("zh-Hans"); // 系统语言不一定是简中，检查中文文字的地方都明确指定
  for (const platform of ["linux", "win32", "darwin"]) {
    const ctx = setup.context(env, platform);
    for (const c of Object.values(setup.CLIENTS)) for (const t of c.targets(ctx)) assert.ok(inTmp(t.file), `${platform} ${c.name} 的默认位置不在临时目录：${t.file}`);
  }
  const files = (id, c) => setup.CLIENTS[id].targets(c).map((t) => t.file);
  assert.deepEqual(files("claude", { platform: "win32", env: { APPDATA: "R" }, home: "H" }), [join("R", "Claude", "claude_desktop_config.json")]);
  assert.deepEqual(files("cursor", { platform: "win32", env: {}, home: "H" }), [join("H", ".cursor", "mcp.json")]);
  assert.deepEqual(files("antigravity", { platform: "win32", env: {}, home: "H" }), [join("H", ".gemini", "config", "mcp_config.json"), join("H", ".gemini", "antigravity", "mcp_config.json")]);
  ok("配置文件的默认位置：Windows 用 %APPDATA%、%LOCALAPPDATA% 和 %USERPROFILE%，测试里都落在临时目录");

  // --- 找 BetterGI 目录 ---
  assert.equal(setup.findBgiRoot(undefined, join(pkg, "BGI_MCP", "setup")).root, pkg);
  assert.equal(setup.findBgiRoot(join(pkg, "BetterGI.exe")).root, pkg, "拖进来 exe 本身也行");
  assert.ok(setup.findBgiRoot(join(tmp, "用户 目录")).error, "指定的目录里没有 exe 要报错");
  mkdirSync(join(tmp, "别处", "深一层"), { recursive: true });
  writeFileSync(join(tmp, "别处", "BetterGI.exe"), ""); // 兄弟目录里的不算
  assert.ok(setup.findBgiRoot(undefined, join(tmp, "官方版旁边")).error, "上层没有就报错，不去兄弟目录猜");
  assert.equal(setup.findBgiRoot(undefined, join(tmp, "别处", "深一层")).root, join(tmp, "别处"));
  ok("找 BetterGI 目录：指定的优先，否则只往上找，找不到就请用户指定");

  // --- 新建配置 ---
  const claudeCfg = join(tmp, "Claude 配置", "claude_desktop_config.json");
  let r = run("install", "--client", "claude", "--config", claudeCfg);
  assert.equal(r.code, 0, r.out);
  let cfg = JSON.parse(readFileSync(claudeCfg, "utf8"));
  assert.deepEqual(cfg, { mcpServers: { bettergi: { command: process.execPath, args: [server, "--bgi-root", pkg] } } });
  assert.deepEqual(readdirSync(dirname(claudeCfg)), ["claude_desktop_config.json"], "新建时没有备份，也不留临时文件");
  ok("新建配置：写入当前的 node、服务端和 BetterGI 目录（路径带中文和空格）");

  // --- 合并已有配置，其他项不变 ---
  const cursorCfg = join(home, ".cursor", "mcp.json");
  mkdirSync(dirname(cursorCfg), { recursive: true });
  const original = JSON.stringify({
    theme: "dark",
    mcpServers: { other: { command: "npx", args: ["-y", "x"], env: { API_KEY: "sk-SECRET-123" } }, more: { url: "https://example.invalid/mcp" } },
    zeta: [1, 2, { a: null }],
  }, null, 4) + "\n";
  writeFileSync(cursorCfg, original);
  r = run("install"); // 不带 --client：只接已装的，Linux 上的 Claude Desktop 没有默认位置，跳过
  assert.equal(r.code, 0, r.out);
  assert.ok(!r.out.includes("sk-SECRET-123"), "输出里不能有配置的其他内容");
  const merged = readFileSync(cursorCfg, "utf8");
  cfg = JSON.parse(merged);
  const before = JSON.parse(original);
  assert.deepEqual(Object.keys(cfg), ["theme", "mcpServers", "zeta"]);
  assert.deepEqual(Object.keys(cfg.mcpServers), ["other", "more", "bettergi"]);
  assert.deepEqual([cfg.theme, cfg.zeta, cfg.mcpServers.other, cfg.mcpServers.more], [before.theme, before.zeta, before.mcpServers.other, before.mcpServers.more]);
  assert.deepEqual(cfg.mcpServers.bettergi, { type: "stdio", command: process.execPath, args: [server, "--bgi-root", pkg] });
  assert.ok(merged.startsWith('{\n    "theme"') && merged.endsWith("}\n"), "保留原来的 4 格缩进和结尾换行");
  const backups = () => readdirSync(dirname(cursorCfg)).filter((f) => f.includes(".bak-"));
  assert.equal(backups().length, 1);
  assert.equal(readFileSync(join(dirname(cursorCfg), backups()[0]), "utf8"), original, "备份和原文件一字不差");
  assert.ok(!readdirSync(dirname(cursorCfg)).some((f) => f.includes(".tmp-")), "不留临时文件");
  ok("合并已有配置：只加 bettergi，其他项的内容和顺序不变，先备份，不打印其他内容");

  // --- 重复运行不变 ---
  r = run("install");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /已经接好了/);
  assert.equal(readFileSync(cursorCfg, "utf8"), merged);
  assert.equal(backups().length, 1, "没改动就不备份");
  ok("重复运行：内容不变，也不多出备份");

  // --- 只看不写 ---
  const dryCfg = join(tmp, "只看", "mcp.json");
  r = run("install", "--client", "cursor", "--config", dryCfg, "--dry-run");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /只看不写/);
  assert.ok(!existsSync(dirname(dryCfg)), "只看不写时不建目录、不写文件");
  r = run("uninstall", "--client", "cursor", "--dry-run");
  assert.equal(readFileSync(cursorCfg, "utf8"), merged);
  ok("只看不写：说明会改什么，不动任何文件");

  // --- 坏 JSON 不覆盖 ---
  const bad = '{\n  "mcpServers": {\n    "other": { "env": { "TOKEN": "sk-BAD-456" } },\n  }\n}\n';
  writeFileSync(claudeCfg, bad);
  r = run("install", "--client", "claude", "--config", claudeCfg);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /不是合法的 JSON/);
  assert.ok(!r.out.includes("sk-BAD-456"), "报错时也不能带出原文");
  assert.equal(readFileSync(claudeCfg, "utf8"), bad);
  assert.deepEqual(readdirSync(dirname(claudeCfg)), ["claude_desktop_config.json"]);
  writeFileSync(claudeCfg, '{"mcpServers": []}');
  assert.equal(run("install", "--client", "claude", "--config", claudeCfg).code, 1, "mcpServers 不是对象也要停下");
  assert.equal(readFileSync(claudeCfg, "utf8"), '{"mcpServers": []}');
  ok("坏 JSON：停下说明是第几行，不覆盖、不备份、不带出原文");

  // --- 体检 ---
  r = run("check", "--client", "cursor");
  assert.equal(r.code, 0, r.out);
  for (const item of ["Node 版本", "BetterGI.exe", "MCP 服务端", "Cursor 配置", "采集路线"]) assert.match(r.out, new RegExp(`✔ ${item}：正常`), r.out);
  assert.match(r.out, /列出了 \d+ 个工具/);
  assert.ok(!r.out.includes("sk-SECRET-123"));
  const elsewhere = structuredClone(cfg);
  elsewhere.mcpServers.bettergi.args[2] = join(tmp, "别处");
  writeFileSync(cursorCfg, JSON.stringify(elsewhere));
  r = run("check", "--client", "cursor");
  assert.equal(r.code, 1);
  assert.match(r.out, /✘ Cursor 配置：有问题。指向的不是现在这份：BetterGI 目录是/);
  r = run("check", "--client", "claude", "--config", claudeCfg);
  assert.match(r.out, /✘ Claude Desktop 配置：有问题。.*不是 \{ \} 对象/);
  writeFileSync(cursorCfg, merged);
  ok("体检：五项都能给出正常；配置指向别处、配置文件坏了都能查出来");

  const empty = join(tmp, "空的 BetterGI");
  mkdirSync(empty);
  writeFileSync(join(empty, "BetterGI.exe"), "");
  r = run("check", "--client", "cursor", "--bgi-root", empty);
  assert.match(r.out, /✘ 采集路线：有问题。还没有订阅采集路线 \[E12\]/);
  assert.match(r.out, /✘ Cursor 配置：有问题/, "现在这份是另一个目录，配置要报不一致");
  ok("体检：没订阅路线时说清去哪订阅");

  // --- 撤销 ---
  r = run("uninstall");
  assert.equal(r.code, 0, r.out);
  cfg = JSON.parse(readFileSync(cursorCfg, "utf8"));
  assert.deepEqual(cfg, before, "撤销后和接入前的内容一样");
  assert.equal(readFileSync(cursorCfg, "utf8"), original, "格式也一样");
  assert.equal(backups().length, 2);
  r = run("uninstall");
  assert.match(r.out, /本来就没有接入/);
  assert.equal(backups().length, 2);
  ok("撤销：只删 bettergi，其他内容回到接入前，再撤销一次什么都不改");

  // --- 其他客户端：打印 JSON ---
  r = run("print");
  assert.equal(r.code, 0, r.out);
  const snippet = JSON.parse(r.out.slice(r.out.indexOf("{")));
  assert.deepEqual(snippet.mcpServers.bettergi, { command: process.execPath, args: [server, "--bgi-root", pkg] });
  ok("其他客户端：打印一段能直接复制的 JSON");

  // --- 记事本常见的写法：带 BOM、Windows 换行、一行写完 ---
  const winCfg = join(tmp, "记事本", "c.json");
  mkdirSync(dirname(winCfg));
  writeFileSync(winCfg, '﻿{\r\n  "mcpServers": {\r\n    "a": {"command": "x"}\r\n  }\r\n}\r\n');
  assert.equal(run("install", "--client", "claude", "--config", winCfg).code, 0);
  const text = readFileSync(winCfg, "utf8");
  assert.ok(text.startsWith("﻿{\r\n") && !/[^\r]\n/.test(text), "保留 BOM 和 Windows 换行");
  writeFileSync(winCfg, '{"mcpServers":{"a":{"command":"x"}}}');
  run("install", "--client", "claude", "--config", winCfg);
  assert.ok(!readFileSync(winCfg, "utf8").includes("\n"), "原来一行写完的，还是一行");
  writeFileSync(winCfg, "");
  assert.equal(run("install", "--client", "claude", "--config", winCfg).code, 0, "空文件当作新配置");
  assert.ok(JSON.parse(readFileSync(winCfg, "utf8")).mcpServers.bettergi);
  ok("记事本存的文件：BOM、Windows 换行、一行写完、空文件都能处理");

  // --- 找不到 BetterGI 时不写配置 ---
  const lonely = join(tmp, "单独的 setup");
  cpSync(join(pkg, "BGI_MCP"), join(lonely, "BGI_MCP"), { recursive: true });
  const r2 = spawnSync(process.execPath, [join(lonely, "BGI_MCP", "setup", "setup.mjs"), "--lang", "zh-Hans", "install", "--client", "cursor"], { env, encoding: "utf8" });
  assert.equal(r2.status, 1);
  assert.match(r2.stdout, /--bgi-root/);
  assert.equal(readFileSync(cursorCfg, "utf8"), original);
  ok("找不到 BetterGI：停下请用户指定，不写配置");

  // --- 红线：备份失败就不写；写完读回不对就自动恢复 ---
  const guard = join(tmp, "核对 (1) & 2", "mcp.json");
  mkdirSync(dirname(guard));
  const guardText = '{"mcpServers":{"other":{"command":"x","env":{"KEY":"sk-GUARD-789"}}}}\n';
  writeFileSync(guard, guardText);
  const noCopy = { ...setup.fsio, copy: () => { throw Object.assign(new Error("拒绝"), { code: "EPERM" }); } };
  assert.throws(() => setup.writeConfig(guard, "{}\n", noCopy), { code: "BACKUP_FAILED" });
  let res = setup.configure({ mode: "install", clients: ["cursor"], root: pkg, configPath: guard, explicitClient: true, io: noCopy });
  assert.equal(res.ok, false);
  assert.match(res.lines.join("\n"), /备份失败（EPERM），为免出错，这次没有改动/);
  assert.equal(readFileSync(guard, "utf8"), guardText);
  assert.deepEqual(readdirSync(dirname(guard)), ["mcp.json"], "不留备份和临时文件");
  let tamper = true; // 写完第一次读回时给出别的内容，模拟写进去的不对
  const badRead = { ...setup.fsio, read: (f) => (f === guard && tamper && readFileSync(f, "utf8") !== guardText ? ((tamper = false), Buffer.from("坏")) : setup.fsio.read(f)) };
  res = setup.configure({ mode: "install", clients: ["cursor"], root: pkg, configPath: guard, explicitClient: true, io: badRead });
  assert.equal(res.ok, false);
  assert.match(res.lines.join("\n"), /写完读回核对不一致，已经自动恢复成改之前的样子/);
  assert.ok(!res.lines.join("\n").includes("sk-GUARD-789"));
  assert.equal(readFileSync(guard, "utf8"), guardText, "恢复成原样");
  ok("红线：备份失败就不写，写完读回不对就自动恢复，路径带括号和 & 也行");

  // --- 还原备份 ---
  const cursorDir = dirname(cursorCfg);
  const baks = backups().map((f) => join(cursorDir, f));
  r = run("restore", "--client", "cursor"); // 不在命令行窗口里：只列出来
  assert.equal(r.code, 0, r.out);
  for (const f of baks) assert.ok(r.out.includes(f), r.out);
  assert.match(r.out, /1\. Cursor，\d{4}-\d\d-\d\d \d\d:\d\d:\d\d 的备份，里面(有|没有) bettergi/);
  assert.ok(!r.out.includes("sk-SECRET-123"), "列备份时不带出配置内容");
  const withBgi = baks.find((f) => readFileSync(f, "utf8") === merged);
  r = run("restore", "--backup", withBgi);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /已用 .* 的备份还原，读回核对无误/);
  assert.equal(readFileSync(cursorCfg, "utf8"), merged, "换成备份的样子");
  assert.equal(backups().length, baks.length + 1, "还原前先备份当前文件");
  assert.ok(backups().some((f) => !baks.includes(join(cursorDir, f)) && readFileSync(join(cursorDir, f), "utf8") === original));
  const badBak = `${cursorCfg}.bak-20200101-000000`;
  writeFileSync(badBak, '{"mcpServers": {坏');
  r = run("restore", "--backup", badBak);
  assert.equal(r.code, 1);
  assert.match(r.out, /这个备份不是合法的 JSON.*不用它还原/);
  assert.equal(readFileSync(cursorCfg, "utf8"), merged);
  assert.equal(run("restore", "--backup", cursorCfg).code, 1, "不是备份的文件不认");
  rmSync(badBak);
  tamper = true;
  const guardBak = join(dirname(guard), "mcp.json.bak-20200101-000000");
  writeFileSync(guardBak, "{}\n");
  assert.throws(() => setup.restoreBackup(guard, guardBak, badRead), (e) => e.code === "VERIFY_FAILED" && e.restored);
  assert.equal(readFileSync(guard, "utf8"), guardText, "还原后读回不对，也恢复成还原前的样子");
  ok("还原：列出备份让用户选，还原前先备份，读回核对，坏备份不用");

  // --- Windows 上 Claude Desktop 的几种安装 ---
  const win = join(tmp, "win 用户");
  const winCtx = setup.context({ USERPROFILE: win, APPDATA: join(win, "Roaming"), LOCALAPPDATA: join(win, "Local") }, "win32");
  const pkgDir = join(win, "Local", "Packages", "Claude_abc");
  mkdirSync(pkgDir, { recursive: true });
  const claude = () => setup.configure({ mode: "install", clients: ["claude"], root: pkg, ctx: winCtx });
  assert.equal(claude().touched, 0, "只有包目录、没有 LocalCache\\Roaming\\Claude 时不写");
  const oldStore = join(pkgDir, "LocalCache", "Roaming", "Claude"), plain = join(win, "Roaming", "Claude"), newStore = join(win, "Local", "Claude-Data", "claude_abc");
  for (const d of [oldStore, plain]) mkdirSync(d, { recursive: true });
  res = claude();
  assert.equal(res.touched, 2, res.lines.join("\n"));
  assert.match(res.lines.join("\n"), /Claude Desktop（较早的商店版）：已新建配置文件并接入.*（这个位置未核实）/);
  for (const d of [oldStore, plain]) {
    assert.deepEqual(JSON.parse(readFileSync(join(d, "claude_desktop_config.json"), "utf8")).mcpServers.bettergi.args, [server, "--bgi-root", pkg]);
    writeFileSync(join(d, ".user-data-left.claude_abc"), "{}");
  }
  assert.equal(claude().touched, 0, "数据已搬走的目录不再写");
  mkdirSync(newStore, { recursive: true });
  res = claude();
  assert.equal(res.touched, 1, res.lines.join("\n"));
  assert.ok(existsSync(join(newStore, "claude_desktop_config.json")), "新的商店版：数据搬到了 Claude-Data");
  assert.deepEqual(setup.checkClient("claude", { root: pkg, ctx: winCtx }).map((c) => [c.item, c.status]), [["Claude Desktop（商店版） 配置", setup.OK]]);
  ok("Claude Desktop 的位置：新旧商店版和普通版都能找到，跳过数据已搬走的目录");

  // --- 双击后的菜单：Antigravity（0 字节配置、旧位置），接入、撤销、还原 ---
  const mh = join(tmp, "菜单 用户");
  const agCfg = join(mh, ".gemini", "config", "mcp_config.json"), agOld = join(mh, ".gemini", "antigravity", "mcp_config.json");
  mkdirSync(dirname(agCfg), { recursive: true });
  mkdirSync(dirname(agOld), { recursive: true });
  writeFileSync(agCfg, "");
  const agCtx = setup.context(userEnv(mh));
  assert.deepEqual(setup.pickTargets("antigravity", { ctx: agCtx }).targets.map((t) => t.file), [agCfg], "旧位置只有文件夹、没有文件时不碰");
  writeFileSync(agOld, '{\n  "mcpServers": {}\n}\n');
  const menu = (input) => spawnSync(process.execPath, [tool, "--lang", "zh-Hans"], { env: userEnv(mh), input, encoding: "utf8", timeout: 60000 });
  let m = menu("0\n1\n");
  assert.equal(m.status, 0, m.stdout + m.stderr);
  assert.match(m.stdout, /1 {2}接入/);
  assert.match(m.stdout, /没有“0”这一项/);
  assert.match(m.stdout, /已退出/, "输入结束就退出");
  assert.deepEqual(JSON.parse(readFileSync(agCfg, "utf8")), { mcpServers: { bettergi: { command: process.execPath, args: [server, "--bgi-root", pkg] } } }, "0 字节当空配置；没有 type");
  assert.ok(JSON.parse(readFileSync(agOld, "utf8")).mcpServers.bettergi);
  assert.match(m.stdout, /Antigravity（旧位置）：已把 bettergi 加进配置.*（这个位置未核实）/);
  m = menu("3\n\n3\ny\n");
  assert.match(m.stdout, /已取消/);
  assert.equal(JSON.parse(readFileSync(agCfg, "utf8")).mcpServers.bettergi, undefined);
  m = menu("4\n1\ny\n5\n");
  assert.equal(m.status, 0, m.stdout + m.stderr);
  assert.match(m.stdout, /1\. Antigravity，.*里面有 bettergi/);
  assert.ok(JSON.parse(readFileSync(agCfg, "utf8")).mcpServers.bettergi, "选 1 还原成撤销前的样子");
  assert.equal(JSON.parse(readFileSync(agOld, "utf8")).mcpServers.bettergi, undefined, "只还原选中的那一个");
  ok("菜单：Antigravity 接入（0 字节配置、旧位置），撤销要确认，还原能选");

  // --- 双击入口：只用 ASCII、CRLF 换行、不用括号块、结束时停住；英文名入口和中文名入口一字不差 ---
  const cmd = readFileSync(join(HERE, "接入AI客户端.cmd"));
  assert.ok(readFileSync(join(HERE, "Connect-AI-Client.cmd")).equals(cmd), "Connect-AI-Client.cmd 和 接入AI客户端.cmd 要完全一样");
  assert.ok(cmd.every((b) => b < 0x80), "cmd 里只用 ASCII");
  const cmdText = cmd.toString("latin1"), code = cmdText.replace(/^rem .*$/gim, "");
  assert.ok(cmdText.endsWith("\r\n") && !/[^\r]\n/.test(cmdText), "CRLF 换行");
  assert.ok(!/[()]/.test(code), "路径里的 ) 会提前结束括号块，所以不用括号块");
  assert.match(code, /^"%NODE%" "%SETUP%" %\*\r$/m);
  assert.match(code, /^set "NODE=%ROOT%BGI_MCP\\node\\node\.exe"\r$/m);
  assert.match(code, /^pause\r$/m);
  ok("双击入口：两个文件一样，ASCII、CRLF、路径都带引号、结束时停住");

  // --- 反馈入口：双击文件和菜单第 8 项都打开更新程序里的反馈窗口 ---
  const fb = readFileSync(join(HERE, "反馈问题.cmd")), fbText = fb.toString("latin1");
  assert.ok(readFileSync(join(HERE, "Report-Problem.cmd")).equals(fb), "两个反馈入口要完全一样");
  assert.ok(fb.every((b) => b < 0x80) && fbText.endsWith("\r\n") && !/[^\r]\n/.test(fbText), "只用 ASCII，CRLF 换行");
  assert.match(fbText, /^start "" "%EXE%" --feedback\r$/m);
  const { openFeedback } = await import("./menu.mjs");
  const started = [], logs = [];
  const start = (exe, args) => { started.push([exe, args]); return { unref() {} }; };
  openFeedback({ log: (s) => logs.push(s), exe: process.execPath, start });
  assert.deepEqual(started, [[process.execPath, ["--feedback", "--from", "接入工具"]]]);
  openFeedback({ log: (s) => logs.push(s), exe: join(HERE, "没有.exe"), start });
  assert.ok(started.length === 1 && logs[1].includes("github.com/Ibenlau/BetterGI-MCP/issues"));
  ok("反馈入口：打开反馈窗口，没有更新程序时给出网址");

  // --- 四种语言：条目和占位符一致；语言文件平铺在本目录，打包脚本不会跳过 ---
  const keys = Object.keys(setup.MESSAGES["zh-Hans"]).sort();
  for (const lang of setup.LANGS) {
    const msgs = setup.MESSAGES[lang];
    assert.deepEqual(Object.keys(msgs).sort(), keys, `${lang} 的条目和简中不一致`);
    for (const k of keys) {
      assert.equal(typeof msgs[k], "string", `${lang}.${k}`);
      assert.deepEqual(setup.placeholders(msgs[k]), setup.placeholders(setup.MESSAGES["zh-Hans"][k]), `${lang}.${k} 的占位符和简中不一致`);
    }
    assert.ok(existsSync(join(HERE, `lang-${lang}.mjs`)) && !/^(test|fake-)/i.test(`lang-${lang}.mjs`));
  }
  assert.deepEqual(setup.LANGS, ["zh-Hans", "zh-Hant", "en", "ja"]);
  ok("四种语言的文案：条目和占位符完全一致");

  // --- 选语言：--lang 和系统语言用同一条规则 ---
  const rules = {
    "zh-TW": "zh-Hant", "zh-HK": "zh-Hant", "zh-MO": "zh-Hant", "zh-Hant": "zh-Hant", "zh-Hant-CN": "zh-Hant", zh_TW: "zh-Hant",
    "zh-CN": "zh-Hans", "zh-SG": "zh-Hans", zh: "zh-Hans", "zh-Hans": "zh-Hans", "zh-Hans-HK": "zh-Hans",
    ja: "ja", "ja-JP": "ja", "en-US": "en", "fr-FR": "en", ko: "en", "": "en", "不是语言": "en", [undefined]: "en",
  };
  for (const [tag, want] of Object.entries(rules)) assert.equal(setup.pickLang(tag === "undefined" ? undefined : tag), want, tag);
  assert.deepEqual(setup.takeLang(["--lang", "ja", "check"]), { lang: "ja", rest: ["check"] });
  assert.deepEqual(setup.takeLang(["check", "--lang=en"]), { lang: "en", rest: ["check"] });
  assert.equal(setup.takeLang(["--lang"]).lang, null);
  assert.equal(run("--lang").code, 2, "--lang 后面没写语言要报参数不对");
  for (const lang of setup.LANGS) for (const a of ["y", "YES", " Yes "]) assert.ok(setup.isYes(a, lang), `${lang} ${a}`);
  assert.ok(setup.isYes("是", "zh-Hans") && setup.isYes("是", "zh-Hant") && setup.isYes("はい", "ja"));
  assert.ok(!setup.isYes("是", "en") && !setup.isYes("はい", "zh-Hans") && !setup.isYes("", "en") && !setup.isYes(null, "ja") && !setup.isYes("n", "ja"));
  ok("选语言：繁中、简中、日文、其余英文；确认词每种语言都认 y、yes，中文认“是”，日文认“はい”");

  // --- 英文：接入、体检、撤销走一遍，写进配置的内容和简中一样 ---
  const eh = join(tmp, "english user");
  const enCfg = join(eh, ".cursor", "mcp.json");
  mkdirSync(dirname(enCfg), { recursive: true });
  const enEnv = userEnv(eh);
  const runEn = (...args) => { const x = spawnSync(process.execPath, [tool, "--lang", "en", ...args], { env: enEnv, encoding: "utf8", timeout: 60000 }); return { code: x.status, out: x.stdout + x.stderr }; };
  r = runEn("install");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Cursor: created the config file and connected\. Checked after writing, all good\./);
  assert.deepEqual(JSON.parse(readFileSync(enCfg, "utf8")).mcpServers.bettergi, { type: "stdio", command: process.execPath, args: [server, "--bgi-root", pkg] });
  r = runEn("check", "--client", "cursor");
  assert.equal(r.code, 0, r.out);
  for (const item of ["Node version", "BetterGI.exe", "MCP server", "Cursor config", "Gathering routes"]) assert.match(r.out, new RegExp(`✔ ${item}: OK\\.`), r.out);
  assert.match(r.out, /No problems found\./);
  r = runEn("uninstall");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Cursor: removed bettergi from the config\./);
  assert.deepEqual(JSON.parse(readFileSync(enCfg, "utf8")), { mcpServers: {} });
  for (const out of [r.out, runEn("--help").out]) assert.ok(!/正常|有问题|接入|撤销/.test(out), out);
  ok("英文：接入、体检、撤销都能走通，没有混进中文");

  // --- 菜单里切换语言立即生效：英文菜单换成日文，日文用“はい”确认撤销 ---
  runEn("install");
  m = spawnSync(process.execPath, [tool, "--lang", "en"], { env: enEnv, input: "6\n4\n3\nはい\n", encoding: "utf8", timeout: 60000 });
  assert.equal(m.status, 0, m.stdout + m.stderr);
  assert.match(m.stdout, /2 {2}繁體中文\n {2}3 {2}English\n {2}4 {2}日本語/);
  assert.match(m.stdout, /日本語に切り替えました。[\s\S]*何をしますか？/);
  assert.match(m.stdout, /Cursor：設定から bettergi を消しました。/);
  assert.match(m.stdout, /終了しました。/);
  assert.deepEqual(JSON.parse(readFileSync(enCfg, "utf8")), { mcpServers: {} });
  ok("菜单：切换语言立即生效，日文认“はい”");

  // --- 菜单 7：允许 AI 切换账号默认关；开启要确认，顺带问执行器；服务端按它决定有没有切号工具 ---
  {
    const { setLang } = await import("./i18n.mjs"), { accountsMenu } = await import("./accounts.mjs");
    setLang("zh-Hans");
    const pkg = join(tmp, "ai-switch"), file = join(pkg, "accounts", "data", "ai-switch.json");
    for (const part of ["server", "setup"]) cpSync(join(HERE, "..", part), join(pkg, part), { recursive: true });
    const rpc = (id, method, params = {}) => JSON.stringify({ jsonrpc: "2.0", id, method, params });
    const serverSays = () => {
      const r = spawnSync(process.execPath, [join(pkg, "server", "server.mjs"), "--bgi-root", pkg], { input: `${rpc(1, "initialize")}\n${rpc(2, "tools/list")}\n`, encoding: "utf8", timeout: 30000 });
      const [a, b] = r.stdout.trim().split("\n").map((l) => JSON.parse(l).result);
      return { hint: a.instructions, tools: b.tools.map((x) => x.name).filter((n) => n.startsWith("account_")) };
    };
    const calls = [], svc = { runnerStatus: async () => ({ enabled: calls.length > 0, ok: true }), uacFree: async () => ({ enabled: false }), runner: async (s) => { calls.push(s); return {}; } };
    const go = async (...answers) => { const out = []; await accountsMenu({ ask: async (p) => { out.push(p); return answers.shift() ?? ""; }, log: (s) => out.push(s) }, { svc, file }); return out.join("\n"); };

    assert.deepEqual(serverSays().tools, []);
    assert.match(serverSays().hint, /切换账号\.cmd/);
    assert.match(await go("1", ""), /允许 AI 切换账号：没启用[\s\S]*两种办法选一种用[\s\S]*取消/);
    assert.ok(!existsSync(file), "没确认就不开");
    assert.match(await go("1", "y", "y"), /已允许 AI 切换账号/);
    assert.deepEqual(calls, ["on"]);
    assert.deepEqual(serverSays().tools, ["account_status", "account_switch", "account_add"]);
    assert.match(await go("1"), /允许 AI 切换账号：已启用[\s\S]*已关闭/);
    assert.deepEqual(serverSays().tools, []);
    ok("菜单 7：AI 切号默认关闭，确认后才开，再选一次关掉");
  }

  // --- 设置窗口：四种语言一致；Windows 上在屏幕外打开真窗口逐个点按钮，后台是真的 gui.mjs，用户目录在临时文件夹里 ---
  {
    const texts = JSON.parse(readFileSync(join(HERE, "panel-lang.json"), "utf8"));
    const shape = (o) => Object.entries(o).map(([k, v]) => `${k}:${(v.match(/\{\w+\}/g) ?? []).sort().join()}`).sort();
    for (const lang of ["zh-Hant", "en", "ja"]) assert.deepEqual(shape(texts[lang]), shape(texts["zh-Hans"]), lang);
    const ps = readFileSync(join(HERE, "panel.ps1"), "latin1");
    assert.ok(!/[^\x00-\x7f]/.test(ps), "panel.ps1 只用 ASCII");
    for (const [, k] of ps.matchAll(/\bT '([\w.]+)'/g)) assert.ok(texts.en[k], `缺文案 ${k}`);
    ok("设置窗口：四种语言的条目和占位符一致，用到的文案都有");

    // 权限档位只能由用户在 BetterGI 里换，这边只显示
    for (const f of ["setup/panel.ps1", "setup/gui.mjs", "setup/setup.mjs", "server/server.mjs", "server/bgi.mjs"]) assert.ok(!readFileSync(join(HERE, "..", f), "utf8").includes("mcp-access"), `${f}：不能改权限档位`);
    const { gui } = await import("./gui.mjs"), pkg = join(tmp, "access");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, "BetterGI.exe"), "");
    const shown = async (status) => (await gui(["access", "--bgi-root", pkg, "--lang", "zh-Hans"], { status: async () => ({ betterGI: { running: true }, ...status }) })).access;
    const cases = [[{ accessLevel: "restricted" }, "restricted"], [{ accessLevel: "partial" }, "partial"], [{ accessLevel: "full" }, "full"], [{ fullAccess: false }, "oldOff"], [{ fullAccess: true }, "oldOn"], [{}, "unknown"], [{ accessLevel: "new" }, "unknown"], [{ betterGI: { running: false } }, "closed"], [{ betterGI: { running: false }, otherInstances: [7] }, "other"]];
    for (const [status, want] of cases) {
      assert.equal(await shown(status), want);
      assert.ok(texts.en[`access.${want}`], `缺文案 access.${want}`);
    }
    ok("设置窗口：显示用户在 BetterGI 里选的档位，旧版、没开、连不上都说得清");
    if (process.platform === "win32") {
      const dir = join(tmp, "panel 窗口"), root = join(dir, "pkg"), home = join(dir, "home");
      for (const part of ["server", "setup"]) cpSync(join(HERE, "..", part), join(root, "BGI_MCP", part), { recursive: true });
      cpSync(join(HERE, "..", "accounts"), join(root, "BGI_MCP", "accounts"), { recursive: true, filter: (s) => !/[/\\]data$/.test(s) });
      writeFileSync(join(root, "BetterGI.exe"), "");
      mkdirSync(join(root, "User", "AutoPathing"), { recursive: true });
      writeFileSync(join(root, "User", "AutoPathing", "a.json"), "{}");
      mkdirSync(join(home, "AppData", "Local", "Claude-Data", "claude_test"), { recursive: true });
      mkdirSync(join(home, ".cursor"), { recursive: true });
      const shots = process.env.BGI_SHOTS ? ["-Shots", process.env.BGI_SHOTS] : [];
      const env = { ...process.env, USERPROFILE: home, HOME: home, APPDATA: join(home, "AppData", "Roaming"), LOCALAPPDATA: join(home, "AppData", "Local") };
      const r = spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-STA", "-File", join(root, "BGI_MCP", "setup", "test-panel.ps1"), "-Node", process.execPath, "-Dir", dir, ...shots], { encoding: "utf8", timeout: 180_000, env });
      assert.equal(r.stdout.match(/^PASS /gm)?.length, 9, r.stdout + r.stderr);
      ok("设置窗口：接入、撤销、还原、配置坏了、指向别处、Cherry Studio、AI 切号、权限档位、左侧导航、四种语言");
    }
  }

  console.log(`\n全部通过，共 ${passed} 组`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
