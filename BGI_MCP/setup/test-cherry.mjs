// Cherry Studio 导入链接的测试：node BGI_MCP/setup/test-cherry.mjs，test.mjs 也会跑它。不打开链接，不查注册表，不碰剪贴板。
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SERVER, UNKNOWN } from "./common.mjs";
import { CHERRY_MIN, checkCherry, cherryLink } from "./cherry.mjs";
import { CLIENT_IDS } from "./clients.mjs";
import { gui } from "./gui.mjs";
import { LANGS, MESSAGES, placeholders, setLang } from "./i18n.mjs";
import { main } from "./setup.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "bgi-cherry 测试-"));
let passed = 0;
const ok = (name) => { passed++; console.log(`✓ ${name}`); };

const PREFIX = "cherrystudio://mcp/install?servers=";
/** 照 Cherry Studio v2.2.11 的读法解开：URL 解码、Base64、UTF-8 JSON，再按它的白名单查字段。 */
function decode(link) {
  assert.ok(link.startsWith(PREFIX), link);
  const raw = link.slice(PREFIX.length);
  assert.match(raw, /^[A-Za-z0-9%]+$/, "Base64 里的 + / = 都要做 URL 编码，不然 + 会被当成空格");
  const url = new URL(link);
  assert.deepEqual([url.protocol, url.host, url.pathname, [...url.searchParams.keys()]], ["cherrystudio:", "mcp", "/install", ["servers"]]);
  const b64 = decodeURIComponent(raw);
  assert.equal(url.searchParams.get("servers"), b64);
  assert.equal(Buffer.from(b64, "base64").toString("base64"), b64, "是标准 Base64");
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(b64, "base64")));
}

try {
  setLang("zh-Hans");
  {
    process.env.BGI_TEST_API_KEY = "sk-CHERRY-123";
    // 几种路径：普通、中文空格括号 &、编码后会出现 + 和 / 的
    for (const root of ["D:\\Games\\BetterGI", "D:\\游戏 工具\\BetterGI 增强版 (1) & 2", "D:\\>>>???~~~\\ÿÿÿ"]) {
      const nodePath = `${root}\\BGI_MCP\\node\\node.exe`, server = `${root}\\BGI_MCP\\server\\server.mjs`;
      const data = decode(cherryLink(root, { nodePath, server }));
      assert.deepEqual(data, { mcpServers: { bettergi: { type: "stdio", command: nodePath, args: [server, "--bgi-root", root] } } });
      assert.deepEqual(Object.keys(data.mcpServers.bettergi), ["type", "command", "args"], "多一个字段就会被整个拒绝");
      const text = JSON.stringify(data);
      assert.ok(!text.includes("sk-CHERRY-123") && !/api.?key|token|secret|password/i.test(text), "不带密钥");
      assert.ok(!text.includes(JSON.stringify(homedir()).slice(1, -1)) && !text.includes(`\\\\${userInfo().username}\\\\`), "除了给定的三个位置，不带用户目录和用户名");
    }
    delete process.env.BGI_TEST_API_KEY;
    assert.deepEqual(decode(cherryLink("R")).mcpServers.bettergi, { type: "stdio", command: process.execPath, args: [SERVER, "--bgi-root", "R"] }, "默认用正在运行的 node 和现在这份服务端");
    ok("Cherry Studio 链接：解码后是合法 JSON，路径和参数准确，只有 type、command、args，不带密钥和个人路径");
  }

  writeFileSync(join(tmp, "BetterGI.exe"), "");
  {
    const go = async (args, found = true, opens = true) => {
      const out = [], opened = [];
      const code = await main([...args, "--bgi-root", tmp, "--lang", "zh-Hans"], { log: (s) => out.push(s), cherry: { found: () => found, open: (l) => { opened.push(l); return opens; } } });
      return { code, opened, text: out.join("\n") };
    };
    const link = cherryLink(tmp);
    let r = await go(["cherry"]);
    assert.deepEqual([r.code, r.opened], [0, [link]]);
    assert.ok(r.text.includes(link) && r.text.includes("已请系统打开"));
    r = await go(["cherry", "--dry-run"]);
    assert.deepEqual([r.code, r.opened], [0, []]);
    assert.ok(r.text.split("\n").includes(link), "链接单独占一行，方便复制");
    r = await go(["cherry"], false);
    assert.deepEqual([r.code, r.opened], [1, []], "没装就不打开，链接照样给出来");
    assert.ok(r.text.includes(link) && r.text.includes("没找到 Cherry Studio"));
    r = await go(["cherry"], null, false);
    assert.deepEqual([r.code, r.opened.length], [1, 1]);
    assert.match(r.text, /没能打开导入链接/);

    const answers = ["9", join(tmp, "BetterGI.exe"), "5"], opened = [], out = [];
    await main(["--lang", "zh-Hans"], { ask: async () => answers.shift() ?? null, log: (s) => out.push(s), cherry: { found: () => true, open: (l) => { opened.push(l); return true; } } });
    // 上层碰巧有 BetterGI.exe 时不会问位置，所以只查打开了一条
    assert.equal(opened.length, 1, out.join("\n"));
    decode(opened[0]);
    ok("Cherry Studio 命令行和菜单第 9 项：给出链接再打开，只看不写时不打开，没装、打不开都说清");
  }

  {
    const ask = (found) => gui(["cherry", "--bgi-root", tmp, "--lang", "zh-Hans"], { cherry: () => found });
    assert.deepEqual(await ask(true), { ok: true, link: cherryLink(tmp), found: true });
    assert.equal((await ask(false)).found, false);
    assert.equal((await gui(["cherry", "--bgi-root", join(tmp, "没有")], { cherry: () => true })).ok, false, "没找到 BetterGI 就不给链接");
    ok("Cherry Studio 窗口后台：给出链接，并说明装没装");
  }

  {
    for (const [found, want] of [[true, /体检读不到/], [null, /体检读不到/], [false, /没找到 Cherry Studio/]]) {
      const r = checkCherry(found);
      assert.deepEqual([r.item, r.status, r.code], ["Cherry Studio 配置", UNKNOWN, undefined], "读不到就说没法确认，不报正常也不算有问题");
      assert.match(r.detail, want);
    }
    assert.match(checkCherry(true).next, /MCP 页/);
    assert.ok(!CLIENT_IDS.includes("cherry"), "不进改配置、备份、还原、卸载收尾的客户端清单");
    ok("Cherry Studio 体检：没法确认，请用户去它的 MCP 页看");
  }

  {
    const panel = JSON.parse(readFileSync(join(HERE, "panel-lang.json"), "utf8"));
    const keys = Object.keys(MESSAGES["zh-Hans"]).filter((k) => k.startsWith("cherry."));
    const panelKeys = Object.keys(panel["zh-Hans"]).filter((k) => /cherry/i.test(k));
    assert.ok(keys.length && panelKeys.length);
    for (const lang of LANGS) {
      for (const k of keys) assert.deepEqual(placeholders(MESSAGES[lang][k]), placeholders(MESSAGES["zh-Hans"][k]), `${lang}.${k}`);
      for (const k of panelKeys) assert.ok(panel[lang][k]?.trim(), `${lang}.${k}`);
      // 三个坑四种语言都要说到：版本、到 MCP 页打开开关、看图且 256K 以上并打开“用完即停”
      for (const text of [MESSAGES[lang]["cherry.tips"].replace("{min}", CHERRY_MIN), panel[lang].cherryText]) {
        for (const s of ["2.2.10", "MCP", "bettergi", "256K", "免费额度用完即停"]) assert.ok(text.includes(s), `${lang} 少了 ${s}`);
      }
      assert.ok(MESSAGES[lang]["menu.items"].includes("\n  9  "), lang);
    }
    ok("Cherry Studio 文案：四种语言都有，占位符一致，三个注意事项都说到");
  }
  console.log(`全部通过：${passed} 组`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
