using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security;
using System.Threading;
using System.Windows;

namespace BetterGiMcp.Installer;

internal enum Mode { Install, Update, Uninstall, Feedback }

/// <summary>
/// 命令行参数。平时双击就行；BetterGI 检查到新版时带 -I 拉起
/// </summary>
internal sealed class Options
{
    internal Mode Mode { get; private set; }
    internal string Dir { get; private set; } = "";
    /// <summary>-I：不等用户点按钮，直接开始，做完打开 BetterGI</summary>
    internal bool Auto { get; private set; }
    /// <summary>
    /// --silent：没有窗口，结果看退出码：0 成功，1 失败、文件没变或已经退回，2 参数不对，3 BetterGI（卸载时还有 AI 客户端）开着，
    /// 4 新旧混着、要再运行一次
    /// </summary>
    internal bool Silent { get; private set; }
    /// <summary>--portable：不写注册表，不放快捷方式</summary>
    internal bool Portable { get; private set; }
    internal int CleanupFor { get; private set; }
    /// <summary>--elevated：普通权限写不进去，用户在权限框里点了“是”，由自己带上重开。不再换回普通权限</summary>
    internal bool Elevated { get; private set; }
    /// <summary>--dotnet-setup：只装 .NET，不开窗口，见 DotNetRuntime.RunSetup</summary>
    internal string? DotNetSetup { get; private set; }
    /// <summary>--from：从哪里点进反馈窗口的，写进诊断报告</summary>
    internal string From { get; private set; } = "双击";
    /// <summary>--text-file：只给测试用，不开窗口直接提交这个文件里的话</summary>
    internal string? TextFile { get; private set; }
    /// <summary>--model：只给测试用，和 --text-file 一起，代替窗口里填的模型</summary>
    internal string Model { get; private set; } = "";
    /// <summary>--seed-dir：从这个文件夹里复用一样的文件，只读。可以给几个，给了就不再自己找</summary>
    internal List<string> SeedDirs { get; } = new();
    /// <summary>--seed-drive：只给测试用，把这个文件夹当成一个盘，在里面找已有的 BetterGI</summary>
    internal List<string> TestDrives { get; } = new();
    /// <summary>只给测试用，只认本机地址。可以给几个，当成几个下载来源</summary>
    internal List<string> TestSources { get; } = new();
    internal int CrashAfter { get; private set; } = -1;

    internal static Options Parse(string[] args)
    {
        var o = new Options();
        string? dir = null;
        bool uninstall = false, feedback = false;
        for (var i = 0; i < args.Length; i++)
        {
            string Next() => ++i < args.Length ? args[i] : throw new ArgumentException(args[i - 1]);
            switch (args[i])
            {
                case "-I": o.Auto = true; break;
                case "--silent": o.Silent = true; break;
                case "--portable": o.Portable = true; break;
                case "--uninstall": uninstall = true; break;
                case "--feedback": feedback = true; break;
                case "--from": o.From = Next(); break;
                case "--text-file": o.TextFile = Next(); break;
                case "--model": o.Model = Next(); break;
                case "--dir": dir = Next(); break;
                case "--seed-dir": o.SeedDirs.Add(FullPath(Next())); break;
                case "--seed-drive": o.TestDrives.Add(FullPath(Next())); break;
                case "--cleanup": o.CleanupFor = int.Parse(Next()); break;
                case "--elevated": o.Elevated = true; break;
                case "--dotnet-setup": o.DotNetSetup = Next(); break;
                case "--source": o.TestSources.Add(Next()); break;
                case "--crash-after": o.CrashAfter = int.Parse(Next()); break;
                default: throw new ArgumentException(args[i]);
            }
        }

        if (o.TestSources.Count == 0)
        {
            o.CrashAfter = -1;
            o.TextFile = null;
            o.TestDrives.Clear();
        }
        else if (o.TestSources.Any(s => !s.StartsWith("http://127.0.0.1:", StringComparison.Ordinal) || new Uri(s).Host != "127.0.0.1"))
        {
            throw new ArgumentException("--source");
        }

        var here = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        o.Dir = dir is not null ? Path.GetFullPath(dir).TrimEnd('\\') : Shell.IsOurs(here) || uninstall ? here : Shell.DefaultDir();
        o.Mode = feedback ? Mode.Feedback : uninstall ? Mode.Uninstall : Shell.IsOurs(o.Dir) ? Mode.Update : Mode.Install;
        return o;
    }

    /// <summary>换成管理员身份重开自己时带的参数，原来给的都要带上</summary>
    /// <param name="root">安装文件夹，用户可能在窗口里换过</param>
    internal string ToElevated(string root) => $"--elevated --dir {Privilege.Quote(root)}" + (Auto ? " -I" : "") + (Portable ? " --portable" : "")
        + (Mode == Mode.Uninstall ? " --uninstall" : "") + string.Concat(SeedDirs.Select(dir => " --seed-dir " + Privilege.Quote(dir)));

    private static string FullPath(string dir)
    {
        try
        {
            return Path.GetFullPath(dir);
        }
        catch (Exception e) when (e is NotSupportedException or PathTooLongException)
        {
            throw new ArgumentException(dir, e);
        }
    }
}

internal static class Program
{
    internal static string Self => Assembly.GetExecutingAssembly().Location;

    [STAThread]
    private static int Main(string[] args)
    {
        Options options;
        try
        {
            options = Options.Parse(args);
        }
        catch (Exception e) when (e is ArgumentException or FormatException)
        {
            Log.Write($"参数不对：{e.Message}");
            return 2;
        }

        if (options.DotNetSetup is not null)
        {
            return SetUpDotNet(options.DotNetSetup);
        }

        Privilege.AskedByUs = options.Elevated;
        // BetterGI 拉起的更新程序和它一样是管理员身份，更新用不着，换回普通权限再开始。换不了的，后面由 FolderGuard 把关
        if (Privilege.IsAboveUser && !options.Elevated && Privilege.RestartAsUser(args, options.Silent) is { } code)
        {
            return code;
        }

        if (options.CleanupFor != 0)
        {
            return Cleanup(options);
        }

        Log.Write($"{options.Mode} {options.Dir}{(Privilege.IsElevated ? "（管理员权限）" : "")}");
        if (options.Mode == Mode.Uninstall && !options.Silent && MoveAway(options))
        {
            return 0;
        }

        if (options.TextFile is not null)
        {
            return SendFeedback(options);
        }

        if (options.Silent)
        {
            return RunSilent(options);
        }

        new Application().Run(options.Mode == Mode.Feedback ? new FeedbackWindow(options).Window : new MainWindow(options).Window);
        return 0;
    }

    /// <summary>安装或更新的全过程，有没有窗口都走这里</summary>
    internal static InstallResult Install(Options options, string dir, IProgressUi ui, bool desktopShortcut, CancellationToken cancel)
    {
        var fresh = !Shell.IsOurs(dir);
        var downloader = new Downloader(options.TestSources, cancel);
        if (!DotNetRuntime.IsInstalled())
        {
            DotNetRuntime.Install(downloader, ui);
        }

        // AI 客户端开着也能换文件，但它内存里的还是旧服务端，要重启才会用新的。
        // 换掉 node.exe 以后旧进程的路径会变，所以换之前就要看
        var aiConnected = Shell.IsAiConnected(dir);
        var result = new Engine(dir, downloader, ui, () => Seeds.Find(dir, options), cancel).Run(options.CrashAfter);
        var restartAi = result.Changed > 0 && (aiConnected || Shell.IsAiConnected(dir));
        if (restartAi)
        {
            Log.Write(Lang.T("restartAi"));
        }

        if (result.OneSided)
        {
            Log.Write(Lang.T("latestOneSided", result.Version));
        }

        return result with { RestartAi = restartAi, Registered = options.Portable || Register(dir, result.Version, fresh, desktopShortcut) };
    }

    /// <summary>文件已经装好，这一步出错不能说成“没有成功”</summary>
    private static bool Register(string dir, string version, bool fresh, bool desktopShortcut)
    {
        try
        {
            if (fresh)
            {
                Shell.Register(dir, version, desktopShortcut);
            }
            else
            {
                Shell.UpdateRegistration(dir, version);
            }

            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or SecurityException or ExternalException)
        {
            Log.Write(e.ToString());
            return false;
        }
    }

    /// <summary>没做成时，安装文件夹是什么样子。装 .NET 之类还没动文件夹就失败的，也要看上次有没有留下没换完的</summary>
    internal static FolderState StateAfter(string dir, Exception e) => (e as FolderException)?.State ?? new Transaction(dir).State;

    /// <summary>更新时换掉的、静默卸载时删掉的可能就是正在运行的自己，删不掉。让另一份等这个进程退出后来清</summary>
    /// <param name="dir">安装文件夹</param>
    /// <param name="cleaner">让哪一份来清，不写就用刚装好的那份</param>
    internal static void CleanupLater(string dir, string? cleaner = null)
    {
        cleaner ??= Path.Combine(dir, Paths.UpdaterExe);
        if (!Directory.Exists(Path.Combine(dir, Paths.Stage)) || !File.Exists(cleaner))
        {
            return;
        }

        using var self = Process.GetCurrentProcess();
        Process.Start(new ProcessStartInfo(cleaner, $"--cleanup {self.Id} --dir {Privilege.Quote(dir)}{(Privilege.IsAboveUser ? " --elevated" : "")}")
        {
            UseShellExecute = false, WorkingDirectory = Path.GetTempPath(),
        })?.Dispose();
    }

    private static int Cleanup(Options options)
    {
        // 那个进程的权限可能比这个高，不能等它的句柄，只看它还在不在
        for (var i = 0; i < 120 && IsAlive(options.CleanupFor); i++)
        {
            Thread.Sleep(500);
        }

        try
        {
            FolderGuard.Require(options.Dir);
            return Engine.Exclusive(options.Dir, () =>
            {
                new Transaction(options.Dir).Clean();
                Uninstaller.DeleteIfEmpty(options.Dir);
                return 0;
            });
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Log.Write(e.Message);
            return 1;
        }
    }

    private static bool IsAlive(int process)
    {
        try
        {
            using var found = Process.GetProcessById(process);
            return true;
        }
        catch (ArgumentException)
        {
            return false;
        }
    }

    private static int SetUpDotNet(string file)
    {
        try
        {
            return DotNetRuntime.RunSetup(file);
        }
        catch (Exception e)
        {
            Log.Write(e.ToString());
            return 1;
        }
    }

    /// <summary>卸载要删掉自己所在的文件夹，所以换到外面的新文件夹里运行</summary>
    private static bool MoveAway(Options options)
    {
        if (!IsInside(options.Dir))
        {
            return false;
        }

        Process.Start(new ProcessStartInfo(CopySelf(), $"--uninstall --dir {Privilege.Quote(options.Dir)}{(options.Elevated ? " --elevated" : "")}")
        {
            UseShellExecute = false, WorkingDirectory = Path.GetTempPath(),
        })?.Dispose();
        return true;
    }

    private static bool IsInside(string dir) => Self.StartsWith(dir + "\\", StringComparison.OrdinalIgnoreCase);

    private static string CopySelf()
    {
        var folder = new PrivateFolder();
        var copy = folder.File("BetterGI-MCP-uninstall.exe");
        File.Copy(Self, copy);
        folder.DeleteOnReboot(copy);
        return copy;
    }

    private static int SendFeedback(Options options)
    {
        var report = new Report(options.Dir, options.From);
        var text = File.ReadAllText(options.TextFile!);
        try
        {
            Log.Write($"反馈编号 {FeedbackClient.Send(report, text, options.Model, options.TestSources.FirstOrDefault())}");
            return 0;
        }
        catch (IOException e)
        {
            Log.Write($"{e.Message} {FeedbackClient.Save(report, text, options.Model, options.Dir)}");
            return 1;
        }
    }

    private static int RunSilent(Options options)
    {
        var ui = new SilentUi(options.Dir);
        try
        {
            if (options.Mode == Mode.Uninstall)
            {
                if (!ui.WaitForExit() || Shell.IsAiConnected(options.Dir))
                {
                    return 3;
                }

                if (Uninstaller.Undo(options.Dir) is { Left: { Length: > 0 } left })
                {
                    Log.Write(Lang.T("undoFailed", left));
                    return 1;
                }

                // 静默时要自己返回退出码，不能换到外面去运行。删完自己那份还占着，留给外面的一份来收尾
                var cleaner = IsInside(options.Dir) ? CopySelf() : null;
                Uninstaller.Remove(options.Dir);
                if (cleaner is not null)
                {
                    CleanupLater(options.Dir, cleaner);
                }

                return 0;
            }

            var (dir, error, _) = Shell.CheckDir(options.Dir);
            if (error is not null)
            {
                Log.Write(error);
                return 1;
            }

            Install(options, dir, ui, false, CancellationToken.None);
            CleanupLater(dir);
            return 0;
        }
        catch (OperationCanceledException)
        {
            Log.Write(Lang.T("running"));
            return 3;
        }
        catch (Exception e)
        {
            var state = StateAfter(options.Dir, e);
            Log.Write($"{state} {e}");
            return state == FolderState.Mixed ? 4 : 1;
        }
    }

    private sealed class SilentUi(string dir) : IProgressUi
    {
        public void Phase(Step step, string text, Meter meter) => Log.Write(text);
        public void Progress(long done, long total) { }
        public bool WaitForExit() => !Shell.IsRunning(dir) && !Shell.IsRunningOnOtherDesktop();
    }
}
