# 发布包打包脚本

把现成的各部分拼成一个解压即用的 `BetterGI-MCP` 文件夹，目录约定见 [需求与架构](../docs/需求与架构.md) 第 10 节。

脚本**只拼装和检查**，不编译、不联网下载。编译由本机先做好。零依赖，Node 18.17 以上能跑。

## 先准备好这几样

| 参数 | 是什么 | 去哪拿 |
|---|---|---|
| `--publish` | 增强版的 Release 产物目录 | 按第 10 节的编译参数编译出来，参数里要有 `-p:SelfContained=true`、`-p:PathMap=…`、`-p:Version=版本号` |
| `--deps` | 这次编译留下的 `BetterGI.deps.json`，写着实际打进包的组件 | 分支里的 `BetterGenshinImpact/obj/Release/net8.0-windows10.0.22621.0/win-x64/`。要和 `--publish` 是同一次编译的，版本号对不上会停 |
| `--nuget` | 可选，NuGet 包目录 | 默认 `%USERPROFILE%\.nuget\packages`，编译过就有 |
| `--official` | 官方 BetterGI 0.68.0 的解压目录 | 只从里面取 `Assets/Map/Editor/index.html` 和 `Assets/Web/ScriptRepo/index.html` 两个文件，别的都不碰 |
| `--node` | Node.js **v26.15.0** 官方 Windows x64 单文件 | <https://nodejs.org/dist/v26.15.0/win-x64/node.exe>，约 95 MB。脚本会核对 SHA-256，不是这一份就停 |
| `--node-license` | Node.js 的许可证原文 | <https://raw.githubusercontent.com/nodejs/node/v26.15.0/LICENSE> |
| `--bgi-license` | BetterGI 的 GPL-3.0 许可证原文 | BetterGI 源码根目录的 `LICENSE` |
| `--source-url` | 增强版完整源码的网址 | 公开后的 BetterGI 分支仓库地址，`https://` 开头 |
| `--version` | 版本号 | “官方版本+mcp.8 位日期”，如 `0.68.0+mcp.20261213`；同一天再发一版时末尾加 `.2` |
| `--out` | 输出目录 | 必须还不存在，建议放在 `release/out/` 下（已被 git 忽略） |
| `--zip` | 可选，另外打成 `输出目录.zip` | |

node.exe 的 SHA-256 写在 `pack.mjs` 开头的 `NODE` 常量里，取自 <https://nodejs.org/dist/v26.15.0/SHASUMS256.txt> 中 `win-x64/node.exe` 那一行。换 Node 版本时，版本、网址、哈希三项一起改。

这些直接从本仓库取，不用另给参数：

| 包里的位置 | 仓库里的来源 |
|---|---|
| `BGI_MCP/server/` | `BGI_MCP/server/` |
| `BGI_MCP/setup/`（含 `lang-*.mjs` 语言文件） | `BGI_MCP/setup/` |
| 最外层的双击入口 `接入AI客户端.cmd`、`Connect-AI-Client.cmd`（英文名，给非中文系统用） | `BGI_MCP/setup/` |
| 最外层的使用说明 `使用说明.html`（简中）、`guide.zh-Hant.html`、`guide.en.html`、`guide.ja.html` | `docs/`，文件名不变 |

## 用法

在仓库根目录运行（PowerShell 里续行用反引号）：

```powershell
node release/pack.mjs `
  --publish   D:\build\publish `
  --deps      bettergi-src\BetterGenshinImpact\obj\Release\net8.0-windows10.0.22621.0\win-x64\BetterGI.deps.json `
  --official  D:\BetterGI-0.68.0 `
  --node      D:\downloads\node.exe `
  --node-license D:\downloads\NODE_LICENSE `
  --bgi-license  bettergi-src\LICENSE `
  --source-url https://github.com/Ibenlau/BetterGI-MCP-source `
  --version   0.68.0+mcp.20261213 `
  --out       release\out\BetterGI-MCP `
  --zip
```

成功时打印文件数、总大小、按约定没带的文件。有问题时**一个文件都不写**，把所有问题一次列出来，退出码 1。

## 它会做什么

- **原样带上** Release 产物，但按上游发布流程去掉 `BetterGI.update.exe`、`*.pdb`、`*.lib`、`*ffmpeg*.dll`。
- **从官方包补** 两个内置网页。
- **放好** `BGI_MCP/node/node.exe`、`BGI_MCP/server/`、`BGI_MCP/setup/`（不带测试、假程序、隐藏文件、子文件夹），两个双击入口和四份使用说明放最外层，`BGI_MCP/setup/` 里不重复放入口。
- **写** `LICENSES/`：BetterGI 和 Node.js 的许可证原文，`源码地址.txt` 写版本号和源码网址；`第三方组件清单.txt` 和 `第三方许可证原文.txt` 按 `BetterGI.deps.json` 自动生成。
- **写** `SHA256SUMS.txt`：每个文件一行“哈希 两个空格 相对路径”。在 Windows 上可以用 `Get-FileHash -Algorithm SHA256 文件` 对照。

## 第三方许可证

`licenses.mjs` 先取 NuGet 包里自带的原文，包里没带的用 `licenses/` 里存好的，对照表是 `licenses/components.json`。字体、模型、内置网页这些不是 NuGet 包的，也登记在那里，**换了要手动改**。

升级依赖后如果报“没有许可证原文”，去那个组件的源码仓库把原文存进 `licenses/`，再登记一行。

## 它会拦下什么

缺了下面这些会停，并说清缺什么：`BetterGI.exe`、`Assets/`、5 个 `*_cor3.dll`（说明没带 `SelfContained`）、官方包里的两个网页、`server.mjs`、`setup.mjs`、两个双击入口、四份使用说明、两份许可证、任何一个第三方组件的许可证原文。

发现下面这些也会停，**不会悄悄删掉**，要你自己去处理：

- `User/config.json`、日志（`*.log`、`log/`、`logs/`）、内置网页的浏览数据（`*.WebView2/`）
- 密钥：`.env`、`*.pem`、`*.key`、`*.pfx`、SSH 私钥这类文件；文本文件里像 `sk-…`、`AIza…`、`ghp_…`、私钥头这样的内容
- 个人路径：任何文件（包括 exe、dll）里出现本机的用户目录，多半是编译时漏了 `PathMap`；文本文件里出现别人的 `C:\Users\某人\`、`/home/某人/`
- 第三方脚本和参考代码：`BGI_MCP/`、`story-ref/`、`Repos/`，以及 `User/` 下的 `JsScript`、`AutoPathing`、`KeyMouseScript`、`ScriptGroup`
- 两个双击入口不是 CRLF 换行
- 使用说明里的相对链接（含 URL 编码的中文文件名）指向的文件不在包里、指到包外，或写成了绝对路径。网址和页内锚点不查
- Release 产物最外层有和双击入口、使用说明、`SHA256SUMS.txt` 同名的文件
- 输出目录、`输出目录.partial`、`输出目录.zip` 已经存在：不覆盖，请换个名字

只给警告、照样打包的：`BetterGI.exe` 里找不到 `--version` 给的版本号（提醒检查编译时是否带了 `-p:Version`）。

## 压缩包

`--zip` 用 Node 自带的 zlib 写 zip，文件名按 UTF-8 存并打上 UTF-8 标志，另附 Info-ZIP 的 Unicode 路径字段，中文文件名解压后不该乱码。不支持 ZIP64：超过 65535 个条目或 4 GB 会报错，这时改用 7-Zip 之类的工具压缩文件夹。

> 已用 Windows 资源管理器解压核对过真实大小的包（约 920 MB），中文文件名正常。7-Zip 还没试过。

## 升级包

完整包打好后，再打一个只含改动文件的升级包。`--old` 给以前每一版的 `SHA256SUMS.txt`（发布包最外层就有），给了哪几版，就能从哪几版直接升：

```powershell
node release/upgrade.mjs --new release\out\v04\BetterGI-MCP --old v01\SHA256SUMS.txt --old v03\SHA256SUMS.txt --out release\out\v04\BetterGI-MCP-upgrade-0.68.0-mcp.20261219.zip
```

压缩包里不套文件夹，解压后覆盖旧文件夹。`User` 里除了 `I18n` 有别的文件变了会停下，这时只发完整包。新版删掉的文件会留在旧文件夹里，脚本会列出来。

## 传到国内下载站

GitHub Release 发出去之后再做。`publish-r2.mjs` 把同样的两个 zip 传到 `https://dl.monodock.org/bettergi-mcp/`，再更新客户端查的 `latest.json`。没有升级包的版本不给 `--upgrade`，清单就指向完整包。

先预览，不联网、不需要凭据：

```powershell
node release/publish-r2.mjs --zip 完整包.zip --upgrade 升级包.zip --version 0.68.0+mcp.20261213
```

上传要一个只能读写这个存储桶的 R2 令牌，写进 `release/.env`（已被 git 忽略，**不要提交，也不要贴到聊天里**）：

```
R2_ENDPOINT=https://<账户 ID>.r2.cloudflarestorage.com
R2_ACCESS_KEY_ID=…
R2_SECRET_ACCESS_KEY=…
```

确认后上传（要 Node 20.6 以上）：

```powershell
node --env-file=release/.env release/publish-r2.mjs --zip 完整包.zip --upgrade 升级包.zip --version 0.68.0+mcp.20261213 --upload
```

- 和 GitHub Release 里的附件 SHA-256 不一样就不传；同名不同内容不覆盖；压缩包能公开下载了才换 `latest.json`。中途失败直接重跑，传过的会跳过。
- 想退回上一版，用上一版的两个 zip 和版本号再跑一次，清单就指回去。
- 免费存储 10 GB，每版约 0.7 GB，快满时到 Cloudflare 后台删旧的 zip。

## 测试

```
node release/test.mjs
node release/test-r2.mjs
```

`test-r2.mjs` 在本机起一个假的下载站，测签名、上传、重跑跳过和几条拦截，不联网。`test.mjs` 测打包：

在临时目录里造假的 Release 产物、官方包和仓库，测主路径（目录结构、排除、校验和、zip 里的中文名，以及四份说明、两个入口、语言文件都在该在的位置）和几条拦截（输出已存在、node.exe 不对、混入配置/日志/本机路径/密钥、和包里文件重名、缺必需文件、入口不是 CRLF、说明里的链接失效、参数不对）。Linux、Windows 都能跑，跑完删掉临时目录。
