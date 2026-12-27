// 启动一个配置组：BetterGI 没开就先打开，再经控制口启动，等到看见它在运行。
// 从收到请求到看见它运行，全程只有一个取消标记，每次发请求前都看它，所以什么时候喊停都算数。

/** 打开 BetterGI 之后，这几种连不上是还没启动完 */
const STARTING_UP = ["unavailable", "timeout", "busy_pipe", "protocol"];
/** 请求发出去了，但不知道 BetterGI 收没收到 */
const UNKNOWN = ["timeout", "protocol"];

/**
 * ask(operation, data, timeout) 向 BetterGI 的控制口发请求；launch(args) 打开 BetterGI；
 * hasControlPort() 这份 BetterGI 带不带控制口，没打开时也要能答；inTurn(work) 排队，启动和停止不能同时做。
 */
export function createGroupStarter({ ask, launch, hasControlPort, inTurn, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  // 还没答复的启动，排着队的也在内。running：轮到它了；sent：请求可能已经被 BetterGI 接受，要停就得让 BetterGI 停；
  // launched：官方版的打开命令已经带着配置组发出去，撤不回来
  const active = new Set();

  /**
   * prepare() 检查能不能启动，返回 { connected, evidence }：BetterGI 是不是已经连得上；evidence(state) 判断是否已经启动，见 startEvidence。
   * signal 是客户端的取消：按了停止或关掉了客户端，之后就不能再启动。已经启动了的照常跑，和跑路线一样。
   */
  async function start(name, waitSeconds, prepare, signal) {
    const mine = { cancelled: false, running: false, sent: false, launched: false };
    const abort = () => { mine.cancelled = true; };
    active.add(mine);
    signal?.addEventListener("abort", abort);
    if (signal?.aborted) abort();
    const work = inTurn(() => { mine.running = true; return go(name, waitSeconds, prepare, mine); });
    mine.settled = work.catch(() => {});
    try { return await work; }
    finally { active.delete(mine); signal?.removeEventListener("abort", abort); }
  }

  async function go(name, waitSeconds, prepare, mine) {
    if (mine.cancelled) return { confirmed: false, cancelled: true, message: "已取消，调度组没有启动" };
    const { connected, evidence } = await prepare();
    const deadline = Date.now() + waitSeconds * 1000;
    const mode = connected ? "控制口" : "冷启动";
    const viaControl = connected || hasControlPort();
    const cancelled = () => ({ confirmed: false, cancelled: true, mode,
      message: mine.sent ? "已取消。启动请求已经发给 BetterGI，停没停下以 bgi_cancel_task 的结果为准" : `已取消，调度组没有启动${connected ? "" : "。BetterGI 可能已经打开"}` });

    if (mine.cancelled) return cancelled();
    if (!viaControl) { mine.sent = mine.launched = true; await launch(["--startGroups", name]); }
    else if (!connected && !await open(deadline, mine)) return mine.cancelled ? cancelled() : {
      confirmed: false, mode,
      message: `已经去打开 BetterGI，但 ${waitSeconds} 秒内还连不上它，调度组没有启动。可能在等用户确认 UAC，或还在加载。请稍后用 bgi_status 查看，control 变成“可用”后再启动一次；一直不可用，请用户看看 BetterGI 有没有弹窗。`,
    };
    if (viaControl && !await request(name, deadline, mine)) return cancelled();

    do {
      await sleep(500);
      if (mine.cancelled) return cancelled();
      const r = evidence(await ask("status", undefined, 3000).catch(() => null));
      if (r?.failed) throw new Error(r.failed);
      if (r) return { confirmed: true, mode, ...r };
    } while (Date.now() < deadline);
    return {
      confirmed: false, mode,
      message: `${viaControl ? "BetterGI 已接受请求" : "启动命令已发出"}，但 ${waitSeconds} 秒内没有看到该调度组在运行，日志里也没有它的加载记录。${viaControl ? "可能正在启动游戏，或等待进入主界面" : "可能在等 UAC 确认，或正在启动游戏"}。请稍后用 bgi_status 核实，不要直接重试。`,
    };
  }

  /**
   * 打开 BetterGI，等它的控制口能用。被取消或到时间还连不上时返回 false。
   * 不用 --startGroups 带着配置组打开：那样 BetterGI 当成用户自己启动的，F12 急停停不下它，等待期间也取消不了。官方版没有控制口，只能那样。
   */
  async function open(deadline, mine) {
    await launch([]);
    while (!mine.cancelled && Date.now() < deadline) {
      await sleep(500);
      try { await ask("status", undefined, 3000); return true; }
      catch (e) { if (!STARTING_UP.includes(e.code)) throw e; }
    }
    return false;
  }

  /** 让 BetterGI 启动配置组，被取消时返回 false。刚打开时界面可能还没准备好，这时它没有执行，可以再试。 */
  async function request(name, deadline, mine) {
    while (!mine.cancelled) {
      try {
        await ask("group.run", { name }, 15000);
        mine.sent = true;
        return true;
      } catch (e) {
        mine.sent = UNKNOWN.includes(e.code);
        if (e.code !== "not_ready" || Date.now() >= deadline) throw e;
      }
      await sleep(500);
    }
    return false;
  }

  /**
   * 取消所有还没启动完的，排着队的也算。withdrawn：有启动被撤回，它们不会再运行；
   * launched：有打开命令已经带着配置组发出去，撤不回来。其余已经发出去的，要由 BetterGI 来停。
   */
  async function cancel() {
    const all = [...active];
    for (const x of all) x.cancelled = true;
    // 等正在做的那个真的收手，或者那一次请求有了结果。排队的轮到时自己会看标记，不用等
    await Promise.all(all.map((x) => (x.running && !x.sent ? x.settled : null)));
    return { withdrawn: all.some((x) => !x.sent), launched: all.some((x) => x.launched) };
  }

  return { start, cancel, isStarting: () => [...active].some((x) => !x.cancelled) };
}
