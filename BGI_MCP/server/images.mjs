// 看图模式：node server.mjs --image-mode inline|small|file|off。
// 画面默认直接附在结果里（inline）。会话很长、客户端又把每张图都重发一遍的，请求会越来越大，最后报 413；看不了图的模型收到图也会报错。
//   small 照样附图，但画面缩到 960 宽、压得更小，每张约 40 KB，是原来的三分之一。
//   file  图存到临时文件夹，结果里只给路径，由客户端自己的读图工具打开。
//   off   不给图，只给状态文字。
// 只在结果发出去之前换一下，工具本身不用管。
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const IMAGE_MODES = ["inline", "small", "file", "off"];

const FILE_RE = /^frame-\d{13}-\d+-\d+\.(jpg|png)$/;
/** 文件夹里最多留几张。截图里有 UID，不多留；几个客户端同时用也够它们各自回头看几步 */
const KEEP = 40;
const SMALL_WIDTH = 960;

/** 看过这么多张提醒一次。多数客户端每一步都把以前的图重发一遍，越到后面越慢、越费额度 */
const REMIND_EVERY = 50;

/** 接在总说明后面的话，默认模式没有 */
const HINTS = {
  file: "画面存成了文件：结果里的 imageFile 是图片路径，用你的读图工具打开，看过再决定下一步；打不开就告诉用户换看图模式，不要猜画面。\n",
  off: "这次不给画面，只有状态文字：只跑现成脚本、查进度和结果，不要凭空点坐标、走路；要看画面才能做的，按 attended 请用户做或停在安全处。\n",
};

/** @param {string} mode IMAGE_MODES 里的一种 @param {string} dir 只给测试换 */
export function createImages(mode, dir = join(tmpdir(), "bgi-mcp-frames")) {
  let count = 0, seen = 0;

  function save({ data, mimeType }) {
    mkdirSync(dir, { recursive: true });
    // 每张一个新名字：总写同一个文件的话，AI 隔几步再打开，看到的是后来的画面
    const file = join(dir, `frame-${Date.now()}-${process.pid}-${++count}.${mimeType === "image/png" ? "png" : "jpg"}`);
    writeFileSync(file, Buffer.from(data, "base64"));
    for (const old of readdirSync(dir).filter((f) => FILE_RE.test(f)).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).slice(0, -KEEP)) {
      try { rmSync(join(dir, old), { force: true }); } catch { /* 正被看图程序占着，下次再删 */ }
    }
    return file;
  }

  return {
    hint: HINTS[mode] ?? "",
    /** 截图时要多带的参数。旧版 BetterGI 不认识 smallImage，会忽略，图还是原来那么大 */
    frame: (args) => (mode === "small" ? { ...args, smallImage: true, maxWidth: Math.min(args.maxWidth, args.frames > 1 ? 1280 : SMALL_WIDTH) } : args),
    action: mode === "small" ? { smallImage: true } : {},
    screenshot: (args) => (mode === "small" ? { maxWidth: SMALL_WIDTH, ...args } : args),
    /** 把要发给模型的内容里的图换掉，顺序不变。看过的图多了，在最后提醒一句；以前发出去的不动，免得客户端的缓存作废 */
    deliver(content) {
      const before = seen;
      if (mode !== "off") seen += content.filter((c) => c.type === "image").length;
      const sent = convert(content);
      return Math.floor(seen / REMIND_EVERY) === Math.floor(before / REMIND_EVERY) ? sent : [...sent, { type: "text", text: `这次会话已经看了 ${seen} 张图，越往后越慢、越费额度。不用停下手上的事；做完这一段，把任务、做到哪了、试过什么写成几句，能压缩会话就压缩，不能就告诉用户可以新开一个会话接着做。刚压缩过的不用管` }];
    },
  };

  function convert(content) {
    if (mode === "off") return content.some((c) => c.type !== "image") ? content.filter((c) => c.type !== "image") : [{ type: "text", text: "没有附画面" }];
    if (mode !== "file") return content;
    return content.map((c) => {
      if (c.type !== "image") return c;
      try { return { type: "text", text: JSON.stringify({ imageFile: save(c) }) }; }
      catch (e) { return { type: "text", text: JSON.stringify({ imageProblem: `图没存下来（${e.code ?? e.message}），临时文件夹写不进去：${dir}` }) }; }
    });
  }
}
