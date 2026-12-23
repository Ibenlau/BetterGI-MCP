# 多账号切换

有几个原神账号、要轮流用时：把每个号在这台电脑上的登录状态各存一份，要用哪个号就换回哪个，下次开游戏直接进这个号，不用重新登录（扫码登录的号也一样）。可以双击 `切换账号.cmd` 打开小窗口点，也可以用下面的命令行，或者开启“允许 AI 切换账号”，让 AI 用 `account_status`、`account_switch`、`account_add` 三个 MCP 工具替你做。

- 只在 Windows 上用。支持米哈游版（`hk4e_cn`）和 HoYoverse 版（`hk4e_global`）；B 服不支持。
- 不读写游戏内存，不注入进程，不联网。登录状态只存在本机，用 Windows 自带的 DPAPI 加密，换电脑或换 Windows 用户都解不开。
- 账号密码、扫码都由你自己在游戏里完成，这里从不输入密码。

## 切号小窗口

双击 `切换账号.cmd`（英文名 `Switch-Account.cmd`，同一个窗口）。列出存过的号，标出当前是哪个；点“切换”就换好号并启动游戏，游戏开着会先问你再关（先请游戏自己退出，15 秒没退再强制结束）。还能加新号，点“⋯”可以重新登录、改名、删除。支持简中、繁中、英、日，右上角换语言。左上角选 HoYoverse 还是米哈游，选过的区服和语言都会记住，下次打开还是它。最下面一行可以启用、停用“免 UAC”（见下）。

- **同一时间只开一个游戏。** 两个区服也不能同时开（游戏官方的限制）：另一个区服开着时，切号、启动、加号都会先问你，同意了才关掉它再继续。重复点、和 AI 同时操作，也只有第一个能启动，后来的会提示稍等。
- **第一次打开时**，如果两个区服里有已经登录、还没存过的号，会列出来问你一次，点“存下来”就全部存好，名字先用 UID，之后可以改。不点就不存，也不再问；以后点横幅上的“存下来”也一样。没登录、已经退出登录、登录了却没进过游戏的号不会提示。
- BetterGI 开着时，游戏启动后会自动连上它，不用再点一次“启动”（命令行是 `node accounts.mjs attach`）。你在 BetterGI 里点过“停止”或急停过，就不会自动连。BetterGI 没开、是官方版或旧版时，什么也不提示。
- 小窗口也只开一个：已经开着时再双击，会把它调到最前面（最小化了也会弹出来）。
- 窗口（`panel.ps1`，布局在 `panel.xaml`、`panel-card.xaml`；`panel-common.ps1`、`panel-styles.xaml`、深色对照表 `panel-dark.json` 和接入工具的窗口共用，后两个安装程序也在用，深色、浅色跟 BetterGI 里选的走）只负责显示和提问，每个操作都是调一次 `accounts.mjs`，看不到登录状态的内容，也不问密码。语言和区服记在 `data/panel.json`。
- 从 Claude 桌面版这类应用商店版客户端里打开它，也要先启用“账号执行器”；自己双击打开不用。

## 原理

游戏把自动登录的凭证存在 `HKCU` 下一个二进制值里（米哈游版是 `Software\miHoYo\原神` 的 `MIHOYOSDK_ADL_PROD_CN_h3123967166`）。保存账号就是把这串字节原样读出来、加密存下；切号就是原样写回去，同时把记录上次 UID 的值改成这个号的 UID。

HoYoverse 版不在注册表里，而在游戏目录的 `GenshinImpact_Data\SDKCaches\HoYoPass` 文件夹，保存和切换的是整个文件夹，其余做法一样。同一个 HoYoverse 通行证在几个服务器都有角色时，工具只换登录，服务器要在游戏里自己选。

- 全程按原始字节处理，不转成文本，凭证不会因为编码问题损坏。
- 加密后才写进 `data/accounts.json`。用字节的 SHA-256 识别是哪个号、去重；对外只显示指纹前 8 位。
- 游戏会定期刷新登录状态，同一个号的字节也会变。指纹对不上时，再按游戏登录时写的 `LocalLow\miHoYo\原神\UidInfo.txt` 认号：认出是同一个号，`current` 照样报 `matched`，另带 `snapshot_outdated: true`；切走之前会先把当前号更新成最新的登录状态。
- `UidInfo.txt` 要进到游戏里才会更新。`clear` 或切号改了注册表之后、游戏还没重写它之前，不用它认号，免得把新号认成旧号、覆盖旧号的凭证。在游戏里退出登录、之后没再进游戏（看同目录的游戏日志 `output_log.txt`）时也不用它。`capture` 时只靠 UID 认出某个号、给的备注名却是另一个，会报 `UID_MATCHES_OTHER`，不静默覆盖。
- 同一局里退出登录、换号再进，游戏不会再更新 `UidInfo.txt`。从游戏日志看出换过号时就不信它：HoYoverse 版改看注册表的 Last UID（和旧的不同才信），米哈游版直接当认不准。认不准时 `current` 报 `unsure`，切号、加号会先问，不会存进任何一个号。

## 和游戏里的“切换账号”一起用

游戏自己也会在这台电脑上记住登录过的号（退出登录时选“退出并保留登录记录”），下次在账号选择框里点一下就能进。

- **用这个工具切号后，游戏的账号选择框里只剩当前这个号。** 工具写回的是这个号保存时的整份登录状态，游戏记住的其他号也跟着换掉了。号本身不受影响，要换号就用这个工具切。游戏里的“登录其他账号”照常能用。
- 官方脚本库里靠账号选择框切号的脚本（如 `SwitchAccountMultipleMode` 的下拉列表模式），要求目标号在选择框里。用这个工具切过号后，它会找不到别的号；两种办法选一种用。
- **加新号用下面的“加新号”**，不用游戏里的“退出登录”。
- 在游戏里退出登录后没再进游戏就关了（`current` 报 `logged_out`），工具认不出是哪个号，切号时直接换掉，不拦。用“登录其他账号”登了号却没进游戏的，也会被换掉，要重新扫码。
- 用工具切号后，游戏停在登录界面时会自动登录、改写登录状态。这时还没进游戏（`current` 报 `not_entered`，`expected` 是切到的那个号），切号、加号也直接换掉，不拦；那个号的存档不动，还能用。
- 新登的号进过游戏、还没存时，`switch` 会拒绝（`UNSAVED_LOGIN`），因为切走后它的登录记录就没了。先 `capture` 存下来；确定不要它，加 `--discard-unsaved` 再切。

## 允许 AI 切换账号（默认关闭）

双击“接入AI客户端.cmd”，在“允许 AI 切换账号”那一行开启或关闭，重启 AI 客户端后生效。关着时 MCP 服务端不提供那三个工具，AI 看不到，也不占用它的上下文。开关存在 `data/ai-switch.json`，不影响小窗口和命令行。

## 加新号

一次做完：`node accounts.mjs add --alias 新号名`（小窗口点“加新号”；AI 用 `account_add`）。

1. 游戏开着时先问你（命令行要加 `--force-close`），再替你关掉。当前的号先自动存好。
2. 米哈游版：清掉当前登录状态，启动游戏。HoYoverse 版：不清，直接启动游戏。
3. 你在游戏里扫码（或输密码）登录新号，进到游戏里。工具每 1.5 秒看一次游戏日志里新写的部分，看到进了游戏就存下来，UID 自动读出来。
4. 不想加了，直接关掉游戏：工具马上结束，换回原来的号。8 分钟还没进游戏就不等了，游戏不关。

HoYoverse 版不清登录，是因为清了以后游戏的账号列表也会空，原来记住的号都要重新输密码。所以打开游戏时会先登着原来的号，要自己换：

1. 在登录界面先别点进入，点右下角的退出登录图标。如果问要不要保留登录记录，选保留。
2. 选要加的号；列表里没有，就登录其他账号。
3. 进到大世界，自动存下来。

原来的号先进了大世界也没关系：不会存，也不报错，按 Esc 退回登录界面再从第 1 步做起。`add --update` 也一样，登成别的号就继续等。当前登录的号还没存过时，仍要先存下来或者确认不要它，不然分不清它是不是要加的号。

登录过期的老号，重新登录后用 `add --update 老号名` 覆盖那一条。

## 应用商店版 AI 客户端：先启用“账号执行器”

Claude 桌面版这类从微软商店安装的（MSIX）客户端，它启动的程序看到的是一份私有的注册表副本：切号写进去，游戏看不到。所以在这类客户端里，账号命令会交给“账号执行器”去做。它是任务计划程序里的一个普通权限任务（`\BetterGI-MCP\AccountsRunner`），不提权，只接受账号命令。

- 没启用时，工具会报 `RUNNER_NOT_ENABLED` 并说明怎么启用。别的客户端（直接安装的 Cursor、终端里跑等）不需要它。
- 启用：在接入工具里开启“允许 AI 切换账号”，Claude Desktop 是商店版时会一起启用，关闭时一起删掉，或在自己打开的 PowerShell 里运行 `node accounts.mjs runner on`。
- 请求和结果放在 `data/queue/` 里，不放 AppData（商店版客户端也会把 AppData 换成私有副本）。所以整个文件夹别放在 AppData 下面。
- 移动过文件夹要重新启用一次。

## 免 UAC（可选）

原神要用管理员权限运行。默认情况下，替你关游戏、开游戏时，Windows 会各弹一次权限框，要你点“是”。启用免 UAC 后不再弹：

- 在任务计划程序里为每个区服加两个以管理员身份运行的任务：`GameClose-<区服>` 只关闭登记的那一份游戏，`GameStart-<区服>` 只启动它。游戏路径和启动参数在启用时写死在任务里，运行时不接受任何外部传入的程序或命令。
- 任务用的脚本放在 `%ProgramData%\BetterGI-MCP`，只有管理员能改，普通用户只能读和执行；任务本身也只允许你运行、不允许修改。
- 启用时记下游戏的数字签名，启动前核对，从核对到启动这段时间占住游戏文件，别的程序改不了它；游戏文件被换掉就不启动。没有有效签名的游戏不能启用。
- 游戏更新后换了签名证书，免 UAC 就启动不了它：这次会改用权限弹窗，并提示你重新启用一次（小窗口里先停用、再启用；命令行 `uac-free on`）。结果里 `launch.uac_free_stale` 是 `true`。
- 只认登记的那一份：开着的游戏路径对不上、游戏换了位置或启动参数改了，就自动回到弹权限框的方式，并在结果里说明。重新启用一次就行。
- 启用、卸载各弹一次权限框。启用：切号小窗口最下面点“不再弹框”，或 `node accounts.mjs uac-free on`；卸载：小窗口里点“停用”，或 `uac-free off`。
- 小窗口的提示只写做什么、对哪个游戏有效；具体会登记哪一份游戏文件，用 `node accounts.mjs uac-free plan` 看。
- 须知：启用后，你这个 Windows 用户下的程序都可以不弹框地让游戏以管理员身份关闭或启动。任务本身只做这两件事，但如果介意，就不要启用。
- **游戏目录谁都能写时的风险**：游戏一般装在 `D:\Games` 这类普通程序也能写的目录。签名只核对游戏本体（`YuanShen.exe` 这一个文件），不核对它旁边的 DLL 和其他文件。你这个用户下的恶意程序可以在游戏目录里放一个 DLL，再叫醒启动任务，让它跟着游戏以管理员身份运行，而且不弹框。没启用时，至少要你在权限框里点“是”。介意就不要启用，或者把游戏装在只有管理员能写的目录（HoYoverse 版不行：切号要改游戏目录里的登录记录）。

## 命令行

```powershell
# 当前登录的是哪个号（matched：已经存过；unsaved：没存过；logged_out：在游戏里退出登录了；not_entered：切号后还没进过游戏；empty：没登录）
node accounts.mjs current

# 第一个号：在游戏里登录 A 号、进到游戏里，存下来（UID 会自动读出来，也可以用 --uid 指定）
node accounts.mjs capture --alias A号

# 加 B 号：见上面的“加新号”
node accounts.mjs add --alias B号

# 切到 A（游戏开着、当前登录的号没存过，都会拒绝）
node accounts.mjs switch A号

# 切到 A 并直接启动游戏；游戏开着也要切，就加 --force-close 先替你关掉
node accounts.mjs switch A号 --launch
node accounts.mjs switch A号 --force-close --launch
node accounts.mjs launch

# 游戏路径：不带参数是查看（含自动探测到的路径）；探测不到或想换一份游戏时手动设置
node accounts.mjs profile
node accounts.mjs profile --exe "D:\Games\Genshin Impact Game\YuanShen.exe" --args "-screen-width 1920 -screen-height 1080 -screen-fullscreen 0"

node accounts.mjs list
node accounts.mjs edit B号 --status expired     # 标记登录失效
node accounts.mjs add --update B号              # 重新登录 B，覆盖旧的登录状态
node accounts.mjs remove B号                    # 只删记录，不动注册表

node accounts.mjs runner on|off|status          # 账号执行器
node accounts.mjs uac-free on|off|status        # 免 UAC
```

HoYoverse 版加 `--game hk4e_global`。`<账号>` 可以写 id，也可以写备注名。输出都是 JSON；出错时输出 `{"error":{code,message}}`，退出码是 1。

| 错误码 | 什么情况 |
|---|---|
| `GAME_RUNNING` | 游戏开着（要启动游戏时，另一个区服开着也算，`details.game_biz` 是开着的那个），先退出游戏再切换，或者加 `--force-close`；加了还报，说明游戏没关掉 |
| `CLOSE_CANCELLED` | 关游戏的权限框被取消，游戏没关，号也没切 |
| `REGISTRY_EMPTY` | 没有找到登录状态，先在游戏里登录一次。HoYoverse 版还要找得到游戏路径（用 `profile` 看） |
| `LOGIN_FILES_DENIED` | HoYoverse 版：读写不了游戏目录里的登录记录。先关掉游戏和 HoYoPlay 再试；装在 Program Files 这类目录的要换个地方 |
| `SWITCH_IN_PROGRESS` | 另一条保存、切换或启动命令正在跑（包括停在权限框上的），等它做完再试 |
| `CREDENTIAL_DECRYPT_FAILED` | 解不开，或者解出来校验不过（多半是换了电脑或 Windows 用户），重新登录后用 `--update` 覆盖 |
| `REGISTRY_WRITE_FAILED` | 写注册表失败，`details.rolled_back` 说明有没有恢复成切换前的样子 |
| `STORE_WRITE_FAILED` | 账号库存不了（磁盘满、文件被占用），登录状态没有改动 |
| `RUNNER_NOT_ENABLED` | 应用商店版客户端里没启用账号执行器，或者它指向的位置不对，见上面 |
| `REQUEST_INTERRUPTED` | 账号执行器做到一半被打断（超过 15 分钟时限、关机），不确定做完没有。先用 `current` 看现在是哪个号 |
| `RUNNER_NOT_RESPONDING` | 账号执行器任务没有响应（被删了或被禁用了），重新启用一次 |
| `UNSAVED_LOGIN` | `switch`、`add`、`clear` 时当前登录的号还没保存，先 `capture`；确定不要它，可以加 `--discard-unsaved` |
| `UID_MISMATCH` | `add --update` 或 `capture --update` 时，游戏记下的 UID 不是要覆盖的那个号（登错号了），没有存 |
| `UID_UNSURE` | 这次开游戏以后在游戏里换过号，认不准现在是哪个，没有存。关掉游戏、重新打开进一次大世界再存 |
| `UID_MATCHES_OTHER` | `capture` 时这份登录状态没存过，但游戏记下的 UID 是另一个已存的号，备注名又对不上。是那个号就去掉 `--alias`；是新号就先进游戏再存；确实要覆盖就用 `--update` |
| `INVALID_EXE_PATH` | 游戏路径不是完整路径、不是游戏本体（比如选了启动器），或者文件不存在 |
| `GAME_PATH_UNKNOWN` | 没设置游戏路径，也探测不到，用 `profile --exe` 设置 |
| `LAUNCH_CANCELLED` | 启动游戏的权限框被取消，游戏没启动 |
| `LAUNCH_UNCONFIRMED` | 发出了启动，但 20 秒内没看到游戏进程 |
| `UAC_CANCELLED`、`UAC_FREE_FAILED` | 启用或卸载免 UAC 时权限框被取消，或者没成功（原因写在信息里） |

`switch --launch` 时号已经切好、只是游戏没启动成功，不算失败：结果里 `launch.launched` 是 `false`，`launch.error` 写原因，命令行的退出码是 1。

## 启动游戏

- 只认游戏本体（米哈游版 `YuanShen.exe`、HoYoverse 版 `GenshinImpact.exe`）。选了启动器会停在启动器界面，所以直接拒绝。
- 没设置路径时自动探测：先看游戏日志 `LocalLow\miHoYo\原神\output_log.txt` 里记的游戏目录（开过一次游戏就有），再看官方启动器（“米哈游启动器”或 HoYoPlay）安装目录下的默认游戏目录。只用确实存在的文件。
- 以看到游戏进程为准：20 秒内没看到就报“未确认”。结果里 `via` 是 `task`（免 UAC 任务）或 `shell`（按 Windows 正常方式启动，可能弹权限框）。
- 启动后会等游戏窗口出来，把它放到最前面，最多等 20 秒。没放成不算启动失败，结果里 `in_front` 是 `false`，点一下游戏窗口就行。BetterGI 的窗口在最前面时，这一步抢不过它，要等 BetterGI 连上游戏才换过来；用 MCP 切号时会在连上后再看一次，以那时为准。

## 替你关游戏（`--force-close`）

- 先请游戏窗口自己关闭（游戏正常保存退出），15 秒还没退出再强制结束。只关当前登录会话里的游戏。要启动游戏时，另一个区服开着也一起关（结果里 `closed.game_biz` 是它）；只换号、不启动时不管它。
- 游戏以管理员权限运行，普通权限的程序关不掉它，所以没启用免 UAC 时会弹一次权限框。
- 关游戏之前先把目标号解密校验一遍，校验不过就不关。要切的号就是当前号时不关，结果里 `already_current` 是 `true`。
- 等游戏完全退出后才读登录状态，所以当前号退出时写下的最新登录状态会先存好（结果里的 `refreshed`）。
- 结果里 `closed.method`：`graceful` 是游戏自己退出的，`forced` 是强制结束的。

## 安全

- 换登录状态之前，先在账号库里记下“改过了”，存不了就不动登录状态；再在内存里备份原来的值，写完立刻读回核对，任何一步失败都会写回原值。这样中途断电也不会把一个号的登录存进另一个号。
- 账号库只有加密后的载荷；输出、错误信息、`data/audit.log` 里只有 id、备注名、区服、UID 和指纹前 8 位。
- 同一时间只允许一条命令改账号库或注册表，用 `data/accounts.lock` 加锁，锁里记着进程号和随机串，只有拿锁的那条命令能释放它。那个进程已经不在，或者锁超过 15 分钟，才当成残留清掉。
- 账号执行器是普通权限，只接受账号命令（不接受换数据目录、启用卸载这类设置命令）；只有免 UAC 的两个专职任务是管理员权限，且只做关、开登记的那一份游戏。

## 测试

```powershell
node test.mjs
```

前半部分用假的注册表、进程、加密和任务跑核心逻辑，Linux 上也能跑。后半部分只在 Windows 上跑：调用真的 PowerShell 和 DPAPI，只写临时键 `HKCU\Software\bgi-mcp-test-*`，跑完就删，不碰游戏的键，也不建任务（免 UAC 的脚本配假的计划任务命令跑，不提权）。
