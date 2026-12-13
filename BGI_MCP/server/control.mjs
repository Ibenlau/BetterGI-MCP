// BetterGI 控制口客户端：当前用户的命名管道，普通权限即可连接，不弹 UAC。
// 帧格式：4 字节小端长度 + 1 字节类型（1 为 JSON）+ 内容，与 BetterGI 的 InstanceIpcProtocol 一致。
import { randomUUID } from "node:crypto";
import { connect } from "node:net";

const VERSION = 2;
const MAX_PAYLOAD = 1 << 20;

/** 管道不存在时为 "unavailable"；其余为 BetterGI 返回的错误码或 "timeout"、"denied"、"protocol"。 */
export class ControlError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export const controlPipe = (sid, lab) => `\\\\.\\pipe\\BetterGI${lab ? ".Lab" : ""}.v2.user-${sid}.control`;

function once(pipe, operation, data, timeout, signal) {
  return new Promise((ok, fail) => {
    if (signal?.aborted) return fail(new ControlError("aborted", "操作已取消"));
    const requestId = randomUUID();
    const socket = connect(pipe);
    let buffer = Buffer.alloc(0);
    const end = (error, value) => { clearTimeout(timer); signal?.removeEventListener("abort", abort); socket.destroy(); error ? fail(error) : ok(value); };
    const timer = setTimeout(() => end(new ControlError("timeout", `BetterGI 在 ${timeout / 1000} 秒内没有答复，操作结果未知`)), timeout);
    const abort = () => end(new ControlError("aborted", "操作已取消")); // 断开后 BetterGI 会立即停下动作并抬键
    signal?.addEventListener("abort", abort);
    socket.once("connect", () => {
      const payload = Buffer.from(JSON.stringify({ version: VERSION, requestId, operation, ...(data && { data }) }));
      const head = Buffer.alloc(5);
      head.writeUInt32LE(payload.length);
      head[4] = 1;
      socket.write(Buffer.concat([head, payload]));
    });
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length < 5) return;
      const length = buffer.readUInt32LE();
      if (length > MAX_PAYLOAD || buffer[4] !== 1) return end(new ControlError("protocol", "控制口答复格式不正确"));
      if (buffer.length < 5 + length) return;
      let reply;
      try { reply = JSON.parse(buffer.toString("utf8", 5, 5 + length)); } catch { return end(new ControlError("protocol", "控制口答复不是有效的 JSON")); }
      if (reply.requestId !== requestId) return end(new ControlError("protocol", "控制口答复与请求不匹配"));
      if (reply.success !== true) return end(new ControlError(reply.errorCode || "failed", reply.errorMessage || "BetterGI 拒绝了请求"));
      end(null, reply.data ?? {});
    });
    socket.once("error", (e) => end(
      e.code === "ENOENT" ? new ControlError("unavailable", "没有找到 BetterGI 控制口")
        : e.code === "EBUSY" ? new ControlError("busy_pipe", "BetterGI 控制口正忙")
          : e.code === "EACCES" || e.code === "EPERM" ? new ControlError("denied", "Windows 拒绝连接 BetterGI 控制口")
            : new ControlError("protocol", `控制口连接中断（${e.code}）`)));
    socket.once("close", () => end(new ControlError("protocol", "控制口没有答复就断开了")));
  });
}

/** 发送一个请求。只在请求还没送出时重试（管道正忙），不会重复执行操作。 */
export async function controlRequest(pipe, operation, data, timeout = 5000, signal = undefined) {
  for (let attempt = 0; ; attempt++) {
    try { return await once(pipe, operation, data, timeout, signal); }
    catch (e) {
      if (e.code !== "busy_pipe" || attempt >= 10) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}
