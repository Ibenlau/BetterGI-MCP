# BetterGI MCP 服务端（0.68.0）

> 能调用现成脚本采集材料、管理配置组、看游戏画面、操控角色。操控角色、采集和脚本交接已在国服实测。整体方案见 [需求与架构](../../docs/需求与架构.md)。

stdio 协议，Node 18.17 以上，零第三方依赖，不需要 `npm install`。

## 工具

| 工具 | 作用 | 会改变什么 |
|---|---|---|
| `find_scripts` | 查已安装的路线和 JS 脚本，附需要的角色、脚本设置、多少条还没刷新 | 只读 |
| `gather` | 采指定数量的一种材料：数背包、挑已刷新的路线、跑完再数，够了就停。缺得多时一次连跑最多 5 条再数 | **操控角色**几分钟到几十分钟 |
| `run_script` | 运行一条路线，或带参数运行一个 JS 脚本 | **操控角色** |
| `script_status` | 上面两项和数背包的进度、结果 | 只读 |
| `pause_script`、`resume_script` | 脚本停在解谜、剧情处或卡住时，让它停在原地由模型接手 / 做完交回，可代按脚本等的那个键 | **操控角色** |
| `count_items` | 打开背包数物品，认不出的返回 `null` | 操作游戏界面 |
| `observe` | 看一眼游戏画面：叠 0–1000 坐标网格，附场景、朝向、交互提示、出战角色。`region` 可放大局部 | 只读 |
| `observe_sequence` | 连续截 2–9 帧拼成一张，看会动、限时的机关 | 只读 |
| `look`、`look_at`、`look_around` | 按角度转镜头 / 把画面上的一点转到正中 / 原地转一圈看六个方向 | **操控角色**，下同 |
| `move`、`jump` | 移动最多 5 秒 / 跳跃 | 操控角色 |
| `interact` | 按交互键，没认出提示时附警告 | 操控角色 |
| `elemental_sight` | 开元素视野并在其中截图 | 操控角色 |
| `switch_character`、`cast`、`attack`、`aim_shot` | 切人、放技能、攻击、瞄准射箭 | 操控角色 |
| `use_special` | 按场景特殊键（默认 T）或使用小道具（默认 Z） | 操控角色 |
| `click_ui`、`scroll`、`open`、`back` | 点界面、滚动列表（在大世界里是切换并列的交互提示）、打开固定几种界面、返回 | 操作游戏界面 |
| `fight` | 用 BetterGI 的自动战斗打附近的敌人，打完或到时间就停，最多 30 秒 | 操控角色 |
| `teleport` | 用 BetterGI 传送到最近的七天神像、锚点，或指定的地区、秘境 | 操控角色 |
| `drop` | 攀爬时松手落下 | 操控角色 |
| `set_time` | 把游戏时间往后调到指定时刻，人物留在原地 | 改变游戏内时间 |
| `act_sequence` | 一次连着做 1–12 个动作，中间不看画面，有一步没做成就停 | 操控角色 |
| `release_all` | 中止动作，抬起所有按键 | 停止动作 |
| `bgi_status` | BetterGI / 原神是否运行，当前任务 | 只读 |
| `bgi_list_groups`、`bgi_get_group` | 调度组列表与内容（不返回脚本设置，里面可能有密钥） | 只读 |
| `bgi_log` | 日志，可按日期、级别、关键字筛选 | 只读 |
| `bgi_screenshot` | 只截 BetterGI 或原神窗口。看游戏优先用 `observe` | 只读 |
| `bgi_start_group` | 启动调度组，并等日志证实 | **操控游戏角色**；BetterGI 没运行时先启动它，弹一次 UAC |
| `bgi_cancel_task` | 取消当前任务，BetterGI 继续运行 | 停止任务 |
| `bgi_stop` | 停止任务并关闭 BetterGI，不关游戏 | 关闭 BetterGI |

取消、停止和运行中启动都走本版 BetterGI 的控制口，不弹 UAC。连的是官方版时没有控制口：不能用 `observe`，不能取消任务，不能在运行中启动调度组，停止要弹一次 UAC。

## 接入

```json
{
  "mcpServers": {
    "bettergi": {
      "command": "node",
      "args": [
        "C:\\path\\to\\BetterGI-MCP\\BGI_MCP\\server\\server.mjs",
        "--bgi-root",
        "C:\\path\\to\\BetterGI-MCP"
      ]
    }
  }
}
```

不想手写的话，用 [接入和体检工具](../setup/README.md)，它会自动填好路径。

Claude Code 放在项目根目录的 `.mcp.json`（可从 `.mcp.example.json` 复制）；其他客户端放进各自的 MCP 配置。

`--bgi-root` 必填，上面是示例路径，请换成自己的。

`--lab` 仅供开发：连接并启动处于隔离模式的 BetterGI（见 [需求与架构](../../docs/需求与架构.md) 4.2）。对官方版无效。

**使用前先退出其他 BetterGI。** 同一用户只能有一个根实例，否则后启动的会连到先启动的那份。`bgi_start_group` 发现别的实例在运行会直接拒绝。

## 控制口

- 命名管道 `BetterGI.v2.user-<SID>.control`，只允许当前 Windows 用户，拒绝网络访问。每次使用前核对进程，确认连的是 `--bgi-root` 这一份。
- 只有九种操作：`status`、`frame`、`act`、`release`、`task.cancel`、`group.run`、`project.run`、`inventory.count`、`shutdown`。`project.run` 只运行 `User` 目录里已安装的路线和脚本。不能执行命令、读写文件或按任意键。
- 帧格式：4 字节小端长度 + 1 字节类型（1 为 JSON）+ 内容。

## 官方 0.68.0 的实际情况

- 没有旧版的 HTTP 控制口（`control_endpoint.json`、`X-Bgi-Token` 都不存在）。
- 已在运行时再执行 `BetterGI.exe --startGroups <组>`，请求会转发给现有实例，但它**只弹出窗口，不会执行调度组**，还会弹一次 UAC。
- 没有控制口时，任务状态由日志推断：只认 `任务启动！` / `任务结束`。被取消的配置组不会写“执行结束”。

## 调用现成脚本

- 路线和脚本要先在 BetterGI 的脚本仓库里订阅。采材料需要“地图追踪”里的“地方特产”“矿物”“食材与炼金”。
- 采到多少以背包实数为准，文件名里的数量只用来挑路线。
- 跑完的路线记在 `User/McpRoutes.json`，没刷新的不重复跑。记录按账号分开，只存账号代号，不存 UID。自己手动跑过的不在记录里。
- 同一时间只有一个任务。客户端退出后，正在跑的这一批会跑完，不再跑下一批。
- 脚本停下来等人时，模型可以接手。接手后脚本会一直停着；想自己收回，按 BetterGI 设置的“暂停当前脚本/独立任务”快捷键，或在 BetterGI 里停止任务。
- 刷新时间表和角色对照表取自社区脚本“带CD管理和目标设定的自动采集”（作者 Ayaka-Main）。

## 看游戏画面

- 需要本版 BetterGI 已连接游戏（首页点“启动”），游戏窗口不能最小化。
- 坐标以整张游戏画面为 0–1000，放大局部时读到的也是整图坐标。
- 状态读不出就是 `null`，不猜。纯色画面、游戏不在前台、分辨率不是 1920×1080 时附 `warnings`。

## 操控角色

- 游戏窗口要在最前面，否则拒绝。发完消息后点一下游戏窗口。
- **切出游戏按 Alt+Tab 或 Win 键**。操控期间鼠标被原神锁住，点不到别的窗口，这是游戏本身的行为。一切走，正在做的动作就会中止并抬起所有键。
- **急停按 F12**，或 BetterGI 里设置的取消热键。急停后 MCP 不能再操控，要在 BetterGI 首页打开“允许 MCP 操控角色”才恢复。
- 客户端退出、取消请求、切走游戏窗口时，动作立即停止，按键抬起。
- 场景、交互提示等自动识别可能出错，所以只在结果的 `warnings` 里提醒，不阻拦。
- 涉及抽卡、充值、消耗材料、删除的点击会被拒绝，要用户自己点。这靠文字识别，不保证全部拦住。
- 每个动作都附新画面。`completed` 只表示按键已发出，有没有生效要看画面。

## 安全

- 没有以管理员运行的常驻守护进程。
- 提权时只运行一段内联命令，不落地脚本文件；动手前按 PID、启动时刻、完整路径核对目标。
- `bgi_stop` 事后检查进程是否真的消失，拒绝 UAC 会如实报错。

## 测试

```powershell
# 在仓库根目录执行
node BGI_MCP/server/test-logic.mjs   # 不依赖系统，Linux、Windows 都能跑
node BGI_MCP/server/test.mjs         # 只能在 Windows 上跑，开头会先跑 test-logic.mjs；要先退出 BetterGI
```

- `test-logic.mjs`：日志解析、挑路线、刷新时间，以及采集调度（用临时目录和假的 `ask` 跑完整的 `gather` 流程，不走管道）。只用 Node 自带模块，跑十秒左右，失败时退出码不为 0。
- `test.mjs`：用临时编译的假 BetterGI 走完整协议，不碰真程序和游戏。要 PowerShell 和命名管道，所以只能在 Windows 上跑。

BetterGI 侧由分支里 `ServiceTests/Control/` 和 `GameTaskTests/ActionTests/` 的测试覆盖。

已实机验证：普通权限连接真 BetterGI 的控制口，查状态、空闲时取消、退出、启动调度组；国服 `observe`、`observe_sequence` 和全部操控角色的工具。

未经实机验证：0.8.1 的改动、用 `run_script` 跑 JS 脚本、国际服、取消正在运行的配置组、对官方版提权停止、原神窗口截图。
