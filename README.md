# BetterGI-MCP

**简体中文** | [English](README.en.md)

加了 MCP 接口的 [BetterGI](https://github.com/babalae/better-genshin-impact) 改版。说一句话，你的 AI 助手就去原神里替你干活。

[官网和下载](https://bettergi.monodock.org/) · [使用说明](docs/使用说明.html) · [更新日志](CHANGELOG.md)

> 非官方项目。自动化操作违反原神用户协议，**有封号风险，自己承担**。本项目不读写游戏内存、不注入游戏进程、不绕过反作弊。

## 比官方 BetterGI 多了什么

官方 BetterGI 0.69.0 的功能都在，不用 AI 也照常用。适配原神 7.3。

- **找路线跑脚本**：说要什么材料、要多少，它挑你订阅过、已刷新的路线跑，够了就停。也能打怪拿材料，低阶 3 个折算 1 个，只折算，不替你合成。
- **没脚本就看画面动手**：自己转镜头、走路、跳、交互、点界面。也能跟着任务导航走（测试中）：按 V，跟着地上的星光走，走不动、快没血时停下。
- **重复的事存成脚本**：限时竞速、要反复做的段落，存下来以后直接跑。自动录制（测试中）更省事，你照常玩一遍，路线、对话和战斗就存成能回放的脚本。
- **桌面分身**（测试中）：游戏和 AI 放到另一个桌面，不抢你的鼠标键盘。
- **权限归你管**：三档权限，加上一键急停。

AI 操作时，画面左侧有两行小字，写着它在做什么、截了几张图、怎么停下。小字不挡鼠标，AI 也看不到。按 `N` 隐藏或展开，AI 停手 2 分钟自己收起。默认开着，在“MCP”页可以关。

需要多账号切换，用独立工具 [genshin-account-switcher](https://github.com/Ibenlau/genshin-account-switcher)。

## 3 分钟上手

**要求**

- 64 位 Windows
- 原神 1920×1080 窗口化，窗口放在最前面
- 游戏语言是简体中文、繁體中文、English、Français、Italiano 之一，BetterGI 的“设置 → 原神游戏语言”选成一样的，不然 AI 会认错画面
- AI 客户端和模型自己准备，模型要能看图片

**三步**

1. **安装**：双击运行 [BetterGI-MCP.OnlineInst.exe](https://dl.monodock.org/bettergi-mcp/BetterGI-MCP.OnlineInst.exe)（不到 1 MB），点“安装”
2. **接入 AI 客户端**：打开安装文件夹里的 `接入AI客户端.cmd`，在你用的客户端那一行点“接入”，再把客户端完全退出重开
3. **开聊**：打开 BetterGI，再打开原神，直接跟 AI 说话。AI 要看画面或动手时，BetterGI 会自己连上游戏

可以一键接入的有 Claude Desktop、Cursor、Antigravity、DeepSeek Harness、Codex、Claude Code、TRAE、Kilo Code、5ire。Cherry Studio 要 v2.2.10 以上，点“一键导入”。别的客户端复制配置。也可以把 `AI_SETUP_AND_USAGE.md` 开头那句话发给 AI，让它自己接。

全新安装要下载约 550 MB。电脑上有官方 BetterGI 0.69.0 的，只要约 90 MB。装好约占 800 MB。没有 .NET 8 会自动从微软官网装。已经装过的也运行它，只下载变了的部分，设置和保存的账号都留着。

国内网络用 Cherry Studio 的步骤、桌面分身怎么开，看[使用说明](docs/使用说明.html)。安装文件夹里也有一份。

<details>
<summary>下载或打开时被 Edge、Windows 拦下？</summary>

程序没有数字签名，所以会拦一下。先确认是从上面的网址或本仓库的发布页下载的，再放行。

- Edge 提示“不常下载”时，鼠标移到那一条上，点“⋯ → 保留”，再点“删除”旁边的小箭头，选“仍然保留”
- 弹出蓝色的“Windows 已保护你的电脑”时，点“更多信息”，再点“仍要运行”

</details>

<details>
<summary>按键没反应，AI 提到“环境问题 E17”？</summary>

BetterGI 没有管理员权限，按键送不进游戏。退出它重新打开，弹出“是否允许更改”时点“是”。没弹出来就右键选“以管理员身份运行”。

</details>

<details>
<summary>想要离线压缩包？</summary>

到 [Releases](https://github.com/Ibenlau/BetterGI-MCP/releases/latest) 下载 `BetterGI-MCP-版本号.zip`，解压就能用。要先自己装好 [.NET 8 桌面运行时](https://aka.ms/dotnet/8.0/windowsdesktop-runtime-win-x64.exe)。

</details>

## 权限控制

在 BetterGI 的“MCP”页选，只有你能换，AI 换不了。

| 档位 | AI 能做 | 仍然拦下 |
|---|---|---|
| 限制（默认） | 看画面、走路、对话、点普通按钮 | 祈愿、充值、购买、消耗、分解这类按钮，账号操作 |
| 部分访问 | 再放开花原粹树脂、浓缩树脂，合成、锻造、升天赋、突破 | 智识之冕、武器原胚这类稀缺材料，一次超过 10 万摩拉，祈愿、充值、购买、分解、强化、精炼、账号操作 |
| 完全访问 | 再放开购买、强化、精炼等。只在这次运行有效，重开 BetterGI 回到之前那一档 | 充值、抽卡、分解等销毁、账号操作 |

**充值、抽卡、分解等销毁、账号操作，三档都拦下。**

急停按 `F12`。AI 动过手以后，哪一档都有效。AI 在桌面分身里玩时按 `Ctrl+Alt+F12`，只按 `F12` 停不了分身。

### 装之前说清楚

**拦截管到哪**

- 拦截靠识别画面文字，不保证每次都拦住，请在旁边看着
- 只管 AI 自己的点击和按键，包括它写的脚本
- **现成的脚本和配置组哪一档都直接跑，里面的点击不检查**

**模型和解谜**

- 本项目不含 AI，也不收费
- 游戏截图会发给你选的 AI 服务商
- 没有脚本的机关和解谜，AI 多半解不开，要你自己来

**打怪、任务导航和录制**

- 采材料、打怪都要先订阅路线。打怪订阅“敌人与魔物”，队伍要打得过
- 跟着任务导航走时，在旁边看着点
- 自动录制默认关闭，在“MCP”页打开。1 小时最多约 0.5 GB，满 5 GB 自动清掉最旧的画面
- 录下来的脚本换个地方不一定一次走通，认不准的地方会停下等你接手

**秘境**

- 普通秘境里大地图打得开。AI 传送会直接离开秘境，没打完的挑战作废。AI 会收到提醒
- 剧情秘境、剧情挑战这类打不开大地图的地方，AI 要传送时会停下告诉你，不替你退出
- AI 自己在秘境里打怪时有人倒下，它会停手，人留在秘境里
- 现成的 JS 脚本和配置组照官方来，可能会退出秘境

**桌面分身**

- 按 Windows 11 专业版做的，别的系统不一定能用
- 多占约 2.4 GB 内存
- 跑的时候别锁屏
- 用完点“注销分身”

## 支持的语言

| 语言 | 游戏画面识别 | BetterGI 界面 | 接入工具和说明 |
|---|---|---|---|
| 简体中文 | 支持，最稳 | 支持 | 支持 |
| 繁體中文 | 已适配 | 支持（自动转换） | 用简体中文 |
| English | 已适配 | 支持 | 支持 |
| 日本語 | 不支持 | 支持 | 用英文 |
| Français | 已适配 | 不支持 | 用英文 |
| Italiano | 已适配 | 支持 | 用英文 |
| Русский | 不支持 | 支持 | 用英文 |

- 米哈游版简体中文最稳。HoYoverse 版和其他语言碰到问题，直接提 [Issues](https://github.com/Ibenlau/BetterGI-MCP/issues)
- 界面选日、俄、意文时，官方没译的和本项目加的文字显示英文
- 路线和脚本的名字都是中文。跟 AI 说材料名用自己的语言就行，它会换成中文去查
- 下面这些官方功能只支持简体中文，这是官方 BetterGI 的限制。游戏用其他语言多半会卡住
  - 自动地脉花、幽境危战、讨伐世界 Boss、合成材料、切换队伍和角色、探索派遣、兑换码、自动秘境的提升指南模式、启动后自动点进登录页

## 仓库里有什么

| 路径 | 内容 |
|---|---|
| `BGI_MCP/server/` | MCP 服务端（Node，零依赖），[工具列表](BGI_MCP/server/README.md) |
| `BGI_MCP/setup/` | 一键接入 AI 客户端和体检 |
| `release/` | 打发布包的脚本 |
| `installer/` | 在线安装、更新、卸载程序 |
| `docs/` | 使用说明和给开发者的[架构说明](docs/架构说明.md) |

修改版 BetterGI 的 C# 源码在 [BetterGI-MCP-source](https://github.com/Ibenlau/BetterGI-MCP-source)，标签和本仓库的 Release 一一对应。

## 测试

```powershell
node BGI_MCP/server/test.mjs   # 只能在 Windows 上跑，Linux 上跑 test-logic.mjs
node BGI_MCP/setup/test.mjs
node release/test.mjs
```

都用临时目录和假程序，不碰真的 BetterGI 和游戏。

## 许可证和致谢

本仓库使用 [GPL-3.0](LICENSE)。发布包里其他组件的许可证见包内的 `LICENSES` 文件夹。

- [BetterGI](https://github.com/babalae/better-genshin-impact)（GPL-3.0）：本项目的基础
- 社区脚本“带CD管理和目标设定的自动采集”（作者 Ayaka-Main）：采集用的刷新时间表和角色对照表
- 社区脚本“背包材料统计”（作者吉吉喵）：打怪拿材料用的掉落表和刷新时间

## 反馈

遇到问题，双击文件夹里的“反馈问题.cmd”（不用注册账号），或提到本仓库的 [Issues](https://github.com/Ibenlau/BetterGI-MCP/issues)。这不是官方 BetterGI，别去打扰官方。
