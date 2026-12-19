// 加新号，一次做完：（游戏开着、用户同意时）关游戏 → 清掉登录态 → 启动游戏 → 等用户自己扫码登录、进到游戏里 → 存下来。
// HoYoverse 版（登录态是文件夹，里面是游戏记住的所有号）不清：清了游戏的账号列表也会空，原来记住的号都要重新输密码。
// 所以开游戏会默认登着旧号。旧号先进了大世界也不算错，不存，继续等用户退出登录、换成要加的号（用户 2026-12-19 定）。
// 用户中途不想加了、把游戏关掉（没进游戏）就算取消：换回原来的号，马上返回，不干等。
// 进没进游戏看游戏日志：每 1.5 秒只读新写的部分。用户 2026-12-17 定：加号走这个流程，不靠游戏里的“退出登录”。
import { AccountError, DEFAULT_GAME, GAMES } from "./core.mjs";
import { unsavedLogin } from "./errors.mjs";

export const ENTERED_MARK = "OnPostEnterSceneRsp";

// sw：createSwitcher 的结果。deps：proc.running、gameLog.read(game, cursor) → {cursor, text}（cursor 为 null 时只返回当前末尾）、
// sleep、nowMs。onProgress(stage)：closing、launching、waiting、saving，给接入工具和小窗口显示进度。
// HoYoverse 版等待时是 waitingKeep，别的号先进了是 waitingOther
export async function addAccount(sw, deps, { biz, alias, update, forceClose = false, discardUnsaved = false,
  waitMs = 8 * 60_000, pollMs = 1500, onProgress = () => {} } = {}) {
  const gameBiz = biz ?? DEFAULT_GAME;
  const cur = await sw.current(gameBiz); // 区服不对在这里报错
  const g = GAMES[gameBiz];
  const keep = Boolean(g.loginDir);
  const { proc, gameLog } = deps;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const nowMs = deps.nowMs ?? Date.now;
  if (!gameLog) throw new AccountError("NOT_SUPPORTED", "这里读不到游戏日志，不能自动加号");

  // 先把能提前发现的问题都查完，免得关了游戏才报错
  const saved = await sw.list(gameBiz);
  const target = update && saved.find((a) => a.id === update || a.alias === update);
  if (update && !target) throw new AccountError("ACCOUNT_NOT_FOUND", `没有这个账号：${update}`);
  if (!update && alias && saved.some((a) => a.alias === alias)) throw new AccountError("ALIAS_TAKEN", `备注名“${alias}”已经有人用了`);
  if (["unsaved", "unsure"].includes(cur.state) && !discardUnsaved) {
    throw unsavedLogin(keep ? "打开游戏会先进它，分不清它是不是要加的号。" : "加号会清掉它，之后要重新扫码才能登回来。", cur.state === "unsure", { fingerprint: cur.fingerprint, detected_uid: cur.detected_uid });
  }
  // 两个区服不能同时开，另一个开着也要先关
  const open = [...(cur.is_game_running ? [gameBiz] : []), ...cur.other_running];
  if (open.length && !forceClose) {
    throw new AccountError("GAME_RUNNING", `${GAMES[open[0]].name}正在运行：加号要先关掉游戏。先问用户，同意了再带 --force-close`, { game_biz: open[0], pids: cur.pids });
  }
  const prev = cur.account ?? cur.expected ?? null; // expected：刚切到这个号、还没进过游戏

  // 取消或启动失败时换回原来的号（只在游戏关着时做）
  const restore = async (by) => {
    if (!prev || (await proc.running(g.process)).length) return null;
    try { await by.switchTo(prev.id, { biz: gameBiz, discardUnsaved: true }); return prev.alias; } catch { return null; }
  };

  let closed = null, cleared, cursor, launch;
  await sw.exclusive(async (x) => {
    if (open.length) onProgress("closing");
    for (const b of open) closed = await x.closeGame(b);
    cleared = await x.clear({ biz: gameBiz, discardUnsaved, keep });
    ({ cursor } = await gameLog.read(g, null)); // 游戏关着，旧日志已经写完；从末尾往后看
    onProgress("launching");
    try { launch = await x.launch({ biz: gameBiz }); } catch (e) {
      const restored = await restore(x);
      throw new AccountError(e.code ?? "INTERNAL", e.message, { ...(e.details ?? {}), restored });
    }
  });

  onProgress(keep ? "waitingKeep" : "waiting");
  const t0 = nowMs();
  let tail = "";
  const entered = async () => {
    const r = await gameLog.read(g, cursor);
    cursor = r.cursor;
    const seen = tail + r.text;
    tail = seen.slice(-ENTERED_MARK.length);
    return seen.includes(ENTERED_MARK);
  };
  // 进来的是不是要存的号，只有不清登录的区服才要分：已经存过的、用户说过不要存的、不是要覆盖的那个号，都不是。
  // 同一局里换号后，游戏写下 UID 的快慢没测准，所以连着两次认出来一样才算；进一次大世界最多认 7 次，认不准就不存、继续等
  let other = null, newUid, hit = null, left = 0;
  const wanted = async (again) => {
    if (!keep) return again;
    if (again) { left = 7; hit = null; }
    if (!left) return false;
    left--;
    const st = await sw.current(gameBiz);
    const uid = st.account?.uid ?? st.detected_uid ?? null;
    newUid = st.state === "unsaved" ? uid : undefined;
    const yes = st.account ? st.account.id === target?.id : Boolean(newUid && newUid !== cur.detected_uid && (!target?.uid || newUid === target.uid));
    const who = st.account?.alias ?? uid, same = who && who === hit;
    hit = who;
    if (yes) return same;
    if (same && who !== other) { other = who; onProgress("waitingOther"); }
    return false;
  };
  const otherNote = () => (other ? { entered_other: other } : {});
  for (;;) {
    await sleep(pollMs);
    if (await wanted(await entered())) break;
    if (!(await proc.running(g.process)).length) {
      const late = await entered(); // 退出前刚好写进去的
      if (await wanted(late) || (keep && await wanted(false))) break;
      const restored = await restore(sw);
      return { added: false, cancelled: true, note: other ? "游戏关掉了，没等到要加的号进游戏，没加号" : "游戏关掉了，没进到游戏里，没加号", ...otherNote(), restored, cleared, closed, launch };
    }
    if (nowMs() - t0 > waitMs) {
      return { added: false, timed_out: true, note: `等了 ${Math.round(waitMs / 60_000)} 分钟，${other ? "进游戏的是别的号" : "还没进到游戏里"}，没加号。游戏还开着：登录要加的号、进到游戏里后可以直接保存当前登录，或者关掉游戏`, ...otherNote(), cleared, closed, launch };
    }
  }

  onProgress("saving");
  // 等登录态写好、游戏记下 UID（最多约 10 秒）
  for (let i = 0; i < 7 && !keep; i++) {
    const st = await sw.current(gameBiz);
    if (st.state === "matched" || (st.state !== "empty" && st.detected_uid)) break;
    await sleep(pollMs);
  }
  const r = await sw.capture({ biz: gameBiz, alias, update, inWorld: true, expectUid: newUid });
  return { added: true, ...r, cleared, closed, launch, waited_seconds: Math.round((nowMs() - t0) / 1000) };
}
