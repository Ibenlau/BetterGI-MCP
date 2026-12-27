// 血条变红，或没换人却换了角色时提醒一声。画面上只是小小的变化，模型看到了也可能不当回事，接着爬、接着走，最后全队倒下。
// 只提醒，不拦：编号和血条都可能认错。
/** 隔了这么久才看到换了人，多半是用户自己换的 */
const RECENT_MS = 30000;

export function createHealthWatch(now = Date.now) {
  let last = null;
  return {
    /** 中间跑过脚本之类，上一次看到的就不作数了 */
    reset() { last = null; },
    /**
     * @param {object} state 画面里读出的状态
     * @param {boolean} swaps 这个动作本来就会换人
     */
    check({ activeCharacter: slot, lowHealth = false }, swaps) {
      if (!slot) return []; // 在界面、过场里看不到，留着上一次的
      const before = last, warnings = [];
      last = { slot, lowHealth, at: now() };
      const changed = before && before.slot !== slot && last.at - before.at < RECENT_MS;
      if (changed && !swaps) warnings.push(`出战角色从 ${before.slot} 号变成了 ${slot} 号，这一步并没有换人：${before.slot} 号可能摔倒或被打倒了，附近可能有敌人。先看清画面，倒下了就 teleport statue 复活`);
      if (lowHealth && (!before?.lowHealth || changed)) warnings.push("出战角色的血条已经变红，再摔一次、挨一下就可能倒下。能传送就先 teleport statue 回血，再接着做");
      return warnings;
    },
  };
}
