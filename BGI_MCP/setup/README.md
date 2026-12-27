# 把 BetterGI 接进 AI 客户端

这个小工具做这几件事：

1. **接入**：让 DeepSeek Harness（DSH）、OpenAI Codex、Claude Code、TRAE、Claude Desktop、Cursor、Antigravity、Kilo Code（VS Code 扩展）、5ire 这类 AI 客户端能用上 BetterGI 的 MCP 功能。Cherry Studio 用导入链接接入，见下面的“Cherry Studio”。
2. **体检**：用起来不对劲时，一项项查出哪里没配好，并告诉你下一步怎么做。
3. **撤销接入**、**还原备份**：改错了能退回去。

它不会启动 BetterGI 和游戏，不改注册表，不要管理员权限，也不联网上传任何东西。

界面有简体中文和 English 两种，默认跟着系统语言，见下面的“界面语言”。

> 双击入口和菜单在 Windows 11 上试过。客户端重启后能不能真的加载，还没验证，见文末“还没验证的部分”。

## 最简单的用法：双击

在 BetterGI 文件夹里双击 **`接入AI客户端.cmd`**（不是中文系统的话，双击 **`Connect-AI-Client.cmd`**，两个完全一样），会打开设置窗口：

- 最上面一句话说清现在能不能用、还差什么，绿色就是都配好了。
- **AI 客户端**：每个客户端一行，点“接入”；接好的点“⋯”可以撤销接入、还原备份。Cherry Studio 点“一键导入”，或在“⋯”里复制导入链接。Kilo Code 的配置里有注释、或 5ire 已经不读配置文件时，按钮会变成“复制配置”“复制命令”，照窗口下面的提示自己粘贴。别的客户端点“复制配置”，自己粘贴。
- **检查结果**：有问题的带橙色圆点，写着怎么改。没订阅采集路线只是提醒，不算没配好。
- **权限**：只显示用户给 AI 选的是哪一档（限制、部分访问、完全访问），要换去 BetterGI 左侧的“MCP”页。档位直接问正在运行的 BetterGI，没开时看不到；从别的窗口切回来会重新看一次。旧版 BetterGI 没有三档，只显示完全访问模式开没开。`gui.mjs`、命令行菜单和 MCP 工具都不能换档，以前的开关文件 `User/mcp-access.json` 不再写。
- 左侧点一下跳到对应的那一段；左下角是使用说明和反馈问题。右上角换语言。
- 样子和 BetterGI 一致：深色、浅色跟 BetterGI 里选的走，强调色跟 Windows 走。

说明：

- 找不到 BetterGI 时，会请你选 `BetterGI.exe`。
- 撤销、还原都会先问一次。
- 文件夹路径里有中文、空格、括号、`&` 都没关系。

`接入AI客户端.cmd` 和 `Connect-AI-Client.cmd` 内容一字不差，只是文件名不同：中文文件名在没装中文的系统上可能显示成乱码，所以另备一个英文名的。它们用自己所在的位置找 `BGI_MCP\node\node.exe` 和 `BGI_MCP\setup\setup.mjs`，所以要和 `BGI_MCP` 文件夹放在一起，不要单独挪走。源文件在 `BGI_MCP/setup/` 里，打包时复制到发布包最外层；在命令行里带参数运行时不开窗口，例如 `接入AI客户端.cmd check`；`接入AI客户端.cmd menu` 是以前的数字菜单，窗口打不开时用它。直接在 `BGI_MCP\setup\` 里双击也能用，这时找不到自带的 `node.exe` 就用电脑上装的 Node。

## 用命令

下面的命令在 BetterGI 文件夹里打开“终端”或“命令提示符”后运行。`node` 指发布包自带的 `node.exe`（还没打包好之前，用自己装的 Node 18.17 以上也行）。

### 第一步：体检

```
node BGI_MCP\setup\setup.mjs check
```

每一项会显示 **正常**、**有问题** 或 **没法确认**。有问题的那项下面会写“下一步”，照着做就行。查的是这几样：

| 项目 | 查什么 |
|---|---|
| Node 版本 | 够不够新（要 18.17 以上） |
| BetterGI.exe | 找没找到带 MCP 的这一份 BetterGI |
| 有没有别的 BetterGI 开着 | 同一时间只能开一份，官方版开着要先退出（只在 Windows 上查） |
| MCP 服务端 | 能不能启动，能不能列出工具 |
| 上面各个客户端的配置 | 有没有接入，接的是不是现在这一份。商店版和普通版都在时各列一行。5ire 把设置搬进自己的数据以后只显示“没法确认”，见下面的“5ire” |
| Cherry Studio 配置 | 只会显示“没法确认”：它的设置存在自己的数据里，体检读不到，请到它的 MCP 页看。写了 `--client` 时不列这一行 |
| 采集路线 | 有没有在 BetterGI 里订阅采集路线（不订阅也能用其他功能，只是不能自动采材料） |

有问题的那一项后面带着编号，例如 `[E12]`。AI 操作时的报错和警告也用同一套编号，AI 看到就会一步步教用户改。

| 编号 | 问题 |
|---|---|
| E01 | 游戏画面不是 1920×1080 窗口化 |
| E02 | 开着另一份 BetterGI，多半是官方版 |
| E03 | 连不上 BetterGI：没打开、还在启动，或开的是官方版 |
| E04 | BetterGI 和 MCP 的版本对不上 |
| E05 | Windows 不让 AI 客户端连接 BetterGI：两边不是同一个账户 |
| E06 | BetterGI 还没连上游戏 |
| E07 | 游戏窗口不在最前面 |
| E08 | 游戏窗口最小化了 |
| E09 | 游戏窗口被挡住，或有一部分在屏幕外 |
| E10 | 用户按过急停，AI 不能再操控角色 |
| E11 | BetterGI 里没有给这个动作设按键 |
| E12 | 没订阅采集路线 |
| E13 | 用的是云原神网页版 |
| E14 | BetterGI 截不到游戏画面 |
| E15 | AI 客户端没接入，或接的不是现在这一份 |
| E16 | Node 或 MCP 服务端有问题：文件缺了、被杀毒软件拦了、版本太旧 |
| E17 | BetterGI 没有管理员权限，按键和鼠标送不进游戏 |

修法的两种语言都在 `lang-*.mjs` 里：E01–E11、E13、E14、E17 是 `E01.fix` 这样的条目；E12、E15、E16 用体检各项自己的“下一步”。哪个报错对应哪个编号在 `../server/problems.mjs`。编号定了就不改、不挪作他用，新问题往后加。

### 第二步：接入

```
node BGI_MCP\setup\setup.mjs install
```

它会找到电脑上已装的 DSH、Codex、Claude Code、TRAE、Claude Desktop、Cursor、Antigravity、Kilo Code 和 5ire，把一项叫 `bettergi` 的设置加进它们的配置文件。**改完以后，把客户端完全退出再打开**（Claude Desktop 在右下角托盘里也有图标，要一起退出）。

只想接一个，就加上 `--client dsh`、`--client codex`、`--client claude-code`、`--client trae`、`--client claude`、`--client cursor`、`--client antigravity`、`--client kilo` 或 `--client 5ire`。

模型比较小、客户端限制工具数量，或会话长了报 413 时，再加 `--profile`、`--image-mode`，选哪个见 [服务端说明](../server/README.md)。以后重新接入会保留你选过的，不用再写一遍。

也可以让 AI 自己接：把包里最外层的 `AI_SETUP_AND_USAGE.md` 开头那句话发给它。

想先看看会改什么、不真的改：

```
node BGI_MCP\setup\setup.mjs install --dry-run
```

### 撤销

```
node BGI_MCP\setup\setup.mjs uninstall
```

只删掉 `bettergi` 这一项，你在客户端里配的其他东西都不动。

### 还原备份

```
node BGI_MCP\setup\setup.mjs restore
```

列出本工具留下的所有备份：哪个客户端、什么时候备份的、里面有没有 `bettergi`。在命令行窗口里运行时，输入编号就能选一个还原；被别的程序调用时只列出来，再用下面这条指定：

```
node BGI_MCP\setup\setup.mjs restore --backup "C:\Users\你\.cursor\mcp.json.bak-20261213-101751"
```

还原前会把现在的文件也备份一份，所以还原错了还能再还原回来。备份本身格式不对的，不会拿来还原。

### DSH、Codex、Claude Code、TRAE

- **DSH**：写进 `~/.dsh/cordis.patch.yml`，网页版、桌面版、命令行都能用到。默认带 `--image-mode small`：DSH 平时把图上传后引用，上传不成会整张附在请求里，小图不容易报 413；工具是全部 44 个。撤销后文件里会留一个 `[]`，因为空文件会让 DSH 启动失败。
- **Codex**：写进 `~/.codex/config.toml`，命令行、桌面版、编辑器插件共用。工具超时写成 120 秒，默认的 60 秒太紧。
- **Claude Code**：写进 `~/.claude.json`，所有项目都能用。没有这个文件就当没装。
- **TRAE**：最多收 40 个工具，所以自动带 `--profile compact`。国际版、国内版、SOLO 国内版装了哪个就写哪个，都没装时不新建文件夹。配置文件的位置是社区说的，没核实过；接完看不到 bettergi，就用 `print --client trae` 打印出来，在 TRAE 的“Settings → MCP → Raw Config”（原始配置）里粘贴。
- 前两个不是 JSON。本工具只加、改、删 bettergi 自己那一块，注释和别的内容不动；碰到不认识的写法就不改，给出一段让你自己粘贴。

### Kilo Code

装在 VS Code 里的扩展，配置在 `%USERPROFILE%\.config\kilo\`。接入后**完全关掉 VS Code 再打开**，到 Kilo Code 的“Settings → Agent Behaviour → MCP Servers”里看 bettergi 有没有连上。

- 有 `kilo.jsonc` 就改它，没有才用 `kilo.json`。两个都在时 Kilo 以 `kilo.jsonc` 为准，所以只往它里面写；已经接在 `kilo.json` 里、`kilo.jsonc` 里没有这一项的，就在 `kilo.json` 里改。撤销时两个都会删。
- **配置里有注释时一个字都不改**：自动改会弄丢注释。这时会给出一段可以直接复制的配置，请自己粘贴；撤销也要自己删。粘贴好以后，体检认得出来。只是结尾多一个逗号、没有注释的，照常自动改。
- 还原备份是整份换回去，注释不会丢。

### 5ire

配置在 `%APPDATA%\5ire\mcp.json`，只支持 Windows。接入后完全退出 5ire 再打开，到它的“工具”页看有没有 bettergi、开关开没开。

**v0.15.3 以上只在第一次打开时读这个文件**，把里面的设置搬进自己的数据，以后不再看它。本工具发现已经搬过，就不写文件，改为给出一行命令，请你自己加：

1. 打开 5ire 的“工具”页，点“本地”新建一个。有旧的 bettergi 先删掉。
2. 名称写 `bettergi`，命令粘贴那一行，保存。
3. 打开它的开关。

这种情况下体检看不到接没接好；不想用了，也要到“工具”页里删，撤销和卸载 BetterGI-MCP 都删不到那里。

### Cherry Studio

```
node BGI_MCP\setup\setup.mjs cherry
```

会显示注意事项和一条 `cherrystudio://mcp/install?servers=…` 链接，再请系统打开它。加 `--dry-run` 只显示链接，不打开。窗口里的“一键导入”、菜单第 8 项做的是同一件事。

1. **要用 [Cherry Studio](https://github.com/CherryHQ/cherry-studio/releases) v2.2.10 以上**，装好后先打开一次，系统才认得这种链接。旧版会丢截图。
2. **弹窗时确认信任，再到它的 MCP 页自己打开 bettergi 的开关**。导入后默认是关着的。
3. **模型选能看图、上下文 256K 以上的**，比如阿里云百炼的视觉模型。用百炼的话，先打开“免费额度用完即停”，免得额度用完后自动扣费。

点了没反应，就复制链接，粘贴到浏览器地址栏，按回车。

和别的客户端不一样的地方：

- 本工具不读也不改 Cherry Studio 的数据，所以没有备份和还原，体检看不到接没接好，卸载 BetterGI-MCP 时也不会替你删。不想用了，在它的 MCP 页删掉 `bettergi`。
- 再导入一次不会覆盖旧的，会多出一个。BetterGI 的文件夹移动过、要重新导入时，先删掉旧的。
- 链接里只有 Node、服务端和 BetterGI 文件夹的位置，没有密钥。文件夹放在用户目录里时，位置里会带你的 Windows 用户名，所以不要把链接发给别人；别人的电脑上也用不了。

### 其他 AI 客户端

```
node BGI_MCP\setup\setup.mjs print
```

会打印一段文字（加 `--client dsh`、`--client codex` 就按它们的格式打印），把它复制进那个客户端的 MCP 配置里。如果那里已经有 `"mcpServers"`，只把 `"bettergi"` 那一项加进去。这是多数客户端的写法，Kilo Code 和 5ire 不一样，请用上面各自的办法。

## 界面语言

支持简体中文（`zh-Hans`）和 English（`en`）。按下面的顺序决定用哪种：

1. 写了 `--lang` 就用它，例如 `node BGI_MCP\setup\setup.mjs check --lang en`。`zh-TW`、`en-US` 这类写法也认。
2. 没写就看系统语言（Node 的 `Intl` 读到的 locale，在 Windows 上是“区域格式”，不是“显示语言”）：中文（包括台湾、香港、澳门）用简中，其他一律英文。

只写 `--lang`、不写命令时进菜单，例如在命令行里运行 `Connect-AI-Client.cmd --lang en` 就是英文菜单。菜单里选 6 也能随时换。

换语言只改屏幕上的文字。命令、参数、退出码、写进客户端配置的内容在两种语言下完全一样。BetterGI 里的按钮名用 BetterGI 自己的译名；脚本仓库里“地方特产”“矿物”“食材与炼金”这三个文件夹名只有中文，其他语言照写中文并在括号里说明。

## 它是怎么找到 BetterGI 的

- 如果你用 `--bgi-root` 指定了目录，就用你指定的。例如 `--bgi-root "D:\BetterGI 增强版"`，路径里有空格要加引号。直接写 `BetterGI.exe` 的完整路径也可以。
- 没指定，就从这个工具所在的位置一层层往上找，哪一层有 `BetterGI.exe` 就用哪一层。
- 找不到就停下，请你指定。它不会去别的文件夹里猜，因为你的电脑上可能还装着官方版 BetterGI，接错了 MCP 就用不了。

## 改配置文件时有多小心

- 只增加或修改 `bettergi` 这一项，别的内容原样保留，缩进、换行方式也尽量照旧。
- 改之前先在同一个文件夹里备份，文件名是原名后面加 `.bak-日期-时间`，同一秒里有两份就再加 `-1`、`-2`。备份完读回来和原文件比一遍，**备份失败就不改**。
- 先写到临时文件，写好了再替换原文件，中途断电也不会留下写了一半的配置。
- **写完读回来核对**，和要写的不一样就自动换回备份（原来没有这个文件就删掉），并告诉你。
- 想恢复，用上面的“还原备份”，或者把备份改回原来的名字。
- Kilo Code 的配置里有注释时只读不改，见上面的“Kilo Code”。
- 原来的配置文件格式有错，就停下来告诉你大概在第几行，不会覆盖它。
- 配置文件是 0 字节的空文件（有的客户端第一次打开时会建一个空文件），当作空配置处理。
- 运行多少次结果都一样；已经接好了就不会再改，也不会多出备份。
- 配置文件里可能有其他服务的密钥，所以除了 `bettergi` 这一项，屏幕上不显示配置的任何内容。
- 写进配置的 Node 是当前正在运行的这一个。用发布包自带的 `node.exe` 运行本工具，配置里就是它。

## 配置文件在哪

| 客户端 | Windows | macOS | 来源 |
|---|---|---|---|
| DeepSeek Harness | `%USERPROFILE%\.dsh\cordis.patch.yml`，设了 `DSH_HOME` 就在那里 | `~/.dsh/cordis.patch.yml` | [官方仓库](https://github.com/deepseek-ai/deepseek-harness)的 `docs/user/guide/mcp-memory.md`（2026-12 查询） |
| OpenAI Codex | `%USERPROFILE%\.codex\config.toml`，设了 `CODEX_HOME` 就在那里 | `~/.codex/config.toml` | [Codex 文档：MCP](https://developers.openai.com/codex/mcp)（2026-12 查询） |
| Claude Code | `%USERPROFILE%\.claude.json`，设了 `CLAUDE_CONFIG_DIR` 就在那里 | `~/.claude.json` | 2026-12-27 用 2.1.358 核对 |
| TRAE | `%APPDATA%\Trae CN\User\mcp.json`、`Trae\User\mcp.json`、`Trae SOLO CN\User\mcp.json`，**未核实** | 不支持 | 官方文档只写了从界面里改 |
| Claude Desktop 普通版 | `%APPDATA%\Claude\claude_desktop_config.json` | `~/Library/Application Support/Claude/claude_desktop_config.json` | [MCP 官方文档：Connect to local MCP servers](https://modelcontextprotocol.io/docs/develop/connect-local-servers) |
| Claude Desktop 商店版 | `%LOCALAPPDATA%\Claude-Data\claude_*\claude_desktop_config.json` | 无 | 官方文档没写。2026-12-13 在本机 19.9903.1.0 上从进程参数核实 |
| Claude Desktop 较早的商店版 | `%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\Claude\claude_desktop_config.json`，**未核实** | 无 | 官方文档没写。[有用户报告](https://github.com/anthropics/claude-code/issues/26073)从微软商店新装的 Claude Desktop 读的是这里 |
| Cursor | `%USERPROFILE%\.cursor\mcp.json` | `~/.cursor/mcp.json` | [Cursor 文档：MCP](https://cursor.com/docs/context/mcp)（2026-12 查询时跳转到 docs.grok.com 的同名页面，内容仍写 `~/.cursor/mcp.json`） |
| Antigravity | `%USERPROFILE%\.gemini\config\mcp_config.json` | `~/.gemini/config/mcp_config.json` | [Antigravity 文档：MCP](https://antigravity.google/docs/mcp)（2026-12 查询，写明 Antigravity 2.0、IDE、CLI 共用这一个文件） |
| Antigravity 旧位置 | `%USERPROFILE%\.gemini\antigravity\mcp_config.json`，**未核实** | `~/.gemini/antigravity/mcp_config.json` | 早期版本用过，现在的官方文档不提 |
| Kilo Code | `%USERPROFILE%\.config\kilo\kilo.jsonc`，没有就用同一文件夹的 `kilo.json` | `~/.config/kilo/` 里同名的文件 | [Kilo Code 文档：MCP](https://kilo.ai/docs/automate/mcp/using-in-kilo-code) 和[源码](https://github.com/Kilo-Org/kilocode)里的 `packages/opencode/src/config/config.ts`（2026-12 查询）。用环境变量改过位置的，请用 `--config` 指定 |
| 5ire | `%APPDATA%\5ire\mcp.json`，**未核实** | 不支持 | 官方文档没写。2026-12 从 v0.15.2 到 v0.15.4 的[源码](https://github.com/nanbingxyz/5ire)查到 |

**哪个位置的文件夹已经存在，就改哪个。** 普通版和商店版 Claude Desktop 都装了、或者 Antigravity 新旧两个位置都在，就都改，体检也分开各列一行。Claude 把数据搬走后，旧文件夹里会留下 `.user-data-left` 开头的标记，写进那里它读不到，所以跳过。Antigravity 的旧位置所在的文件夹还放着它别的东西，所以要里面已经有 `mcp_config.json` 才改。

写进 Cursor 的一项带 `"type": "stdio"`（Cursor 文档的字段表要求）；Claude Desktop 和 Antigravity 不带（Antigravity 文档说没有这个字段，靠有没有 `command` 判断）。5ire 的一项带 `"isActive": true`，不写就是关着的。Kilo Code 差别最大：放在 `mcp` 里，程序和参数合成一个数组：

```json
{ "mcp": { "bettergi": { "type": "local", "command": ["node.exe 的位置", "server.mjs 的位置", "--bgi-root", "BetterGI 文件夹"] } } }
```

Kilo Code 和 5ire 里已有的 `bettergi` 会原地更新，你自己加的超时、审批方式这些设置留着；关着的会打开。

Claude Desktop 的“设置 → 开发者 → 编辑配置”会打开一个配置文件，但商店版有时打开的不是它实际在读的那个（见上面的报告）。Antigravity 里可以在 MCP 设置里点“Copy Config File Path”看它用的是哪个。和上表都不一样时，用 `--config` 指定：

```
node BGI_MCP\setup\setup.mjs install --client claude --config "C:\实际\路径\claude_desktop_config.json"
```

## 还没验证的部分

已在 Windows 沙盒（2026-12-13）里用真键盘试过：在带中文、空格、括号、`&` 的文件夹里双击 `接入AI客户端.cmd`，接入、体检、撤销、还原、退出后停住都正常，中文不乱码。客户端配置是模拟的。

还没验证的：

- Cherry Studio：链接的写法是照 v2.2.11 的源码核对的，还没有装上真的 Cherry Studio 导入过，也没有验证模型能不能看到截图。
- DSH：2026-12-27 接上真的客户端，在真游戏里跑过。TRAE：没有装真的客户端试过。Codex、Claude Code：只用测试文件核对过写法，没有接上真的跑过。
- Kilo Code、5ire：位置和写法是照官方源码核对的，还没有装上真的试过，也没有验证模型能不能看到截图。
- 5ire v0.15.3 以上第一次打开、把 `mcp.json` 搬进自己的数据时，从源码看命令和参数是用空格直接连起来的，不加引号，所以 BetterGI 的路径里有空格时可能会断开、连不上。遇到就再接入一次，照提示自己粘贴命令。
- 把 BetterGI.exe 拖进窗口、按 Ctrl+C。
- 各客户端重启后能不能加载写进去的 bettergi。普通版和较早的商店版 Claude Desktop、Cursor、Antigravity 是不是真的读上表的位置。
- Antigravity 的旧位置 `.gemini\antigravity\mcp_config.json` 现在的版本还读不读，未核实。
- Claude Desktop 开着的时候改配置，退出时会不会把改动盖掉。说明里先让用户完全退出再打开。
- Cursor 改完配置要不要重启才生效。
- 用发布包自带的 `node.exe`、路径带中文和空格时，客户端能不能启动服务端。
- 在 Windows 上双击 `Connect-AI-Client.cmd`（内容和试过的 `接入AI客户端.cmd` 一字不差）；英文系统的命令行窗口里显示正不正常。

## 测试

```
node BGI_MCP/setup/test.mjs
```

只用 Node 自带模块，Linux、Windows 都能跑，几秒钟。全部在临时目录里做，不碰你的真实配置。覆盖：新建配置、合并已有配置且其他项不变、坏 JSON 不覆盖、重复运行不变、只看不写、撤销、路径带中文和空格、体检的各项结果、记事本存的文件（带 BOM、Windows 换行、0 字节）；备份失败就不写、写完读回不对自动恢复、列出备份和还原、坏备份不用；商店版和普通版 Claude Desktop 都在、Antigravity 新旧位置都在；菜单的接入、撤销、还原；两个双击入口的静态检查（还要求两个文件一字不差）；两种语言的文案条目和占位符一致、选语言的规则、确认词；用英文走一遍接入、体检、撤销；菜单里切换语言；Cherry Studio 的导入链接解开后只有该有的字段（不会真的打开链接，也不动剪贴板）；Kilo Code 和 5ire 的接入、撤销、还原、体检、卸载收尾，带注释的 `kilo.jsonc` 一字不动，5ire 搬走设置后不假装接好。系统语言不一定是简中，所以检查中文文字的地方都写明了 `--lang zh-Hans`。备份失败和读回不对是在进程内把文件操作换成会出错的版本模拟的。

## 文件

| 文件 | 内容 |
|---|---|
| `接入AI客户端.cmd` | 双击入口，打包时复制到发布包最外层 |
| `Connect-AI-Client.cmd` | 和上面一字不差的英文名双击入口，给非中文系统用，打包时也复制到最外层 |
| `反馈问题.cmd`、`Report-Problem.cmd` | 打开反馈窗口的双击入口，内容一样，打包时复制到最外层。窗口在 `BetterGI-MCP.update.exe` 里，源码在 `installer/` |
| `setup.mjs` | 命令行入口和帮助 |
| `panel.ps1`、`panel.xaml`、`panel-row.xaml`、`panel-lang.json` | 设置窗口：脚本、布局、两种语言的文字。选的语言记在 `data/panel.json` |
| `panel-common.ps1`、`panel-styles.xaml`、`panel-dark.json`、`panel.ico` | 窗口的公共函数、样式、深色对照表、图标。安装程序也用中间两个 |
| `onedrive.mjs` | 认出放在 OneDrive 同步文件夹里的目录，体检用 |
| `gui.mjs` | 设置窗口的后台，每个操作调一次，输出 JSON |
| `menu.mjs` | 数字菜单（含切换语言） |
| `i18n.mjs` | 选语言、取文案、认确认词 |
| `lang-zh-Hans.mjs`、`lang-en.mjs` | 各语言的文案。要平铺在这一层：打包脚本跳过子文件夹，也跳过 `test`、`fake-` 开头的文件 |
| `clients.mjs` | 各客户端的配置文件位置和写法 |
| `config.mjs` | 读写配置：保留格式、备份、读回核对、还原 |
| `actions.mjs` | 接入、撤销、还原、找 BetterGI 目录 |
| `cherry.mjs` | Cherry Studio 的导入链接：生成、打开、体检里的那一行 |
| `checks.mjs` | 体检 |
| `common.mjs` | 共用常量 |
| `test.mjs`、`test-undo.mjs`、`test-cherry.mjs`、`test-kilo-5ire.mjs`、`test-panel.ps1`、`test-panel-cli.mjs` | 测试，不进发布包。窗口测试会在屏幕外真的打开窗口逐个点按钮，计划任务是假的 |
| `.gitattributes` | 让 `.cmd` 固定用 CRLF 换行，不进发布包 |
