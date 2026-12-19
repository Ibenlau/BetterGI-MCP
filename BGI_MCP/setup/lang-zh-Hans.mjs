// 简体中文文案。四个 lang-*.mjs 的条目和 {占位符} 必须一致。
export default {
  // ---------- 通用 ----------
  "sep.list": "、",
  "sep.clauses": "；",
  "sep.detail": "：{text}",
  "unknown": "未知",
  "unknownReason": "未知原因",
  "cancelled": "已取消。",
  "unverified": "（这个位置未核实）",
  "pkg.broken": "发布包不完整，请重新下载解压，不要单独挪动 setup 文件夹。",
  "sendDev": "请把这几行发给开发者。",
  "how.install": "双击“接入AI客户端.cmd”选 1 接入，或运行：node setup.mjs install --client {id}",
  "crash": "出错了：{msg}",

  // ---------- 命令行 ----------
  "help": `BetterGI MCP 接入和体检

  node setup.mjs                           中文菜单（双击“接入AI客户端.cmd”也是这个）
  node setup.mjs check                     检查哪里没配好
  node setup.mjs install                   接入 Claude Desktop、Cursor、Antigravity（只接已装的）
  node setup.mjs install --client cursor   只接入一个：claude、cursor 或 antigravity
  node setup.mjs uninstall                 撤销接入，只删 bettergi 这一项
  node setup.mjs restore                   列出配置文件的备份；在命令行窗口里运行时可以选一个还原
  node setup.mjs restore --backup <文件>   用指定的备份还原
  node setup.mjs print                     打印一段 JSON，给其他客户端手动粘贴

可选：
  --bgi-root <目录>   BetterGI.exe 所在目录。不填就从本工具所在位置往上找
  --config <文件>     指定客户端配置文件（只能和一个 --client 一起用）
  --dry-run           只看不写：说明会改什么，不动任何文件
  --lang <语言>       界面语言：zh-Hans、zh-Hant、en、ja。不填就跟系统语言`,
  "arg.bad": "参数不对：{msg}\n\n{help}",
  "arg.noLang": "--lang 后面要写语言，例如 --lang en",
  "arg.client": "--client 只能是 {list} 或 all，你写的是 {got}",
  "arg.configNeedsClient": "用 --config 时要同时写清是哪个客户端，例如 --client claude",
  "setup.noServer": "没找到 MCP 服务端：{file}\n{next}",
  "setup.nodeBad": "{detail}。{next}",
  "setup.root": "BetterGI 目录：{root}（{how}）",
  "print.intro": "把下面这段放进客户端的 MCP 配置。已经有 \"mcpServers\" 时，只把 \"{key}\" 这一项加进去：\n",
  "install.none": "没有找到已装的 Claude Desktop、Cursor 或 Antigravity。其他客户端请运行：node setup.mjs print，把打印的内容粘进它的 MCP 配置。",
  "restore.notBackup": "这不是本工具认得的备份：{path}\n先运行 node setup.mjs restore 看看有哪些备份；备份在 --config 指定的位置时，要同时写 --client 和 --config。",
  "restore.howTo": "\n要还原哪一个，运行：node setup.mjs restore --backup \"上面列出的备份路径\"",
  "restore.pick": "\n输入要还原的编号，然后按回车（直接回车取消）：",
  "restore.noNum": "没有编号 {a}，已取消。",
  "restore.confirm": "要用 {when} 的备份替换 {name} 现在的配置吗？现在的文件会先备份。输入 y 确定，直接回车取消：",

  // ---------- 菜单 ----------
  "menu.title": "BetterGI MCP 接入工具\n只改 AI 客户端配置里的 bettergi 这一项，改之前先备份，改完读回核对。",
  "menu.items": `
请选择要做什么：
  1  接入：让已装的 Claude Desktop、Cursor、Antigravity 用上 BetterGI
  2  体检：查一查哪里没配好
  3  撤销接入：从这些客户端里删掉 bettergi 这一项
  4  还原备份：把配置文件换回以前备份的样子
  5  退出
  6  切换语言（Language）
  7  多账号切换（可选）：账号执行器、免 UAC`,
  "menu.prompt": "\n请输入数字，然后按回车：",
  "menu.bye": "已退出。",
  "menu.noSuch": "没有“{a}”这一项，请输入 1 到 7 之间的数字。",
  "menu.confirmUninstall": "确定要撤销接入吗？改之前会先备份。输入 y 确定，直接回车取消：",
  "menu.dragExe": "{error}\n请把带 MCP 的这一份 BetterGI 的 BetterGI.exe 拖进这个窗口，然后按回车。",
  "menu.dragPrompt": "（直接回车返回菜单）：",
  "menu.langTitle": "选择语言：",
  "menu.langPrompt": "\n输入编号，然后按回车（直接回车返回菜单）：",
  "menu.langDone": "已换成简体中文。",

  // ---------- 多账号切换 ----------
  "acc.title": "\n多账号切换（可选）\n  允许 AI 切换账号：{ai}\n  账号执行器：{runner}\n  免 UAC：{uac}\n\n  1  开启或关闭“允许 AI 切换账号”：开启后，可以跟 AI 说“切到某某号”。不用 AI 的话不用开，双击“切换账号.cmd”就能换号\n  2  启用账号执行器：Claude 桌面版这类从微软商店装的 AI 客户端，要靠它才能切号（普通权限的计划任务，不提权）\n  3  关闭账号执行器\n  4  启用免 UAC：替你关游戏、开游戏时不再弹 Windows 权限框\n  5  卸载免 UAC\n  6  添加账号：启动游戏，你扫码登录、进到游戏里后自动存下来",
  "acc.aiConfirm": "开启后，AI 能替你切换和添加账号，关游戏前会先问你。\n切号会换掉游戏自己记住的账号列表，和游戏里的账号选择框、靠它切号的脚本，两种办法选一种用。\n输入 y 开启，直接回车取消：",
  "acc.askRunner": "AI 客户端如果是从微软商店安装的（比如 Claude 桌面版），还要启用“账号执行器”才能切号。是的话输入 y 一起启用，不是就直接回车：",
  "acc.aiOn": "已允许 AI 切换账号。完全退出 AI 客户端，再打开就生效。",
  "acc.aiOff": "已关闭，AI 不能再切换账号，存过的号都还在。完全退出 AI 客户端，再打开就生效。",
  "acc.prompt": "\n请输入数字，然后按回车（直接回车返回菜单）：",
  "acc.on": "已启用",
  "acc.off": "没启用",
  "acc.stale": "已启用，但指向的位置不对（文件夹移动过？），请重新启用",
  "acc.done": "完成。",
  "acc.hk4e_cn": "米哈游",
  "acc.hk4e_global": "HoYoverse",
  "acc.noGame": "没找到游戏本体：先开一次游戏，再来启用。",
  "acc.uacConfirm": "免 UAC 会在任务计划程序里加两个以管理员身份运行的任务，只能关闭、启动下面这份游戏，不接受别的程序或命令；启动前还会核对游戏的数字签名：\n{games}\n游戏换了位置要重新启用。启用时会弹一次 Windows 权限框，请点“是”。输入 y 确定，直接回车取消：",
  "acc.uacOffConfirm": "卸载免 UAC 会删掉那两个任务，以后关游戏、开游戏会照常弹权限框。卸载时也会弹一次权限框。输入 y 确定，直接回车取消：",
  "acc.uacDone": "已启用免 UAC：\n{games}",
  "acc.failed": "没有成功：{msg}（{code}）",
  "acc.notWindows": "多账号切换只能在 Windows 上用。",
  "acc.noSuch": "没有“{a}”这一项。",
  "acc.askAlias": "给新号起个名字，然后按回车（直接回车取消）：",
  "acc.closeConfirm": "游戏开着，加号要先关掉它。如果正在过剧情或打副本，建议先打完再来。输入 y 关掉，直接回车取消：",
  "acc.discardConfirm": "{msg}\n输入 y 不保存并继续，直接回车取消：",
  "acc.closing": "正在关游戏……",
  "acc.launching": "正在清掉当前登录、启动游戏……",
  "acc.waiting": "游戏启动了：请在游戏里扫码（或输密码）登录新号，并进到游戏里，进去后会自动保存。不想加了，直接关掉游戏。",
  "acc.saving": "已进到游戏里，正在保存……",
  "acc.added": "加好了：{alias}{uid}",
  "acc.addCancelled": "已取消，没加号。{restored}",
  "acc.restored": "已换回“{alias}”。",
  "acc.timedOut": "{note}",

  // ---------- 体检 ----------
  "status.ok": "正常",
  "status.bad": "有问题",
  "status.unknown": "没法确认",
  "check.line": "{mark} {item}：{status}。{detail}",
  "check.next": "\n    下一步：{next}",
  "check.someBad": "有 {n} 项要处理，按上面“下一步”做完后再运行一次。",
  "check.allGood": "没有发现问题。",
  "item.node": "Node 版本",
  "item.server": "MCP 服务端",
  "item.config": "{name} 配置",
  "item.routes": "采集路线",
  "node.ok": "{version}（{path}）",
  "node.old": "{version}，太旧了",
  "node.oldNext": "需要 {min} 以上。请用发布包自带的 node.exe 运行本工具，或安装新版 Node。",
  "bgi.found": "{file}（{how}）",
  "server.missing": "没找到 {file}",
  "server.timeout": "{sec} 秒内没有回应",
  "server.timeoutNext": "可能被杀毒软件拦住了。请把 BetterGI 的文件夹加进杀毒软件的信任列表再试。",
  "server.spawnFail": "启动不了 Node（{code}）",
  "server.spawnFailNext": "请确认 node.exe 还在，没有被杀毒软件删掉。",
  "server.exited": "服务端一启动就退出了（退出码 {code}）",
  "server.handshake": "握手失败：{msg}",
  "server.ok": "能启动，列出了 {n} 个工具（服务端版本 {version}）",
  "server.noTools": "能启动，但没有列出工具",
  "cfg.noFile": "还没接入（{file} 不存在）{unverified}",
  "cfg.noDir": "没找到 {dir}，可能没装或还没打开过",
  "cfg.noDirNext": "装好并打开过一次 {name} 后，再接入：{how}",
  "cfg.broken": "{file} {error}",
  "cfg.brokenNext": "{name} 自己也会读不了。请用记事本打开修好，或者用“还原备份”换回以前的版本。",
  "cfg.noKey": "还没接入（{file} 里没有 bettergi）{unverified}",
  "cfg.points": "指向现在这份（{file}）{unverified}",
  "cfg.diff": "指向的不是现在这份：{diffs}",
  "cfg.diffNext": "{how}，会改成现在这份（先备份）。",
  "cfg.unknownOs": "这个系统上不知道它的配置文件在哪",
  "cfg.unknownOsNext": "如果装了它，可以用 --config 指定配置文件再查。",
  "diff.node": "Node 是 {old}，现在用的是 {now}",
  "diff.server": "服务端是 {old}，现在这份是 {now}",
  "diff.noRoot": "没找到现在这份 BetterGI，没法对照目录",
  "diff.root": "BetterGI 目录是 {old}，现在这份是 {now}",
  "diff.notWritten": "（没写）",
  "routes.noRoot": "先要找到 BetterGI 目录才能查",
  "routes.ok": "已有 {n} 条路线（{dir}）",
  "routes.none": "还没有订阅采集路线",
  "routes.noneNext": "开着 BetterGI，跟 AI 说“帮我订阅采集路线”就行。也可以自己打开 BetterGI 的脚本仓库，在“地图追踪”里订阅“地方特产”“矿物”“食材与炼金”。不订阅也能用看画面、操控角色的功能，只是不能自动采材料。",

  // ---------- 客户端 ----------
  "target.labeled": "{name}（{label}）",
  "label.plain": "普通版",
  "label.store": "商店版",
  "label.oldStore": "较早的商店版",
  "label.oldPlace": "旧位置",
  "where": "配置文件：{file}{unverified}",
  "after.claude": "请完全退出 Claude Desktop（右下角托盘图标也要退出）再打开。",
  "after.cursor": "请重启 Cursor，或在 Cursor 的 MCP 设置里刷新。",
  "after.antigravity": "请在 Antigravity 的“设置 → Customizations”里点 Refresh 刷新 MCP 服务，或者重启 Antigravity。",

  // ---------- 读写配置 ----------
  "json.at": "第 {line} 行附近格式不对",
  "json.atUnknown": "格式不对（可能是文件不完整）",
  "json.invalid": "不是合法的 JSON，{where}",
  "json.notObject": "最外层不是 { } 对象",
  "json.serversNotObject": "里面的 mcpServers 不是 { } 对象",
  "read.fail": "读不了这个文件（{code}）",
  "backup.fail": "备份失败（{code}）",
  "backup.mismatch": "备份失败（备份读回来和原文件不一样）",
  "backup.bad": "这个备份{error}",
  "verify.write": "写完读回核对不一致",
  "verify.restore": "还原后读回核对不一致",
  "bak.unusable": "格式不对，不能用来还原",
  "bak.has": "里面有 bettergi",
  "bak.hasNot": "里面没有 bettergi",

  // ---------- 接入、撤销、还原 ----------
  "root.explicit": "你指定的",
  "root.foundUp": "在本工具所在位置的上层找到",
  "root.notInDir": "你指定的目录里没有 BetterGI.exe：{dir}",
  "root.notInDirNext": "请确认路径，要指到 BetterGI.exe 所在的那一层文件夹。",
  "root.notFound": "没在本工具所在位置的上层找到 BetterGI.exe。",
  "root.notFoundNext": "请用 --bgi-root 指定带 MCP 的这一份 BetterGI 的目录，例如：--bgi-root \"D:\\BetterGI\"。为免连到官方版，本工具不会自己去别处找。",
  "fail.backup": "{message}，为免出错，这次没有改动。\n  请关掉 {name} 再试；如果还不行，看看这个文件夹是不是只读、磁盘是不是满了。",
  "fail.verifyRestored": "{message}，已经自动恢复成改之前的样子。\n  请关掉 {name} 再试一次。",
  "fail.verifyBackup": "{message}，自动恢复也没成功。\n  请把备份 {backup} 复制一份，改名为 {file}，换回原来的配置。",
  "fail.verifyNoBackup": "{message}，自动删除新文件也没成功。\n  请手动删掉 {file}。",
  "fail.write": "写入失败（{code}），原文件没有被改。\n  请关掉 {name} 再试；如果还不行，看看这个文件夹是不是只读。",
  "cfg.skipUnknownOs": "{name}：这个系统上不知道它的配置文件在哪，跳过。可以用 --config 指定文件。",
  "cfg.skipMissing": "{name}：没找到它的配置目录（{dirs}），像是没装或还没打开过，跳过。",
  "cfg.wontTouch": "{name}：没有改动。{at}\n  这个文件{error}。为免弄坏，本工具不会覆盖它。\n  请用记事本打开修好（或者在 {client} 的设置里重新打开它），或者用“还原备份”换回以前的版本，再运行一次。",
  "cfg.same": "{name}：已经接好了，这次没有改动。{at}",
  "cfg.absent": "{name}：本来就没有接入，不用改。{at}",
  "cfg.dry": "{name}：只看不写，{plan}，其他内容不动。{at}",
  "cfg.willWrite": "  将写入的这一项：\n{json}",
  "cfg.done": "{name}：{done}，读回核对无误。{at}",
  "cfg.backedUp": "\n  原文件已备份到：{backup}",
  "cfg.failed": "{name}：{text}\n  {at}",
  "dry.create": "会新建配置文件并接入",
  "dry.add": "会把 bettergi 加进配置",
  "dry.update": "会把原来的 bettergi 改成指向现在这份",
  "dry.remove": "会从配置里删掉 bettergi",
  "done.create": "已新建配置文件并接入",
  "done.add": "已把 bettergi 加进配置",
  "done.update": "已把原来的 bettergi 改成指向现在这份",
  "done.remove": "已从配置里删掉 bettergi",
  "bak.none": "没有找到本工具留下的备份。只有接入、撤销或还原改过配置，才会留下备份。",
  "bak.item": "{i}. {name}，{when} 的备份，{about}\n   {path}",
  "restore.done": "{name}：已用 {when} 的备份还原，读回核对无误。{at}",
  "restore.before": "\n  还原前的文件已备份到：{before}",
  "restore.badBackup": "{name}：{message}，不用它还原，配置文件没有改动。请换一个备份。",
};
