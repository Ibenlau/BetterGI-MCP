# BetterGI MCP 伺服器 0.14.0（BetterGI 0.68.0）

[简体中文](README.md) | **繁體中文** | [English](README.en.md) | [日本語](README.ja.md)

> 能呼叫現成腳本採集素材、管理配置組、看遊戲畫面、操控角色，還能讓 AI 把一串動作存成腳本再跑。操控角色、採集和腳本交接已在米哈遊版實測；AI 腳本只在米哈遊版試過儲存、執行、攔截和中途停下，還沒有在限時挑戰裡試過。整體方案見[需求與架構](../../docs/需求与架构.md)（簡體中文）。

stdio 協定，Node 18.17 以上，不需第三方相依套件，不用 `npm install`。

正本是簡體中文的 [README.md](README.md)。這份譯本和正本不一致時，以正本為準。

## 工具

| 工具 | 作用 | 會改變什麼 |
|---|---|---|
| `get_manual` | 按需讀一份用法手冊：`ai_script` AI 腳本步驟格式、`recording` 自動錄製、`sequence` 連著做動作和各動作的細則 | 唯讀，不需要 BetterGI |
| `find_scripts` | 查已安裝的路線、JS 腳本和 AI 腳本，附需要的角色、腳本設定、多少條還沒刷新；AI 腳本標明「由 AI 產生」 | 唯讀 |
| `gather` | 採指定數量的一種素材：數背包、挑已刷新的路線、跑完再數，夠了就停。缺得多時一次連跑最多 5 條再數 | **操控角色**幾分鐘到幾十分鐘 |
| `run_script` | 執行一條路線、帶參數執行一個 JS 腳本，或執行一個 AI 腳本（`ai:名稱`） | **操控角色** |
| `save_script` | 把一串動作存成 AI 腳本，由 BetterGI 檢查後存進 `User/McpScripts/`，同名覆蓋，舊的先備份到 `User/McpScriptsBackups/` | 寫一個檔案，不操控角色 |
| `record_script` | 自動錄製：你玩一遍，看著畫面記下路線、對話和戰鬥，整理成腳本包。停止後馬上答覆，在背景整理。預設關閉，在 BetterGI 的「MCP」頁打開 | 只看畫面，寫檔案，不操控角色 |
| `subscribe_routes` | 使用者同意後，替他訂閱地方特產、礦物、食材與煉金三類採集路線；已經有路線的分類不動 | 下載約 70 MB，寫進 BetterGI 的 `User` |
| `script_status` | 上面幾項和數背包的進度、結果；AI 腳本給出每一步的結果，可附上執行時拍的某一張截圖 | 唯讀 |
| `pause_script`、`resume_script` | 腳本停在解謎、劇情處或卡住時，讓它停在原地由模型接手 / 做完交回，可代按腳本在等的那個鍵 | **操控角色** |
| `count_items` | 打開背包數物品，認不出的回傳 `null` | 操作遊戲介面 |
| `observe` | 看一眼遊戲畫面：疊 0–1000 座標格線，附場景、朝向、互動提示、出戰角色。`region` 可放大局部 | 唯讀 |
| `observe_sequence` | 連續截 2–9 張拼成一張，看會動、限時的機關 | 唯讀 |
| `look`、`look_at`、`look_around` | 按角度轉鏡頭 / 把畫面上的一點轉到正中 / 原地轉一圈看六個方向 | **操控角色**，下同 |
| `move`、`jump` | 移動最多 5 秒 / 跳躍 | 操控角色 |
| `interact` | 按互動鍵，沒認出提示時附警告 | 操控角色 |
| `elemental_sight` | 開元素視野並在其中截圖 | 操控角色 |
| `switch_character`、`cast`、`attack`、`aim_shot` | 切換角色、放技能、攻擊、瞄準射箭 | 操控角色 |
| `use_special` | 按場景特殊鍵（預設 T）或使用小道具（預設 Z） | 操控角色 |
| `click_ui`、`scroll`、`open`、`back` | 點介面、捲動清單（在大世界裡是切換並列的互動提示）、打開固定幾種介面、返回 | 操作遊戲介面 |
| `fight` | 用 BetterGI 的自動戰鬥打附近的敵人，打完或到時間就停，最多 30 秒 | 操控角色 |
| `teleport` | 用 BetterGI 傳送到最近的七天神像、錨點，或指定的地區、秘境 | 操控角色 |
| `drop` | 攀爬時鬆手落下 | 操控角色 |
| `set_time` | 把遊戲時間往後調到指定時刻，人物留在原地 | 改變遊戲內時間 |
| `act_sequence` | 一次連著做 1–12 個動作，中間不看畫面，有一步沒做成就停 | 操控角色 |
| `release_all` | 中止動作，放開所有按鍵；正在跑的 AI 腳本也會停下 | 停止動作 |
| `bgi_status` | BetterGI / 原神是否在執行，目前的任務，使用者給 AI 選的權限檔位和有沒有人值守 | 唯讀 |
| `bgi_list_groups`、`bgi_get_group` | 配置組清單與內容（不回傳腳本設定，裡面可能有金鑰） | 唯讀 |
| `bgi_log` | 日誌，可按日期、等級、關鍵字篩選 | 唯讀 |
| `bgi_screenshot` | 只截 BetterGI 或原神視窗。看遊戲優先用 `observe` | 唯讀 |
| `bgi_start_group` | 啟動配置組，並等控制口狀態或日誌證實 | **操控遊戲角色**；BetterGI 沒在執行時先開啟它，跳一次 UAC，等控制口能用再啟動 |
| `bgi_cancel_task` | 取消目前的任務，BetterGI 繼續執行 | 停止任務 |
| `bgi_stop` | 停止任務並關閉 BetterGI，不關遊戲 | 關閉 BetterGI |

共 43 個；使用者允許 AI 切換帳號後，另加 `account_status`、`account_switch`、`account_add`。

工具說明每次開對話都要全部傳給模型，所以只寫什麼時候用和紅線，長篇格式和細則放在 `manuals.mjs`，用到時才讀。讀法有兩種，內容相同：呼叫 `get_manual`，或用 MCP 的 `resources/read` 讀 `bettergi://manual/ai_script`、`bettergi://manual/recording`、`bettergi://manual/sequence`。不開切號時 `tools/list` 不超過 14,000 字元，總說明不超過 950 字元，由 `test-logic.mjs` 把關。

取消、停止和啟動配置組都走本版 BetterGI 的控制口，不跳 UAC；只有開啟 BetterGI 要跳一次。連的是官方版時沒有控制口：不能用 `observe`，不能取消任務，不能在執行中啟動配置組，停止要跳一次 UAC。

## 連接

```json
{
  "mcpServers": {
    "bettergi": {
      "command": "node",
      "args": [
        "C:\\path\\to\\BetterGI-MCP\\BGI_MCP\\server\\server.mjs",
        "--bgi-root",
        "C:\\path\\to\\BetterGI-MCP"
      ]
    }
  }
}
```

不想手寫的話，用[連接和檢查工具](../setup/README.md)（簡體中文），它會自動填好路徑。

Claude Code 放在專案根目錄的 `.mcp.json`（可從 `.mcp.example.json` 複製）；其他用戶端放進各自的 MCP 設定。

`--bgi-root` 必填，上面是範例路徑，請換成自己的。

`--lab` 僅供開發：連接並啟動處於隔離模式的 BetterGI（見[需求與架構](../../docs/需求与架构.md) 4.2，簡體中文）。對官方版無效。

**使用前先結束其他 BetterGI。** 同一使用者只能有一個根執行個體，否則後啟動的會連到先啟動的那份。`bgi_start_group` 發現別的執行個體在執行會直接拒絕。

## 控制口

- 具名管道 `BetterGI.v2.user-<SID>.control`，只允許目前的 Windows 使用者，拒絕網路存取。每次使用前核對處理程序，確認連的是 `--bgi-root` 這一份。
- 只有這些操作：`status`、`frame`、`act`、`release`、`task.pause`、`task.resume`、`task.cancel`、`group.run`、`project.run`、`inventory.count`、`routes.subscribe`、`game.attach`、`aiscript.save`、`aiscript.snap`、`record.start`、`record.mark`、`record.stop`、`record.rebuild`、`shutdown`。`project.run` 只執行 `User` 目錄裡已安裝的路線、腳本和 AI 腳本；`aiscript.save` 只寫 `User/McpScripts/`，存之前逐步檢查。不能執行命令、讀寫別的檔案或按任意鍵。
- 訊框格式：4 位元組小端長度 + 1 位元組類型（1 為 JSON）+ 內容。

## 官方 0.68.0 的實際情況

- 沒有舊版的 HTTP 控制口（`control_endpoint.json`、`X-Bgi-Token` 都不存在）。
- 已在執行時再執行 `BetterGI.exe --startGroups <組>`，請求會轉給現有執行個體，但它**只跳出視窗，不會執行配置組**，還會跳一次 UAC。
- 沒有控制口時，任務狀態由日誌推斷：只認 `任务启动！`（任務啟動）/ `任务结束`（任務結束）。被取消的配置組不會寫「执行结束」（執行結束）。
- BetterGI 的日誌不隨介面語言翻譯，切到任何介面語言都是簡體中文，所以日誌解析不受影響。

## 啟動確認

`bgi_start_group` 經控制口啟動。BetterGI 沒開時先開啟它，每半秒看一次控制口能不能用；等到 `waitSeconds` 還不能用，就說明配置組沒有啟動，要再呼叫一次。不用 `--startGroups` 帶著配置組開啟，那樣 BetterGI 會當成使用者自己啟動的，F12 緊急停止停不下它。等待期間呼叫 `bgi_cancel_task`，之後就不再啟動。官方版沒有控制口，沒開時仍用 `--startGroups` 開啟。

發出啟動後，每半秒看一次：

- 控制口回報這個組正在跑某個腳本，就算啟動成功（`evidence` 為 `控制口状态`，控制口狀態）。只回報組名、沒有目前腳本時不算：BetterGI 一接受請求就會這樣回報，那時可能還在啟動遊戲、等進入主畫面。
- 日誌裡出現該組的「加载完成」（載入完成）也算（`evidence` 為 `日志`，日誌）。很短的組可能在兩次查詢之間就跑完了，控制口已看不到；官方版沒有控制口，只能靠這一條。
- 「任务启动失败」（任務啟動失敗）只寫在日誌裡，看到就報錯。

## 使用者說其他語言時

工具說明和回傳給模型的文字都是簡體中文，由模型用使用者的語言轉述。BetterGI 裡的路線、腳本、素材、地名、秘境名都是簡體中文，所以伺服器的總說明要求模型：先把使用者說的名稱換成遊戲的簡體中文官方名稱再查；換了仍查不到，把用過的中文名稱告訴使用者核對。`find_scripts`、`gather`、`count_items`、`teleport` 的參數說明裡也寫明要用簡體中文。

## 呼叫現成腳本

- 路線和腳本要先訂閱才有。採素材需要「地图追踪」（地圖追蹤）裡的「地方特产」「矿物」「食材与炼金」，沒有時模型會先問使用者，同意後用 `subscribe_routes` 下載；其他路線和 JS 腳本要使用者自己在 BetterGI 的腳本倉庫裡訂閱。
- 採到多少以背包實數為準，檔名裡的數量只用來挑路線。
- 跑完的路線記在 `User/McpRoutes.json`，沒刷新的不重複跑。由 BetterGI 來記，幾個 AI 用戶端同時用也不會互相抹掉。紀錄按帳號分開，只存帳號代號，不存 UID。自己手動跑過的不在紀錄裡。
- 同一時間只有一個任務。用戶端結束後，正在跑的這一批會跑完，不再跑下一批。
- 腳本停下來等人時，模型可以接手。接手後腳本會一直停著；想自己收回，按 BetterGI 設定的「暫停目前腳本/獨立任務」快捷鍵，或在 BetterGI 裡停止任務。
- 刷新時間表和角色對照表取自社群腳本「带CD管理和目标设定的自动采集」（作者 Ayaka-Main）。

## AI 腳本

起因：限時競速、駕駛這類要邊走邊轉向的段落，模型一步一看跟不上。設計見[需求與架構](../../docs/需求与架构.md)（簡體中文）4.7 節。

- 是 JSON，不是程式碼。每一步是已有的動作，另有背景按住（`hold`）、按時刻執行（`at`）、等畫面（`wait_for`）、重複（`repeat`）、截圖（`snap`），由 BetterGI 執行，紅線和直接呼叫動作時一樣。另有點按字母數字鍵（`press`）、停下來交接（`handoff`）。不能用 `set_time`、`look_around`。
- 模型的流程：`find_scripts` 查有沒有現成的 → `save_script` 存 → `run_script` 跑（`ai:名稱`）→ `script_status` 看每步結果和截圖 → 改好同名再存。同一個腳本改了 3 次還跑不通就停手：有人值守時請使用者接手，無人值守時查資料換個辦法。
- 存在 BetterGI 的 `User/McpScripts/名稱.json`。伺服器只讀這個目錄，儲存一律交給 BetterGI 檢查後寫入。
- 要連著走路線、對話、點圖示時，存成**腳本包**：`User/McpScripts/名稱/` 資料夾，`process.json` 是步驟，`commands/` 是帶參數的自訂指令，`paths/` 是路線，`templates/` 是辨識圖。把整個資料夾複製出去就能給別人用；別人給的放進 `User/McpScripts/` 就能查到。資料夾裡只能有 JSON、PNG 和 txt、md 說明，有別的檔案就不執行。
- 停在 `handoff` 或中途失敗後，`run_script` 的 `fromStep` 可以從那一步接著跑。
- 和路線、JS 腳本同名時，`run_script` 不猜，要寫 `ai:名稱` 或 `bgi:名稱` 指明。
- 整個腳本最長 10 分鐘，帶路線的 60 分鐘。F12、取消任務、`release_all`、遊戲失焦都會停下整個腳本並放開所有按鍵。不能用 `pause_script` 暫停；用戶端斷開後腳本照常跑完。
- `script_status` 的 `steps` 太長時只留開頭、出問題那一步前後和最後幾步，`omitted` 是省掉的步數。截圖一次只附一張，用 `snap` 參數指定編號。

## 看遊戲畫面

- 需要本版 BetterGI 和遊戲都開著，遊戲視窗不能最小化。還沒連上時會自動連接；使用者在 BetterGI 首頁按過「停止」就不會，要使用者自己按「啟動」。
- 座標以整張遊戲畫面為 0–1000，放大局部時讀到的也是整張圖的座標。
- 狀態讀不出就是 `null`，不猜。純色畫面、遊戲不在前景、解析度不是 1920×1080 時附 `warnings`。

## 操控角色

- 遊戲視窗要在最前面，否則拒絕。發完訊息後點一下遊戲視窗。
- **切出遊戲按 Alt+Tab 或 Win 鍵**。操控期間滑鼠被原神鎖住，點不到別的視窗，這是遊戲本身的行為。一切走，正在做的動作就會中止並放開所有鍵。
- **緊急停止按 F12**，或 BetterGI 裡設定的取消快捷鍵。緊急停止後 MCP 不能再操控，要在 BetterGI 首頁打開「允許 MCP 操控角色」才恢復。
- 用戶端結束、取消請求、切走遊戲視窗時，動作立即停止，按鍵放開。
- 場景、互動提示等自動辨識可能出錯，所以只在結果的 `warnings` 裡提醒，不阻擋。
- 涉及祈願、儲值、消耗素材、刪除的點擊會被拒絕，要使用者自己點。這靠文字辨識，不保證全部擋住。
- **權限分三檔**，由使用者在 BetterGI 左側的「MCP」頁選，其餘保護三檔都一樣。MCP 沒有切換檔位的工具，`bgi_status` 的 `accessLevel` 只能看：
  - `restricted` 限制（預設）：上面這些點擊都拒絕。
  - `partial` 部分存取：另外放開原粹樹脂、濃縮樹脂、合成、鍛造、升天賦、突破，以及要花的摩拉；稀缺材料和一次超過 10 萬摩拉的仍然拒絕。
  - `full` 完全存取：再放開強化、精煉、購買等；儲值、祈願、銷毀和帳號操作仍然拒絕。只在這次執行有效，BetterGI 重啟後回到之前那一檔。
- 檔位只管 AI 自己的點擊和選單按鍵。JS 腳本、鍵鼠腳本、路線和配置組在哪一檔都直接執行，裡面的點擊不檢查，所以在「限制」和「部分存取」裡，它們仍可能花掉資源。`save_script` 存的 AI 腳本例外，裡面的點擊照樣按檔位攔。
- 帶命令的配置組，AI 預設啟動不了，要使用者先在「MCP」頁打開「允許 AI 啟動帶命令的配置組」，`bgi_status` 的 `commandGroupsAllowed` 只能看。
- **AI 拿不準時能不能來問你**，由「MCP」頁的「有人值守」開關決定，`bgi_status` 的 `attended` 只能看。無人值守（預設）時它自己查，不來問；要你本人做或同意的事，它跳過、最後告訴你。舊版沒有這個開關，按有人值守辦。
- 舊版 BetterGI 沒有三檔，`bgi_status` 裡沒有 `accessLevel`，只有 `fullAccess`（完全存取模式開沒開）。其他功能照常能用。
- 每個動作都附新畫面。`completed` 只表示按鍵已送出，有沒有生效要看畫面。

## 安全

- 沒有以系統管理員身分常駐的背景程序。
- 提權時只執行一段內嵌命令，不會把腳本檔案寫到磁碟；動手前按 PID、啟動時間、完整路徑核對目標。
- `bgi_stop` 事後檢查處理程序是否真的消失，拒絕 UAC 會如實報錯。

## 測試

```powershell
# 在儲存庫根目錄執行
node BGI_MCP/server/test-logic.mjs   # 不依賴系統，Linux、Windows 都能跑
node BGI_MCP/server/test.mjs         # 只能在 Windows 上跑，開頭會先跑 test-logic.mjs；要先結束 BetterGI
```

- `test-logic.mjs`：工具清單和總說明的字數上限、手冊的兩種讀法，日誌解析、啟動確認、挑路線、刷新時間，採集排程（用暫存目錄和假的 `ask` 跑完整的 `gather` 流程，不走管道），以及 AI 腳本的儲存、查找、同名、執行結果、取消和取截圖。只用 Node 內建模組，跑十秒左右，失敗時結束代碼不為 0。
- `test.mjs`：用臨時編譯的假 BetterGI 走完整協定，不碰真程式和遊戲。要 PowerShell 和具名管道，所以只能在 Windows 上跑。

BetterGI 這邊由分支裡 `ServiceTests/Control/` 和 `GameTaskTests/ActionTests/` 的測試涵蓋。

已實機驗證：一般權限連接真 BetterGI 的控制口，查狀態、閒置時取消、結束、啟動配置組；米哈遊版 `observe`、`observe_sequence`、操控角色的工具，以及 AI 腳本的儲存、執行、攔截和中途停下。

未經實機驗證：限時挑戰裡的 AI 腳本、0.13.0 的改動（權限檔位、冷啟動先開啟 BetterGI）、用 `run_script` 帶參數跑 JS 腳本、HoYoverse 版（初步試過看畫面、調時間和點擊攔截，傳送只試過日文介面，其餘沒試）、取消正在執行的配置組、對官方版提權停止、原神視窗截圖。
