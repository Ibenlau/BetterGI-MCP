using System.Collections.Generic;

namespace BetterGiMcp.Installer;

/// <summary>反馈窗口的文字，语言顺序同 Lang.cs</summary>
internal static partial class Lang
{
    private static readonly Dictionary<string, string[]> FeedbackTexts = new()
    {
        ["fbTitle"] = new[] { "反馈问题 - BetterGI-MCP", "回報問題 - BetterGI-MCP", "Report a problem - BetterGI-MCP", "不具合を報告 - BetterGI-MCP" },
        ["fbAsk"] = new[]
        {
            "遇到了什么问题？写一句就行，比如“点了启动没反应”。", "遇到了什麼問題？寫一句就行，例如「點了啟動沒反應」。",
            "What went wrong? One sentence is enough, e.g. \"Nothing happens when I click Start\".", "どんな問題がありましたか？「起動を押しても反応しない」のように一言で大丈夫です。",
        },
        ["fbNote"] = new[]
        {
            "会自动附上诊断报告：版本、系统、体检结果和最近的日志。用户名、路径、UID 会先去掉，不含你的配置、存过的账号和截图。只有开发者看得到。",
            "會自動附上診斷報告：版本、系統、檢查結果和最近的記錄。使用者名稱、路徑、UID 會先去掉，不含你的設定、存過的帳號和截圖。只有開發者看得到。",
            "A diagnostic report is attached automatically: versions, system info, check results and recent logs. User names, paths and UIDs are removed first. Your settings, saved accounts and screenshots are never included. Only the developers can see it.",
            "診断レポート（バージョン、システム、チェック結果、最近のログ）が自動で付きます。ユーザー名、パス、UID は先に取り除き、設定、保存したアカウント、スクリーンショットは含みません。見られるのは開発者だけです。",
        },
        ["fbSend"] = new[] { "提交", "送出", "Send", "送信" },
        ["fbPreview"] = new[] { "看看会发什么", "看看會送出什麼", "See what will be sent", "送信内容を見る" },
        ["fbFolder"] = new[] { "打开文件位置", "開啟檔案位置", "Open file location", "ファイルの場所を開く" },
        ["fbSending"] = new[] { "正在整理诊断报告并提交…", "正在整理診斷報告並送出…", "Preparing the report and sending…", "レポートをまとめて送信しています…" },
        ["fbDone"] = new[]
        {
            "已收到，谢谢！反馈编号：{0}\n想在群里问进展时，报这个编号就行。", "已收到，謝謝！回報編號：{0}\n想在群組裡問進度時，報這個編號就行。",
            "Received, thank you! Your report number is {0}.\nMention it if you ask about this later.", "受け付けました。ありがとうございます！報告番号：{0}\n後で状況を尋ねるときは、この番号を伝えてください。",
        },
        ["fbNetwork"] = new[]
        {
            "没发出去：连不上服务器。检查网络后点“重试”。", "沒送出去：連不上伺服器。檢查網路後點「重試」。",
            "Not sent: can't reach the server. Check your connection, then click Retry.", "送信できませんでした：サーバーに接続できません。ネットワークを確認して「再試行」を押してください。",
        },
        ["fbServer"] = new[]
        {
            "没发出去：服务器出了问题。过几分钟再点“重试”。", "沒送出去：伺服器出了問題。過幾分鐘再點「重試」。",
            "Not sent: something went wrong on the server. Try again in a few minutes.", "送信できませんでした：サーバー側の問題です。数分後に「再試行」を押してください。",
        },
        ["fbLimit"] = new[]
        {
            "没发出去：今天收到的反馈太多了，请明天再试。", "沒送出去：今天收到的回報太多了，請明天再試。",
            "Not sent: too many reports today. Please try again tomorrow.", "送信できませんでした：今日は報告の上限に達しました。明日もう一度お試しください。",
        },
        ["fbBusy"] = new[]
        {
            "发得太快了，请等一分钟再点“重试”。", "送得太快了，請等一分鐘再點「重試」。",
            "Too many attempts. Wait a minute, then click Retry.", "送信の間隔が短すぎます。1 分待ってから「再試行」を押してください。",
        },
        ["fbPaused"] = new[]
        {
            "没发出去：现在暂停接收反馈，请过几天再试。", "沒送出去：現在暫停接收回報，請過幾天再試。",
            "Not sent: reports are paused for now. Please try again in a few days.", "送信できませんでした：現在は受け付けを停止しています。数日後にもう一度お試しください。",
        },
        ["fbSaved"] = new[]
        {
            "已在本机存了一份，也可以直接把这个文件发给我们：\n{0}", "已在本機存了一份，也可以直接把這個檔案傳給我們：\n{0}",
            "A copy was saved on this PC. You can also send us this file directly:\n{0}", "この PC に控えを保存しました。このファイルを直接送っていただいてもかまいません：\n{0}",
        },
        ["fbButton"] = new[] { "反馈问题", "回報問題", "Report a problem", "不具合を報告" },
    };
}
