// 本次会话的极简统计，只写在本机 <BetterGI>\log\mcp-summary 里，不联网。用户点“反馈问题”、看过全文并确认后，才跟着反馈发出去。
// 只记次数、大小和固定的代号：不记参数、画面、日志、返回的文字，所以里面不会有 UID、账号、路径、截图。要加字段，先确认它也是这样。
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const FILE_RE = /^mcp-\d{8}-\d{6}-\d+\.txt$/;
const KEEP = 10;
const WRITE_MS = 2000;
/** 剩余误差在这以内算转到位，和 CameraActions.cs 的 MissTolerance 一致 */
const REACHED_DEG = 5;

/** 客户端报的名称和版本，是外来的字：像路径、地址、长数字的整个不要，其余只留常见字符 */
export function cleanName(value, max = 40) {
  if (typeof value !== "string" || !value.trim()) return "没报";
  if (/[\\:]|\/.*\/|^\/|\S@\S+\.|\d{7,}/.test(value)) return "不规范，没记";
  return value.replace(/[^\p{L}\p{N} ._+()/@-]/gu, "").trim().slice(0, max) || "没报";
}

/** 错误代号都是代码里写死的；不像代号的一律记成 other */
const codeOf = (error) => (typeof error?.code === "string" && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.code) ? error.code : "other");
const add = (map, key, n = 1) => map.set(key, (map.get(key) ?? 0) + n);
const two = (n) => String(n).padStart(2, "0");
const day = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const clock = (d) => `${two(d.getHours())}:${two(d.getMinutes())}`;

/**
 * @param {{root: () => string, profile: string, imageMode?: string, server: string}} options root 找不到时抛错，那就不写
 */
export function createSessionStats({ root, profile, imageMode = "inline", server }) {
  const started = new Date();
  const name = `mcp-${day(started).replaceAll("-", "")}-${two(started.getHours())}${two(started.getMinutes())}${two(started.getSeconds())}-${process.pid}.txt`;
  let client = "没报", isFirst = true, timer = null, writtenAt = 0, updated = started;
  const tools = new Map(), envCodes = new Map();
  const camera = { turns: 0, reached: 0, unread: 0, resets: 0 };
  const images = { count: 0, bytes: 0, largest: 0 };
  const wrong = { unknownTool: 0, badArgs: 0 };
  const tool = (name) => { if (!tools.has(name)) tools.set(name, { calls: 0, timeouts: 0, codes: new Map() }); return tools.get(name); };

  function render() {
    const list = (map, unit = "") => [...map].map(([k, n]) => `${k} ${n}${unit}`).join("，");
    const toolText = ([name, { calls, timeouts, codes }]) => {
      const bad = [timeouts && `超时 ${timeouts}`, codes.size && list(codes)].filter(Boolean).join("，");
      return `${name} ${calls}${bad ? `（${bad}）` : ""}`;
    };
    return [
      `时间：${day(started)} ${clock(started)} 到 ${clock(updated)}`,
      `客户端：${client}；工具档：${profile === "full" ? "默认" : profile}${imageMode === "inline" ? "" : `；看图 ${imageMode}`}；服务端 ${server}`,
      `镜头：转 ${camera.turns} 次，到位 ${camera.reached}，没读出结果 ${camera.unread}，自重置 ${camera.resets}`,
      `环境码：${envCodes.size ? list(envCodes, " 次") : "没有"}`,
      `图片：回传 ${images.count} 张，共 ${(images.bytes / (1 << 20)).toFixed(1)} MB，最大 ${Math.round(images.largest / 1024)} KB`,
      `工具：${[...tools].map(toolText).join("；") || "没有"}`,
      `叫错：没有的工具 ${wrong.unknownTool} 次，参数不对 ${wrong.badArgs} 次`,
    ].join("\n") + "\n";
  }

  function write() {
    clearTimeout(timer);
    timer = null;
    writtenAt = Date.now();
    // 统计写不下（没有权限、磁盘满）不能影响正事
    try {
      const dir = join(root(), "log", "mcp-summary");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, name), render());
      if (isFirst) for (const old of readdirSync(dir).filter((f) => FILE_RE.test(f)).sort().slice(0, -KEEP)) rmSync(join(dir, old), { force: true });
      isFirst = false;
    } catch { /* 没写成就算了 */ }
  }
  function changed() {
    updated = new Date();
    if (timer) return;
    const wait = WRITE_MS - (Date.now() - writtenAt);
    if (wait <= 0) return write();
    timer = setTimeout(write, wait);
    timer.unref(); // 不为了它让进程多留一会儿，退出前 flush 会补上
  }

  function turned(action, result) {
    if (action?.kind !== "look" || (action.turnDeg ?? action.yawDeg) === undefined) return; // 只抬头低头的不算
    camera.turns++;
    if (typeof result.yawErrorDeg !== "number") camera.unread++;
    else if (result.yawErrorDeg <= REACHED_DEG) camera.reached++;
    if (result.cameraReset) camera.resets++;
  }

  return {
    render,
    connected(info) { client = `${cleanName(info?.name)} ${cleanName(info?.version, 20)}`; },
    unknownTool() { wrong.unknownTool++; changed(); },
    badArgs() { wrong.badArgs++; changed(); },
    /** 动作做完，result 是 BetterGI 给的结果。连着做的，steps 里是做过的每一步，和要做的一一对应 */
    acted(action, result) {
      turned(action, result);
      (result.steps ?? []).forEach((step, i) => turned(action.steps[i], step));
      if (result.stopReason === "timeout") tool(action.kind === "sequence" ? "act_sequence" : action.kind).timeouts++;
    },
    /** 一次工具调用结束，content 是要发给模型的内容 */
    called(name, content, error) {
      const t = tool(name);
      t.calls++;
      if (error) { if (codeOf(error) === "timeout") t.timeouts++; else add(t.codes, codeOf(error)); }
      for (const c of content) {
        if (c.type !== "image") continue;
        const bytes = Math.floor(c.data.length * 3 / 4);
        images.count++;
        images.bytes += bytes;
        images.largest = Math.max(images.largest, bytes);
      }
      // 日志和手册里也会写到编号，那不是这次遇到的
      if (name !== "bgi_log" && name !== "get_manual")
        for (const code of new Set(content.flatMap((c) => (c.type === "text" ? [...c.text.matchAll(/环境问题 (E(?:0\d|1\d|20))(?!\d)/g)].map((m) => m[1]) : [])))) add(envCodes, code);
      changed();
    },
    flush() { if (timer) write(); },
  };
}
