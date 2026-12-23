# BetterGI-MCP

[简体中文](README.md) | **繁體中文** | [English](README.en.md) | [日本語](README.ja.md)

讓你的 AI 助理用上 [BetterGI](https://github.com/babalae/better-genshin-impact)。介紹和下載：[bettergi.monodock.org](https://bettergi.monodock.org/zh-Hant/)

這是 BetterGI 0.68.0 的非官方增強版：官方的功能全部保留，另外加了 MCP，Claude Desktop、Cursor、Antigravity 這類支援 MCP 的用戶端可以：

- **執行腳本**：你說要什麼素材、要多少，它會挑你訂閱過的採集路線去跑，採夠了就停。
- **看畫面**：擷取一張遊戲畫面，看你在哪裡、周圍有什麼。
- **親自操作**：沒有現成腳本時，自己轉鏡頭、走路、跳、互動、點介面。
- **AI 寫腳本**：限時競速、要邊走邊轉向，或同一段要反覆做時，AI 把一串動作存成腳本，由 BetterGI 按時刻執行，以後直接跑。
- **切換帳號**：有好幾個原神帳號時，點兩下 `Switch-Account.cmd`，點一下就換到另一個帳號，不用重新登入。也可以讓 AI 替你換，這項預設關閉，要先在連接工具裡開啟。

> 自動化操作違反《原神》的使用者協議，有被停權（封號）的風險，請自行承擔。本專案不讀寫遊戲記憶體、不注入遊戲程序、不繞過反作弊。

## 怎麼用

點兩下執行 [BetterGI-MCP.OnlineInst.exe](https://dl.monodock.org/bettergi-mcp/BetterGI-MCP.OnlineInst.exe)（不到 1 MB），按「安裝」就好。它會下載約 550 MB；電腦上沒有 .NET 8 時，會先從微軟官網下載安裝。裝好後打開安裝資料夾裡的 `guide.zh-Hant.html`，照著三個步驟做。連接 AI 用戶端時，點兩下資料夾裡的 `Connect-AI-Client.cmd`。先打開 BetterGI，再打開原神，AI 要看畫面或操控時會自動連上遊戲。不下載也可以先看[使用說明](docs/guide.zh-Hant.html)。每個版本改了什麼，見[更新日誌](CHANGELOG.md)（簡體中文）。

程式沒有購買數位簽章，下載和第一次打開時可能會被攔下。先確認是從上面的網址或本儲存庫的發布頁面下載的，再放行：

- Edge 提示「不常下載」、沒讓下載完：滑鼠移到那一項上，按「⋯ → 保留」，再按「刪除」旁邊的小箭頭，選「仍要保留」。
- 打開時跳出藍色的「Windows 已保護您的電腦」：按「其他資訊」，再按「仍要執行」。

已經裝過的，也執行它，只下載有變動的部分，設定和存過的帳號都會留著。想要離線壓縮檔，到 [Releases](https://github.com/Ibenlau/BetterGI-MCP/releases/latest) 下載 `BetterGI-MCP-版本號.zip`，解壓縮就能用，但要先自己裝好 [.NET 8 桌面執行階段](https://aka.ms/dotnet/8.0/windowsdesktop-runtime-win-x64.exe)。

需求：64 位元 Windows；《原神》1920×1080 視窗模式；遊戲語言是简体中文、繁體中文、English、日本語、Français、Italiano 其中之一；使用的模型要能看圖片。

BetterGI 的「設定 → 原神遊戲語言」要和遊戲裡選的語言一致，否則 AI 會認錯畫面。

按鍵沒反應、AI 提到「環境問題 E17」時，是 BetterGI 沒有系統管理員權限：結束它再重新打開，跳出是否允許變更的視窗時按「是」；沒跳出來就按右鍵選「以系統管理員身分執行」。

在中國大陸用不了上面幾個用戶端的話，可以試 Cherry Studio + 阿里雲百煉（需 v2.2.10 以上並選能看圖片的模型；還沒完整實測，目前待更多實機回饋），步驟見[使用說明](docs/guide.zh-Hant.html)第 3 節。

## 給 AI 的權限

在 BetterGI 的「MCP」頁選，只有你能換。F12 緊急停止在哪一檔都有效。

- **限制**（預設）：祈願、儲值、購買、消耗、分解這類按鈕都攔下，留給你自己點。
- **部分存取**：AI 可以花原粹樹脂、濃縮樹脂，合成、鍛造、升天賦、突破。智識之冕、武器原胚這類稀缺材料，或一次超過 10 萬摩拉的，仍然攔下。
- **完全存取**：再放開購買、強化、精煉等。儲值、祈願、分解等銷毀、帳號操作仍然攔下。重新開啟 BetterGI 會回到之前那一檔。

攔截只管 AI 自己的點擊和按鍵（包括它寫的腳本），靠辨識文字，不保證每次都攔得住。**現成的腳本和配置組在哪一檔都直接執行，裡面的點擊不經過攔截。**

## 支援的語言

| 語言 | 遊戲畫面辨識 | BetterGI 介面 | 連接工具和說明 |
|---|---|---|---|
| 简体中文 | 米哈遊版實測通過 | 支援 | 支援 |
| 繁體中文 | 已適配，待驗證 | 支援 | 支援 |
| English | 已適配，待驗證 | 支援 | 支援 |
| 日本語 | 僅供測試（官方不支援，本專案新增） | 支援 | 支援 |
| Français | 已適配，待驗證 | 不支援 | 用英文 |
| Italiano | 已適配，待驗證 | 支援 | 用英文 |
| Русский | 不支援 | 支援 | 用英文 |

「已適配，待驗證」是指已經適配，但還要等 HoYoverse 版或社群玩家實機驗證，歡迎到 [Issues](https://github.com/Ibenlau/BetterGI-MCP/issues) 回報。「僅供測試」是指官方 BetterGI 不支援這種語言，能不能用沒有保證。

**下面這些官方功能只支援簡體中文**，遊戲用其他語言時多半會卡住或失敗：自動地脈花、幽境危戰、討伐世界 Boss、合成材料、切換隊伍和角色、探索派遣、兌換碼、自動秘境的提升指南模式、啟動後自動點進登入頁（要自己點一下「開始遊戲」）。這是官方 BetterGI 原有的限制。

社群的採集路線和腳本，名稱和說明都是簡體中文。跟 AI 說素材名稱時用你自己的語言就好，AI 會換成簡體中文去查。

## 目前做到什麼程度

- **目前只有米哈遊版的簡體中文完整實測過。** HoYoverse 版初步試過繁中、英、日、法、義五種介面：看畫面、調時間正常；傳送只試過日文介面；其餘還沒驗證。
- 查腳本、按數量採集、看畫面、操控角色、腳本中途接手再交回，都在米哈遊版實測過。
- AI 寫腳本是新功能，只在米哈遊版試過儲存、執行、攔截和中途停下，還沒有在限時挑戰裡試過。
- 多帳號切換用真實帳號試過米哈遊版和 HoYoverse 版（都是簡體中文介面），不支援 Bilibili 服。密碼和掃碼都由你自己在遊戲裡完成，登入狀態加密存在本機。
- 模型獨立解謎沒有通過驗證，沒有腳本的機關多半要你幫忙。

## 儲存庫裡有什麼

| 路徑 | 內容 |
|---|---|
| `BGI_MCP/server/` | MCP 伺服器（Node，不需相依套件），工具清單見[它的說明](BGI_MCP/server/README.zh-Hant.md) |
| `BGI_MCP/setup/` | 一鍵連接 AI 用戶端、檢查設定的工具 |
| `BGI_MCP/accounts/` | 多帳號切換和「原神帳號切換」視窗，見[它的說明](BGI_MCP/accounts/README.md)（簡體中文） |
| `release/` | 打包發布檔的腳本 |
| `installer/` | 線上安裝、更新、解除安裝程式 |
| `docs/` | 給使用者的使用說明、給開發者的[需求與架構](docs/需求与架构.md)（簡體中文） |

修改版 BetterGI 的 C# 原始碼在 [BetterGI-MCP-source](https://github.com/Ibenlau/BetterGI-MCP-source)，標籤和本儲存庫的 Release 一一對應。

## 測試

```powershell
node BGI_MCP/server/test.mjs   # 只能在 Windows 上跑；Linux 上請跑 test-logic.mjs
node BGI_MCP/setup/test.mjs
node release/test.mjs
```

都使用暫存資料夾和假程式，不會碰到真的 BetterGI 和遊戲。

## 授權條款和致謝

本儲存庫採用 [GPL-3.0](LICENSE)。發布檔裡其他元件的授權條款，請見壓縮檔內的 `LICENSES` 資料夾。

- [BetterGI](https://github.com/babalae/better-genshin-impact)（GPL-3.0）：本專案的基礎。本專案不是官方版本，使用上的問題請點兩下資料夾裡的 Report-Problem.cmd（不用帳號），或回報到本儲存庫，不要打擾官方。
- 社群腳本「带CD管理和目标设定的自动采集」（附 CD 管理和目標設定的自動採集，作者 Ayaka-Main）：採集用的刷新時間表和角色對照表取自它。
