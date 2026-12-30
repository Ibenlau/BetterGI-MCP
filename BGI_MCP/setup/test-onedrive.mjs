// 体检里“是不是放在 OneDrive 里”那一项的测试：node BGI_MCP/setup/test-onedrive.mjs。只比路径文字，不碰真的 OneDrive。
import assert from "node:assert/strict";
import { join } from "node:path";
import { checkOneDrive, formatChecks, runChecks } from "./checks.mjs";
import { BAD, HERE, OK } from "./common.mjs";
import { LANGS, setLang, t } from "./i18n.mjs";

let passed = 0;
const ok = (name) => { passed++; console.log(`✓ ${name}`); };
const ctx = (env = {}, platform = "win32") => ({ env, platform, home: "C:\\Home" });
const dirs = (...d) => ({ dirs: d });

{
  const [good, ...rest] = await checkOneDrive(undefined, ctx(), dirs("D:\\BetterGI-MCP\\BGI_MCP\\setup"));
  assert.deepEqual([good.status, good.next, rest], [OK, undefined, []]);
  for (const [dir, env, root] of [
    ["C:\\Home\\OneDrive\\桌面\\BetterGI-MCP", {}, "C:\\Home\\OneDrive"],
    ["C:\\Home\\OneDrive - Contoso\\x", {}, "C:\\Home\\OneDrive - Contoso"],
    ["D:\\同步盘\\BetterGI-MCP", { OneDriveConsumer: "D:\\同步盘" }, "D:\\同步盘"],
    ["d:\\WORK\\x", { OneDriveCommercial: "D:\\Work\\" }, "D:\\Work\\"],
  ]) {
    const [r] = await checkOneDrive(undefined, ctx(env), dirs(dir));
    assert.equal(r.status, BAD, dir);
    assert.ok(r.detail.includes(root) && r.next, r.detail);
  }
  assert.equal((await checkOneDrive("C:\\Home\\OneDrive\\BetterGI", ctx(), dirs("D:\\tools")))[0].status, BAD, "BetterGI 的文件夹在里面也算");
  assert.equal((await checkOneDrive(undefined, ctx({ OneDrive: "D:\\Sync" }), dirs("D:\\Sync2\\x")))[0].status, OK, "名字只是开头一样的不算");
  assert.deepEqual(await checkOneDrive(undefined, ctx({}, "linux"), dirs("/home/user/OneDrive")), [], "只在 Windows 上查");
  ok("OneDrive：按环境变量和文件夹名都认得出，不误报");
}
{
  for (const lang of LANGS) {
    setLang(lang);
    const [r] = await checkOneDrive(undefined, ctx(), dirs("C:\\Home\\OneDrive\\x")), text = formatChecks([r]);
    assert.ok(text.includes(t("item.oneDrive")) && text.includes("C:\\Home\\OneDrive") && !/\{\w+\}/.test(text), text);
  }
  setLang("zh-Hans");
  ok("OneDrive：两种语言都有说明和下一步");
}
{
  // 整个体检里有这一项。把本工具所在的上一层当成同步文件夹
  const found = { error: "没找到", next: "指定一个" };
  const all = await runChecks({ found, clients: [], ctx: ctx({ OneDrive: join(HERE, "..") }), serverOptions: { server: "没有这个文件" } });
  assert.deepEqual(all.filter((r) => r.item === t("item.oneDrive")).map((r) => r.status), [BAD]);
  ok("OneDrive：体检会查本工具所在的文件夹");
}
console.log(`OneDrive 体检：${passed} 项全部通过`);
