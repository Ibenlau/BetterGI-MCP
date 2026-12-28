// 绕圈的提醒：画面一直在变，每一步都“起作用”，但离任务目标没有更近，stall.mjs 那种数法看不出来。
// 只提醒，不拦：绕山路会先变远，任务栏的距离也可能认错。
/** 换位置的动作，只看这些 */
const TRAVEL = new Set(["move", "follow_guide", "teleport", "act_sequence"]);
/** 走了这么多次还没有更近。一次最多走几秒，绕路要好几次，所以给得宽 */
const FAR_MOVES = 8;
/** 近了这么多米才算更近，任务栏的数字会来回跳一两米 */
const NEARER_M = 3;
/** 离目标这么近就是在找人、找东西，来回走是正常的 */
const NEAR_M = 10;
/** 一下子远了这么多，不是走出来的：是点地图传送走了，近不近要从新地方比起 */
const JUMP_M = 60;
/** 这么久以内，传送到同一个地方、爬上去又下来的次数 */
const WINDOW_MS = 10 * 60_000;
const REPEATS = 3;

/**
 * 是不是同一个任务。识别每次会差一点：末尾的省略号时有时无（2026-12-28 实机），长名字也可能认错一两个字。
 * 去掉标点后，按位置比前面一段，七成一样就算
 */
function isSameQuest(a, b) {
  const [x, y] = [a, b].map((s) => [...s.replace(/[^\p{L}\p{N}]/gu, "")]), length = Math.min(x.length, y.length);
  return length > 0 && x.slice(0, length).filter((c, i) => c === y[i]).length >= length * 0.7;
}

/**
 * 离目标更近了，或任务换了，就全部重新数；说过一次的也重新数，免得后面每一步都说。
 * @param {() => number} now 只给测试换
 * @returns {(name: string, result: object) => string | null} 每次动作做完时叫一次
 */
export function createCircleWatch(now = Date.now) {
  let quest = null, best = Infinity, last = Infinity, moves = 0, wasClimbing = false, climbs = [], teleports = new Map();
  const reset = () => { moves = 0; climbs = []; teleports = new Map(); };
  const add = (times, time) => [...times.filter((t) => time - t < WINDOW_MS), time];

  return (name, result) => {
    if (!TRAVEL.has(name)) return null;
    const time = now(), { distanceM: distance, to } = result;
    const isClimbing = result.motion === "climb", isNewClimb = isClimbing && !wasClimbing;
    wasClimbing = isClimbing;
    if (result.quest && !(quest && isSameQuest(result.quest, quest))) {
      quest = result.quest;
      best = last = Infinity;
      reset();
    }
    if (typeof distance === "number") {
      if (distance <= NEAR_M || distance <= best - NEARER_M) {
        best = Math.min(best, distance);
        reset();
      } else if (distance > last + JUMP_M) {
        best = distance;
        moves = 0;
      } else moves++;
      last = distance;
    }

    if (name === "teleport" && result.completed && to) {
      teleports.set(to, add(teleports.get(to) ?? [], time));
      if (teleports.get(to).length >= REPEATS) {
        teleports.delete(to);
        return `10 分钟内第 ${REPEATS} 次传送到“${to}”。从这里走多半不通：open map 看目标旁边有没有别的锚点，或换个方向出发`;
      }
    }
    if (isNewClimb) {
      climbs = add(climbs, time);
      if (climbs.length >= REPEATS) {
        climbs = [];
        return `短时间里第 ${REPEATS} 次爬上墙又下来。不要再正对着它走：look 左右各看一眼，朝看得到地平线、开阔的那边绕，或 open map 找高处的锚点`;
      }
    }
    if (moves >= FAR_MOVES) {
      moves = 0;
      return `又走了 ${FAR_MOVES} 次，离任务目标还有 ${distance} 米，没有比之前的 ${best} 米更近，多半在绕圈：用 follow_guide 的 lookOnly 看路从哪边开始，或 open map 找更近的锚点。本来就不是去那里的不用管`;
    }
    return null;
  };
}
