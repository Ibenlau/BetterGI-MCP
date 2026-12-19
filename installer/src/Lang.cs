using System.Collections.Generic;
using System.Globalization;

namespace BetterGiMcp.Installer;

/// <summary>界面文字，跟着系统语言：简中、繁中、英、日，其他语言用英文</summary>
internal static partial class Lang
{
    private static readonly int Index = Pick(CultureInfo.CurrentUICulture.Name);

    /// <summary>当前界面语言，和 online.json 里的写法一样</summary>
    internal static string Name => new[] { "zh-Hans", "zh-Hant", "en", "ja" }[Index];

    private static int Pick(string name) => name.StartsWith("zh") ? name is "zh-TW" or "zh-HK" or "zh-MO" || name.Contains("Hant") ? 1 : 0
        : name.StartsWith("ja") ? 3 : 2;

    internal static string T(string key, params object[] args)
    {
        var text = (Texts.TryGetValue(key, out var t) ? t : FeedbackTexts[key])[Index];
        return args.Length == 0 ? text : string.Format(text, args);
    }

    private static readonly Dictionary<string, string[]> Texts = new()
    {
        ["guideFile"] = new[] { "使用说明.html", "guide.zh-Hant.html", "guide.en.html", "guide.ja.html" },
        ["titleInstall"] = new[] { "安装 BetterGI-MCP", "安裝 BetterGI-MCP", "Install BetterGI-MCP", "BetterGI-MCP のインストール" },
        ["titleUpdate"] = new[] { "更新 BetterGI-MCP", "更新 BetterGI-MCP", "Update BetterGI-MCP", "BetterGI-MCP の更新" },
        ["titleUninstall"] = new[] { "卸载 BetterGI-MCP", "解除安裝 BetterGI-MCP", "Uninstall BetterGI-MCP", "BetterGI-MCP のアンインストール" },
        ["introInstall"] = new[]
        {
            "会从网上下载约 550 MB，装好后占约 800 MB。\n电脑上没有 .NET 8 时，会先从微软官网下载安装。",
            "會從網路下載約 550 MB，裝好後佔約 800 MB。\n電腦上沒有 .NET 8 時，會先從微軟官網下載安裝。",
            "About 550 MB will be downloaded, and about 800 MB used once installed.\nIf .NET 8 is missing, it is installed from Microsoft first.",
            "約 550 MB をダウンロードし、インストール後は約 800 MB を使います。\n.NET 8 がない場合は、先に Microsoft から入手してインストールします。",
        },
        ["introUpdate"] = new[]
        {
            "当前版本：{0}\n只下载变了的部分。你的设置、脚本和存过的账号都会留着。",
            "目前版本：{0}\n只下載有變動的部分。你的設定、腳本和存過的帳號都會留著。",
            "Current version: {0}\nOnly the changed parts are downloaded. Your settings, scripts and saved accounts are kept.",
            "現在のバージョン：{0}\n変更された部分だけをダウンロードします。設定、スクリプト、保存したアカウントは残ります。",
        },
        ["introUninstall"] = new[]
        {
            "会从 {0} 删掉程序文件。\n你的设置和脚本（User）、存过的账号都会留着。\n接入过 AI 客户端、启用过账号执行器或免 UAC 的，请先用“接入AI客户端.cmd”撤销。",
            "會從 {0} 刪除程式檔案。\n你的設定和腳本（User）、存過的帳號都會留著。\n連接過 AI 用戶端、啟用過帳號執行器或免 UAC 的，請先用「Connect-AI-Client.cmd」取消。",
            "Program files will be removed from {0}.\nYour settings and scripts (User) and saved accounts are kept.\nIf you connected an AI client, or turned on the account runner or the no-UAC option, undo that first with Connect-AI-Client.cmd.",
            "{0} からプログラムのファイルを削除します。\n設定とスクリプト（User）、保存したアカウントは残ります。\nAI クライアントを接続した場合や、アカウント関連の追加機能を有効にした場合は、先に Connect-AI-Client.cmd で解除してください。",
        },
        ["location"] = new[] { "装到哪里：", "安裝位置：", "Install to:", "インストール先：" },
        ["browse"] = new[] { "浏览…", "瀏覽…", "Browse…", "参照…" },
        ["desktop"] = new[] { "在桌面放一个快捷方式", "在桌面放一個捷徑", "Put a shortcut on the desktop", "デスクトップにショートカットを作る" },
        ["install"] = new[] { "安装", "安裝", "Install", "インストール" },
        ["update"] = new[] { "更新", "更新", "Update", "更新" },
        ["uninstall"] = new[] { "卸载", "解除安裝", "Uninstall", "アンインストール" },
        ["retry"] = new[] { "重试", "重試", "Retry", "再試行" },
        ["cancel"] = new[] { "取消", "取消", "Cancel", "キャンセル" },
        ["close"] = new[] { "关闭", "關閉", "Close", "閉じる" },
        ["launch"] = new[] { "打开 BetterGI", "開啟 BetterGI", "Open BetterGI", "BetterGI を開く" },
        ["guide"] = new[] { "看使用说明", "看使用說明", "Read the guide", "ガイドを見る" },
        ["checking"] = new[] { "正在检查文件…", "正在檢查檔案…", "Checking files…", "ファイルを確認しています…" },
        ["downloading"] = new[] { "正在下载…", "正在下載…", "Downloading…", "ダウンロードしています…" },
        ["unpacking"] = new[] { "正在解压和校验…", "正在解壓縮和驗證…", "Unpacking and verifying…", "展開して検証しています…" },
        ["replacing"] = new[] { "正在替换文件，请不要关机…", "正在替換檔案，請不要關機…", "Replacing files. Please don't shut down…", "ファイルを置き換えています。電源を切らないでください…" },
        ["stepDotNet"] = new[] { "装 .NET 8", "裝 .NET 8", ".NET 8", ".NET 8" },
        ["stepDownload"] = new[] { "下载", "下載", "Download", "ダウンロード" },
        ["stepVerify"] = new[] { "校验", "驗證", "Verify", "検証" },
        ["stepReplace"] = new[] { "替换文件", "替換檔案", "Replace", "置き換え" },
        ["news"] = new[] { "这次更新了什么", "這次更新了什麼", "What's new", "今回の更新内容" },
        ["back"] = new[] { "换个位置", "換個位置", "Choose another", "場所を変える" },
        ["installHere"] = new[] { "仍装在这里", "仍裝在這裡", "Install here", "ここにインストール" },
        ["removing"] = new[] { "正在删除…", "正在刪除…", "Removing…", "削除しています…" },
        ["dotnetDownload"] = new[] { "正在从微软官网下载 .NET 8…", "正在從微軟官網下載 .NET 8…", "Downloading .NET 8 from Microsoft…", "Microsoft から .NET 8 をダウンロードしています…" },
        ["dotnetInstall"] = new[]
        {
            "正在安装 .NET 8，可能要几分钟。弹出“是否允许更改”时请点“是”…", "正在安裝 .NET 8，可能要幾分鐘。跳出「是否允許變更」時請點「是」…",
            "Installing .NET 8. This may take a few minutes. Choose Yes if Windows asks for permission…", ".NET 8 をインストールしています。数分かかることがあります。許可を求められたら「はい」を選んでください…",
        },
        ["doneInstall"] = new[] { "装好了，版本 {0}。", "裝好了，版本 {0}。", "Installed version {0}.", "バージョン {0} をインストールしました。" },
        ["doneUpdate"] = new[] { "已更新到 {0}。", "已更新到 {0}。", "Updated to {0}.", "{0} に更新しました。" },
        ["restartAi"] = new[]
        {
            "AI 客户端还连着旧版。请完全退出它（右下角托盘图标也要退出）再打开。", "AI 用戶端還連著舊版。請完全結束它（右下角系統匣圖示也要結束）再打開。",
            "Your AI client is still using the old version. Fully quit it (from the tray icon too), then open it again.", "AI クライアントはまだ古いバージョンを使っています。完全に終了して（トレイのアイコンからも）、もう一度開いてください。",
        },
        ["latest"] = new[]
        {
            "已经是最新版本 {0}，不用更新。", "已經是最新版本 {0}，不用更新。",
            "You already have the latest version ({0}).", "すでに最新バージョン {0} です。",
        },
        ["doneUninstall"] = new[] { "已卸载。", "已解除安裝。", "Uninstalled.", "アンインストールしました。" },
        ["leftover"] = new[]
        {
            "已卸载。你的设置、账号和自己放进去的文件还在：\n{0}\n不要了可以自己删掉。", "已解除安裝。你的設定、帳號和自己放進去的檔案還在：\n{0}\n不要了可以自己刪掉。",
            "Uninstalled. Your settings, accounts and any files you added are still here:\n{0}\nDelete the folder yourself if you no longer need it.", "アンインストールしました。設定、アカウント、自分で入れたファイルは残っています：\n{0}\n不要なら自分で削除してください。",
        },
        ["cancelled"] = new[]
        {
            "已取消，原来的文件没有变。下次会接着下载。", "已取消，原來的檔案沒有變。下次會接著下載。",
            "Cancelled. Nothing was changed. The download will resume next time.", "キャンセルしました。元のファイルは変わっていません。次回は続きからダウンロードします。",
        },
        ["failed"] = new[] { "没有成功，原来的文件没有变。\n{0}", "沒有成功，原來的檔案沒有變。\n{0}", "It didn't work. Nothing was changed.\n{0}", "失敗しました。元のファイルは変わっていません。\n{0}" },
        ["failedUninstall"] = new[] { "没有删完。请完全退出 AI 客户端，再点“重试”。\n{0}", "沒有刪完。請完全結束 AI 用戶端，再點「重試」。\n{0}", "Some files could not be removed. Fully quit your AI client, then click Retry.\n{0}", "一部を削除できませんでした。AI クライアントを完全に終了してから「再試行」を押してください。\n{0}" },
        ["running"] = new[]
        {
            "BetterGI 还开着。请先退出它（右下角托盘图标也要退出），再点“重试”。", "BetterGI 還開著。請先結束它（右下角系統匣圖示也要結束），再點「重試」。",
            "BetterGI is still running. Exit it first (from the tray icon too), then click Retry.", "BetterGI がまだ動いています。終了してから（トレイのアイコンからも）「再試行」を押してください。",
        },
        ["alreadyRunning"] = new[]
        {
            "另一个安装或更新窗口正在处理这个文件夹。", "另一個安裝或更新視窗正在處理這個資料夾。",
            "Another install or update window is already working on this folder.", "別のインストールまたは更新ウィンドウがこのフォルダーを処理しています。",
        },
        ["noNetwork"] = new[]
        {
            "连不上下载站，也连不上 GitHub。检查网络后再试。", "連不上下載站，也連不上 GitHub。檢查網路後再試。",
            "Can't reach the download site or GitHub. Check your connection and try again.", "ダウンロードサイトにも GitHub にも接続できません。ネットワークを確認してから再試行してください。",
        },
        ["badManifest"] = new[]
        {
            "下载站的文件清单不对，请稍后再试。", "下載站的檔案清單不對，請稍後再試。",
            "The file list on the download site is invalid. Try again later.", "ダウンロードサイトのファイル一覧が正しくありません。後でもう一度お試しください。",
        },
        ["badDownload"] = new[]
        {
            "下载的文件校验不对，请换个网络再试。", "下載的檔案驗證不對，請換個網路再試。",
            "The downloaded files failed verification. Try another network.", "ダウンロードしたファイルの検証に失敗しました。別のネットワークでお試しください。",
        },
        ["noSpace"] = new[]
        {
            "{0} 空间不够：需要 {1}，只剩 {2}。", "{0} 空間不夠：需要 {1}，只剩 {2}。",
            "Not enough space on {0}: {1} needed, {2} free.", "{0} の空き容量が足りません：{1} 必要ですが、残りは {2} です。",
        },
        ["dotnetFailed"] = new[]
        {
            ".NET 8 没装上（{0}）。可以自己到 dotnet.microsoft.com 下载“.NET 8 桌面运行时 x64”，装好再来。",
            ".NET 8 沒裝上（{0}）。可以自己到 dotnet.microsoft.com 下載「.NET 8 桌面執行階段 x64」，裝好再來。",
            ".NET 8 could not be installed ({0}). You can download \".NET 8 Desktop Runtime x64\" from dotnet.microsoft.com, install it, and come back.",
            ".NET 8 をインストールできませんでした（{0}）。dotnet.microsoft.com から「.NET 8 デスクトップ ランタイム x64」を入手し、インストールしてからやり直してください。",
        },
        ["dotnetDenied"] = new[]
        {
            "装 .NET 8 要管理员权限，刚才没有允许。点“重试”再来一次。", "裝 .NET 8 要系統管理員權限，剛才沒有允許。點「重試」再來一次。",
            "Installing .NET 8 needs administrator permission, which was declined. Click Retry to try again.", ".NET 8 のインストールには管理者の許可が必要ですが、拒否されました。「再試行」を押してください。",
        },
        ["dotnetSignature"] = new[]
        {
            "下载到的 .NET 8 没有微软的数字签名，已停下。请换个网络再试。", "下載到的 .NET 8 沒有微軟的數位簽章，已停下。請換個網路再試。",
            "The downloaded .NET 8 is not signed by Microsoft, so it was not run. Try another network.", "ダウンロードした .NET 8 に Microsoft の署名がないため中止しました。別のネットワークでお試しください。",
        },
        ["badDir"] = new[]
        {
            "这个位置不能用，请换一个，比如 D:\\BetterGI-MCP。", "這個位置不能用，請換一個，例如 D:\\BetterGI-MCP。",
            "This location can't be used. Pick another, such as D:\\BetterGI-MCP.", "この場所は使えません。D:\\BetterGI-MCP など別の場所を選んでください。",
        },
        ["officialDir"] = new[]
        {
            "这里装的是官方版 BetterGI。请换一个文件夹，两个版本分开放。", "這裡裝的是官方版 BetterGI。請換一個資料夾，兩個版本分開放。",
            "The official BetterGI is installed here. Pick another folder to keep the two apart.", "ここには公式版 BetterGI が入っています。別のフォルダーを選び、2 つを分けてください。",
        },
        ["notEmpty"] = new[]
        {
            "{0} 里已经有别的文件，请换一个空文件夹。", "{0} 裡已經有別的檔案，請換一個空資料夾。",
            "{0} already contains other files. Pick an empty folder.", "{0} には別のファイルがあります。空のフォルダーを選んでください。",
        },
        ["nonAscii"] = new[]
        {
            "路径里有英文和数字以外的字，有的电脑上会认不出游戏里的文字。仍要装在这里吗？", "路徑裡有英文和數字以外的字，有的電腦上會認不出遊戲裡的文字。仍要裝在這裡嗎？",
            "The path contains characters other than English letters and digits. On some PCs, in-game text recognition will fail. Install here anyway?",
            "パスに英数字以外の文字があります。PC によってはゲーム内の文字を認識できません。それでもここにインストールしますか？",
        },
        ["oneDrive"] = new[]
        {
            "这个文件夹会被 OneDrive 同步，可能占着文件、拖慢运行。仍要装在这里吗？", "這個資料夾會被 OneDrive 同步，可能佔著檔案、拖慢執行。仍要裝在這裡嗎？",
            "This folder is synced by OneDrive, which may lock files and slow things down. Install here anyway?",
            "このフォルダーは OneDrive で同期されるため、ファイルがロックされたり動作が遅くなったりすることがあります。それでもここにインストールしますか？",
        },
        ["notInstalled"] = new[] { "{0} 里没有找到 BetterGI-MCP。", "{0} 裡沒有找到 BetterGI-MCP。", "BetterGI-MCP was not found in {0}.", "{0} に BetterGI-MCP が見つかりません。" },
        ["logAt"] = new[] { "详细记录：{0}", "詳細記錄：{0}", "Details: {0}", "詳細：{0}" },
    };
}
