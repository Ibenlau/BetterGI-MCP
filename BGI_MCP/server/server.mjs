#!/usr/bin/env node
// BetterGI MCP 服务端（stdio，JSON-RPC 2.0，每行一条消息）。零第三方依赖。
// 用法：node server.mjs --bgi-root <BetterGI 目录> [--profile full|compact|mini] [--image-mode inline|small|file|off] [--lab]
// --profile compact 少给几个工具、说明更短，给工具有上限的客户端用；mini 只留 16 个，给小模型用，见 profile.mjs。默认 full。
// --image-mode 画面怎么给模型：直接附上、附小图、存成文件只给路径、不给，见 images.mjs。默认 inline。
// --lab 仅供开发：连接并启动处于隔离模式的 BetterGI。
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { createBgi, findRoot } from "./bgi.mjs";
import { createImages, IMAGE_MODES } from "./images.mjs";
import { instructionsFor } from "./instructions.mjs";
import { clearReplaced } from "./leftovers.mjs";
import { listResources, manual, readResource, TOPICS, topicsWithout } from "./manuals.mjs";
import { fixFor } from "./problems.mjs";
import { compactTools, HIDDEN, miniTools, PROFILES } from "./profile.mjs";
import { needsLook } from "./script-ending.mjs";
import { createSessionStats } from "./session-stats.mjs";
import { createStallWatch } from "./stall.mjs";

const VERSION = "0.15.0";
const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const { values } = parseArgs({ options: { "bgi-root": { type: "string" }, profile: { type: "string", default: "full" }, "image-mode": { type: "string", default: "inline" }, lab: { type: "boolean", default: false } } });
for (const [name, all] of [["profile", PROFILES], ["image-mode", IMAGE_MODES]]) {
  if (all.includes(values[name])) continue;
  console.error(`--${name} 只能是 ${all.join("、")}，不认识“${values[name]}”`);
  process.exit(2);
}
const COMPACT = values.profile === "compact", MINI = values.profile === "mini";
const images = createImages(values["image-mode"]);

let bgi;
const getBgi = () => (bgi ??= createBgi(findRoot(values["bgi-root"]), { lab: values.lab, compact: COMPACT || MINI, images }));
/** 只在本机记次数，用户反馈问题时确认过才发出去 */
const stats = createSessionStats({ root: () => findRoot(values["bgi-root"]), profile: values.profile, imageMode: values["image-mode"], server: VERSION });
const stall = createStallWatch();
let endShown = null; // 停下时已经附过画面的那一次运行

const text = (v) => ({ content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v) }] });
const REGION = {
  type: "array", items: { type: "integer" }, minItems: 4, maxItems: 4,
  description: "只看一块并放大：[左, 上, 右, 下]，边长至少 20",
};
const seen = ({ image, mimeType, info }) => ({ content: [{ type: "image", data: image, mimeType }, { type: "text", text: JSON.stringify(info) }] });

// 客户端拿它决定要不要弹确认。只写和 MCP 默认值不同的，省上下文
const READ = { readOnlyHint: true };
const HAND = { destructiveHint: false };
const PLAY = undefined; // 不写就是默认：客户端按“可能有破坏性”处理

const COORDINATE = { type: "integer" }; // 范围由控制口检查
const HOLD = { type: "number", minimum: 0.1, maximum: 5, description: "按住秒数，不填为点按" };
const LABELS = { after: "动作之后", elemental_sight: "元素视野中", before_release: "射出前（仍在瞄准）", after_shot: "射出后", around: "环顾：六格依次向右转 60 度，镜头已转回原来的方向，格子里的位置不能当坐标用", clock: "时钟页，点确认之前", guide: "从头顶往下看：圈和箭头是认到的路线，左下是放大的小地图。镜头已经回正，图上的坐标不能用" };

/** 动作工具：做完后附上新画面。completed 只表示输入已发出，是否生效要看画面和其余字段。 */
const hand = (name, description, props = {}, required = [], toAction = (a) => a) => ({
  name, description, props, required, annotations: HAND, checkedByBetterGI: true,
  run: async (bgi, args, signal) => {
    const action = { kind: name, ...toAction(args) };
    const { result, frames } = await bgi.act(action, signal);
    stats.acted(action, result);
    return { action: { ...result, motion: frames.at(-1)?.info.motion }, content: [
      { type: "text", text: JSON.stringify(result) },
      ...frames.flatMap(({ label, image, mimeType, info }) => [
        { type: "image", data: image, mimeType }, { type: "text", text: JSON.stringify({ when: LABELS[label] ?? label, ...info }) }]),
    ] };
  },
});

const PARTY = { type: "string", minLength: 1, description: "先切换到的队伍名称" };

// 每次开会话都要把下面的描述全部发给模型，总量有上限（见 test-protocol.mjs）。
// 这里只写什么时候用、红线和看不出来的坑；格式和细则写在 manuals.mjs，几个工具都要守的规矩写在 instructions.mjs。

// 有现成脚本时优先用它们；后面的“眼睛”和“手”留给没有脚本的情况
const SCRIPT_TOOLS = [
  {
    name: "get_manual",
    description: "读用法手册：handoff 脚本停下后怎么接着做；ai_script AI 脚本步骤格式和运行结果；recording 自动录制；sequence 各动作的细则、返回字段和连着做。",
    annotations: READ, props: { topic: { type: "string", enum: TOPICS } }, required: ["topic"], noBgi: true,
    run: async (_, { topic }) => text(manual(topic, ABSENT)),
  },
  {
    name: "find_scripts",
    description: "查已安装的路线、JS 脚本和存过的 AI 脚本。needs 是需要的角色，notRefreshed 是还没刷新的条数，aiScripts 的 run 是交给 run_script 的名称。",
    annotations: READ,
    props: { query: { type: "string", minLength: 1, description: "简体中文的材料、怪物、地区、任务或作者名，空格隔开的词要同时满足" } }, required: ["query"],
    run: async (bgi, a) => text(await bgi.scripts.find(a)),
  },
  {
    name: "gather",
    description: "按数量采材料，或打怪拿掉落，够了就停，可能多几个。操控角色几分钟到几十分钟，仅在用户要材料时用。立即返回，用 script_status 看进度，bgi_cancel_task 取消；期间不要用动作工具。",
    annotations: PLAY,
    props: {
      material: { type: "string", minLength: 1, description: "材料或怪物的简体中文全名" },
      amount: { type: "integer", minimum: 1, maximum: 9999, description: "新采多少个。用户说总数时先 count_items 再减" },
      party: PARTY,
      variant: { type: "string", description: "只用名称带这几个字的路线" },
      ignoreCd: { type: "boolean", description: "不管刷没刷新，去别人世界时用" },
    },
    required: ["material", "amount"],
    run: async (bgi, a) => { await bgi.scripts.startGather(a); return text(await bgi.scripts.status()); },
  },
  {
    name: "run_script",
    description: "运行一条路线、一个 JS 脚本或 AI 脚本。操控角色，仅在用户要求的事需要时用。立即返回，看进度和取消同 gather。AI 脚本是盲做的，先 observe 确认站位、朝向和它的 description 一致。",
    annotations: PLAY,
    props: {
      name: { type: "string", minLength: 1, description: "路线写文件夹加文件名，JS 脚本写 folder，AI 脚本写 ai:名称" },
      settings: { type: "object", description: "JS 脚本的设置，见 find_scripts，勾选类给文字数组" },
      party: PARTY,
      fromStep: { type: "integer", minimum: 1, maximum: 100, description: "AI 脚本交接或失败后，填 resumeFrom 接着跑" },
    },
    required: ["name"],
    run: async (bgi, a) => { await bgi.scripts.startScript(a); return text(await bgi.scripts.status()); },
  },
  {
    name: "save_script",
    description: "把一串动作存成 AI 脚本，只保存，不操控角色。写脚本前先调 get_manual('ai_script') 查步骤格式，并用 find_scripts 查有没有现成的。同名覆盖，旧的先备份，位置在 backup。同一个脚本改了 3 次还跑不通就停手，不要退出挑战重进来刷次数。",
    annotations: PLAY,
    props: {
      name: { type: "string", minLength: 1, description: "也是文件名" },
      description: { type: "string", description: "在哪里、起始状态（站位、朝向、出战角色）、做完的结果" },
      steps: { type: "array", items: { type: "object" }, minItems: 1, maxItems: 100 },
      commands: { type: "object" },
      paths: { type: "object" },
      images: { type: "object", description: "{名称: [左, 上, 右, 下]}，从当前画面裁，最多 10 张" },
    },
    required: ["name", "description", "steps"], checkedByBetterGI: true,
    run: async (bgi, a) => {
      const { preview, ...saved } = await bgi.scripts.saveScript(a);
      return { content: [...text(saved).content, ...(preview ? [{ type: "image", data: preview, mimeType: "image/jpeg" }] : [])] };
    },
  },
  {
    name: "record_script",
    description: "用户玩一遍，BetterGI 只看画面录成脚本包。仅在用户要录制时用，要用户先在“MCP”页打开。先调 get_manual('recording') 看流程。stop、rebuild 马上返回，用 status 等后台整理完，不要重复 stop。",
    annotations: HAND,
    props: {
      action: { type: "string", enum: ["start", "mark", "stop", "status", "rebuild"], description: "mark 标记回放时要停下的地方，rebuild 重新整理原始记录" },
      name: { type: "string", minLength: 1, description: "start 用" },
      message: { type: "string", minLength: 1, maxLength: 300, description: "mark 用：回放到这里做什么" },
      session: { type: "string", minLength: 1, description: "status、rebuild 用" },
      waitSeconds: { type: "integer", minimum: 0, maximum: 50, description: "status 用，整理时建议 50" },
    },
    required: ["action"], checkedByBetterGI: true,
    run: async (bgi, a, signal) => text(await bgi.scripts.record(a, signal)),
  },
  {
    name: "subscribe_routes",
    description: "订阅采材料用的路线，只在工具说还没订阅时用。约 70 MB、几千条社区作者写的路线，先得到用户同意。立即返回，用 script_status 看进度。",
    annotations: HAND,
    props: {},
    run: async (bgi) => { await bgi.scripts.startSubscribe(); return text(await bgi.scripts.status()); },
  },
  {
    name: "script_status",
    description: "上一次采集、运行、数背包、订阅路线的进度和结果。state 为 handoff 时照 reason 做完，从 resumeFrom 接着跑；incomplete 是没采够；failed 里有 stoppedAt 的，照 reason 走完那一步再重跑；gained 是背包里实际多出的。有 waitingForUser 是脚本在等人：能做就 pause_script 接手，做不了按 attended 办。",
    annotations: READ,
    props: {
      waitSeconds: { type: "integer", minimum: 0, maximum: 50, description: "最多等几秒。进行中用 50，不要频繁查" },
      snap: { type: "integer", minimum: 0, maximum: 99, description: "附上这张截图，编号见 snaps" },
    },
    run: async (bgi, { snap, ...a }, signal) => {
      const status = await bgi.scriptStatus(a, signal), result = text(status);
      if (snap === undefined) {
        if (!needsLook(status) || status.id === endShown) return result;
        // 停下后第一件事多半是看画面，一起给，省一趟，同一次运行只附一回。进度更要紧，最多等 5 秒，没截到就只给文字
        const frame = await bgi.observe({}, AbortSignal.any([signal, AbortSignal.timeout(5000)])).catch(() => null);
        if (frame) endShown = status.id;
        return { content: [...result.content, ...(frame ? seen(frame).content : [])] };
      }
      // 截图取不到不影响进度结果，写明原因。一次只附一张，全附会超出大小
      const { shot, problem } = await bgi.snap(snap);
      return { content: [...result.content, ...(shot ? seen(shot) : text({ snapProblem: problem })).content] };
    },
  },
  {
    name: "pause_script",
    description: "让运行中的路线、脚本或调度组停在原地，由你操控，附当前画面。只在它等人或明显卡住时用。先看画面弄清目标，和脚本说明对不上多半是跑过了头，不要照做；有怪先 fight 或 teleport 离开。做不了不要交回，按 attended 问用户或用 bgi_cancel_task 取消。AI 脚本不能暂停。",
    annotations: HAND, props: {},
    run: async (bgi, _, signal) => {
      const { content } = text(await bgi.pauseScript(signal));
      // 接手后第一件事就是看画面，一起给，省一趟。没截到不影响已经停住
      const frame = await bgi.observe({}, signal).catch(() => null);
      return { content: [...content, ...(frame ? seen(frame).content : [])] };
    },
  },
  {
    name: "resume_script",
    description: "让 pause_script 停住的脚本继续。它不检查你做没做成，先从画面确认目标已推进、已回到游戏主界面，没做成不要交回。路线中途挪动过角色，多半会从起点重走。",
    annotations: PLAY,
    props: { key: { type: "string", pattern: "^(F[1-9]|F1[01]|Home|End|Insert|Pause)$", description: "waitingForUser.key 里有就填，会代按，如 F10" } },
    run: async (bgi, a) => text(await bgi.resumeScript(a)),
  },
  {
    name: "count_items",
    description: "打开背包数物品，state 为 running 就用 script_status 接着等。count 为 null 是不确定：not_found 没看到，unreadable 没认出，unknown_item 名称不对。",
    annotations: HAND,
    props: { names: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 20, description: "简体中文完整名称" } }, required: ["names"],
    run: async (bgi, a) => text(await bgi.scripts.countItems(a)),
  },
];

const TOOLS = [
  ...SCRIPT_TOOLS,
  {
    name: "observe",
    description: "看一眼游戏画面，返回图像和状态。所有坐标都是整图 0–1000，左上角 (0,0)；网格黄字是 x，青字是 y，放大时也按网格读数。scene 里 world 是大世界，domain 秘境，defeated 角色倒下，unknown 认不出；yawDeg 是镜头朝向，正北 0，顺时针；interactPrompt 是交互键旁的文字，空字符串是有键但没认出；motion 为 climb 是攀爬中，glide 滑翔中。null 是没读出，不要猜。",
    annotations: READ,
    props: {
      grid: { type: "boolean" },
      region: REGION,
    },
    checkedByBetterGI: true,
    run: async (bgi, a, signal) => seen(await bgi.observe(a, signal)),
  },
  {
    name: "observe_sequence",
    description: "连续截几帧，按时间拼成一张图，看会动、限时、按顺序亮的机关。网格是每张小图各自的 0–1000。",
    annotations: READ,
    props: {
      seconds: { type: "number", minimum: 0.1, maximum: 10 },
      frames: { type: "integer", minimum: 2, maximum: 9 },
      grid: { type: "boolean" },
      region: { ...REGION, description: "同 observe" },
    },
    checkedByBetterGI: true,
    run: async (bgi, { seconds = 3, frames = 6, ...a }, signal) => seen(await bgi.observe({ ...a, seconds, frames, maxWidth: 1920 }, signal)),
  },
  hand("look", "转动镜头。", {
    turnDeg: { type: "number", minimum: -180, maximum: 180, description: "向右为正，与 yawDeg 二选一" },
    yawDeg: { type: "number", minimum: 0, maximum: 360, description: "转到这个方位，正北 0，正东 90" },
    pitchDeg: { type: "number", minimum: -90, maximum: 90, description: "在当前俯仰上再抬，负数向下；不是绝对角度，不要重复给" },
  }),
  hand("look_at", "把画面上的一点（0–1000）转到正中。centered 不为 true 时，按新画面的位置再用一次。", { x: COORDINATE, y: COORDINATE }, ["x", "y"]),
  hand("look_around", "转一圈拍成 6 格，格上标 yawDeg，找东西时用；有敌人时不要用。"),
  hand("move", "按相对镜头的方向移动，出现交互提示或界面变化会提前停。悬崖、水边用短时间。要走近某个东西，先 look_at 再 forward。", {
    direction: { type: "string", enum: ["forward", "back", "left", "right", "forward_left", "forward_right", "back_left", "back_right"] },
    seconds: { type: "number", minimum: 0.1, maximum: 5, description: "默认 1" },
    sprint: { type: "boolean" },
    jump: { type: "boolean", description: "用来上台阶" },
    stopAtPrompt: { type: "boolean", description: "默认 true" },
  }, ["direction"]),
  hand("follow_guide", "跟着当前任务的导航（V 键的星光）走，只在大世界用。arrived、prompt（接着 interact）、quest_changed 算走到。悬崖边、多层的地方先 lookOnly", {
    seconds: { type: "number", maximum: 30 },
    lookOnly: { type: "boolean", description: "只往下看路线，不走" },
  }),
  hand("jump", "原地跳一下。", { glide: { type: "boolean", description: "跳起后开风之翼" } }),
  hand("drop", "攀爬时松手落下，误爬上树、墙时用；离地高会摔伤。"),
  hand("interact", "按交互键：拾取、调查、开启、推进对话。changed 为 false 多半没起作用。几个提示并列时先用 scroll 选。大段对话改用 save_script 的 talk。", {
    prompt: { type: "string", description: "期望的提示文字" },
    search: { type: "boolean", description: "没提示就先在附近找" },
  }),
  hand("elemental_sight", "开元素视野并截图，找元素痕迹、可激活的机关。", {
    seconds: { type: "number", minimum: 0.5, maximum: 5 },
  }),
  hand("switch_character", "切换出战角色。switched 为 true 才是已核对成功。", {
    slot: { type: "integer", minimum: 1, maximum: 4, description: "画面右侧的编号" },
  }, ["slot"]),
  hand("cast", "放元素战技（skill）或元素爆发（burst），不检查冷却和能量。", { skill: { type: "string", enum: ["skill", "burst"] }, seconds: HOLD }, ["skill"]),
  hand("attack", "普通攻击一次，按住为重击。", { seconds: HOLD }),
  hand("fight", "用自动战斗打附近的敌人，不要用 attack 一下一下打。timeUp 为 true 时敌人可能还在。", {
    seconds: { type: "number", minimum: 5, maximum: 30, description: "默认 20" },
  }),
  hand("teleport", "打开地图传送。血少、太冷、走错路、卡住时用它。目标太高太远别硬爬，open map 点它旁的锚点。", {
    to: { type: "string", minLength: 1, description: "statue 最近的七天神像，会回血复活；nearest 最近的锚点或神像；或简体中文的地区、秘境名" },
  }, ["to"]),
  hand("use_special", "按画面右下角临时出现的特殊键：scene 场景特殊动作（默认 T），gadget 装备着的小道具（默认 Z）。", { target: { type: "string", enum: ["scene", "gadget"] }, seconds: HOLD }, ["target"]),
  hand("aim_shot", "弓箭角色瞄准一点射一箭。", {
    x: COORDINATE, y: COORDINATE,
    seconds: { type: "number", minimum: 0.2, maximum: 5, description: "蓄力，默认 1.8" },
  }),
  hand("click_ui", "点界面上的一点（0–1000），只用于地图、菜单、对话等界面，操控角色时会变成攻击。抽卡、充值、消耗材料、删除按 accessLevel 拦，拦下的请用户自己点。changed 为 false 多半没起作用。", { x: COORDINATE, y: COORDINATE }, ["x", "y"]),
  hand("scroll", "滚动滚轮：在界面里翻列表、缩放地图，x、y 落在列表上；在大世界里切换并列的交互提示（x、y 填 500）。滚动后按新画面重读坐标。", {
    x: COORDINATE, y: COORDINATE,
    direction: { type: "string", enum: ["up", "down"] },
    clicks: { type: "integer", minimum: 1, maximum: 30, description: "界面默认 5，切换提示默认 1" },
  }, ["x", "y", "direction"]),
  hand("open", "从游戏主界面打开一个界面。map 打开时游戏暂停，handbook 是冒险之证。", {
    menu: { type: "string", enum: ["map", "paimon", "inventory", "character", "quest", "handbook"] },
  }, ["menu"]),
  hand("back", "按 Esc 返回上一级。"),
  hand("set_time", "把游戏时间往后调到指定时刻，附近有敌人时不要用。timeSet 为 true 才是已核对改成。", {
    hour: { type: "integer", minimum: 0, maximum: 23 },
    minute: { type: "integer", minimum: 0, maximum: 59 },
  }, ["hour"]),
  {
    name: "release_all",
    description: "立即中止动作和 AI 脚本，抬起所有按键。其余任务用 bgi_cancel_task 停。",
    annotations: HAND, props: {},
    run: async (bgi) => text(await bgi.release()),
  },
  {
    name: "bgi_status",
    description: "BetterGI 和游戏是否在运行、当前任务，启停前后都先看它。actionsAllowed 为 false 是用户已急停。accessLevel：restricted 拦抽卡、购买、消耗类点击；partial 放开树脂、合成、锻造、升天赋、突破；full 只拦充值、抽卡、销毁、账号操作。放开的也只做用户明确要求的，先说清花什么、花多少。旧版只有 fullAccess。路线、JS 脚本、配置组里的点击不检查，AI 脚本的照样拦。commandGroupsAllowed 是能否启动带命令的配置组。这几项和 attended 只有用户能在“MCP”页改，不要绕过。lastGroup 是上次启动的配置组的结果，notSucceeded 要如实告诉用户。",
    annotations: READ, props: {},
    run: async (bgi) => text(await bgi.status()),
  },
  {
    name: "bgi_list_groups",
    description: "列出所有调度组（配置组）。",
    annotations: READ, props: {},
    run: async (bgi) => text(bgi.listGroups()),
  },
  {
    name: "bgi_get_group",
    description: "查看一个调度组的任务清单。",
    annotations: READ, props: { name: { type: "string" } }, required: ["name"],
    run: async (bgi, a) => text(bgi.showGroup(a.name)),
  },
  {
    name: "bgi_log",
    description: "读 BetterGI 日志的最后若干条。",
    annotations: READ,
    props: {
      lines: { type: "integer", minimum: 1, maximum: 300 },
      date: { type: "string", pattern: "^\\d{8}$", description: "YYYYMMDD，默认最近一天" },
      contains: { type: "string" },
      level: { type: "string", enum: ["DBG", "INF", "WRN", "ERR", "FTL"] },
    },
    run: async (bgi, a) => text(bgi.log(a)),
  },
  {
    name: "bgi_screenshot",
    description: "只截 BetterGI 或原神的窗口。看游戏优先用 observe。",
    annotations: READ,
    props: {
      target: { type: "string", enum: ["game", "bettergi"] },
      maxWidth: { type: "integer", minimum: 320, maximum: 1920 },
    },
    run: async (bgi, a) => {
      const { data, mimeType, blank, ...info } = await bgi.screenshot(a);
      const note = blank ? "警告：画面是纯色，窗口很可能没有被正确截取，不要据此判断游戏状态。\n" : "";
      return { content: [{ type: "image", data, mimeType }, { type: "text", text: note + JSON.stringify(info) }] };
    },
  },
  {
    name: "bgi_start_group",
    description: "启动一个调度组，操控角色，仅在用户明确要求时用。BetterGI 没开时会先打开它，要用户确认一次 UAC。被拒绝时照实告诉用户原因，不要反复试或换别的办法启动。confirmed 为 true 才是已证实启动，结果看 bgi_status 的 lastGroup。",
    annotations: PLAY,
    props: {
      name: { type: "string" },
      waitSeconds: { type: "integer", minimum: 1, maximum: 50, description: "默认 30，BetterGI 没开时用 50" },
    },
    required: ["name"],
    run: async (bgi, a, signal) => text(await bgi.startGroup(a, signal)),
  },
  {
    name: "bgi_cancel_task",
    description: "取消当前任务，BetterGI 继续运行，随时可用。",
    annotations: HAND,
    props: {}, // 不排队：启动还在等待确认时也要能取消
    run: async (bgi) => text(await bgi.cancelTask()),
  },
  {
    name: "bgi_stop",
    description: "停止任务并关闭 BetterGI，不关游戏。只想停任务用 bgi_cancel_task。",
    annotations: PLAY,
    props: {},
    run: async (bgi) => text(await bgi.stop()),
  },
];

// 能连着做的动作沿用各自工具的参数，不另写一份。这里只列名称和类型，说明只留合在一起会看错的几项；检查在控制口。search 最长要 8 秒，不适合连着做，不列
const STEP_TOOLS = ["look", "look_at", "move", "jump", "drop", "interact", "switch_character", "cast", "attack", "use_special"];
const STEP_NOTES = { pitchDeg: "不是绝对角度", seconds: "wait 必填" };
const stepSchema = () => {
  const props = { action: { type: "string", enum: [...STEP_TOOLS, "wait"] } };
  for (const name of STEP_TOOLS)
    for (const [key, { type }] of Object.entries(TOOLS.find((t) => t.name === name).props))
      if (key !== "search") props[key] ??= { type, ...(STEP_NOTES[key] && { description: STEP_NOTES[key] }) };
  return { type: "object", properties: props, required: ["action"] };
};
TOOLS.splice(TOOLS.findIndex((t) => t.name === "release_all"), 0, hand("act_sequence",
  "连着做几个动作，中间不看画面，整串最长 40 秒。只用于等不及看一步走一步时：追目标、限时机关、滑翔、切人后马上放技能。参数和同名工具一样；放技能、切人后要 wait 0.5–1.5 秒，否则后面的会被吞掉；look_at 放第一步。有一步没做成就停。细则见 get_manual('sequence')。",
  { steps: { type: "array", items: stepSchema(), minItems: 1, maxItems: 12 } },
  ["steps"], ({ steps }) => ({ kind: "sequence", steps: Array.isArray(steps) ? steps.map((x) => { const { action, ...a } = x ?? {}; return { ...a, kind: action }; }) : undefined })));
// 哪儿都用不了的工具，手册里也不提。不单独提供、但还能连着做的不算
const ABSENT = COMPACT ? HIDDEN.filter((name) => !STEP_TOOLS.includes(name)) : [];
const OFFERED = COMPACT ? compactTools(TOOLS, topicsWithout(ABSENT)) : MINI ? miniTools(TOOLS) : TOOLS;

/**
 * 参数只在入口检查一次。动作和截图的参数由 BetterGI 的控制口检查，这里只去掉不认识的；其余工具在这里检查。
 * 数值越界时截断并提醒，名称不对或缺参数才拒绝。
 */
function prepare(tool, given) {
  if (given === null || typeof given !== "object" || Array.isArray(given)) return { error: "参数必须是对象" };
  const args = {}, warnings = [];
  for (const [k, v] of Object.entries(given)) {
    if (Object.hasOwn(tool.props, k)) args[k] = v;
    else warnings.push(`没有 ${k} 这个参数，已忽略。可用的：${Object.keys(tool.props).join("、") || "无"}`);
  }
  if (tool.checkedByBetterGI) return { args, warnings };
  for (const k of tool.required ?? []) if (args[k] === undefined) return { error: `缺少参数：${k}` };
  for (const [k, v] of Object.entries(args)) {
    const s = tool.props[k], type = Array.isArray(v) ? "array" : v === null ? "null" : typeof v;
    if (type !== (s.type === "integer" ? "number" : s.type)) return { error: `参数 ${k} 类型应为 ${s.type}` };
    if (type === "array") {
      if (v.some((x) => typeof x !== s.items.type)) return { error: `参数 ${k} 里每一项都应为 ${s.items.type}` };
      if (v.length < s.minItems) return { error: `参数 ${k} 至少要有 ${s.minItems} 项` };
      if (v.length > s.maxItems) {
        args[k] = v.slice(0, s.maxItems);
        warnings.push(`${k} 一次最多 ${s.maxItems} 项，后面 ${v.length - s.maxItems} 项没有处理，要的话再调用一次`);
      }
    }
    if (type === "number") {
      args[k] = Math.min(Math.max(s.type === "integer" ? Math.round(v) : v, s.minimum), s.maximum);
      if (args[k] !== v) warnings.push(`${k} 应是 ${s.minimum} 到 ${s.maximum} 的${s.type === "integer" ? "整数" : "数"}，已把 ${v} 改成 ${args[k]}`);
    }
    if (s.minLength && !v.trim()) return { error: `参数 ${k} 不能为空` };
    if (s.enum && !s.enum.includes(v)) return { error: `参数 ${k} 只能是 ${s.enum.join(" / ")}` };
    if (s.pattern && !new RegExp(s.pattern).test(v)) return { error: `参数 ${k} 格式不对` };
  }
  return { args, warnings };
}

async function callTool(tool, args, signal) {
  let result, error;
  try { result = await tool.run(tool.noBgi ? getBgi : getBgi(), args, signal); }
  catch (e) {
    const fix = fixFor(e);
    error = e;
    result = { content: [`失败：${e.message}`, ...(fix ? [fix] : [])].flatMap((v) => text(v).content), isError: true };
  }
  const { action, ...reply } = result, note = stall.check(tool.name, args, action, error);
  reply.content = images.deliver([...(note ? text(note).content : []), ...reply.content]);
  stats.called(tool.name, reply.content, error);
  return reply;
}

/**
 * 发给模型的参数说明。模型不会填错、或填过了头截断也无妨的约束不发，省上下文；检查仍按完整的来，见 prepare 和控制口。
 * 也不写 additionalProperties: false：不认识的参数是忽略并提醒，不是拒绝。
 */
const obvious = (key, v) => ["minLength", "maxLength", "pattern", "minItems"].includes(key) || (key === "minimum" && v <= 1) || (key === "maximum" && v >= 50) || (key === "maxItems" && v >= 20);
const published = (schema) => (Array.isArray(schema) || typeof schema !== "object" ? schema
  : Object.fromEntries(Object.entries(schema).filter(([k, v]) => !obvious(k, v)).map(([k, v]) => [k, published(v)])));

const rpcError = (code, message) => Object.assign(new Error(message), { code });

async function handle({ method, params = {} }, signal) {
  switch (method) {
    case "initialize":
      stats.connected(params.clientInfo);
      return {
        protocolVersion: PROTOCOLS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: "bettergi", version: VERSION },
        instructions: instructionsFor(values.profile, images.hint),
      };
    case "ping": return {};
    case "tools/list":
      return { tools: OFFERED.map(({ name, description, annotations, props, required }) =>
        ({ name, description, annotations, inputSchema: { type: "object", properties: published(props), ...(required?.length && { required }) } })) };
    case "resources/list": return { resources: MINI ? [] : listResources(ABSENT) }; // 手册讲的多是 mini 没有的工具
    case "resources/templates/list": return { resourceTemplates: [] }; // 有些客户端见到 resources 就会问
    case "resources/read": {
      const contents = MINI ? null : readResource(params.uri, ABSENT);
      if (!contents) throw rpcError(-32002, `没有这份资源：${params.uri}`);
      return { contents };
    }
    case "tools/call": {
      const tool = OFFERED.find((t) => t.name === params.name);
      if (!tool) {
        stats.unknownTool();
        throw rpcError(-32602, `未知工具：${params.name}`);
      }
      const { error, args, warnings } = prepare(tool, params.arguments ?? {});
      if (error) {
        stats.badArgs();
        throw rpcError(-32602, error);
      }
      const result = await callTool(tool, args, signal);
      if (warnings.length) result.content.push(...text({ warnings }).content);
      return result;
    }
    default: throw rpcError(-32601, `不支持的方法：${method}`);
  }
}

const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");

// 正在处理的请求。客户端取消或退出时中止，动作会立即停下并抬键
const running = new Map();

if (values["bgi-root"]) clearReplaced(values["bgi-root"]);

const input = createInterface({ input: process.stdin });
input.on("close", () => { stats.flush(); bgi?.scripts.abandon(); for (const controller of running.values()) controller.abort(); });
input.on("line", async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ id: null, error: { code: -32700, message: "JSON 解析失败" } }); }
  if (typeof msg?.method !== "string") return send({ id: msg?.id ?? null, error: { code: -32600, message: "无效请求" } });
  if (msg.id === undefined) { // 通知不需要回复
    if (msg.method === "notifications/cancelled") running.get(msg.params?.requestId)?.abort();
    return;
  }
  // 收下的话，前一个就取消不了了，客户端退出时它的动作也停不下来
  if (running.has(msg.id)) return send({ id: msg.id, error: { code: -32600, message: "这个 id 的请求还没有做完，不能再用" } });
  const controller = new AbortController();
  running.set(msg.id, controller);
  let reply;
  try { reply = { result: await handle(msg, controller.signal) }; }
  catch (e) { reply = { error: { code: e.code ?? -32603, message: e.message } }; }
  running.delete(msg.id);
  if (!controller.signal.aborted) send({ id: msg.id, ...reply }); // 已取消的请求不再回复
});
