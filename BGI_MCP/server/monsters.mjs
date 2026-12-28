// 打怪拿材料要用的对照和计算：哪种怪掉什么、多久刷新、几阶怎么折算、几位作者的路线怎么去重。只算不跑，跑在 scripts.mjs。
// 掉落表和刷新时间取自官方脚本库的“背包材料统计”（作者吉吉喵，assets/Monster-Materials.txt、materialsCD/掉落.txt，2.77 版）。
// 是社区整理的，没有逐项实测；游戏出了新怪，照那两个文件补。
import { basename, sep } from "node:path";

/** 每行一种怪：名称（几种怪掉一样的用 / 隔开），后面是从低到高三阶材料 */
const DROPS = {
  "12小时": `
丘丘人 破损的面具 污秽的面具 不祥的面具
丘丘萨满 导能绘卷 封魔绘卷 禁咒绘卷
丘丘人射手 锐利的箭簇 牢固的箭簇 历战的箭簇
愚人众先遣队 新兵的徽记 士官的徽记 尉官的徽记
愚人众特辖队 磨损的执凭 精致的执凭 霜镌的执凭
盗宝团 寻宝鸦印 藏银鸦印 攫金鸦印
野伏众/海乱鬼 破旧的刀镡 影打刀镡 名刀镡
镀金旅团 褪色红绸 镶边红绸 织金红绸
部族龙形武士 卫从的木哨 战士的铁哨 龙冠武士的金哨
发条机关 啮合齿轮 机关正齿轮 奇械机芯齿轮
巡陆艇 毁损机轴 精制机轴 加固机轴
史莱姆 史莱姆凝液 史莱姆原浆 史莱姆清
骗骗花 骗骗花蜜 微光花蜜 原素花蜜
飘浮灵 浮游干核 浮游幽核 浮游晶化核
蕈兽 蕈兽孢子 荧光孢粉 孢囊晶尘
蕈兽 失活菌核 休眠菌核 茁壮菌核
原海异种 异海凝珠 异海之块 异色结晶石
纳塔龙众 稚嫩的尖齿 老练的坚齿 横行霸者的利齿`,
  "每1天4点": `
丘丘暴徒/丘丘王 沉重号角 黑铜号角 黑晶号角
丘丘游侠 来自何处的待放之花 何人所珍藏之花 漫游者的盛放之花
萤术士 雾虚灯芯 雾虚草囊 雾虚花粉
债务处理人 特工祭刀 猎兵祭刀 督察长祭刀
冬国仕女 黯淡棱镜 水晶棱镜 偏光棱镜
愚人众风役人 老旧的役人怀表 役人的制式怀表 役人的时时刻刻
黑蛇众/黯色空壳 晦暗刻像 夤夜刻像 幽邃刻像
遗迹守卫/遗迹猎者 混沌装置 混沌回路 混沌炉心
元能构装体 混浊棱晶 破缺棱晶 辉光棱晶
遗迹机兵 混沌机关 混沌枢纽 混沌真眼
遗迹龙兽 混沌锚栓 混沌模块 混沌容器
秘源机兵 秘源轴 秘源机鞘 秘源真芯
辖域守护者 失色的焰剑 残失的焰剑 宝饰的焰剑
秘源统辖阵列/先驱秘源统辖阵列 残损的月铁 空竭的月铁 无秽的月铁
浊水幻灵 浊水的一滴 浊水的一掬 初生的浊水幻灵
隙境原体 隙间之核 外世突触 异界生命核
魔像禁卫 残毁的剑柄 裂断的剑柄 未熄的剑柄
大灵显化身 意志破碎的残片 意志明晰的寄偶 意志巡游的符像
熔岩游像 聚燃的石块 聚燃的命种 聚燃的游像眼
龙蜥 脆弱的骨片 结实的骨片 石化的骨片
圣骸兽 残毁的横脊 密固的横脊 锲纹的横脊
玄文兽 羽状鳍翅 月色鳍翅 渊光鳍翅
炉壳山鼬 冷裂壳块 蕴热的背壳 明燃的棱状壳
蕴光异兽 失光块骨 稀光遗骼 繁光躯外骸
深渊法师/深渊使徒 地脉的旧枝 地脉的枯叶 地脉的新芽
兽境群狼 隐兽利爪 隐兽指爪 隐兽鬼爪
深邃拟覆叶 折光的胚芽 迷光的蜷叶之心 惑光的阔叶
荒野狂猎 幽雾片甲 幽雾兜盔 幽雾化形
霜夜灵嗣 霜夜的煌荣 霜夜的柔辉 霜夜的残照
深黯钓客 深黯的钩喙 深黯的怪核 深黯的裂眼
荒野树妖 灵生空根 灵生分蘖节 灵生盘枝心
兽怪暴徒 沉积残片 沉积结块 沉积增生物
异种合成魔兽 嵌合种 并生嵌合胞 源生嵌合体
肌生晶石的妖精 幻造萤屑 幻造裂晶 幻造晶鳞石
无智的凝冰体 雪结片心 雪结镜心 雪结无明心`,
};
/** 路线文件夹的名称和表里不同的。没有专打丘丘人的路线，射手、萨满、大块头也掉面具，借用它们的 */
const FOLDERS = { 丘丘人射手: "丘丘人射手/丘丘人", 丘丘萨满: "丘丘萨满/丘丘人", 丘丘王: "丘丘王/丘丘人", 兽境之狼: "兽境群狼", 小型深海龙蜥: "龙蜥", 雷火大蕈: "失活菌核", 纳塔龙众和部族龙形武士: "纳塔龙众/部族龙形武士" };
/** 这些不是普通队伍该去打的，或作者标了用不了 */
const SKIPPED = /地方传奇|暂不可用/;
/** 两处战斗离得比这近，打的就是同一群怪 */
const SAME_SPOT = 80;

const MONSTERS = Object.entries(DROPS).flatMap(([rule, text]) => text.trim().split("\n").map((line) => {
  const [names, ...drops] = line.split(" ");
  return { names: names.split("/"), drops, rule };
}));

/** 按怪物名或任一阶材料名找。tier 是第几阶（0 起），给的是怪物名时为 null */
export function findMonster(name) {
  const monster = MONSTERS.find((m) => m.drops.includes(name)) ?? MONSTERS.find((m) => m.names.includes(name)) ?? MONSTERS.find((m) => (FOLDERS[name] ?? "").split("/").some((x) => m.names.includes(x) || m.drops.includes(x)));
  return monster ? { ...monster, tier: monster.drops.includes(name) ? monster.drops.indexOf(name) : null } : null;
}

/** 这条路线打的是哪几种怪，看它在哪个文件夹。文件夹名后面可能带 @作者 */
export function monstersOf(path) {
  const folders = path.split(sep).slice(0, -1).map((x) => x.split("@")[0]);
  // 蕈兽有两行，掉的不一样：文件夹“蕈兽”算第一行，“雷火大蕈”算第二行
  return SKIPPED.test(path) ? [] : [...new Set(folders.flatMap((x) => (FOLDERS[x] ?? x).split("/")).map((x) => MONSTERS.find((m) => m.names.includes(x) || m.drops.includes(x))).filter(Boolean))];
}

/**
 * 各阶的数量合起来算几个。要的是某一阶：低阶按 3 个合 1 个往上折，高阶不能往下拆，不算。要的是某种怪：几阶加在一起。
 * @param {number[]} each 从低到高三阶各有几个 @param {number|null} tier 要第几阶
 */
export const worth = (each, tier) => (tier === null ? each.reduce((a, b) => a + b, 0) : each.slice(0, tier + 1).reduce((low, n) => Math.floor(low / 3) + n, 0));

/** 两条路线多半打的是同一群怪：一半以上的战斗点，别的路线刚打过。@param {{map: string, fights: number[][]}[]} taken 刚打过、还没刷新的 */
export const isTaken = (route, taken) => {
  const near = ([x, y]) => taken.some((t) => t.map === route.map && t.fights.some(([a, b]) => Math.hypot(x - a, y - b) < SAME_SPOT));
  return route.fights.length > 0 && route.fights.filter(near).length * 2 >= route.fights.length;
};

/** 怪多的先跑。文件名里的“几只”写法太多，有的还没写，看战斗点有几处更可靠 */
export const byFights = (a, b) => b.fights.length - a.fights.length || basename(a.path).localeCompare(basename(b.path), "zh", { numeric: true });

/**
 * 挑下一条打怪路线：一条路线中途不会停，挑战斗点刚好够的最短一条，都不够就挑最多的。
 * 2026-12-28 实机：只要 12 个面具，去了有 36 处战斗点的，要跑半小时多。
 * @param {{fights: number[][]}[]} routes 已按 byFights 排好 @param {number} gap 还差几个 @param {number|null} tier 要第几阶
 * @param {number|null} perFight 前面跑下来平均每处得几个，没跑过为 null：先当每处掉一个最低阶的
 */
export const pickFights = (routes, gap, tier, perFight = null) => {
  const need = Math.ceil(gap / (perFight || 1 / 3 ** (tier ?? 0)));
  return routes.findLast((r) => r.fights.length >= need) ?? routes[0];
};
