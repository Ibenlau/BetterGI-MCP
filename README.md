# BetterGI-MCP

**简体中文** | [English](README.en.md)

让你的 AI 助手用上 [BetterGI](https://github.com/babalae/better-genshin-impact)，说一句话它就去原神里帮你跑

介绍和下载：[bettergi.monodock.org](https://bettergi.monodock.org/)

这是 BetterGI 的非官方增强版，官方功能全都在，另外加了 MCP，Claude Desktop、Cursor、Antigravity、DeepSeek Harness、Codex、Claude Code、TRAE 这些客户端都能接，接上以后 AI 可以：

- **调脚本**：说要什么材料、要多少，它挑你订阅过的路线去跑，采够就停；也能打怪拿材料
- **看画面**：截一张游戏画面，看你在哪、周围有什么
- **动手操作**：没有现成脚本时，自己转镜头、走路、跳、交互、点界面
- **写脚本**：限时竞速、同一段要反复做的，把动作存成脚本，以后直接跑
- **自动录制**（测试中）：你照常玩一遍，路线、对话和战斗自动存成能回放的脚本，默认关闭，在 BetterGI 的“MCP”页打开
- **去分身里玩**（测试中）：游戏和 AI 都放到另一个桌面，不抢你的鼠标键盘，怎么开看[使用说明](docs/使用说明.html)第 6 节

> **有封号风险，自己承担**：自动化操作违反原神的用户协议；本项目不读写游戏内存、不注入游戏进程、不绕过反作弊

## 怎么用

1. 双击运行 [BetterGI-MCP.OnlineInst.exe](https://dl.monodock.org/bettergi-mcp/BetterGI-MCP.OnlineInst.exe)，点“安装”
2. 打开安装文件夹里的 `接入AI客户端.cmd`，在你用的客户端那一行点“接入”，再把客户端完全退出重开；也可以把 `AI_SETUP_AND_USAGE.md` 开头那句话发给 AI，让它自己接
3. 打开 BetterGI，再打开原神，直接跟 AI 说话

安装时会下载约 550 MB，电脑上有官方 BetterGI 0.69.0 的只要约 90 MB，没有 .NET 8 会自动装好；已经装过的也运行它，只下载变了的部分，设置都留着

详细步骤看[使用说明](docs/使用说明.html)，每个版本改了什么看[更新日志](CHANGELOG.md)，国内网络用 Cherry Studio 的步骤也在使用说明第 3 节

**要求**

- 64 位 Windows，原神 1920×1080 窗口化
- 游戏语言是简体中文、繁體中文、English、Français、Italiano 之一，BetterGI 的“设置 → 原神游戏语言”要选成一样的，不然 AI 会认错画面
- 模型要能看图片

<details>
<summary>下载或打开时被 Edge、Windows 拦下？</summary>

程序没买数字签名，所以会拦一下，先确认是从上面的网址或本仓库的发布页下载的，再放行：

- Edge 提示“不常下载”：鼠标移到那一条上，点“⋯ → 保留”，再点“删除”旁边的小箭头，选“仍然保留”
- 弹出蓝色的“Windows 已保护你的电脑”：点“更多信息”，再点“仍要运行”

</details>

<details>
<summary>按键没反应，AI 提到“环境问题 E17”？</summary>

BetterGI 没有管理员权限，退出它重新打开，弹出“是否允许更改”时点“是”；没弹出来就右键选“以管理员身份运行”

</details>

<details>
<summary>想要离线压缩包？</summary>

到 [Releases](https://github.com/Ibenlau/BetterGI-MCP/releases/latest) 下载 `BetterGI-MCP-版本号.zip`，解压就能用，要先自己装好 [.NET 8 桌面运行时](https://aka.ms/dotnet/8.0/windowsdesktop-runtime-win-x64.exe)

</details>

## 给 AI 的权限

在 BetterGI 的“MCP”页选，只有你能换，F12 急停在哪一档都有效；AI 在桌面分身里玩时，急停按 `Ctrl+Alt+F12`

- **限制**（默认）：祈愿、充值、购买、消耗、分解这类按钮都拦下，留给你自己点
- **部分访问**：可以花原粹树脂、浓缩树脂，合成、锻造、升天赋、突破；智识之冕、武器原胚这类稀缺材料，或一次超过 10 万摩拉的，还是拦下
- **完全访问**：再放开购买、强化、精炼等；充值、抽卡、分解等销毁、账号操作照样拦下，重新打开 BetterGI 会回到之前那一档

拦截只管 AI 自己的点击和按键（包括它写的脚本），靠识别文字，不保证每次都拦住；**现成的脚本和配置组在哪一档都直接跑，里面的点击不检查**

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

- 米哈游版简体中文最稳，HoYoverse 版和其他语言碰到问题直接提 [Issues](https://github.com/Ibenlau/BetterGI-MCP/issues)
- 界面选日、俄、意文时，官方没译的和本项目加的文字显示英文
- 路线和脚本的名字都是中文，跟 AI 说材料名时用自己的语言就行，它会换成中文去查
- 这些官方功能只支持简体中文，游戏用其他语言多半会卡住：自动地脉花、幽境危战、讨伐世界 Boss、合成材料、切换队伍和角色、探索派遣、兑换码、自动秘境的提升指南模式、启动后自动点进登录页

## 目前做不到的

- 没有脚本的机关和解谜，AI 多半解不开，要你自己来
- 自动录制换个地方不一定一次走通，认不准的地方会停下等你接手

## 仓库里有什么

| 路径 | 内容 |
|---|---|
| `BGI_MCP/server/` | MCP 服务端（Node，零依赖），[工具列表](BGI_MCP/server/README.md) |
| `BGI_MCP/setup/` | 一键接入 AI 客户端和体检 |
| `release/` | 打发布包的脚本 |
| `installer/` | 在线安装、更新、卸载程序 |
| `docs/` | 使用说明和给开发者的[架构说明](docs/架构说明.md) |

修改版 BetterGI 的 C# 源码在 [BetterGI-MCP-source](https://github.com/Ibenlau/BetterGI-MCP-source)，标签和本仓库的 Release 一一对应

## 测试

```powershell
node BGI_MCP/server/test.mjs   # 只能在 Windows 上跑；Linux 上跑 test-logic.mjs
node BGI_MCP/setup/test.mjs
node release/test.mjs
```

都用临时目录和假程序，不碰真的 BetterGI 和游戏

## 许可证和致谢

本仓库使用 [GPL-3.0](LICENSE)，发布包里其他组件的许可证见包内的 `LICENSES` 文件夹

- [BetterGI](https://github.com/babalae/better-genshin-impact)（GPL-3.0）：本项目的基础；用这个版本遇到问题，双击文件夹里的“反馈问题.cmd”（不用账号）或提到本仓库，别去打扰官方
- 社区脚本“带CD管理和目标设定的自动采集”（作者 Ayaka-Main）：采集用的刷新时间表和角色对照表
- 社区脚本“背包材料统计”（作者吉吉喵）：打怪拿材料用的掉落表和刷新时间
