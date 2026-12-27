// 窗口测试用的后台：接入、体检、备份都走真的 gui.mjs（用户目录由环境变量指到临时目录）。
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runGui } from "./gui.mjs";

const dir = process.env.BGI_PANEL_TEST;
// 假装 BetterGI 报告的状态，由 test-panel.ps1 写；没有这个文件就是没开
const bgi = join(dir, "bgi-status.json");
// 假装 Cherry Studio 装没装，由 test-panel.ps1 写；没有这个文件就是没装
const cherry = join(dir, "cherry.txt");
await runGui(process.argv.slice(2), {
  status: async () => (existsSync(bgi) ? { betterGI: { running: true }, ...JSON.parse(readFileSync(bgi, "utf8")) } : { betterGI: { running: false } }),
  cherry: () => existsSync(cherry),
});
