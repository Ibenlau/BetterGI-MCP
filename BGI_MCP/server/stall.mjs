// 原地打转的提醒：连着几步都有证据说明没起作用，就在结果最前面说一声。
// 只提醒，不拦：看得到画面的是模型，识别也可能认错。没有证据的重复（连着攻击、翻页、往前走）不算。
// 一直在动却没有离目标更近的，由 circling.mjs 看。
import { createCircleWatch } from "./circling.mjs";

/** 同一个动作、同样的参数，连着没起作用这么多次 */
const SAME = 5;
/** 换着花样试，但连着没一次起作用。只算动作，报错各有各的原因，不混在一起数 */
const ANY = 8;

/** 这一步有没有起作用。看不出来为 null */
function worked(result, error) {
  if (error || result.changed === false || result.switched === false || result.viewStill === true) return false;
  return result.changed || result.switched || result.viewStill === false ? true : null;
}

/** @param {() => number} now 只给测试换 */
export function createStallWatch(now) {
  const circling = createCircleWatch(now);
  let last = null, same = 0, any = 0;
  return {
    /**
     * 每次工具调用结束时叫一次，返回要提醒的话，不用提醒时返回 null。
     * @param {object} result 动作的结果，motion 是做完时在爬还是在滑翔；不是动作的不给，看画面、查进度夹在中间不打断计数
     * @param {Error} error 报错时给
     */
    check(name, args, result, error) {
      if (!result && !error) return null;
      const circle = result && circling(name, result), ok = worked(result ?? {}, error);
      if (ok !== false) { last = null; same = 0; if (ok) any = 0; return circle ? `【原地打转】${circle}` : null; }
      const key = JSON.stringify([name, args, error?.message]);
      same = key === last ? same + 1 : 1;
      last = key;
      if (!error) any++;
      if (same < SAME && (error || any < ANY)) return circle ? `【原地打转】${circle}` : null; // circling 说过就重新数，这里不说就丢了
      return `【原地打转】${same >= SAME ? `${name} 用同样的参数连着做了 ${same} 次，` : `连着 ${any} 步，`}每次都没起作用${error ? "，报的是同一个错" : ""}。不要再这样重复：先看清现在的画面，再换办法（换站位或方向、绕开、teleport 到附近重来，或用 find_scripts 找现成脚本）。再不行就按 attended 请用户接管，或停在安全处说明`;
    },
  };
}
