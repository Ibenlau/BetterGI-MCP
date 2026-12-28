using System.Collections.Generic;
using System.Globalization;

namespace BetterGiMcp.Installer;

/// <summary>界面文字，跟着系统语言：中文（简体、繁体系统都算）用简中，其他语言用英文</summary>
internal static partial class Lang
{
    private static readonly int Index = Pick(CultureInfo.CurrentUICulture.Name);

    /// <summary>当前界面语言，和 online.json 里的写法一样</summary>
    internal static string Name => new[] { "zh-Hans", "en" }[Index];

    private static int Pick(string name) => name.StartsWith("zh") ? 0 : 1;

    internal static string T(string key, params object[] args)
    {
        var text = (Texts.TryGetValue(key, out var t) ? t : FeedbackTexts[key])[Index];
        return args.Length == 0 ? text : string.Format(text, args);
    }

    private static readonly Dictionary<string, string[]> Texts = new()
    {
        ["guideFile"] = new[] { "使用说明.html", "guide.en.html" },
        ["titleInstall"] = new[] { "安装 BetterGI-MCP", "Install BetterGI-MCP" },
        ["titleUpdate"] = new[] { "更新 BetterGI-MCP", "Update BetterGI-MCP" },
        ["titleUninstall"] = new[] { "卸载 BetterGI-MCP", "Uninstall BetterGI-MCP" },
        ["introInstall"] = new[]
        {
            "会从网上下载约 550 MB，装好后占约 800 MB。电脑上有官方版 BetterGI 时，会从那里复制一样的文件，少下载一些，官方版不会有任何改动。\n电脑上没有 .NET 8 时，会先从微软官网下载安装。",
            "About 550 MB will be downloaded, and about 800 MB used once installed. If the official BetterGI is on this PC, identical files are copied from it to download less. The official version is not changed.\nIf .NET 8 is missing, it is installed from Microsoft first.",
        },
        ["introUpdate"] = new[]
        {
            "当前版本：{0}\n只下载变了的部分。你的设置、脚本和存过的账号都会留着。",
            "Current version: {0}\nOnly the changed parts are downloaded. Your settings, scripts and saved accounts are kept.",
        },
        ["introUninstall"] = new[]
        {
            "会从 {0} 删掉程序文件。\n你的设置和脚本（User）、存过的账号都会留着。\n会先撤掉 AI 客户端里的接入，以及账号执行器和“不再弹框”的计划任务、给 AI 的权限设置；启用过“不再弹框”，或改过 AI 权限的，会弹权限框，请点“是”。",
            "Program files will be removed from {0}.\nYour settings and scripts (User) and saved accounts are kept.\nThe connection in your AI clients, the account runner, the “Stop asking” tasks and your AI permission settings are removed first. If you turned on “Stop asking” or changed the AI permissions, Windows asks for permission: click “Yes”.",
        },
        ["location"] = new[] { "装到哪里：", "Install to:" },
        ["browse"] = new[] { "浏览…", "Browse…" },
        ["desktop"] = new[] { "在桌面放一个快捷方式", "Put a shortcut on the desktop" },
        ["install"] = new[] { "安装", "Install" },
        ["update"] = new[] { "更新", "Update" },
        ["uninstall"] = new[] { "卸载", "Uninstall" },
        ["retry"] = new[] { "重试", "Retry" },
        ["cancel"] = new[] { "取消", "Cancel" },
        ["close"] = new[] { "关闭", "Close" },
        ["launch"] = new[] { "打开 BetterGI", "Open BetterGI" },
        ["guide"] = new[] { "看使用说明", "Read the guide" },
        ["checking"] = new[] { "正在检查文件…", "Checking files…" },
        ["reusing"] = new[] { "正在从电脑上已有的 BetterGI 复制一样的文件…", "Copying identical files from the BetterGI already on this PC…" },
        ["reused"] = new[] { "本地复用 {0} 个文件（省去 {1} 下载）。", "Reused {0} local files ({1} less to download)." },
        ["downloading"] = new[] { "正在下载…", "Downloading…" },
        ["unpacking"] = new[] { "正在解压和校验…", "Unpacking and verifying…" },
        ["replacing"] = new[] { "正在替换文件，请不要关机…", "Replacing files. Please don't shut down…" },
        ["stepDotNet"] = new[] { "装 .NET 8", ".NET 8" },
        ["stepDownload"] = new[] { "下载", "Download" },
        ["stepVerify"] = new[] { "校验", "Verify" },
        ["stepReplace"] = new[] { "替换文件", "Replace" },
        ["news"] = new[] { "这次更新了什么", "What's new" },
        ["back"] = new[] { "换个位置", "Choose another" },
        ["installHere"] = new[] { "仍装在这里", "Install here" },
        ["removing"] = new[] { "正在删除…", "Removing…" },
        ["dotnetDownload"] = new[] { "正在从微软官网下载 .NET 8…", "Downloading .NET 8 from Microsoft…" },
        ["dotnetInstall"] = new[] { "正在安装 .NET 8，可能要几分钟。弹出“是否允许更改”时请点“是”…", "Installing .NET 8. This may take a few minutes. Choose Yes if Windows asks for permission…" },
        ["doneInstall"] = new[] { "装好了，版本 {0}。", "Installed version {0}." },
        ["doneUpdate"] = new[] { "已更新到 {0}。", "Updated to {0}." },
        ["restartAi"] = new[]
        {
            "AI 客户端还连着旧版。请完全退出它（右下角托盘图标也要退出）再打开。",
            "Your AI client is still using the old version. Fully quit it (from the tray icon too), then open it again.",
        },
        ["latest"] = new[] { "已经是最新版本 {0}，不用更新。", "You already have the latest version ({0})." },
        ["latestOneSided"] = new[]
        {
            "两个下载来源这次只读到一个，那里没有比 {0} 更新的版本。\n另一个没连上或读不出来，也许有新版。过一会儿可以再试一次。",
            "Only one of the two download sources could be read, and it has nothing newer than {0}.\nThe other one could not be reached or read and may have a newer version. You can try again later.",
        },
        ["doneUninstall"] = new[] { "已卸载。", "Uninstalled." },
        ["leftover"] = new[]
        {
            "已卸载。你的设置、账号和自己放进去的文件还在：\n{0}\n不要了可以自己删掉。",
            "Uninstalled. Your settings, accounts and any files you added are still here:\n{0}\nDelete the folder yourself if you no longer need it.",
        },
        ["cancelled"] = new[] { "已取消，原来的文件没有变。下次会接着下载。", "Cancelled. Nothing was changed. The download will resume next time." },
        ["cancelledUninstall"] = new[] { "已取消，程序文件没有动。", "Cancelled. No program files were removed." },
        ["failed"] = new[] { "没有成功，原来的文件没有变。\n{0}", "It didn't work. Nothing was changed.\n{0}" },
        ["failedRolledBack"] = new[] { "没有成功，已经退回原来的版本，可以照常用。\n{0}", "It didn't work. Your previous version has been restored and is safe to use.\n{0}" },
        ["failedMixed"] = new[]
        {
            "没有成功，新旧文件现在混在一起。先别打开 BetterGI，点“重试”；还不行就重启电脑，再打开一次更新程序。\n{0}",
            "It didn't work, and old and new files are now mixed. Don't open BetterGI yet. Click Retry. If that fails, restart your PC and run the updater again.\n{0}",
        },
        ["stopped"] = new[] { "中途取消了。", "It was cancelled partway." },
        ["failedUninstall"] = new[]
        {
            "没有卸载成功，程序文件都还在。请完全退出 AI 客户端，再点“重试”。\n{0}",
            "Uninstalling didn't work. All program files are still in place. Fully quit your AI client, then click Retry.\n{0}",
        },
        ["failedUninstallMixed"] = new[]
        {
            "没有卸载成功，程序文件现在不全。先别打开 BetterGI，点“重试”；还不行就重启电脑再卸载一次。\n{0}",
            "Uninstalling didn't work, and some program files are missing. Don't open BetterGI. Click Retry. If that fails, restart your PC and uninstall again.\n{0}",
        },
        ["undoing"] = new[] { "正在撤掉 AI 接入、计划任务和权限设置…", "Removing the AI connection, scheduled tasks and permission settings…" },
        ["undoFailed"] = new[] { "这些没有撤掉：\n{0}\n仍要卸载的话，要自己去处理它们。", "These could not be removed:\n{0}\nIf you uninstall anyway, you will have to clean them up yourself." },
        ["undone"] = new[]
        {
            "这些已经撤掉：\n{0}\n还要接着用的话，双击“接入AI客户端.cmd”重新接一次；给 AI 的权限在 BetterGI 的“MCP”页重新选。",
            "These have already been removed:\n{0}\nTo keep using BetterGI-MCP, double-click Connect-AI-Client.cmd and connect again. Choose the AI permissions again on the “MCP” page in BetterGI.",
        },
        ["undoBroken"] = new[]
        {
            "接入工具打不开，没能查 AI 接入、计划任务和权限设置还在不在。",
            "The setup tool would not start, so the AI connection, scheduled tasks and permission settings could not be checked.",
        },
        ["uninstallAnyway"] = new[] { "仍要卸载", "Uninstall anyway" },
        ["runningAi"] = new[]
        {
            "AI 客户端还连着 BetterGI-MCP。请先完全退出它（右下角托盘图标也要退出），再点“重试”。",
            "Your AI client is still connected to BetterGI-MCP. Fully quit it first (from the tray icon too), then click Retry.",
        },
        ["notRegistered"] = new[] { "快捷方式或 Windows 里的卸载登记没有写成功，不影响使用。", "The shortcut or the uninstall entry in Windows could not be written. BetterGI still works." },
        ["unsafeDir"] = new[]
        {
            "{0} 别的程序也能改，用管理员身份动它不安全，已停下。请直接双击里面的 BetterGI-MCP.update.exe。",
            "Other programs can also change {0}, so it is not safe to work on it as administrator. Double-click BetterGI-MCP.update.exe in that folder instead.",
        },
        ["unsafeDirMove"] = new[]
        {
            "{0} 要管理员身份才能写，别的程序却也能改其中一部分，这样更新不安全，已停下。请换个位置重新安装，比如 D:\\BetterGI-MCP，再把 User 文件夹复制过去。",
            "{0} needs administrator rights to write to, yet other programs can change parts of it, so updating it is not safe. Install to another location, such as D:\\BetterGI-MCP, then copy your User folder there.",
        },
        ["running"] = new[]
        {
            "BetterGI 还开着。请先退出它（右下角托盘图标也要退出），再点“重试”。正在录制的，先结束录制。",
            "BetterGI is still running. Exit it first (from the tray icon too), then click Retry. If it is recording, stop the recording first.",
        },
        ["runningDesktop"] = new[]
        {
            "桌面分身里还开着 BetterGI，会占住文件。请先打开 BetterGI，在“MCP”页点“注销分身”，再退出 BetterGI，然后点“重试”。",
            "BetterGI is still open inside the virtual desktop and is holding its files. Open BetterGI, click “Sign Out” on the MCP page, exit BetterGI, then click Retry.",
        },
        ["alreadyRunning"] = new[] { "另一个安装或更新窗口正在处理这个文件夹。", "Another install or update window is already working on this folder." },
        ["noNetwork"] = new[] { "连不上下载站，也连不上 GitHub。检查网络后再试。", "Can't reach the download site or GitHub. Check your connection and try again." },
        ["badManifest"] = new[] { "下载站的文件清单不对，请稍后再试。", "The file list on the download site is invalid. Try again later." },
        ["badSignature"] = new[]
        {
            "下载站的文件清单没有正确的签名，已停下，没有装任何东西。请稍后再试。",
            "The file list on the download site is not correctly signed, so nothing was installed. Try again later.",
        },
        ["oldManifest"] = new[] { "下载站还是旧的 {0}，比这个安装程序还旧，请稍后再试。", "The download site still has version {0}, which is older than this installer. Try again later." },
        ["badDownload"] = new[] { "下载的文件校验不对，请换个网络再试。", "The downloaded files failed verification. Try another network." },
        ["noSpace"] = new[] { "{0} 空间不够：需要 {1}，只剩 {2}。", "Not enough space on {0}: {1} needed, {2} free." },
        ["dotnetFailed"] = new[]
        {
            ".NET 8 没装上（{0}）。可以自己到 dotnet.microsoft.com 下载“.NET 8 桌面运行时 x64”，装好再来。",
            ".NET 8 could not be installed ({0}). You can download “.NET 8 Desktop Runtime x64” from dotnet.microsoft.com, install it, and come back.",
        },
        ["dotnetDenied"] = new[]
        {
            "装 .NET 8 要管理员权限，刚才没有允许。点“重试”再来一次。",
            "Installing .NET 8 needs administrator permission, which was declined. Click Retry to try again.",
        },
        ["dotnetSignature"] = new[]
        {
            "下载到的 .NET 8 和微软公布的对不上，已停下。请换个网络再试。",
            "The downloaded .NET 8 does not match what Microsoft published, so it was not run. Try another network.",
        },
        ["badDir"] = new[] { "这个位置不能用，请换一个，比如 D:\\BetterGI-MCP。", "This location can't be used. Pick another, such as D:\\BetterGI-MCP." },
        ["officialDir"] = new[] { "这里装的是官方版 BetterGI。请换一个文件夹，两个版本分开放。", "The official BetterGI is installed here. Pick another folder to keep the two apart." },
        ["notEmpty"] = new[] { "{0} 里已经有别的文件，请换一个空文件夹。", "{0} already contains other files. Pick an empty folder." },
        ["nonAscii"] = new[]
        {
            "路径里有英文和数字以外的字，有的电脑上会认不出游戏里的文字。仍要装在这里吗？",
            "The path contains characters other than English letters and digits. On some PCs, in-game text recognition will fail. Install here anyway?",
        },
        ["oneDrive"] = new[]
        {
            "这个文件夹会被 OneDrive 同步：存过的账号登录记录（已加密）会被传上云，还可能出现冲突副本、文件被占住、运行变慢。建议换个位置，比如 D:\\BetterGI-MCP。\n仍要装在这里吗？",
            "This folder is synced by OneDrive. Saved account sign-ins (encrypted) would be uploaded, and OneDrive may create conflict copies, lock files or slow things down. A location such as D:\\BetterGI-MCP is better.\nInstall here anyway?",
        },
        ["notInstalled"] = new[] { "{0} 里没有找到 BetterGI-MCP。", "BetterGI-MCP was not found in {0}." },
        ["logAt"] = new[] { "详细记录：{0}", "Details: {0}" },
    };
}
