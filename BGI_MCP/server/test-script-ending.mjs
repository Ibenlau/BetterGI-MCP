// test-logic.mjs 的一部分：脚本结束时从日志里认出它是做完了还是自己放弃了。样本照 2026-12-26 实跑的日志写。也能单独跑。
import assert from "node:assert/strict";
import { gaveUpReason, scriptEnding } from "./script-ending.mjs";
import { parseLog } from "./logs.mjs";

const line = (message, level = "INF", source = "BetterGenshinImpact.Core.Script.Dependence.Log", pid = 7) => `[20:36:39.000] [${level}] [Primary:S1:P${pid}:T1] ${source}\r\n${message}\r\n\r\n`;
const START = line('→ "任务启动！"', "INF", "A.TaskRunner");
const END = line('→ 脚本执行结束: "剧情库", 耗时: 7分55.252秒', "INF", "A.ScriptService") + line('→ "任务结束"', "INF", "A.TaskRunner");
const seen = (text) => line(`正在匹配任务区文本: "${text}"`);
const ending = (...parts) => scriptEnding(parseLog(START + parts.join("") + END), 7);

// 离目标还有 5 米就退出
const near = ending(seen("跟随茜特莉"), seen("高处66"), line("地图追踪执行完成"), seen("与希诺宁对话"), seen("5"), line("同一任务描述已重试2次，结束流程", "ERR"), line("第三幕 执行未完成", "ERR"));
assert.equal(near.gaveUp, true);
assert.deepEqual(near.info.scriptErrors, ["同一任务描述已重试2次，结束流程", "第三幕 执行未完成"]);
assert.deepEqual(near.info.stoppedAt, { questText: "与希诺宁对话", distanceM: 5 }, "上一条任务的距离和高低不能带过来");
assert.equal(near.info.lastLog.at(-1), "第三幕 执行未完成");
const reason = gaveUpReason(near.info);
for (const word of ["没有做完", "与希诺宁对话", "约 5 米", "同一任务描述已重试2次", "同一个脚本"]) assert.ok(reason.includes(word), word);

// 少认了一个字：把它实际认出来的原样给 AI，距离和高低分几次认出来也合到一起
const misread = ending(seen("跟随茜特莉"), seen("高处"), seen("跟随茜特莉"), seen("高处66m"), line("无法识别任务描述，保留上次断点", "ERR"), line("第三幕 执行未完成", "ERR"));
assert.deepEqual(misread.info.stoppedAt, { questText: "跟随茜特莉", height: "高处", distanceM: 66 });
assert.match(gaveUpReason(misread.info), /约 66 米（在高处）/);

// 什么都没认出来，也要说清脚本报了什么
const blind = ending(line("未匹配到任务描述文本").repeat(9), line("无法识别任务描述，保留上次断点", "ERR"));
assert.deepEqual([blind.gaveUp, blind.info.stoppedAt, blind.info.lastLog], [true, undefined, ["未匹配到任务描述文本", "无法识别任务描述，保留上次断点"]]);

// 途中报过错、后面又跑下去的，不算没做完；正常做完的什么都不带
const later = ending(line("重试一次", "ERR"), line("一"), line("二"), line("三"));
assert.deepEqual([later.gaveUp, later.info], [false, { scriptErrors: ["重试一次"] }]);
assert.deepEqual(ending(seen("5"), line("全部完成")), { gaveUp: false, info: {} });

// 上一次运行、别的进程、BetterGI 自己的报错都不算脚本说的；太长的截短
const before = START + line("上一次的错", "ERR") + END + START + line("别的进程", "ERR", undefined, 8) + line("识别出错", "ERR", "A.Ocr") + line("好了") + END;
assert.deepEqual(scriptEnding(parseLog(before), 7), { gaveUp: false, info: {} });
assert.ok(ending(line("长".repeat(5000), "ERR")).info.scriptErrors[0].length < 200);
