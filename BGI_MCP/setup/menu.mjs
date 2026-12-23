// 不带参数运行时的菜单。双击入口打开的是设置窗口（panel.ps1），窗口打不开时用这个。文字跟着当前语言，菜单里能切换。
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { HERE } from "./common.mjs";
import { LANGS, LANG_NAMES, isYes, setLang, t } from "./i18n.mjs";

/**
 * 一行一行地读用户输入。用异步迭代器读，管道里提前送进来的行也不会丢（测试就是这样喂输入的）。
 * 读到头（输入关了、按了 Ctrl+C）时 ask 返回 null。
 */
export function lineReader(input = process.stdin, output = process.stdout) {
  const tty = !!input.isTTY;
  const rl = createInterface({ input, output: tty ? output : undefined, terminal: tty });
  rl.on("SIGINT", () => rl.close()); // 不接这个事件的话，Ctrl+C 只会让输入暂停，窗口像卡住了一样
  const it = rl[Symbol.asyncIterator]();
  return {
    async ask(prompt) {
      if (tty) {
        // 在窗口里打字时，提示要交给 readline 自己画，不然按退格键会把提示一起擦掉
        const i = prompt.lastIndexOf("\n");
        output.write(prompt.slice(0, i + 1));
        rl.setPrompt(prompt.slice(i + 1));
        rl.prompt();
      } else output.write(prompt);
      const r = await it.next();
      if (r.done) { output.write("\n"); return null; }
      if (!tty) output.write(`${r.value}\n`); // 不是在窗口里打字时，把收到的回显出来，输出才读得懂
      return r.value.trim();
    },
    close: () => rl.close(),
  };
}

/** 确认：当前语言下的 y、yes（中文另有“是”，日文另有“はい”）算确定，其他都算取消。 */
export async function confirm(ask, prompt) {
  return isYes(await ask(prompt));
}

/** 拖进来的路径常带引号，去掉。 */
const unquote = (s) => s.replace(/^\s*"(.*)"\s*$/, "$1").trim();

/** 找不到 BetterGI 时，请用户把 BetterGI.exe 拖进窗口。返回目录，放弃时返回 null。 */
async function askRoot({ ask, log, findRoot }) {
  log(t("menu.dragExe", { error: findRoot().error }));
  const a = await ask(t("menu.dragPrompt"));
  if (!a) return null;
  const found = findRoot(unquote(a));
  if (found.root) return found.root;
  log(`${found.error}\n${found.next}`);
  return null;
}

/** 切换语言，选完立即生效。各语言用自己的名字列出来，不管现在是哪种语言都认得出。 */
async function pickLanguage({ ask, log }) {
  log(`${t("menu.langTitle")}\n${LANGS.map((l, i) => `  ${i + 1}  ${LANG_NAMES[l]}`).join("\n")}`);
  const a = await ask(t("menu.langPrompt"));
  const lang = a && /^\d+$/.test(a) ? LANGS[Number(a) - 1] : undefined;
  if (!lang) { if (a) log(t("cancelled")); return; }
  setLang(lang);
  log(t("menu.langDone"));
}

/** 反馈窗口在更新程序里，放在发布包最外层，也就是本工具往上两层。窗口自己运行，不等它。 */
export function openFeedback({ log, exe = join(HERE, "..", "..", "BetterGI-MCP.update.exe"), start = spawn }) {
  if (!existsSync(exe)) { log(t("menu.feedbackMissing", { url: "https://github.com/Ibenlau/BetterGI-MCP/issues" })); return; }
  start(exe, ["--feedback", "--from", "接入工具"], { detached: true, stdio: "ignore" }).unref();
  log(t("menu.feedbackOpen"));
}

/**
 * 菜单循环，选 5 或输入结束才退出。main 是命令行入口，菜单里的每一项都转成对应的命令去跑，
 * 所以菜单和命令的行为完全一样。选项一律用数字，不依赖哪种语言的文字。
 */
export async function menu({ main, ask, log, findRoot }) {
  log(t("menu.title"));
  let rootArgs = [];
  for (;;) {
    log(t("menu.items"));
    const a = await ask(t("menu.prompt"));
    if (a === null || a === "5") { log(t("menu.bye")); return 0; }
    log("");
    if (a === "1" || a === "2" || a === "9") {
      if (!rootArgs.length && !findRoot().root) {
        const root = await askRoot({ ask, log, findRoot });
        if (!root) continue;
        rootArgs = ["--bgi-root", root];
      }
      await main([{ 1: "install", 2: "check", 9: "cherry" }[a], ...rootArgs], { log });
    } else if (a === "3") {
      if (await confirm(ask, t("menu.confirmUninstall"))) await main(["uninstall"], { log });
      else log(t("cancelled"));
    } else if (a === "4") {
      await main(["restore"], { log, ask });
    } else if (a === "6") {
      await pickLanguage({ ask, log });
    } else if (a === "7") {
      const { accountsMenu } = await import("./accounts.mjs");
      await accountsMenu({ ask, log });
    } else if (a === "8") {
      openFeedback({ log });
    } else {
      log(t("menu.noSuch", { a }));
    }
  }
}
