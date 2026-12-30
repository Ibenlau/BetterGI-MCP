// 采集路线的计算：多久刷新、文件名里标了几个、下一批跑哪几条。只算不跑，跑在 scripts.mjs。
// 刷新时间表取自社区脚本“带CD管理和目标设定的自动采集”（作者 Ayaka-Main）。

/** 一批最多连跑几条。太多的话，采够了也停不下来，中途取消时没数的也多 */
const MAX_BATCH = 5;
export const DEFAULT_REFRESH = "46小时";
export const REFRESH = Object.fromEntries(Object.entries({
  "12小时": "「冷鲜肉」 发光髓 蝴蝶翅膀 晶蝶 晶核 鳗肉 螃蟹 禽肉 青蛙 鳅鳅宝玉 神秘的肉 兽肉 蜥蜴尾巴 鱼肉",
  "24小时": "沉玉仙茗 风息花",
  "每2天0点": "白铁块 电气水晶 星银矿石",
  "46小时": "奇异的「牙齿」 烈焰花花蕊 冰雾花花朵",
  "每3天0点": "萃凝晶 虹滴晶 水晶块 紫晶块 魔晶块 毗波耶",
  "每1天0点": "白灵果 白萝卜 薄荷 澄晶实 墩墩桃 海草 寒涌石 红果果菇 胡萝卜 金鱼草 堇瓜 烬芯花 久雨莲 颗粒果 苦种 莲蓬 马尾 蘑菇 茉洁草 鸟蛋 树莓 松果 松茸 宿影花 甜甜花 铁块 汐藻 夏槲果 香辛果 须弥蔷薇 枣椰 竹笋 红甜菜 冰星果 雪球花 冰醋栗 笼酸浆 幽光萤石 泡泡桔 苹果 日落果 星蕈 烛伞蘑菇",
}).flatMap(([rule, names]) => names.split(" ").map((name) => [name, rule])));

/** 上次采集之后的刷新时刻。offset 是服务器时区相对 UTC 的分钟数。 */
export function refreshAt(rule, last, offset) {
  const hours = rule.match(/^(\d+)小时$/);
  if (hours) return last + hours[1] * 3600e3;
  const [, days, hour] = rule.match(/^每(\d+)天(\d+)点$/);
  const shift = offset * 60e3;
  let next = Math.floor((last + shift) / 86400e3) * 86400e3 + hour * 3600e3 - shift;
  while (next <= last) next += days * 86400e3;
  return next;
}

/** 文件名里标的数量，例如“01-绝云椒椒-石门-21个”。没标为 null。 */
export function labelledCount(name, material) {
  const at = material ? name.indexOf(material) : -1;
  // 一条路线有两种材料时，各自的数量写在各自的名称后面
  const m = name.slice(Math.max(at, 0)).match(/(?:(\d+)[x×])?(\d+)\s*[个只朵株颗块]/);
  return m ? Number(m[1] ?? 1) * Number(m[2]) : null;
}

/** 挑下一条：先选标注数量够缺口里最小的；都不够就选最多的；都没标就按文件顺序。 */
export function pickRoute(routes, gap) {
  const labelled = routes.filter((r) => r.count !== null);
  const enough = labelled.filter((r) => r.count >= gap);
  const best = (list, better) => list.reduce((a, b) => (better(b.count, a.count) ? b : a));
  if (enough.length) return best(enough, (a, b) => a < b);
  return labelled.length ? best(labelled, (a, b) => a > b) : routes[0];
}

/**
 * 挑一批连着跑的路线，预计正好补上缺口：数一次背包要十几秒，缺得多时不必每条都数。
 * 估不出产量的路线单独跑，数过之后才知道平均能采多少。
 * @param {number|null} average 没标数量的路线按这个估，是这次采集里平均每条的实际产出
 */
export function pickBatch(routes, gap, average) {
  const rest = [...routes], batch = [];
  while (rest.length && gap > 0 && batch.length < MAX_BATCH) {
    const route = pickRoute(rest, gap), expected = route.count ?? average;
    if (!(expected > 0)) return batch.length ? batch : [route];
    batch.push(...rest.splice(rest.indexOf(route), 1));
    gap -= expected;
  }
  return batch;
}
