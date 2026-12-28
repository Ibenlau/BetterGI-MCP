// 工具档：node server.mjs --profile compact|mini。
// compact 给工具数量、说明字数有硬上限的客户端用，例如 TRAE CN：最多 40 个工具、说明合计 8000 字符，超了会直接丢掉装不下的。
// mini 给小模型用：工具一多它就挑错、填错，所以只留 16 个最常用的，说明都只有一两句。
// 只决定给模型看哪些工具、怎么说，不改工具的行为。默认的 full 不经过这里。总说明在 instructions.mjs，各项上限由 test-protocol.mjs 把关。

export const PROFILES = ["full", "compact", "mini"];

/** 精简档不提供的工具。都有替代办法，或者很少用到。 */
export const HIDDEN = [
  "observe_sequence", // 用 observe 多看几次
  "look_around", // 用 look 分几次转一圈
  "drop", "use_special", // 仍可写在 act_sequence 和 AI 脚本里
  "record_script", // 要录制就用默认档
  "bgi_list_groups", "bgi_get_group", // bgi_start_group 名称对不上时会列出现有的
  "bgi_screenshot", // 看游戏用 observe
];

/** 说明里要改的几处：[原文, 换成]，原文为空就是接在末尾。原文改了这里没跟上，test-protocol.mjs 会报错。 */
export const EDITS = {
  get_manual: [["recording 自动录制；", ""]],
  save_script: [["，不要退出挑战重进来刷次数", ""]],
  observe: [["；motion 为 climb 是攀爬中，glide 滑翔中", ""], ["", "会动、限时的机关多看几次，对比着看。"]],
  look: [["", "到新地方找东西时，每次 turnDeg 给 60，转一圈看。"]],
  act_sequence: [["", "只在这里有的动作：drop 攀爬时松手，误爬上树、墙时用，离地高会摔伤；use_special 按画面右下角临时出现的特殊键，target 为 scene（默认 T）或 gadget（小道具，默认 Z）。"]],
  bgi_status: [["旧版只有 fullAccess。", ""], ["commandGroupsAllowed 是能否启动带命令的配置组。", ""]],
  bgi_start_group: [["", "名称对不上会报错并列出现有的，再让用户选。"]],
};

const edit = (description, edits = []) => edits.reduce((s, [from, to]) => (from ? s.replace(from, to) : s + to), description);

/** topics 是这一档还有的手册。 */
export const compactTools = (tools, topics) => tools.filter((t) => !HIDDEN.includes(t.name)).map((t) => ({
  ...t, description: edit(t.description, EDITS[t.name]),
  ...(t.name === "get_manual" && { props: { topic: { ...t.props.topic, enum: topics } } }),
}));

/** mini 档留下的工具：[说明, 留下的参数, 参数说明要改的]，参数不写就是都留。没有 fight：要打的多半有现成脚本，脚本停下时附近有怪就传送走。 */
export const MINI = {
  find_scripts: ["查现成的路线和脚本。做任何事之前先查。"],
  gather: ["按数量采一种材料，或打怪拿掉落，够了就停。马上返回，用 script_status 看进度。", ["material", "amount"], { amount: "要新采的个数" }],
  run_script: ["运行一条路线或一个脚本。马上返回，用 script_status 看进度。", ["name", "settings", "fromStep"]],
  script_status: ["看 gather、run_script 的进度和结果。有 waitingForUser 是脚本在等人，用 pause_script 接手。", ["waitSeconds"]],
  pause_script: ["让脚本停在原地，由你操控，会附上当前画面。只在它等人或卡住时用；附近有怪先 teleport 离开。"],
  resume_script: ["把操控权交回脚本。先从画面确认那一步做成了、已回到游戏主界面。"],
  observe: ["看游戏画面。坐标是整图 0–1000，左上角 (0,0)；网格黄字是 x，青字是 y。null 是没读出，不要猜。", ["region"]],
  look: ["转动镜头。找东西时每次 turnDeg 给 60。", ["turnDeg", "pitchDeg"]],
  look_at: ["把画面上的一点（0–1000）转到正中。走近东西前先用它。"],
  move: ["按镜头方向移动，出现交互提示会停。viewStill 为 true 多半被挡住了，换方向。", ["direction", "seconds", "jump"]],
  interact: ["按交互键：拾取、调查、开启、推进对话。changed 为 false 多半没起作用。", ["search"]],
  click_ui: ["点界面上的一点（0–1000），只用于地图、菜单、对话。抽卡、充值、消耗材料的点击会被拦，请用户自己点。"],
  back: ["按 Esc 返回上一级，用来关掉界面。"],
  teleport: ["传送。卡住、走错、血量低时也用它脱身。"],
  bgi_status: ["看 BetterGI 和游戏在不在运行、用户给了哪些权限、上次做到哪。开始前先看。"],
  bgi_cancel_task: ["停下正在运行的脚本。"],
};

export const miniTools = (tools) => tools.filter((t) => MINI[t.name]).map((t) => {
  const [description, keys = Object.keys(t.props), notes = {}] = MINI[t.name];
  return { ...t, description, props: Object.fromEntries(keys.map((k) => [k, { ...t.props[k], ...(notes[k] && { description: notes[k] }) }])) };
});
