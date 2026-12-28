# BetterGI MCP 服务端 0.15.0（BetterGI 0.69.0）

**简体中文** | [English](README.en.md)

> 能调用现成脚本采集材料、管理配置组、看游戏画面、操控角色，还能让 AI 把一串动作存成脚本再跑。整体结构见[架构说明](../../docs/架构说明.md)。

stdio 协议，Node 18.17 以上，零第三方依赖，不需要 `npm install`。

本文是正本。改了这里，记得同步英文译本（README.en.md）。

## 工具

| 工具 | 作用 | 会改变什么 |
|---|---|---|
| `get_manual` | 按需读一份用法手册：`handoff` 脚本停下后怎么接着做、`ai_script` AI 脚本步骤格式、`recording` 自动录制、`sequence` 连着做动作和各动作的细则 | 只读，不需要 BetterGI |
| `find_scripts` | 查已安装的路线、JS 脚本和 AI 脚本，附需要的角色、脚本设置、多少条还没刷新；AI 脚本标明“由 AI 生成” | 只读 |
| `gather` | 采指定数量的一种材料：数背包、挑已刷新的路线、跑完再数，够了就停。缺得多时一次连跑最多 5 条再数。也可以写怪物名或怪物掉落，去打怪拿材料，低阶按 3 合 1 折算 | **操控角色**几分钟到几十分钟 |
| `run_script` | 运行一条路线、带参数运行一个 JS 脚本，或运行一个 AI 脚本（`ai:名称`） | **操控角色** |
| `save_script` | 把一串动作存成 AI 脚本，由 BetterGI 检查后存进 `User/McpScripts/`，同名覆盖，旧的先备份到 `User/McpScriptsBackups/` | 写一个文件，不操控角色 |
| `record_script` | 自动录制：你玩一遍，看着画面记下路线、对话和战斗，整理成脚本包。停止后马上答复，在后台整理。默认关闭，在 BetterGI 的“MCP”页打开 | 只看画面，写文件，不操控角色 |
| `subscribe_routes` | 用户同意后，替他订阅地方特产、矿物、食材与炼金三类采集路线；已经有路线的分类不动 | 下载约 70 MB，写进 BetterGI 的 `User` |
| `script_status` | 上面几项和数背包的进度、结果；AI 脚本给出每一步的结果，可附上运行时拍的某一张截图 | 只读 |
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
| `follow_guide` | 跟着当前任务的导航（V 键的星光）走；`lookOnly` 只从头顶往下看一眼路线，不走 | 操控角色 |
| `act_sequence` | 一次连着做 1–12 个动作，中间不看画面，有一步没做成就停 | 操控角色 |
| `release_all` | 中止动作，抬起所有按键；正在跑的 AI 脚本也会停下 | 停止动作 |
| `bgi_status` | BetterGI / 原神是否运行，当前任务，用户给 AI 选的权限档位和有没有人值守 | 只读 |
| `bgi_list_groups`、`bgi_get_group` | 配置组列表与内容（不返回脚本设置，里面可能有密钥） | 只读 |
| `bgi_log` | 日志，可按日期、级别、关键字筛选 | 只读 |
| `bgi_screenshot` | 只截 BetterGI 或原神窗口。看游戏优先用 `observe` | 只读 |
| `bgi_start_group` | 启动配置组，并等控制口状态或日志证实 | **操控游戏角色**；BetterGI 没运行时先打开它，弹一次 UAC，等控制口能用再启动 |
| `bgi_cancel_task` | 取消当前任务，BetterGI 继续运行 | 停止任务 |
| `bgi_stop` | 停止任务并关闭 BetterGI，不关游戏 | 关闭 BetterGI |

共 44 个。客户端对工具数量有上限时，用[精简档](#精简档给有工具上限的客户端)。

工具说明每次开会话都要全部发给模型，所以只写什么时候用和红线，长篇格式和细则放在 `manuals.mjs`，用到时才读。读法有两种，内容相同：调 `get_manual`，或用 MCP 的 `resources/read` 读 `bettergi://manual/handoff`、`bettergi://manual/ai_script`、`bettergi://manual/recording`、`bettergi://manual/sequence`。`tools/list` 不超过 14,000 字符，总说明不超过 950 字符，由 `test-logic.mjs` 把关。

取消、停止和启动配置组都走本版 BetterGI 的控制口，不弹 UAC；只有打开 BetterGI 要弹一次。连的是官方版时没有控制口：不能用 `observe`，不能取消任务，不能在运行中启动配置组，停止要弹一次 UAC。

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

`--lab` 仅供开发：连接并启动处于隔离模式的 BetterGI。对官方版无效。

**使用前先退出其他 BetterGI。** 同一用户只能有一个根实例，否则后启动的会连到先启动的那份。`bgi_start_group` 发现别的实例在运行会直接拒绝。

### 精简档：给有工具上限的客户端

TRAE CN 最多收 40 个工具、说明合计 8,000 字符，超了会直接丢掉装不下的。这类客户端在 `args` 末尾加上 `--profile compact`：

```json
"args": ["C:\\path\\to\\BetterGI-MCP\\BGI_MCP\\server\\server.mjs", "--bgi-root", "C:\\path\\to\\BetterGI-MCP", "--profile", "compact"]
```

- 工具从 44 个减到 36 个；工具说明合计不到 4,000 字符，总说明也更短。
- 上限由测试把关：不超过 36 个，说明合计不超过 7,200 字符，整份 `tools/list` 不超过 11,500 字符。
- 不写或写 `full` 就是默认档，和以前完全一样。写错会报错退出。

少的 8 个工具，硬调会按未知工具报错：

| 工具 | 改用什么 |
|---|---|
| `observe_sequence` | `observe` 多看几次 |
| `look_around` | `look` 分几次转一圈 |
| `drop`、`use_special` | 写在 `act_sequence` 或 AI 脚本的步骤里 |
| `record_script` | 没有替代，要自动录制就用默认档 |
| `bgi_list_groups` | `bgi_start_group` 名称对不上时会列出现有的 |
| `bgi_get_group` | 没有替代，在 BetterGI 里看 |
| `bgi_screenshot` | 看游戏用 `observe`；BetterGI 自己的窗口看不到 |

### mini 档：给小模型

加上 `--profile mini`，只留 16 个最常用的工具，说明都只有一两句，整份 `tools/list` 约 3,900 字符。用在总是挑错工具、填错参数的小模型上。没有 AI 脚本、录制、配置组、日志、`fight`；调用留下名单以外的工具会按未知工具报错。留了哪些见 `profile.mjs` 的 `MINI`。还没有用真的小模型实测过。

### 看图模式：会话太大、报 413 时

画面默认直接附在结果里。很多客户端每一轮都把以前的图再发一遍，会话长了请求就会太大。在 `args` 末尾加上 `--image-mode`：

| 值 | 怎么给 |
|---|---|
| `inline`（默认） | 直接附上，和以前一样 |
| `small` | 附小图：宽 960、JPEG 质量 76 起。同样的画面实测从平均 123 KB 降到 41 KB。旧版 BetterGI 不认识这个参数，动作后的图还是原来的大小 |
| `file` | 存进 `%TEMP%\bgi-mcp-frames`，结果里只有 `imageFile` 路径，由客户端的读图工具打开。只留最近 40 张；截图里看得到 UID，不要把文件夹发给别人 |
| `off` | 不给图，只剩状态文字，只适合跑现成脚本 |

`--profile` 和 `--image-mode` 可以一起用。不论哪种模式，日志一次最多约 16,000 字，调度组和组里的任务最多列 100 个，采集进度只列最近 5 批。

## 换会话接着做

- 每次用 `run_script`、`gather` 跑东西，都把跑的什么、参数、停在哪记进 `User/McpLastRun.json`，只留最后一次，7 天后作废。参数照原样记，所以不要把密钥写进脚本设置。
- 新会话调 `script_status` 或 `bgi_status`，会看到 `lastSession`：上次的状态、原因，和接着做该调的工具、参数（`resume`）。脚本还在跑的直接接过来看进度，不重跑。采集不能接过来，只给还差多少。
- 剧情脚本做到第几段由它自己的断点记着，这里只负责带上“使用断点”那个设置，不另记一份。
- `pause_script` 接手时直接附上当前画面。
- 同一个动作、同样的参数连着 5 次，或换着花样连着 8 步，都有证据说明没起作用时，结果最前面会加一条【原地打转】。只提醒，不拦。证据是 `changed`、`switched` 为 `false`，`move` 的 `viewStill` 为 `true`，或一直报同一个错。
- 一直在动、但其实在绕圈时，也用同一个标记提醒：走了 8 次离任务目标没有更近；10 分钟内第 3 次传送到同一个地方，或第 3 次爬上墙又下来。离目标近了、任务换了就重新数；10 米以内来回找人找东西不算。
- 每看满 50 张图，在结果最后提醒一句可以压缩会话或新开会话。以前发出去的图不动，客户端的缓存不会作废。

## 控制口

- 命名管道 `BetterGI.v2.user-<SID>.control`，只允许当前 Windows 用户，拒绝网络访问。每次使用前核对进程，确认连的是 `--bgi-root` 这一份。
- 只有这些操作：`status`、`frame`、`act`、`release`、`task.pause`、`task.resume`、`task.cancel`、`group.run`、`project.run`、`inventory.count`、`routes.subscribe`、`game.attach`、`aiscript.save`、`aiscript.snap`、`record.start`、`record.mark`、`record.stop`、`record.rebuild`、`shutdown`。`project.run` 只运行 `User` 目录里已安装的路线、脚本和 AI 脚本；`aiscript.save` 只写 `User/McpScripts/`，存之前逐步检查。不能执行命令、读写别的文件或按任意键。
- 帧格式：4 字节小端长度 + 1 字节类型（1 为 JSON）+ 内容。

## 官方 0.68.0 的实际情况

- 没有旧版的 HTTP 控制口（`control_endpoint.json`、`X-Bgi-Token` 都不存在）。
- 已在运行时再执行 `BetterGI.exe --startGroups <组>`，请求会转发给现有实例，但它**只弹出窗口，不会执行配置组**，还会弹一次 UAC。
- 没有控制口时，任务状态由日志推断：只认 `任务启动！` / `任务结束`。被取消的配置组不会写“执行结束”。
- BetterGI 的日志不随界面语言翻译，切到任何界面语言都是中文，所以日志解析不受影响。

## 启动确认

`bgi_start_group` 经控制口启动。BetterGI 没开时先打开它，每半秒看一次控制口能不能用；等到 `waitSeconds` 还不能用，就说明配置组没有启动，要再调用一次。不用 `--startGroups` 带着配置组打开，那样 BetterGI 会当成用户自己启动的，F12 急停停不下它。等待期间调用 `bgi_cancel_task`，之后就不再启动。官方版没有控制口，没开时仍用 `--startGroups` 打开。

发出启动后，每半秒看一次：

- 控制口报告这个组正在跑某个脚本，就算启动成功（`evidence` 为 `控制口状态`）。只报告组名、没有当前脚本时不算：BetterGI 一接受请求就会这样报告，那时可能还在启动游戏、等进入主界面。
- 日志里出现该组的“加载完成”也算（`evidence` 为 `日志`）。很短的组可能在两次查询之间就跑完了，控制口已看不到；官方版没有控制口，只能靠这一条。
- “任务启动失败”只写在日志里，看到就报错。

## 用户说其他语言时

工具说明和返回给模型的文字都是简体中文，由模型用用户的语言转述。BetterGI 里的路线、脚本、材料、地名、秘境名都是简体中文，所以服务端的总说明要求模型：先把用户说的名称换成游戏的简体中文官方名称再查；换了仍查不到，把用过的中文名告诉用户核对。`find_scripts`、`gather`、`count_items`、`teleport` 的参数说明里也写明要用简体中文。

## 调用现成脚本

- 路线和脚本要先订阅才有。采材料需要“地图追踪”里的“地方特产”“矿物”“食材与炼金”，没有时模型会先问用户，同意后用 `subscribe_routes` 下载；其他路线和 JS 脚本要用户自己在 BetterGI 的脚本仓库里订阅。
- 采到多少以背包实数为准，文件名里的数量只用来挑路线。
- 跑完的路线记在 `User/McpRoutes.json`，没刷新的不重复跑。由 BetterGI 来记，几个 AI 客户端同时用也不会互相抹掉。记录按账号分开，只存账号代号，不存 UID。自己手动跑过的不在记录里。
- 同一时间只有一个任务。客户端退出后，正在跑的这一批会跑完，不再跑下一批。
- 脚本停下来等人时，模型可以接手。接手后脚本会一直停着；想自己收回，按 BetterGI 设置的“暂停当前脚本/独立任务”快捷键，或在 BetterGI 里停止任务。
- 刷新时间表和角色对照表取自社区脚本“带CD管理和目标设定的自动采集”（作者 Ayaka-Main），怪物掉落表和刷新时间取自“背包材料统计”（作者吉吉喵）。

## AI 脚本

起因：限时竞速、驾驶这类要边走边转向的段落，模型一步一看跟不上。

- 是 JSON，不是代码。每一步是已有的动作，另有后台按住（`hold`）、按时刻执行（`at`）、等画面（`wait_for`）、重复（`repeat`）、截图（`snap`），由 BetterGI 执行，红线和直接调动作时一样。另有点按字母数字键（`press`）、停下来交接（`handoff`）。不能用 `set_time`、`look_around`。
- 模型的流程：`find_scripts` 查有没有现成的 → `save_script` 存 → `run_script` 跑（`ai:名称`）→ `script_status` 看每步结果和截图 → 改好同名再存。同一个脚本改了 3 次还跑不通就停手：有人值守时请用户接管，无人值守时查资料换个办法。
- 存在 BetterGI 的 `User/McpScripts/名称.json`。服务端只读这个目录，保存一律交给 BetterGI 检查后写入。
- 要连着走路线、对话、点图标时，存成**脚本包**：`User/McpScripts/名称/` 文件夹，`process.json` 是步骤，`commands/` 是带参数的自定义指令，`paths/` 是路线，`templates/` 是识别图。拷走整个文件夹就能给别人用；别人给的放进 `User/McpScripts/` 就能查到。文件夹里只能有 JSON、PNG 和 txt、md 说明，有别的文件就不运行。
- 停在 `handoff` 或中途失败后，`run_script` 的 `fromStep` 可以从那一步接着跑。
- 和路线、JS 脚本重名时，`run_script` 不猜，要写 `ai:名称` 或 `bgi:名称` 指明。
- 整个脚本最长 10 分钟，带路线的 60 分钟。F12、取消任务、`release_all`、游戏失焦都会停下整个脚本并抬起所有键。不能用 `pause_script` 暂停；客户端断开后脚本照常跑完。
- `script_status` 的 `steps` 太长时只留开头、出问题那一步前后和最后几步，`omitted` 是省掉的步数。截图一次只附一张，用 `snap` 参数指定编号。

## 看游戏画面

- 需要本版 BetterGI 和游戏都开着，游戏窗口不能最小化。还没连上时会自动连接；用户在 BetterGI 首页点过“停止”就不会，要用户自己点“启动”。
- 坐标以整张游戏画面为 0–1000，放大局部时读到的也是整图坐标。
- 状态读不出就是 `null`，不猜。纯色画面、游戏不在前台、分辨率不是 1920×1080 时附 `warnings`。

## 操控角色

- 游戏窗口要在最前面，否则拒绝。发完消息后点一下游戏窗口。
- **切出游戏按 Alt+Tab 或 Win 键**。操控期间鼠标被原神锁住，点不到别的窗口，这是游戏本身的行为。一切走，正在做的动作就会中止并抬起所有键。
- **急停按 F12**，或 BetterGI 里设置的取消热键。急停后 MCP 不能再操控，要在 BetterGI 首页打开“允许 MCP 操控角色”才恢复。
- 客户端退出、取消请求、切走游戏窗口时，动作立即停止，按键抬起。
- 场景、交互提示等自动识别可能出错，所以只在结果的 `warnings` 里提醒，不阻拦。
- 涉及抽卡、充值、消耗材料、删除的点击会被拒绝，要用户自己点。这靠文字识别，不保证全部拦住。
- **权限分三档**，由用户在 BetterGI 左侧的“MCP”页选，其余保护三档都一样。MCP 没有换档的工具，`bgi_status` 的 `accessLevel` 只能看：
  - `restricted` 限制（默认）：上面这些点击都拒绝。
  - `partial` 部分访问：另外放开原粹树脂、浓缩树脂、合成、锻造、升天赋、突破，以及要花的摩拉；稀缺材料和一次超过 10 万摩拉的仍然拒绝。
  - `full` 完全访问：再放开强化、精炼、购买等；充值、抽卡、销毁和账号操作仍然拒绝。只在这次运行有效，BetterGI 重启后回到之前那一档。
- 档位只管 AI 自己的点击和菜单按键。JS 脚本、键鼠脚本、路线和配置组在哪一档都直接运行，里面的点击不检查，所以在“限制”和“部分访问”里，它们仍可能花掉资源。`save_script` 存的 AI 脚本例外，里面的点击照样按档位拦。
- 带命令的配置组，AI 默认启动不了，要用户先在“MCP”页打开“允许 AI 启动带命令的配置组”，`bgi_status` 的 `commandGroupsAllowed` 只能看。
- **AI 拿不准时能不能来问你**，由“MCP”页的“有人值守”开关定，`bgi_status` 的 `attended` 只能看。无人值守（默认）时它自己查，不来问；要你本人做或同意的事，它跳过、最后告诉你。旧版没有这个开关，按有人值守办。
- 旧版 BetterGI 没有三档，`bgi_status` 里没有 `accessLevel`，只有 `fullAccess`（完全访问模式开没开）。其他功能照常能用。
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

- `test-logic.mjs`：工具列表和总说明的字数上限、精简档和 mini 档、换会话接着做、看图模式和原地打转提醒（`test-long-run.mjs`）、手册的两种读法（`test-protocol.mjs`），启动配置组（`test-group-start.mjs`），日志解析、启动确认、挑路线、刷新时间，采集调度（用临时目录和假的 `ask` 跑完整的 `gather` 流程，不走管道），以及 AI 脚本的保存、查找、重名、运行结果、取消和取截图。只用 Node 自带模块，跑十秒左右，失败时退出码不为 0。
- `test.mjs`：用临时编译的假 BetterGI 走完整协议，不碰真程序和游戏。要 PowerShell 和命名管道，所以只能在 Windows 上跑。用例分在 `test-actions.mjs`、`test-scripts.mjs`，假程序在 `test-harness.mjs`，都由它带着跑。

BetterGI 侧由分支里 `ServiceTests/Control/` 和 `GameTaskTests/ActionTests/` 的测试覆盖。

已实机验证：普通权限连接真 BetterGI 的控制口，查状态、空闲时取消、退出、启动配置组；米哈游版 `observe`、`observe_sequence`、操控角色的工具，以及 AI 脚本的存、跑、拦截和中途停下。

未经实机验证：限时挑战里的 AI 脚本、0.13.0 的改动（权限档位、冷启动先打开 BetterGI）、用 `run_script` 带参数跑 JS 脚本、HoYoverse 版（初步试过看画面、调时间和点击拦截，其余没试）、取消正在运行的配置组、对官方版提权停止、原神窗口截图。
