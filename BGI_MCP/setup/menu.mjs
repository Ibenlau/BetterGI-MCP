// 不带参数运行时的中文菜单。双击“接入AI客户端.cmd”进的就是这里。
import { createInterface } from "node:readline";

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

export async function confirm(ask, prompt) {
  const a = await ask(prompt);
  return a !== null && /^(y|yes|是)$/i.test(a);
}

const MENU = `
请选择要做什么：
  1  接入：让已装的 Claude Desktop、Cursor、Antigravity 用上 BetterGI
  2  体检：查一查哪里没配好
  3  撤销接入：从这些客户端里删掉 bettergi 这一项
  4  还原备份：把配置文件换回以前备份的样子
  5  退出`;

/** 拖进来的路径常带引号，去掉。 */
const unquote = (s) => s.replace(/^\s*"(.*)"\s*$/, "$1").trim();

/** 找不到 BetterGI 时，请用户把 BetterGI.exe 拖进窗口。返回目录，放弃时返回 null。 */
async function askRoot({ ask, log, findRoot }) {
  log(`${findRoot().error}\n请把带 MCP 的这一份 BetterGI 的 BetterGI.exe 拖进这个窗口，然后按回车。`);
  const a = await ask("（直接回车返回菜单）：");
  if (!a) return null;
  const found = findRoot(unquote(a));
  if (found.root) return found.root;
  log(`${found.error}\n${found.next}`);
  return null;
}

/**
 * 菜单循环，选 5 或输入结束才退出。main 是命令行入口，菜单里的每一项都转成对应的命令去跑，
 * 所以菜单和命令的行为完全一样。
 */
export async function menu({ main, ask, log, findRoot }) {
  log("BetterGI MCP 接入工具\n只改 AI 客户端配置里的 bettergi 这一项，改之前先备份，改完读回核对。");
  let rootArgs = [];
  for (;;) {
    log(MENU);
    const a = await ask("\n请输入数字，然后按回车：");
    if (a === null || a === "5") { log("已退出。"); return 0; }
    log("");
    if (a === "1" || a === "2") {
      if (!rootArgs.length && !findRoot().root) {
        const root = await askRoot({ ask, log, findRoot });
        if (!root) continue;
        rootArgs = ["--bgi-root", root];
      }
      await main([a === "1" ? "install" : "check", ...rootArgs], { log });
    } else if (a === "3") {
      if (await confirm(ask, "确定要撤销接入吗？改之前会先备份。输入 y 确定，直接回车取消：")) await main(["uninstall"], { log });
      else log("已取消。");
    } else if (a === "4") {
      await main(["restore"], { log, ask });
    } else {
      log(`没有“${a}”这一项，请输入 1 到 5 之间的数字。`);
    }
  }
}
