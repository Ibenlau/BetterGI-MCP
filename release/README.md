# 发布包打包脚本

把现成的各部分拼成一个解压即用的 `BetterGI-MCP` 文件夹，目录约定见 [需求与架构](../docs/需求与架构.md) 第 10 节。

脚本**只拼装和检查**，不编译、不联网下载。编译由本机先做好。零依赖，Node 18.17 以上能跑。

## 先准备好这几样

| 参数 | 是什么 | 去哪拿 |
|---|---|---|
| `--publish` | 增强版的 Release 产物目录 | 按第 10 节的编译参数编译出来，参数里要有 `-p:SelfContained=false`、`-p:PathMap=…`、`-p:Version=版本号` |
| `--deps` | 这次编译留下的 `BetterGI.deps.json`，写着实际打进包的组件 | 分支里的 `BetterGenshinImpact/obj/Release/net8.0-windows10.0.22621.0/win-x64/`。要和 `--publish` 是同一次编译的，版本号对不上会停 |
| `--updater` | `BetterGI-MCP.update.exe` | `node installer/build.mjs --hpatchz <hpatchz.exe> --version <版本号> --out <目录>`，要和 `--version` 同一个版本号。先有签名用的公钥才能编译，见“给清单签名” |
| `--nuget` | 可选，NuGet 包目录 | 默认 `%USERPROFILE%\.nuget\packages`，编译过就有 |
| `--official` | 官方 BetterGI 的解压目录，版本要和 `--version` 前半截一致（两个网页各版本不同） | 只从里面取 `Assets/Map/Editor/index.html` 和 `Assets/Web/ScriptRepo/index.html` 两个文件，别的都不碰 |
| `--node` | Node.js **v26.15.0** 官方 Windows x64 单文件 | <https://nodejs.org/dist/v26.15.0/win-x64/node.exe>，约 95 MB。脚本会核对 SHA-256，不是这一份就停 |
| `--node-license` | Node.js 的许可证原文 | <https://raw.githubusercontent.com/nodejs/node/v26.15.0/LICENSE> |
| `--bgi-license` | BetterGI 的 GPL-3.0 许可证原文 | BetterGI 源码根目录的 `LICENSE` |
| `--source-url` | 增强版完整源码的网址 | 公开后的 BetterGI 分支仓库地址，`https://` 开头 |
| `--version` | 版本号 | “官方版本+mcp.8 位日期”，如 `0.69.0+mcp.20261227`；同一天再发一版时末尾加 `.2` |
| `--out` | 输出目录 | 必须还不存在，建议放在 `release/out/` 下（已被 git 忽略） |
| `--zip` | 可选，另外打成 `输出目录.zip` | |

node.exe 的 SHA-256 写在 `pack.mjs` 开头的 `NODE` 常量里，取自 <https://nodejs.org/dist/v26.15.0/SHASUMS256.txt> 中 `win-x64/node.exe` 那一行。换 Node 版本时，版本、网址、哈希三项一起改。

这些直接从本仓库取，不用另给参数：

| 包里的位置 | 仓库里的来源 |
|---|---|
| `BGI_MCP/server/` | `BGI_MCP/server/` |
| `BGI_MCP/setup/`（含 `lang-*.mjs` 语言文件） | `BGI_MCP/setup/` |
| 最外层的双击入口 `接入AI客户端.cmd`、`反馈问题.cmd`，以及英文名的 `Connect-AI-Client.cmd`、`Report-Problem.cmd`（给非中文系统用） | `BGI_MCP/setup/` |
| 最外层的使用说明 `使用说明.html`（简中）、`guide.en.html` | `docs/`，文件名不变 |

## 用法

在仓库根目录运行（PowerShell 里续行用反引号）：

```powershell
node release/pack.mjs `
  --publish   D:\build\publish `
  --deps      bettergi-src\BetterGenshinImpact\obj\Release\net8.0-windows10.0.22621.0\win-x64\BetterGI.deps.json `
  --updater   release\out\installer\BetterGI-MCP.update.exe `
  --official  D:\BetterGI-0.69.0 `
  --node      D:\downloads\node.exe `
  --node-license D:\downloads\NODE_LICENSE `
  --bgi-license  bettergi-src\LICENSE `
  --source-url https://github.com/Ibenlau/BetterGI-MCP-source `
  --version   0.69.0+mcp.20261227 `
  --out       release\out\BetterGI-MCP `
  --zip
```

成功时打印文件数、总大小、按约定没带的文件。有问题时**一个文件都不写**，把所有问题一次列出来，退出码 1。

## 它会做什么

- **原样带上** Release 产物，但按上游发布流程去掉 `BetterGI.update.exe`、`*.pdb`、`*.lib`、`*ffmpeg*.dll`。
- **从官方包补** 两个内置网页。
- **放好** `BGI_MCP/node/node.exe`、`BGI_MCP/server/`、`BGI_MCP/setup/`（不带测试、假程序、隐藏文件、子文件夹），四个双击入口和两份使用说明放最外层，原来的文件夹里不重复放入口。`installer/` 只带编译好的 `BetterGI-MCP.update.exe`，源码和测试都不进包。
- **写** `LICENSES/`：BetterGI 和 Node.js 的许可证原文，`源码地址.txt` 写版本号和源码网址；`第三方组件清单.txt` 和 `第三方许可证原文.txt` 按 `BetterGI.deps.json` 自动生成。
- **写** `SHA256SUMS.txt`：每个文件一行“哈希 两个空格 相对路径”。在 Windows 上可以用 `Get-FileHash -Algorithm SHA256 文件` 对照。

## 第三方许可证

`licenses.mjs` 先取 NuGet 包里自带的原文，包里没带的用 `licenses/` 里存好的，对照表是 `licenses/components.json`。字体、模型、内置网页这些不是 NuGet 包的，也登记在那里，**换了要手动改**。

升级依赖后如果报“没有许可证原文”，去那个组件的源码仓库把原文存进 `licenses/`，再登记一行。

## 它会拦下什么

缺了下面这些会停，并说清缺什么：`BetterGI.exe`、`BetterGI-MCP.update.exe`、`Assets/`、官方包里的两个网页、`BGI_MCP/` 里的必需文件（清单是 `pack.mjs` 的 `MUST_HAVE`）、四个双击入口、两份使用说明、两份许可证、任何一个第三方组件的许可证原文。

发现下面这些也会停，**不会悄悄删掉**，要你自己去处理：

- `*_cor3.dll`：说明编译时把 .NET 打进去了，要带 `-p:SelfContained=false`
- `User/config.json`、日志（`*.log`、`log/`、`logs/`）、内置网页的浏览数据（`*.WebView2/`）
- 密钥：`.env`、`*.pem`、`*.key`、`*.pfx`、SSH 私钥这类文件；文本文件里像 `sk-…`、`AIza…`、`ghp_…`、`eyJ….…`（登录令牌）、私钥头这样的内容
- 个人路径：任何文件（包括 exe、dll）里出现本机的用户目录（大小写怎么混写都算），多半是编译时漏了 `PathMap`；文本文件里出现别人的 `C:\Users\某人\`、`/home/某人/`
- 第三方脚本和参考代码：`BGI_MCP/`、`story-ref/`、`Repos/`，以及 `User/` 下的 `JsScript`、`AutoPathing`、`KeyMouseScript`、`ScriptGroup`
- 双击入口不是 CRLF 换行
- `BGI_MCP/` 里的代码用 `import` 引用了没打进包的文件（新模块漏了，或者引用了测试）
- 使用说明里的相对链接（含 URL 编码的中文文件名）指向的文件不在包里、指到包外，或写成了绝对路径。网址和页内锚点不查
- Release 产物最外层有和双击入口、使用说明、`SHA256SUMS.txt` 同名的文件
- 输出目录、`输出目录.partial`、`输出目录.zip` 已经存在：不覆盖，请换个名字

只给警告、照样打包的：`BetterGI.exe` 里找不到 `--version` 给的版本号（提醒检查编译时是否带了 `-p:Version`）。

## 压缩包

`--zip` 用 Node 自带的 zlib 写 zip，文件名按 UTF-8 存并打上 UTF-8 标志，另附 Info-ZIP 的 Unicode 路径字段，中文文件名解压后不该乱码。不支持 ZIP64：超过 65535 个条目或 4 GB 会报错，这时改用 7-Zip 之类的工具压缩文件夹。

> 已用 Windows 资源管理器解压核对过真实大小的包（约 920 MB），中文文件名正常。7-Zip 还没试过。

## 在线安装和更新用的文件

完整包打好后，生成 `online.json` 和 `pack-<版本>.bin`。格式和原理见[需求与架构](../docs/需求与架构.md)第 9 节。只能在 Windows 上跑。

```powershell
node release/online.mjs --new release\out\v06\BetterGI-MCP --version 0.68.0+mcp.20270101 --tools <HDiffPatch 工具文件夹> `
  --prev <上一版的 online.json> --old <上一版的发布包文件夹> --out release\out\v06\online
```

- `--tools` 里放 HDiffPatch v5.1.3 官方 Windows 64 位版的 `hdiffz.exe` 和 `hpatchz.exe`，下载地址和哈希在 `installer/build.mjs` 开头，对不上会停。
- `--prev` 一定要给（v0.5 是第一版，没有）：没变的内容引用以前的 pack，不重复上传；历代旧版的残留清单也从这里接着传下去。
  - 以前的某个 pack 里还在用的不到一成时，把这点内容搬进这一版的 pack，让旧的退役，输出里会写明是哪个。
  - 清单里的 `previous` 记着上一版用了哪些 pack，清理下载站时靠它判断哪些还不能删。
- `--old` 给以前公开过的发布包，能从哪几版用差分升级就给哪几版。没给到的版本也能升，只是下载完整文件。要用当时发布的那一份，文件和它自己的 `SHA256SUMS.txt` 对不上会停。
- 先把 `release/highlights.json` 改成这一版的：版本号，简中和英文各几条用户最感受得到的变化。更新完会显示在窗口里。版本号没改会停。发版日期还没定时，版本号先写成 `0.68.0+mcp.YYYYMMDD`：测试能过，`online.mjs` 不认，**发版当天要换成真的日期**。

## 给清单签名

更新程序只装用维护者私钥签过名的 `online.json`。没签名的，`publish-r2.mjs` 不让上传。

**第一次，只做一回。** 在自己的终端里跑（要输口令，输入时不显示），私钥放在仓库外面：

```powershell
node release/sign.mjs keygen --out D:\keys\bettergi-mcp-main.pem
node release/sign.mjs keygen --out E:\bettergi-mcp-spare.pem
```

公钥会自动写进 `installer/update-keys.json`，提交它，再编译更新程序。第二把是备用的：第一把丢了或泄露时，用它签一版，把第一把从公钥表里删掉，再补一把新的。两把都丢了，已经装好的用户就收不到更新了，只能重新下载安装程序。

- 更新程序里嵌着编译当时的公钥表。`installer/build.mjs` 每次完整重编，并核对嵌进去的就是这一份：只换公钥、不换版本号时，增量编译会把上一次（比如测试用的）公钥留在里面。
- 备用的那把直接放 U 盘（上面的 `E:`），平时拔下来；第一把也另外备份一份。口令记在别处，不和私钥放在一起。
- **私钥和口令不提交、不上传、不贴到聊天里**，也不要交给 AI。

**每次发版**，`online.mjs` 生成清单之后、发 GitHub Release 之前：

```powershell
node release/sign.mjs sign --key D:\keys\bettergi-mcp-main.pem --online release\out\v06\online
```

它直接改那个 `online.json`，并用公钥表核对一遍，钥匙不对会停。签完再改清单，要重新签。

## 传到国内下载站

GitHub Release 发出去之后再做，附件要有四个：完整压缩包、`BetterGI-MCP.OnlineInst.exe`（就是 `BetterGI-MCP.update.exe` 改个名）、签过名的 `online.json`、这一版的 pack。`publish-r2.mjs` 把同样的四个文件传到 `https://dl.monodock.org/bettergi-mcp/`，再更新客户端查的 `latest.json`。

先预览，不联网、不需要凭据：

```powershell
node release/publish-r2.mjs --zip 完整包.zip --installer BetterGI-MCP.update.exe --online release\out\v05\online --version 0.68.0+mcp.20261220
```

上传要一个只能读写这个存储桶的 R2 令牌，写进 `release/.env`（已被 git 忽略，**不要提交，也不要贴到聊天里**）：

```
R2_ENDPOINT=https://<账户 ID>.r2.cloudflarestorage.com
R2_ACCESS_KEY_ID=…
R2_SECRET_ACCESS_KEY=…
```

确认后上传（要 Node 20.6 以上），参数同上，命令开头加 `--env-file`，末尾加 `--upload`：

```powershell
node --env-file=release/.env release/publish-r2.mjs --zip … --installer … --online … --version … --upload
```

- 和 GitHub Release 里的附件 SHA-256 不一样就不传；带版本号的文件同名不同内容不覆盖；都能公开下载了才换 `latest.json`。中途失败直接重跑，传过的会跳过。
- `BetterGI-MCP.OnlineInst.exe` 和 `online.json` 名字固定，每版都会被换掉。更新程序直接读 `online.json`，所以它一换上，打开更新程序的人就会装到新版。
- 上传时连着两分钟没有动静，就当断了，停下来说清是哪个文件。
- 免费存储 10 GB，第一版约 1.1 GB，以后每版是完整压缩包加变了的内容。快满时用下面的脚本看和删，**别在 Cloudflare 后台手动挑**：以前的 pack 里可能还有这一版要用的内容，删错了用户就装不上。

## 看下载站用了多少，清旧文件

`r2-audit.mjs` 列出桶里的全部对象，按类别算占用、离 10 GB 还剩多少，再列出哪些旧文件用不着了、能腾出多少。凭据和上传用同一份 `release/.env`。**不加 `--delete` 只看不删**，每次发版前看一眼：

```powershell
node --env-file=release/.env release/r2-audit.mjs --keep-zips 2
```

看过清单、确定要删，再加 `--delete`。删了找不回来，只能重新上传：

```powershell
node --env-file=release/.env release/r2-audit.mjs --keep-zips 2 --delete
```

- `--keep-zips` 是留最新几个完整压缩包，不写就是 2，最少 1。新旧看版本号，不看上传时间。
- 能删的只有三种，加了 `--delete` 也一样：
  - 旧的完整压缩包 `BetterGI-MCP-<版本>.zip`：不在最新几个里，`latest.json` 也没指着它。
  - v0.4 的升级包 `BetterGI-MCP-upgrade-<版本>.zip`：同一版的完整压缩包不留了，它也不留。
  - `online/` 里的旧 pack：这一版和上一版都没用到。上一版用了哪些，记在 `online.json` 的 `previous` 里；v0.6 的清单还没有这一项，所以**发下一版之前一个 pack 都不会删**。比这一版还新的也不删，可能是正在发版。
- `online.json`、`latest.json`、`BetterGI-MCP.OnlineInst.exe` 删不掉。不认识的文件会单独列出来，脚本不删。
- 下面几种情况什么都不删，会说明原因：有一个清单读不到或看不懂；两个清单不是同一版，多半是发版没做完；`online.json` 要用的 pack 不在下载站上，这时用户已经装不了，要马上处理。
- 删完会重新列一遍，没删掉或 `bettergi-mcp/` 里少了别的会报错。
- 删之前想一下还有没有地方链接着它：v0.4、v0.5 的 Release 说明里写了下载站上那一版的压缩包和升级包，删掉后链接会失效。GitHub Release 的附件不受影响。
- 10 GB 是整个 Cloudflare 账户共用的，脚本只算这一个桶；超出的部分按量收费。

## 测试

```
node release/test.mjs
node release/test-online.mjs
node release/test-r2.mjs
node release/test-r2-audit.mjs
node release/test-sign.mjs
node installer/test.mjs --tools <HDiffPatch 工具文件夹>
```

`installer/test.mjs` 只能在装了 .NET 8 的 Windows 上，用普通权限的终端跑：真的编译并运行安装程序，下载站用本机假的，签名用当场生成的钥匙，测安装、差分升级、签名不对、两边版本不一样、限流、断网续传、中途被结束后退回、文件被占用、卸载。约四分钟。

`test-r2.mjs` 在本机起一个假的下载站，测上传、重跑跳过、对方不答复和几条拦截，不联网。`test-r2-audit.mjs` 同样用本机假的下载站，测分类统计、默认不删，以及加了 `--delete` 也只删用不着的旧压缩包和旧 pack，碰不到真的桶。`test-sign.mjs` 测清单签名，钥匙当场生成、用完就丢。`test-online.mjs` 测生成清单和 pack：旧 pack 退役、差分合并、旧文件清单，不用 HDiffPatch，`test.mjs` 开头会先跑它。`test.mjs` 测打包：

在临时目录里造假的 Release 产物、官方包和仓库，测主路径（目录结构、排除、校验和、zip 里的中文名，以及两份说明、双击入口、语言文件都在该在的位置）和几条拦截（输出已存在、node.exe 不对、混入配置/日志/本机路径/密钥、和包里文件重名、缺必需文件、入口不是 CRLF、说明里的链接失效、参数不对）。另外拿真仓库的文件打一次，看有没有漏打、误打，并检查简中、英文两份更新亮点条数一致。Linux、Windows 都能跑，跑完删掉临时目录。
