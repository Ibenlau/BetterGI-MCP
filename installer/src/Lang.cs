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
            "会从网上下载约 550 MB，装好后占约 800 MB。电脑上有官方版 BetterGI 时，会从那里复制一样的文件，少下载一些，官方版不会有任何改动。\n电脑上没有 .NET 8 时，会先从微软官网下载安装。",
            "會從網路下載約 550 MB，裝好後佔約 800 MB。電腦上有官方版 BetterGI 時，會從那裡複製一樣的檔案，少下載一些，官方版不會有任何改動。\n電腦上沒有 .NET 8 時，會先從微軟官網下載安裝。",
            "About 550 MB will be downloaded, and about 800 MB used once installed. If the official BetterGI is on this PC, identical files are copied from it to download less. The official version is not changed.\nIf .NET 8 is missing, it is installed from Microsoft first.",
            "約 550 MB をダウンロードし、インストール後は約 800 MB を使います。公式版 BetterGI が PC にある場合は、同じファイルをそこからコピーしてダウンロードを減らします。公式版は変更しません。\n.NET 8 がない場合は、先に Microsoft から入手してインストールします。",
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
            "会从 {0} 删掉程序文件。\n你的设置和脚本（User）、存过的账号都会留着。\n会先撤掉 AI 客户端里的接入，以及账号执行器和“不再弹框”的计划任务、给 AI 的权限设置；启用过“不再弹框”，或改过 AI 权限的，会弹权限框，请点“是”。",
            "會從 {0} 刪除程式檔案。\n你的設定和腳本（User）、存過的帳號都會留著。\n會先取消 AI 用戶端裡的連接，以及帳號執行器和「不再跳出」的排程工作、給 AI 的權限設定；啟用過「不再跳出」，或改過 AI 權限的，會跳出權限視窗，請按「是」。",
            "Program files will be removed from {0}.\nYour settings and scripts (User) and saved accounts are kept.\nThe connection in your AI clients, the account runner, the “Stop asking” tasks and your AI permission settings are removed first. If you turned on “Stop asking” or changed the AI permissions, Windows asks for permission: click “Yes”.",
            "{0} からプログラムのファイルを削除します。\n設定とスクリプト（User）、保存したアカウントは残ります。\n先に AI クライアントの接続設定と、アカウント実行役・許可画面を「出さない」設定のタスク、AI の権限の設定を解除します。許可画面を「出さない」設定にしていた場合や、AI の権限を変えていた場合は許可画面が出るので、「はい」を押してください。",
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
        ["guide"] = new[] { "看使用说明", "看使用說明", "Read the guide", "使い方を見る" },
        ["checking"] = new[] { "正在检查文件…", "正在檢查檔案…", "Checking files…", "ファイルを確認しています…" },
        ["reusing"] = new[] { "正在从电脑上已有的 BetterGI 复制一样的文件…", "正在從電腦上已有的 BetterGI 複製一樣的檔案…", "Copying identical files from the BetterGI already on this PC…", "PC にある BetterGI から同じファイルをコピーしています…" },
        ["reused"] = new[] { "本地复用 {0} 个文件（省去 {1} 下载）。", "本機沿用 {0} 個檔案（省去 {1} 下載）。", "Reused {0} local files ({1} less to download).", "PC にある {0} 個のファイルを再利用しました（ダウンロードを {1} 節約）。" },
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
        ["latestOneSided"] = new[]
        {
            "两个下载来源这次只读到一个，那里没有比 {0} 更新的版本。\n另一个没连上或读不出来，也许有新版。过一会儿可以再试一次。", "兩個下載來源這次只讀到一個，那裡沒有比 {0} 更新的版本。\n另一個沒連上或讀不出來，也許有新版。過一會兒可以再試一次。",
            "Only one of the two download sources could be read, and it has nothing newer than {0}.\nThe other one could not be reached or read and may have a newer version. You can try again later.",
            "2 つのダウンロード元のうち 1 つしか読み込めませんでした。そこには {0} より新しいバージョンはありません。\nもう 1 つは接続できないか読み込めず、新しいバージョンがあるかもしれません。しばらくしてからもう一度お試しください。",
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
        ["cancelledUninstall"] = new[]
        {
            "已取消，程序文件没有动。", "已取消，程式檔案沒有動。",
            "Cancelled. No program files were removed.", "キャンセルしました。プログラムのファイルは変わっていません。",
        },
        ["failed"] = new[] { "没有成功，原来的文件没有变。\n{0}", "沒有成功，原來的檔案沒有變。\n{0}", "It didn't work. Nothing was changed.\n{0}", "失敗しました。元のファイルは変わっていません。\n{0}" },
        ["failedRolledBack"] = new[]
        {
            "没有成功，已经退回原来的版本，可以照常用。\n{0}", "沒有成功，已經退回原來的版本，可以照常用。\n{0}",
            "It didn't work. Your previous version has been restored and is safe to use.\n{0}", "失敗しましたが、元のバージョンに戻しました。そのまま使えます。\n{0}",
        },
        ["failedMixed"] = new[]
        {
            "没有成功，新旧文件现在混在一起。先别打开 BetterGI，点“重试”；还不行就重启电脑，再打开一次更新程序。\n{0}",
            "沒有成功，新舊檔案現在混在一起。先別打開 BetterGI，點「重試」；還不行就重新開機，再打開一次更新程式。\n{0}",
            "It didn't work, and old and new files are now mixed. Don't open BetterGI yet. Click Retry. If that fails, restart your PC and run the updater again.\n{0}",
            "失敗しました。新旧のファイルが混在しています。まだ BetterGI を開かず、「再試行」を押してください。だめなら PC を再起動し、更新プログラムをもう一度開いてください。\n{0}",
        },
        ["stopped"] = new[] { "中途取消了。", "中途取消了。", "It was cancelled partway.", "途中でキャンセルされました。" },
        ["failedUninstall"] = new[]
        {
            "没有卸载成功，程序文件都还在。请完全退出 AI 客户端，再点“重试”。\n{0}", "解除安裝沒有成功，程式檔案都還在。請完全結束 AI 用戶端，再點「重試」。\n{0}",
            "Uninstalling didn't work. All program files are still in place. Fully quit your AI client, then click Retry.\n{0}", "アンインストールできませんでした。プログラムのファイルはすべて残っています。AI クライアントを完全に終了してから「再試行」を押してください。\n{0}",
        },
        ["failedUninstallMixed"] = new[]
        {
            "没有卸载成功，程序文件现在不全。先别打开 BetterGI，点“重试”；还不行就重启电脑再卸载一次。\n{0}", "解除安裝沒有成功，程式檔案現在不完整。先別打開 BetterGI，點「重試」；還不行就重新開機再解除安裝一次。\n{0}",
            "Uninstalling didn't work, and some program files are missing. Don't open BetterGI. Click Retry. If that fails, restart your PC and uninstall again.\n{0}",
            "アンインストールできず、プログラムのファイルが一部欠けています。BetterGI は開かず、「再試行」を押してください。だめなら PC を再起動してからやり直してください。\n{0}",
        },
        ["undoing"] = new[] { "正在撤掉 AI 接入、计划任务和权限设置…", "正在取消 AI 連接、排程工作和權限設定…", "Removing the AI connection, scheduled tasks and permission settings…", "AI の接続、タスク、権限の設定を解除しています…" },
        ["undoFailed"] = new[]
        {
            "这些没有撤掉：\n{0}\n仍要卸载的话，要自己去处理它们。", "這些沒能取消或移除：\n{0}\n仍要解除安裝的話，要自己去處理它們。",
            "These could not be removed:\n{0}\nIf you uninstall anyway, you will have to clean them up yourself.", "次の項目を解除できませんでした：\n{0}\nこのままアンインストールする場合は、自分で片付ける必要があります。",
        },
        ["undone"] = new[]
        {
            "这些已经撤掉：\n{0}\n还要接着用的话，双击“接入AI客户端.cmd”重新接一次；给 AI 的权限在 BetterGI 的“MCP”页重新选。", "這些已經取消或移除：\n{0}\n還要繼續用的話，點兩下 Connect-AI-Client.cmd 重新連接一次；給 AI 的權限在 BetterGI 的「MCP」頁重新選。",
            "These have already been removed:\n{0}\nTo keep using BetterGI-MCP, double-click Connect-AI-Client.cmd and connect again. Choose the AI permissions again on the “MCP” page in BetterGI.", "次の項目はすでに解除されています：\n{0}\n引き続き使う場合は、Connect-AI-Client.cmd をダブルクリックして接続し直してください。AI の権限は BetterGI の「MCP」ページで選び直します。",
        },
        ["undoBroken"] = new[]
        {
            "接入工具打不开，没能查 AI 接入、计划任务和权限设置还在不在。", "連接工具打不開，沒辦法檢查 AI 連接、排程工作和權限設定還在不在。",
            "The setup tool would not start, so the AI connection, scheduled tasks and permission settings could not be checked.", "接続ツールを起動できず、AI の接続、タスク、権限の設定が残っているか確認できませんでした。",
        },
        ["uninstallAnyway"] = new[] { "仍要卸载", "仍要解除安裝", "Uninstall anyway", "それでもアンインストール" },
        ["runningAi"] = new[]
        {
            "AI 客户端还连着 BetterGI-MCP。请先完全退出它（右下角托盘图标也要退出），再点“重试”。", "AI 用戶端還連著 BetterGI-MCP。請先完全結束它（右下角系統匣圖示也要結束），再點「重試」。",
            "Your AI client is still connected to BetterGI-MCP. Fully quit it first (from the tray icon too), then click Retry.", "AI クライアントがまだ BetterGI-MCP に接続しています。完全に終了してから（トレイのアイコンからも）「再試行」を押してください。",
        },
        ["notRegistered"] = new[]
        {
            "快捷方式或 Windows 里的卸载登记没有写成功，不影响使用。", "捷徑或 Windows 裡的解除安裝資訊沒有寫入成功，不影響使用。",
            "The shortcut or the uninstall entry in Windows could not be written. BetterGI still works.", "ショートカットか Windows のアンインストール登録を書き込めませんでした。使用には影響しません。",
        },
        ["unsafeDir"] = new[]
        {
            "{0} 别的程序也能改，用管理员身份动它不安全，已停下。请直接双击里面的 BetterGI-MCP.update.exe。",
            "{0} 別的程式也能改，用系統管理員身分動它不安全，已停下。請直接點兩下裡面的 BetterGI-MCP.update.exe。",
            "Other programs can also change {0}, so it is not safe to work on it as administrator. Double-click BetterGI-MCP.update.exe in that folder instead.",
            "{0} はほかのプログラムからも変更できるため、管理者として操作するのは安全ではありません。中の BetterGI-MCP.update.exe を直接ダブルクリックしてください。",
        },
        ["unsafeDirMove"] = new[]
        {
            "{0} 要管理员身份才能写，别的程序却也能改其中一部分，这样更新不安全，已停下。请换个位置重新安装，比如 D:\\BetterGI-MCP，再把 User 文件夹复制过去。",
            "{0} 要系統管理員身分才能寫入，別的程式卻也能改其中一部分，這樣更新不安全，已停下。請換個位置重新安裝，例如 D:\\BetterGI-MCP，再把 User 資料夾複製過去。",
            "{0} needs administrator rights to write to, yet other programs can change parts of it, so updating it is not safe. Install to another location, such as D:\\BetterGI-MCP, then copy your User folder there.",
            "{0} への書き込みには管理者権限が必要ですが、一部はほかのプログラムからも変更できるため、安全に更新できません。D:\\BetterGI-MCP など別の場所にインストールし、User フォルダーをコピーしてください。",
        },
        ["running"] = new[]
        {
            "BetterGI 还开着。请先退出它（右下角托盘图标也要退出），再点“重试”。正在录制的，先结束录制。", "BetterGI 還開著。請先結束它（右下角系統匣圖示也要結束），再點「重試」。正在錄製的，先結束錄製。",
            "BetterGI is still running. Exit it first (from the tray icon too), then click Retry. If it is recording, stop the recording first.", "BetterGI がまだ動いています。終了してから（トレイのアイコンからも）「再試行」を押してください。操作を記録中の場合は、先に記録を終えてください。",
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
        ["badSignature"] = new[]
        {
            "下载站的文件清单没有正确的签名，已停下，没有装任何东西。请稍后再试。", "下載站的檔案清單沒有正確的簽章，已停下，沒有裝任何東西。請稍後再試。",
            "The file list on the download site is not correctly signed, so nothing was installed. Try again later.", "ダウンロードサイトのファイル一覧に正しい署名がないため中止しました。何もインストールしていません。後でもう一度お試しください。",
        },
        ["oldManifest"] = new[]
        {
            "下载站还是旧的 {0}，比这个安装程序还旧，请稍后再试。", "下載站還是舊的 {0}，比這個安裝程式還舊，請稍後再試。",
            "The download site still has version {0}, which is older than this installer. Try again later.", "ダウンロードサイトにはこのインストーラーより古い {0} しかありません。後でもう一度お試しください。",
        },
        ["badDownload"] = new[]
        {
            "下载的文件校验不对，请换个网络再试。", "下載的檔案沒有通過驗證，請換個網路再試。",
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
            ".NET 8 could not be installed ({0}). You can download “.NET 8 Desktop Runtime x64” from dotnet.microsoft.com, install it, and come back.",
            ".NET 8 をインストールできませんでした（{0}）。dotnet.microsoft.com から「.NET 8 デスクトップ ランタイム x64」を入手し、インストールしてからやり直してください。",
        },
        ["dotnetDenied"] = new[]
        {
            "装 .NET 8 要管理员权限，刚才没有允许。点“重试”再来一次。", "裝 .NET 8 要系統管理員權限，剛才沒有允許。點「重試」再來一次。",
            "Installing .NET 8 needs administrator permission, which was declined. Click Retry to try again.", ".NET 8 のインストールには管理者の許可が必要ですが、拒否されました。「再試行」を押してください。",
        },
        ["dotnetSignature"] = new[]
        {
            "下载到的 .NET 8 和微软公布的对不上，已停下。请换个网络再试。", "下載到的 .NET 8 和微軟公布的對不上，已停下。請換個網路再試。",
            "The downloaded .NET 8 does not match what Microsoft published, so it was not run. Try another network.", "ダウンロードした .NET 8 が Microsoft の公開しているものと一致しないため中止しました。別のネットワークでお試しください。",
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
            "这个文件夹会被 OneDrive 同步，可能占着文件、拖慢运行。仍要装在这里吗？", "這個資料夾會被 OneDrive 同步，可能佔住檔案、拖慢速度。仍要裝在這裡嗎？",
            "This folder is synced by OneDrive, which may lock files and slow things down. Install here anyway?",
            "このフォルダーは OneDrive で同期されるため、ファイルがロックされたり動作が遅くなったりすることがあります。それでもここにインストールしますか？",
        },
        ["notInstalled"] = new[] { "{0} 里没有找到 BetterGI-MCP。", "{0} 裡沒有找到 BetterGI-MCP。", "BetterGI-MCP was not found in {0}.", "{0} に BetterGI-MCP が見つかりません。" },
        ["logAt"] = new[] { "详细记录：{0}", "詳細記錄：{0}", "Details: {0}", "詳細：{0}" },
    };
}
