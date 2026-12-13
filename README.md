# BetterGI-MCP

让你的 AI 助手用上 [BetterGI](https://github.com/babalae/better-genshin-impact)。

这是 BetterGI 0.68.0 的非官方增强版：官方的功能全部保留，另外加了 MCP，Claude Desktop、Cursor、Antigravity 这类支持 MCP 的客户端可以：

- **调脚本**：你说要什么材料、要多少，它挑你订阅过的采集路线去跑，采够了就停。
- **看画面**：截一张游戏画面，看你在哪、周围有什么。
- **动手操作**：没有现成脚本时，自己转镜头、走路、跳、交互、点界面。

> 自动化操作违反原神的用户协议，有封号风险，请自行承担。本项目不读写游戏内存、不注入游戏进程、不绕过反作弊。

## 怎么用

到 [Releases](https://github.com/Ibenlau/BetterGI-MCP/releases/latest) 下载压缩包，解压后打开里面的 `使用说明.html`，照着三步做就行。不用装 .NET 和 Node.js。

要求：64 位 Windows；原神 1920×1080 窗口化、简体中文；用的模型要能看图片。

## 现在做到什么程度

- **目前只有国服实测通过，国际服待验证。**
- 查脚本、按数量采集、看画面、操控角色、脚本中途接手再交回，都在国服实测过。
- 模型独立解谜没有验证通过，没有脚本的机关多半要人帮忙。

## 仓库里有什么

| 路径 | 内容 |
|---|---|
| `BGI_MCP/server/` | MCP 服务端（Node，零依赖），工具列表见[它的说明](BGI_MCP/server/README.md) |
| `BGI_MCP/setup/` | 一键接入 AI 客户端和体检的工具 |
| `release/` | 打发布包的脚本 |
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

- [BetterGI](https://github.com/babalae/better-genshin-impact)（GPL-3.0）：本项目的基础。本项目不是官方版本，使用中的问题请提到本仓库，不要打扰官方。
- 社区脚本“带CD管理和目标设定的自动采集”（作者 Ayaka-Main）：采集用的刷新时间表和角色对照表取自它。
