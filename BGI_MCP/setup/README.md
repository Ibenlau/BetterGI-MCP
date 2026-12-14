# 把 BetterGI 接进 AI 客户端

这个小工具做这几件事：

1. **接入**：让 Claude Desktop、Cursor、Antigravity 这类 AI 客户端能用上 BetterGI 的 MCP 功能。
2. **体检**：用起来不对劲时，一项项查出哪里没配好，并告诉你下一步怎么做。
3. **撤销接入**、**还原备份**：改错了能退回去。

它不会启动 BetterGI 和游戏，不改注册表，不要管理员权限，也不联网上传任何东西。

界面有简体中文、繁體中文、English、日本語四种，默认跟着系统语言，见下面的“界面语言”。

> 双击入口和菜单在 Windows 11 上试过。客户端重启后能不能真的加载，还没验证，见文末“还没验证的部分”。

## 最简单的用法：双击

在 BetterGI 文件夹里双击 **`接入AI客户端.cmd`**（不是中文系统的话，双击 **`Connect-AI-Client.cmd`**，两个完全一样），会打开一个窗口，显示：

```
请选择要做什么：
  1  接入：让已装的 Claude Desktop、Cursor、Antigravity 用上 BetterGI
  2  体检：查一查哪里没配好
  3  撤销接入：从这些客户端里删掉 bettergi 这一项
  4  还原备份：把配置文件换回以前备份的样子
  5  退出
  6  切换语言（Language）
```

输入数字后按回车。做完一项会回到这个菜单，选 5 退出，窗口会停住等你按任意键再关。选 6 可以换成别的语言，马上生效。

- 找不到 BetterGI 时，会请你把 `BetterGI.exe` 拖进窗口再按回车。
- 撤销和还原都要再输入 `y` 确认（`yes` 也行；中文界面还认“是”，日文界面还认“はい”），直接回车就是取消。
- 文件夹路径里有中文、空格、括号、`&` 都没关系。

`接入AI客户端.cmd` 和 `Connect-AI-Client.cmd` 内容一字不差，只是文件名不同：中文文件名在没装中文的系统上可能显示成乱码，所以另备一个英文名的。它们用自己所在的位置找 `BGI_MCP\node\node.exe` 和 `BGI_MCP\setup\setup.mjs`，所以要和 `BGI_MCP` 文件夹放在一起，不要单独挪走。源文件在 `BGI_MCP/setup/` 里，打包时复制到发布包最外层；直接在 `BGI_MCP\setup\` 里双击也能用，这时找不到自带的 `node.exe` 就用电脑上装的 Node。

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
| MCP 服务端 | 能不能启动，能不能列出工具 |
| Claude Desktop、Cursor、Antigravity 的配置 | 有没有接入，接的是不是现在这一份。商店版和普通版都在时各列一行 |
| 采集路线 | 有没有在 BetterGI 里订阅采集路线（不订阅也能用其他功能，只是不能自动采材料） |

### 第二步：接入

```
node BGI_MCP\setup\setup.mjs install
```

它会找到电脑上已装的 Claude Desktop、Cursor 和 Antigravity，把一项叫 `bettergi` 的设置加进它们的配置文件。**改完以后，把客户端完全退出再打开**（Claude Desktop 在右下角托盘里也有图标，要一起退出）。

只想接一个，就加上 `--client claude`、`--client cursor` 或 `--client antigravity`。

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

### 其他 AI 客户端

```
node BGI_MCP\setup\setup.mjs print
```

会打印一段文字，把它复制进那个客户端的 MCP 配置里。如果那里已经有 `"mcpServers"`，只把 `"bettergi"` 那一项加进去。

## 界面语言

支持简体中文（`zh-Hans`）、繁體中文（`zh-Hant`，台湾用语）、English（`en`）、日本語（`ja`）。按下面的顺序决定用哪种：

1. 写了 `--lang` 就用它，例如 `node BGI_MCP\setup\setup.mjs check --lang en`。`zh-TW`、`ja-JP` 这类写法也认。
2. 没写就看系统语言（Node 的 `Intl` 读到的 locale，在 Windows 上是“区域格式”，不是“显示语言”）：`zh-TW`、`zh-HK`、`zh-MO` 和写明繁体的 `zh-Hant` 用繁中，其余中文用简中，日文用日文，其他一律英文。

只写 `--lang`、不写命令时进菜单，例如在命令行里运行 `Connect-AI-Client.cmd --lang en` 就是英文菜单。菜单里选 6 也能随时换。

换语言只改屏幕上的文字。命令、参数、退出码、写进客户端配置的内容在四种语言下完全一样。BetterGI 里的按钮名用 BetterGI 自己的译名；脚本仓库里“地方特产”“矿物”“食材与炼金”这三个文件夹名只有中文，其他语言照写中文并在括号里说明。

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
- 原来的配置文件格式有错，就停下来告诉你大概在第几行，不会覆盖它。
- 配置文件是 0 字节的空文件（有的客户端第一次打开时会建一个空文件），当作空配置处理。
- 运行多少次结果都一样；已经接好了就不会再改，也不会多出备份。
- 配置文件里可能有其他服务的密钥，所以除了 `bettergi` 这一项，屏幕上不显示配置的任何内容。
- 写进配置的 Node 是当前正在运行的这一个。用发布包自带的 `node.exe` 运行本工具，配置里就是它。

## 配置文件在哪

| 客户端 | Windows | macOS | 来源 |
|---|---|---|---|
| Claude Desktop 普通版 | `%APPDATA%\Claude\claude_desktop_config.json` | `~/Library/Application Support/Claude/claude_desktop_config.json` | [MCP 官方文档：Connect to local MCP servers](https://modelcontextprotocol.io/docs/develop/connect-local-servers) |
| Claude Desktop 商店版 | `%LOCALAPPDATA%\Claude-Data\claude_*\claude_desktop_config.json` | 无 | 官方文档没写。2026-12-13 在本机 19.9903.1.0 上从进程参数核实 |
| Claude Desktop 较早的商店版 | `%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\Claude\claude_desktop_config.json`，**未核实** | 无 | 官方文档没写。[有用户报告](https://github.com/anthropics/claude-code/issues/26073)从微软商店新装的 Claude Desktop 读的是这里 |
| Cursor | `%USERPROFILE%\.cursor\mcp.json` | `~/.cursor/mcp.json` | [Cursor 文档：MCP](https://cursor.com/docs/context/mcp)（2026-12 查询时跳转到 docs.grok.com 的同名页面，内容仍写 `~/.cursor/mcp.json`） |
| Antigravity | `%USERPROFILE%\.gemini\config\mcp_config.json` | `~/.gemini/config/mcp_config.json` | [Antigravity 文档：MCP](https://antigravity.google/docs/mcp)（2026-12 查询，写明 Antigravity 2.0、IDE、CLI 共用这一个文件） |
| Antigravity 旧位置 | `%USERPROFILE%\.gemini\antigravity\mcp_config.json`，**未核实** | `~/.gemini/antigravity/mcp_config.json` | 早期版本用过，现在的官方文档不提 |

**哪个位置的文件夹已经存在，就改哪个。** 普通版和商店版 Claude Desktop 都装了、或者 Antigravity 新旧两个位置都在，就都改，体检也分开各列一行。Claude 把数据搬走后，旧文件夹里会留下 `.user-data-left` 开头的标记，写进那里它读不到，所以跳过。Antigravity 的旧位置所在的文件夹还放着它别的东西，所以要里面已经有 `mcp_config.json` 才改。

写进 Cursor 的一项带 `"type": "stdio"`（Cursor 文档的字段表要求）；Claude Desktop 和 Antigravity 不带（Antigravity 文档说没有这个字段，靠有没有 `command` 判断）。

Claude Desktop 的“设置 → 开发者 → 编辑配置”会打开一个配置文件，但商店版有时打开的不是它实际在读的那个（见上面的报告）。Antigravity 里可以在 MCP 设置里点“Copy Config File Path”看它用的是哪个。和上表都不一样时，用 `--config` 指定：

```
node BGI_MCP\setup\setup.mjs install --client claude --config "C:\实际\路径\claude_desktop_config.json"
```

## 还没验证的部分

已在 Windows 沙盒（2026-12-13）里用真键盘试过：在带中文、空格、括号、`&` 的文件夹里双击 `接入AI客户端.cmd`，接入、体检、撤销、还原、退出后停住都正常，中文不乱码。客户端配置是模拟的。

还没验证的：

- 把 BetterGI.exe 拖进窗口、按 Ctrl+C。
- 各客户端重启后能不能加载写进去的 bettergi。普通版和较早的商店版 Claude Desktop、Cursor、Antigravity 是不是真的读上表的位置。
- Antigravity 的旧位置 `.gemini\antigravity\mcp_config.json` 现在的版本还读不读，未核实。
- Claude Desktop 开着的时候改配置，退出时会不会把改动盖掉。说明里先让用户完全退出再打开。
- Cursor 改完配置要不要重启才生效。
- 用发布包自带的 `node.exe`、路径带中文和空格时，客户端能不能启动服务端。
- 在 Windows 上双击 `Connect-AI-Client.cmd`（内容和试过的 `接入AI客户端.cmd` 一字不差）；英文、日文系统的命令行窗口里日文、繁中显示正不正常。

## 测试

```
node BGI_MCP/setup/test.mjs
```

只用 Node 自带模块，Linux、Windows 都能跑，几秒钟。全部在临时目录里做，不碰你的真实配置。覆盖：新建配置、合并已有配置且其他项不变、坏 JSON 不覆盖、重复运行不变、只看不写、撤销、路径带中文和空格、体检的各项结果、记事本存的文件（带 BOM、Windows 换行、0 字节）；备份失败就不写、写完读回不对自动恢复、列出备份和还原、坏备份不用；商店版和普通版 Claude Desktop 都在、Antigravity 新旧位置都在；菜单的接入、撤销、还原；两个双击入口的静态检查（还要求两个文件一字不差）；四种语言的文案条目和占位符一致、选语言的规则、确认词；用英文走一遍接入、体检、撤销；菜单里切换语言。系统语言不一定是简中，所以检查中文文字的地方都写明了 `--lang zh-Hans`。备份失败和读回不对是在进程内把文件操作换成会出错的版本模拟的。

## 文件

| 文件 | 内容 |
|---|---|
| `接入AI客户端.cmd` | 双击入口，打包时复制到发布包最外层 |
| `Connect-AI-Client.cmd` | 和上面一字不差的英文名双击入口，给非中文系统用，打包时也复制到最外层 |
| `setup.mjs` | 命令行入口和帮助 |
| `menu.mjs` | 菜单（含切换语言） |
| `i18n.mjs` | 选语言、取文案、认确认词 |
| `lang-zh-Hans.mjs`、`lang-zh-Hant.mjs`、`lang-en.mjs`、`lang-ja.mjs` | 各语言的文案。要平铺在这一层：打包脚本跳过子文件夹，也跳过 `test`、`fake-` 开头的文件 |
| `clients.mjs` | 各客户端的配置文件位置和写法 |
| `config.mjs` | 读写配置：保留格式、备份、读回核对、还原 |
| `actions.mjs` | 接入、撤销、还原、找 BetterGI 目录 |
| `checks.mjs` | 体检 |
| `common.mjs` | 共用常量 |
| `test.mjs` | 测试，不进发布包 |
| `.gitattributes` | 让 `.cmd` 固定用 CRLF 换行，不进发布包 |
