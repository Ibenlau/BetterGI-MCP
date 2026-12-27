// 读日志：BetterGI 的一天一个文件，可能有几十兆。都从末尾往前读，够用就停，不整个读进来。账号切换读游戏日志也用 linesBack。
import { closeSync, existsSync, fstatSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const LOG_RE = /^better-genshin-impact(\d{8})\.log$/;
const HEAD_RE = /^\[(\d{2}:\d{2}:\d{2}\.\d{3})\] \[([A-Z]+)\] \[[^\]]*?:P(\d+):T\d+\] (.*)$/;
/** 一条的开头，和上面是同一种写法 */
const HEAD_START = /\n(?=\[\d{2}:\d{2}:\d{2}\.\d{3}\] \[[A-Z]+\] \[[^\]\n]*?:P\d+:T\d+\] )/;

/** 把日志文本解析成条目；正文可能有多行。 */
export function parseLog(text) {
  const entries = [];
  for (const line of text.split(/\r?\n/)) {
    const h = line.match(HEAD_RE);
    if (h) entries.push({ time: h[1], level: h[2], pid: Number(h[3]), source: h[4].split(".").pop(), message: "" });
    else if (entries.length && line.trim()) {
      const e = entries[entries.length - 1];
      e.message += (e.message ? "\n" : "") + line;
    }
  }
  return entries;
}

/** 取文件里的一段字节，to 不写就读到末尾 */
function readRange(path, from, to = Infinity) {
  const fd = openSync(path, "r");
  try {
    const buffer = Buffer.alloc(Math.max(0, Math.min(to, fstatSync(fd).size) - from));
    return buffer.subarray(0, readSync(fd, buffer, 0, buffer.length, from));
  } finally { closeSync(fd); }
}

/** 从文件末尾往前，一块一块地给，每一块都从行首开始。start 是可以切开的地方，按字节找，默认是任意一行的开头 */
export function* linesBack(path, { chunk = 256 << 10, start = /\n/ } = {}) {
  let rest = Buffer.alloc(0);
  for (let end = statSync(path).size; end > 0; end -= chunk) {
    const from = Math.max(0, end - chunk);
    rest = Buffer.concat([readRange(path, from, end), rest]);
    // 最前面那一行可能还差一截，留给下一块。在换行处切，不会把一个汉字切成两半
    const at = from ? rest.toString("latin1").search(start) : 0;
    if (at < 0) continue;
    yield rest.subarray(at);
    rest = rest.subarray(0, at);
  }
}

/** 给模型看的日志：一条最多这么长，合起来最多这么多字。脚本会把整段 JSON、报错堆栈写进日志，不截的话一次就能把会话撑爆 */
const MAX_ENTRY = 600, MAX_TOTAL = 16000;
/** entries 从新到旧。装不下时丢最旧的。 */
export function fitEntries(entries) {
  const kept = [];
  let left = MAX_TOTAL;
  for (const e of entries) {
    const message = e.message.length > MAX_ENTRY ? `${e.message.slice(0, MAX_ENTRY)}…（还有 ${e.message.length - MAX_ENTRY} 字）` : e.message;
    if ((left -= message.length + 80) < 0) break; // 80 是时间、等级这些字段
    kept.push({ ...e, message });
  }
  return kept;
}

export function createLogs(dir, { chunk } = {}) {
  const files = () => (existsSync(dir) ? readdirSync(dir).filter((f) => LOG_RE.test(f)).sort() : []);

  /** 一条一条往前给，新的在前。names 从早到晚；默认看最近两个文件，跨零点的任务会分在两个里 */
  function* back(names = files().slice(-2)) {
    for (const name of [...names].reverse())
      for (const bytes of linesBack(join(dir, name), { chunk, start: HEAD_START })) yield* parseLog(bytes.toString("utf8")).reverse();
  }

  /** 最新日志的末尾，供反复查询。 */
  function tail(bytes = 128 << 10) {
    const path = files().map((name) => join(dir, name)).pop();
    return path ? parseLog(readRange(path, Math.max(0, statSync(path).size - bytes)).toString("utf8")) : [];
  }

  /** 从现在起新写的日志：每次调用只读多出来的部分，返回到目前为止的全部。跨零点换了文件也接着读。 */
  function fromNow() {
    const first = files().pop(), none = Buffer.alloc(0);
    const seen = new Map(first ? [[first, { at: statSync(join(dir, first)).size, bytes: none }]] : []);
    return () => files().filter((f) => !first || f >= first).flatMap((f) => {
      const old = seen.get(f) ?? { at: 0, bytes: none }, more = readRange(join(dir, f), old.at);
      const bytes = Buffer.concat([old.bytes, more]);
      seen.set(f, { at: old.at + more.length, bytes });
      return parseLog(bytes.toString("utf8"));
    });
  }

  return { files, back, tail, fromNow };
}
