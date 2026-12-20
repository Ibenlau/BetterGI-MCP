# BetterGI-MCP

**简体中文** | [繁體中文](README.zh-Hant.md) | [English](README.en.md) | [日本語](README.ja.md)

让你的 AI 助手用上 [BetterGI](https://github.com/babalae/better-genshin-impact)。介绍和下载：[bettergi.monodock.org](https://bettergi.monodock.org/)

这是 BetterGI 0.68.0 的非官方增强版：官方的功能全部保留，另外加了 MCP，Claude Desktop、Cursor、Antigravity 这类支持 MCP 的客户端可以：

- **调脚本**：你说要什么材料、要多少，它挑你订阅过的采集路线去跑，采够了就停。
- **看画面**：截一张游戏画面，看你在哪、周围有什么。
- **动手操作**：没有现成脚本时，自己转镜头、走路、跳、交互、点界面。
- **AI 写脚本**：限时竞速、要边走边转向，或同一段要反复做时，AI 把一串动作存成脚本，由 BetterGI 按时刻执行，以后直接跑。
- **切换账号**：有几个原神账号时，双击 `切换账号.cmd`，点一下就换到另一个号，不用重新登录。也可以让 AI 替你换，这项默认关闭，要先在接入工具里开启。

> 自动化操作违反原神的用户协议，有封号风险，请自行承担。本项目不读写游戏内存、不注入游戏进程、不绕过反作弊。

## 怎么用

双击运行 [BetterGI-MCP.OnlineInst.exe](https://dl.monodock.org/bettergi-mcp/BetterGI-MCP.OnlineInst.exe)（不到 1 MB），点“安装”就行。它会下载约 550 MB；电脑上没有 .NET 8 时，会先从微软官网下载安装。装好后打开安装文件夹里的 `使用说明.html`，照着三步做。接入 AI 客户端时，双击文件夹里的 `接入AI客户端.cmd`。先打开 BetterGI，再打开原神，AI 要看画面或操控时会自动连上游戏。不下载也可以先看[使用说明](docs/使用说明.html)。每个版本改了什么，见[更新日志](CHANGELOG.md)。

程序没有购买数字签名，下载和第一次打开时可能被拦。先确认是从上面的网址或本仓库的发布页下载的，再放行：

- Edge 提示“不常下载”、没让下载完：鼠标移到那一条上，点“⋯ → 保留”，再点“删除”旁边的小箭头，选“仍然保留”。
- 打开时弹出蓝色的“Windows 已保护你的电脑”：点“更多信息”，再点“仍要运行”。

已经装过的，也运行它，只下载变了的部分，设置和存过的账号都会留着。想要离线压缩包，到 [Releases](https://github.com/Ibenlau/BetterGI-MCP/releases/latest) 下载 `BetterGI-MCP-版本号.zip`，解压就能用，但要先自己装好 [.NET 8 桌面运行时](https://aka.ms/dotnet/8.0/windowsdesktop-runtime-win-x64.exe)。

要求：64 位 Windows；原神 1920×1080 窗口化；游戏语言是简体中文、繁體中文、English、日本語、Français、Italiano 之一；用的模型要能看图片。

BetterGI 的“设置 → 原神游戏语言”要和游戏里选的语言一致，否则 AI 会认错画面。

## 支持的语言

| 语言 | 游戏画面识别 | BetterGI 界面 | 接入工具和说明 |
|---|---|---|---|
| 简体中文 | 米哈游版实测通过 | 支持 | 支持 |
| 繁體中文 | 已适配，待验证 | 支持 | 支持 |
| English | 已适配，待验证 | 支持 | 支持 |
| 日本語 | 仅供测试（官方不支持，本项目新增） | 支持 | 支持 |
| Français | 已适配，待验证 | 不支持 | 用英文 |
| Italiano | 已适配，待验证 | 支持 | 用英文 |
| Русский | 不支持 | 支持 | 用英文 |

“已适配，待验证”是指已适配，待 HoYoverse 版/社区实机验证，欢迎到 [Issues](https://github.com/Ibenlau/BetterGI-MCP/issues) 反馈。“仅供测试”是指官方 BetterGI 不支持这种语言，能不能用没有保证。

**下面这些官方功能只支持简体中文**，游戏用其他语言时多半会卡住或失败：自动地脉花、幽境危战、讨伐世界 Boss、合成材料、切换队伍和角色、探索派遣、兑换码、自动秘境的培养指南模式、启动后自动点进登录页（要自己点一下“开始游戏”）。这是官方 BetterGI 原有的限制。

社区的采集路线和脚本的名称、说明都是中文。对 AI 说材料名时用自己的语言就行，AI 会换成中文去查。

## 现在做到什么程度

- **目前只有米哈游版简体中文完整实测过。** HoYoverse 版初步试过繁中、英、日、法、意五种界面：看画面、调时间正常；传送只试过日语界面；其余待验证。
- 查脚本、按数量采集、看画面、操控角色、脚本中途接手再交回，都在米哈游版实测过。
- AI 写脚本是新功能，只在米哈游版试过存、跑、拦截和中途停下，还没有在限时挑战里试过。
- 多账号切换用真号试过米哈游版和 HoYoverse 版（都是简体中文界面），不支持 B 服。密码和扫码都由你自己在游戏里完成，登录状态加密存在本机。
- 模型独立解谜没有验证通过，没有脚本的机关多半要人帮忙。

## 仓库里有什么

| 路径 | 内容 |
|---|---|
| `BGI_MCP/server/` | MCP 服务端（Node，零依赖），工具列表见[它的说明](BGI_MCP/server/README.md)（另有繁中、英文、日文译本） |
| `BGI_MCP/setup/` | 一键接入 AI 客户端和体检的工具 |
| `BGI_MCP/accounts/` | 多账号切换和切号小窗口，见[它的说明](BGI_MCP/accounts/README.md) |
| `release/` | 打发布包的脚本 |
| `installer/` | 在线安装、更新、卸载程序 |
| `docs/` | 给用户的使用说明、给开发者的[需求与架构](docs/需求与架构.md) |

修改版 BetterGI 的 C# 源码在 [BetterGI-MCP-source](https://github.com/Ibenlau/BetterGI-MCP-source)，标签和本仓库的 Release 一一对应。

## 测试

```powershell
node BGI_MCP/server/test.mjs   # 只能在 Windows 上跑；Linux 上跑 test-logic.mjs
node BGI_MCP/setup/test.mjs
node release/test.mjs
```

都用临时目录和假程序，不碰真的 BetterGI 和游戏。

## 许可证和致谢

本仓库使用 [GPL-3.0](LICENSE)。发布包里其他组件的许可证见包内的 `LICENSES` 文件夹。

- [BetterGI](https://github.com/babalae/better-genshin-impact)（GPL-3.0）：本项目的基础。本项目不是官方版本，使用中的问题请双击文件夹里的“反馈问题.cmd”（不用账号），或提到本仓库，不要打扰官方。
- 社区脚本“带CD管理和目标设定的自动采集”（作者 Ayaka-Main）：采集用的刷新时间表和角色对照表取自它。
