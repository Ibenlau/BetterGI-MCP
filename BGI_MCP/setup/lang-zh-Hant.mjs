// 繁體中文（台灣用語）文案。四個 lang-*.mjs 的條目和 {占位符} 必須一致。
export default {
  // ---------- 通用 ----------
  "sep.list": "、",
  "sep.clauses": "；",
  "sep.detail": "：{text}",
  "unknown": "不明",
  "unknownReason": "原因不明",
  "cancelled": "已取消。",
  "unverified": "（這個位置未確認）",
  "pkg.broken": "下載的檔案不完整，請重新下載並解壓縮，不要單獨移動 setup 資料夾。",
  "sendDev": "請把這幾行傳給開發者。",
  "how.install": "點兩下「Connect-AI-Client.cmd」選 1 連接，或執行：node setup.mjs install --client {id}",
  "crash": "發生錯誤：{msg}",

  // ---------- 命令行 ----------
  "help": `BetterGI MCP 連接與檢查

  node setup.mjs                           選單（點兩下「Connect-AI-Client.cmd」也是這個）
  node setup.mjs check                     檢查哪裡沒設定好
  node setup.mjs install                   連接 Claude Desktop、Cursor、Antigravity（只連已安裝的）
  node setup.mjs install --client cursor   只連接一個：claude、cursor 或 antigravity
  node setup.mjs uninstall                 取消連接，只刪除 bettergi 這一項
  node setup.mjs restore                   列出設定檔的備份；在命令列視窗裡執行時可以選一個還原
  node setup.mjs restore --backup <檔案>   用指定的備份還原
  node setup.mjs print                     印出一段 JSON，讓其他用戶端手動貼上

選用：
  --bgi-root <資料夾>  BetterGI.exe 所在的資料夾。不填就從本工具所在位置往上找
  --config <檔案>      指定用戶端設定檔（只能和一個 --client 一起用）
  --dry-run            只看不寫：說明會改什麼，不動任何檔案
  --lang <語言>        介面語言：zh-Hans、zh-Hant、en、ja。不填就跟著系統語言`,
  "arg.bad": "參數不對：{msg}\n\n{help}",
  "arg.noLang": "--lang 後面要寫語言，例如 --lang zh-Hant",
  "arg.client": "--client 只能是 {list} 或 all，你寫的是 {got}",
  "arg.configNeedsClient": "用 --config 時要一併寫清楚是哪個用戶端，例如 --client claude",
  "setup.noServer": "找不到 MCP 伺服器：{file}\n{next}",
  "setup.nodeBad": "{detail}。{next}",
  "setup.root": "BetterGI 資料夾：{root}（{how}）",
  "print.intro": "把下面這段放進用戶端的 MCP 設定。已經有 \"mcpServers\" 時，只要把 \"{key}\" 這一項加進去：\n",
  "install.none": "沒有找到已安裝的 Claude Desktop、Cursor 或 Antigravity。其他用戶端請執行：node setup.mjs print，把印出的內容貼進它的 MCP 設定。",
  "restore.notBackup": "這不是本工具認得的備份：{path}\n請先執行 node setup.mjs restore 看看有哪些備份；備份在 --config 指定的位置時，要同時寫 --client 和 --config。",
  "restore.howTo": "\n要還原哪一個，請執行：node setup.mjs restore --backup \"上面列出的備份路徑\"",
  "restore.pick": "\n輸入要還原的編號，然後按 Enter（直接按 Enter 取消）：",
  "restore.noNum": "沒有編號 {a}，已取消。",
  "restore.confirm": "要用 {when} 的備份取代 {name} 現在的設定嗎？現在的檔案會先備份。輸入 y 確定，直接按 Enter 取消：",

  // ---------- 菜单 ----------
  "menu.title": "BetterGI MCP 連接工具\n只改 AI 用戶端設定裡的 bettergi 這一項，改之前先備份，改完讀回檢查。",
  "menu.items": `
請選擇要做什麼：
  1  連接：讓已安裝的 Claude Desktop、Cursor、Antigravity 用上 BetterGI
  2  檢查：看看哪裡沒設定好
  3  取消連接：從這些用戶端刪除 bettergi 這一項
  4  還原備份：把設定檔換回以前備份的樣子
  5  結束
  6  切換語言（Language）
  7  多帳號切換（選用）：帳號執行器、免 UAC`,
  "menu.prompt": "\n請輸入數字，然後按 Enter：",
  "menu.bye": "已結束。",
  "menu.noSuch": "沒有「{a}」這一項，請輸入 1 到 7 之間的數字。",
  "menu.confirmUninstall": "確定要取消連接嗎？改之前會先備份。輸入 y 確定，直接按 Enter 取消：",
  "menu.dragExe": "{error}\n請把有 MCP 的這一份 BetterGI 的 BetterGI.exe 拖進這個視窗，然後按 Enter。",
  "menu.dragPrompt": "（直接按 Enter 回到選單）：",
  "menu.langTitle": "選擇語言：",
  "menu.langPrompt": "\n輸入編號，然後按 Enter（直接按 Enter 回到選單）：",
  "menu.langDone": "已切換成繁體中文。",

  // ---------- 多账号切换 ----------
  "acc.title": "\n多帳號切換（選用）\n  允許 AI 切換帳號：{ai}\n  帳號執行器：{runner}\n  免 UAC：{uac}\n\n  1  開啟或關閉「允許 AI 切換帳號」：開啟後，可以跟 AI 說「切到某某帳號」。不用 AI 的話不用開，點兩下「Switch-Account.cmd」就能換帳號\n  2  啟用帳號執行器：Claude 桌面版這類從 Microsoft Store 安裝的 AI 用戶端，要靠它才能切換帳號（一般權限的排程工作，不提升權限）\n  3  關閉帳號執行器\n  4  啟用免 UAC：替你關閉、啟動遊戲時不再跳出 Windows 權限視窗\n  5  移除免 UAC\n  6  新增帳號：啟動遊戲，你掃碼登入、進到遊戲裡後自動存下來",
  "acc.aiConfirm": "開啟後，AI 能替你切換和新增帳號，關遊戲前會先問你。\n切換帳號會換掉遊戲自己記住的帳號清單，和遊戲裡的帳號選擇框、靠它切換帳號的腳本，兩種方法選一種用。\n輸入 y 開啟，直接按 Enter 取消：",
  "acc.askRunner": "AI 用戶端如果是從 Microsoft Store 安裝的（例如 Claude 桌面版），還要啟用「帳號執行器」才能切換帳號。是的話輸入 y 一起啟用，不是就直接按 Enter：",
  "acc.aiOn": "已允許 AI 切換帳號。把 AI 用戶端完全關閉，再打開就會生效。",
  "acc.aiOff": "已關閉，AI 不能再切換帳號，存過的帳號都還在。把 AI 用戶端完全關閉，再打開就會生效。",
  "acc.prompt": "\n請輸入數字，然後按 Enter（直接按 Enter 返回選單）：",
  "acc.on": "已啟用",
  "acc.off": "未啟用",
  "acc.stale": "已啟用，但指向的位置不對（資料夾移動過？），請重新啟用",
  "acc.done": "完成。",
  "acc.hk4e_cn": "米哈遊",
  "acc.hk4e_global": "HoYoverse",
  "acc.noGame": "找不到遊戲主程式：先開一次遊戲，再來啟用。",
  "acc.uacConfirm": "免 UAC 會在工作排程器裡加入兩個以系統管理員身分執行的工作，只能關閉、啟動下面這份遊戲，不接受別的程式或命令；啟動前還會核對遊戲的數位簽章：\n{games}\n遊戲換了位置要重新啟用。啟用時會跳出一次 Windows 權限視窗，請按「是」。輸入 y 確定，直接按 Enter 取消：",
  "acc.uacOffConfirm": "移除免 UAC 會刪掉那兩個工作，之後關閉、啟動遊戲會照常跳出權限視窗。移除時也會跳出一次權限視窗。輸入 y 確定，直接按 Enter 取消：",
  "acc.uacDone": "已啟用免 UAC：\n{games}",
  "acc.failed": "沒有成功：{msg}（{code}）",
  "acc.notWindows": "多帳號切換只能在 Windows 上使用。",
  "acc.noSuch": "沒有「{a}」這一項。",
  "acc.askAlias": "幫新帳號取個名字，然後按 Enter（直接按 Enter 取消）：",
  "acc.closeConfirm": "遊戲開著，新增帳號要先關掉它。如果正在過劇情或打副本，建議先打完再來。輸入 y 關掉，直接按 Enter 取消：",
  "acc.discardConfirm": "{msg}\n輸入 y 不儲存並繼續，直接按 Enter 取消：",
  "acc.closing": "正在關閉遊戲……",
  "acc.launching": "正在清除目前的登入、啟動遊戲……",
  "acc.waiting": "遊戲啟動了：請在遊戲裡掃碼（或輸入密碼）登入新帳號，並進到遊戲裡，進去後會自動儲存。不想新增了，直接關掉遊戲。",
  "acc.saving": "已進到遊戲裡，正在儲存……",
  "acc.added": "新增好了：{alias}{uid}",
  "acc.addCancelled": "已取消，沒有新增。{restored}",
  "acc.restored": "已換回「{alias}」。",
  "acc.timedOut": "{note}",

  // ---------- 体检 ----------
  "status.ok": "正常",
  "status.bad": "有問題",
  "status.unknown": "無法確認",
  "check.line": "{mark} {item}：{status}。{detail}",
  "check.next": "\n    下一步：{next}",
  "check.someBad": "有 {n} 項要處理，照上面的「下一步」做完後再執行一次。",
  "check.allGood": "沒有發現問題。",
  "item.node": "Node 版本",
  "item.server": "MCP 伺服器",
  "item.config": "{name} 設定",
  "item.routes": "採集路線",
  "node.ok": "{version}（{path}）",
  "node.old": "{version}，太舊了",
  "node.oldNext": "需要 {min} 以上。請用下載檔案裡附的 node.exe 執行本工具，或安裝新版 Node。",
  "bgi.found": "{file}（{how}）",
  "server.missing": "找不到 {file}",
  "server.timeout": "{sec} 秒內沒有回應",
  "server.timeoutNext": "可能被防毒軟體擋住了。請把 BetterGI 的資料夾加進防毒軟體的信任清單再試。",
  "server.spawnFail": "無法啟動 Node（{code}）",
  "server.spawnFailNext": "請確認 node.exe 還在，沒有被防毒軟體刪掉。",
  "server.exited": "伺服器一啟動就結束了（結束代碼 {code}）",
  "server.handshake": "交握失敗：{msg}",
  "server.ok": "可以啟動，列出了 {n} 個工具（伺服器版本 {version}）",
  "server.noTools": "可以啟動，但沒有列出工具",
  "cfg.noFile": "還沒連接（{file} 不存在）{unverified}",
  "cfg.noDir": "找不到 {dir}，可能沒安裝或還沒開啟過",
  "cfg.noDirNext": "安裝好並開啟過一次 {name} 後，再連接：{how}",
  "cfg.broken": "{file} {error}",
  "cfg.brokenNext": "{name} 自己也會讀不了。請用記事本開啟修好，或用「還原備份」換回以前的版本。",
  "cfg.noKey": "還沒連接（{file} 裡沒有 bettergi）{unverified}",
  "cfg.points": "指向現在這一份（{file}）{unverified}",
  "cfg.diff": "指向的不是現在這一份：{diffs}",
  "cfg.diffNext": "{how}，會改成現在這一份（先備份）。",
  "cfg.unknownOs": "在這個系統上不知道它的設定檔在哪裡",
  "cfg.unknownOsNext": "如果有安裝，可以用 --config 指定設定檔再檢查。",
  "diff.node": "Node 是 {old}，現在用的是 {now}",
  "diff.server": "伺服器是 {old}，現在這一份是 {now}",
  "diff.noRoot": "找不到現在這一份 BetterGI，無法比對資料夾",
  "diff.root": "BetterGI 資料夾是 {old}，現在這一份是 {now}",
  "diff.notWritten": "（沒寫）",
  "routes.noRoot": "要先找到 BetterGI 資料夾才能檢查",
  "routes.ok": "已有 {n} 條路線（{dir}）",
  "routes.none": "還沒有訂閱採集路線",
  "routes.noneNext": "開著 BetterGI，跟 AI 說「幫我訂閱採集路線」就行。也可以自己打開 BetterGI 的「指令碼倉庫」，在「地图追踪」（地圖追蹤）裡訂閱「地方特产」「矿物」「食材与炼金」（這些名稱以簡體中文顯示）。不訂閱也能用看畫面、操控角色的功能，只是不能自動採集素材。",

  // ---------- 客户端 ----------
  "target.labeled": "{name}（{label}）",
  "label.plain": "一般版",
  "label.store": "Microsoft Store 版",
  "label.oldStore": "較早的 Microsoft Store 版",
  "label.oldPlace": "舊位置",
  "where": "設定檔：{file}{unverified}",
  "after.claude": "請完全結束 Claude Desktop（右下角系統匣的圖示也要結束）再重新開啟。",
  "after.cursor": "請重新啟動 Cursor，或在 Cursor 的 MCP 設定裡重新整理。",
  "after.antigravity": "請在 Antigravity 的「Settings → Customizations」裡按 Refresh 重新載入 MCP 服務，或重新啟動 Antigravity。",

  // ---------- 读写配置 ----------
  "json.at": "第 {line} 行附近格式不對",
  "json.atUnknown": "格式不對（檔案可能不完整）",
  "json.invalid": "不是正確的 JSON，{where}",
  "json.notObject": "最外層不是 { } 物件",
  "json.serversNotObject": "裡面的 mcpServers 不是 { } 物件",
  "read.fail": "讀不了這個檔案（{code}）",
  "backup.fail": "備份失敗（{code}）",
  "backup.mismatch": "備份失敗（備份讀回來和原檔案不一樣）",
  "backup.bad": "這個備份{error}",
  "verify.write": "寫完讀回檢查不一致",
  "verify.restore": "還原後讀回檢查不一致",
  "bak.unusable": "格式不對，不能用來還原",
  "bak.has": "裡面有 bettergi",
  "bak.hasNot": "裡面沒有 bettergi",

  // ---------- 接入、撤销、还原 ----------
  "root.explicit": "你指定的",
  "root.foundUp": "在本工具所在位置的上層找到",
  "root.notInDir": "你指定的資料夾裡沒有 BetterGI.exe：{dir}",
  "root.notInDirNext": "請確認路徑，要指到 BetterGI.exe 所在的那一層資料夾。",
  "root.notFound": "沒有在本工具所在位置的上層找到 BetterGI.exe。",
  "root.notFoundNext": "請用 --bgi-root 指定有 MCP 的這一份 BetterGI 的資料夾，例如：--bgi-root \"D:\\BetterGI\"。為了避免連到官方版，本工具不會自己去別的地方找。",
  "fail.backup": "{message}，為了安全，這次沒有修改。\n  請關閉 {name} 再試；如果還是不行，看看這個資料夾是不是唯讀、磁碟是不是滿了。",
  "fail.verifyRestored": "{message}，已經自動恢復成修改前的樣子。\n  請關閉 {name} 再試一次。",
  "fail.verifyBackup": "{message}，自動恢復也沒有成功。\n  請把備份 {backup} 複製一份，改名為 {file}，換回原本的設定。",
  "fail.verifyNoBackup": "{message}，自動刪除新檔案也沒有成功。\n  請自己刪除 {file}。",
  "fail.write": "寫入失敗（{code}），原檔案沒有被修改。\n  請關閉 {name} 再試；如果還是不行，看看這個資料夾是不是唯讀。",
  "cfg.skipUnknownOs": "{name}：在這個系統上不知道它的設定檔在哪裡，略過。可以用 --config 指定檔案。",
  "cfg.skipMissing": "{name}：找不到它的設定資料夾（{dirs}），看起來沒安裝或還沒開啟過，略過。",
  "cfg.wontTouch": "{name}：沒有修改。{at}\n  這個檔案{error}。為了避免弄壞，本工具不會覆寫它。\n  請用記事本開啟修好（或在 {client} 的設定裡重新開啟它），或用「還原備份」換回以前的版本，再執行一次。",
  "cfg.same": "{name}：已經連接好了，這次沒有修改。{at}",
  "cfg.absent": "{name}：本來就沒有連接，不用修改。{at}",
  "cfg.dry": "{name}：只看不寫，{plan}，其他內容不動。{at}",
  "cfg.willWrite": "  會寫入的這一項：\n{json}",
  "cfg.done": "{name}：{done}，讀回檢查無誤。{at}",
  "cfg.backedUp": "\n  原檔案已備份到：{backup}",
  "cfg.failed": "{name}：{text}\n  {at}",
  "dry.create": "會新增設定檔並連接",
  "dry.add": "會把 bettergi 加進設定",
  "dry.update": "會把原本的 bettergi 改成指向現在這一份",
  "dry.remove": "會從設定裡刪除 bettergi",
  "done.create": "已新增設定檔並連接",
  "done.add": "已把 bettergi 加進設定",
  "done.update": "已把原本的 bettergi 改成指向現在這一份",
  "done.remove": "已從設定裡刪除 bettergi",
  "bak.none": "沒有找到本工具留下的備份。只有連接、取消連接或還原修改過設定，才會留下備份。",
  "bak.item": "{i}. {name}，{when} 的備份，{about}\n   {path}",
  "restore.done": "{name}：已用 {when} 的備份還原，讀回檢查無誤。{at}",
  "restore.before": "\n  還原前的檔案已備份到：{before}",
  "restore.badBackup": "{name}：{message}，不會用它還原，設定檔沒有修改。請換一個備份。",
};
