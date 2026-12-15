# BetterGI-MCP

[简体中文](README.md) | **繁體中文** | [English](README.en.md) | [日本語](README.ja.md)

讓你的 AI 助理用上 [BetterGI](https://github.com/babalae/better-genshin-impact)。

這是 BetterGI 0.68.0 的非官方增強版：官方的功能全部保留，另外加了 MCP，Claude Desktop、Cursor、Antigravity 這類支援 MCP 的用戶端可以：

- **執行腳本**：你說要什麼素材、要多少，它會挑你訂閱過的採集路線去跑，採夠了就停。
- **看畫面**：擷取一張遊戲畫面，看你在哪裡、周圍有什麼。
- **親自操作**：沒有現成腳本時，自己轉鏡頭、走路、跳、互動、點介面。
- **AI 寫腳本**：限時競速、要邊走邊轉向，或同一段要反覆做時，AI 把一串動作存成腳本，由 BetterGI 按時刻執行，以後直接跑。

> 自動化操作違反《原神》的使用者條款，有被停權（封號）的風險，請自行承擔。本專案不讀寫遊戲記憶體、不注入遊戲程序、不繞過反作弊。

## 怎麼用

到 [Releases](https://github.com/Ibenlau/BetterGI-MCP/releases/latest) 下載壓縮檔，解壓縮後打開裡面的 `guide.zh-Hant.html`，照著三個步驟做就好。連接 AI 用戶端時，點兩下資料夾裡的 `Connect-AI-Client.cmd`。不用安裝 .NET 和 Node.js。不下載也可以先看[使用說明](docs/guide.zh-Hant.html)。每個版本改了什麼，見[更新日誌](CHANGELOG.md)（簡體中文）。

需求：64 位元 Windows；《原神》1920×1080 視窗模式；遊戲語言是简体中文、繁體中文、English、日本語、Français、Italiano 其中之一；使用的模型要能看圖片。

BetterGI 的「設定 → 原神遊戲語言」要和遊戲裡選的語言一致，否則 AI 會認錯畫面。

## 支援的語言

| 語言 | 遊戲畫面辨識 | BetterGI 介面 | 連接工具和說明 |
|---|---|---|---|
| 简体中文 | 陸服實測通過 | 支援 | 支援 |
| 繁體中文 | 已適配，待驗證 | 支援 | 支援 |
| English | 已適配，待驗證 | 支援 | 支援 |
| 日本語 | 僅供測試（官方不支援，本專案新增） | 支援 | 支援 |
| Français | 已適配，待驗證 | 不支援 | 用英文 |
| Italiano | 已適配，待驗證 | 支援 | 用英文 |
| Русский | 不支援 | 支援 | 用英文 |

「已適配，待驗證」是指已經適配，但還要等國際服或社群玩家實機驗證，歡迎到 [Issues](https://github.com/Ibenlau/BetterGI-MCP/issues) 回報。「僅供測試」是指官方 BetterGI 不支援這種語言，能不能用沒有保證。

**下面這些官方功能只支援簡體中文**，遊戲用其他語言時多半會卡住或失敗：自動地脈花、幽境危戰、討伐世界 Boss、合成材料、切換隊伍和角色、探索派遣、兌換碼、自動秘境的培養指南模式、啟動後自動點進登入頁（要自己點一下「開始遊戲」）。這是官方 BetterGI 原有的限制。

社群的採集路線和腳本，名稱和說明都是中文。跟 AI 說素材名稱時用你自己的語言就好，AI 會換成中文去查。

## 目前做到什麼程度

- **目前只有陸服（中國大陸伺服器）的簡體中文完整實測過。** 國際服初步試過繁中、英、日、法、義五種介面：看畫面、調時間正常；傳送只試過日文介面；其餘還沒驗證。
- 查腳本、按數量採集、看畫面、操控角色、腳本中途接手再交回，都在陸服實測過。
- AI 寫腳本是新功能，只在陸服試過儲存、執行、攔截和中途停下，還沒有在限時挑戰裡試過。
- 模型獨立解謎沒有通過驗證，沒有腳本的機關多半要你幫忙。

## 儲存庫裡有什麼

| 路徑 | 內容 |
|---|---|
| `BGI_MCP/server/` | MCP 伺服端（Node，不需相依套件），工具清單見[它的說明](BGI_MCP/server/README.zh-Hant.md) |
| `BGI_MCP/setup/` | 一鍵連接 AI 用戶端、檢查設定的工具 |
| `release/` | 打包發布檔的腳本 |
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

- [BetterGI](https://github.com/babalae/better-genshin-impact)（GPL-3.0）：本專案的基礎。本專案不是官方版本，使用上的問題請回報到本儲存庫，不要打擾官方。
- 社群腳本「带CD管理和目标设定的自动采集」（附 CD 管理和目標設定的自動採集，作者 Ayaka-Main）：採集用的刷新時間表和角色對照表取自它。
