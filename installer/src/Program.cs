using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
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
    /// <summary>--silent：没有窗口，结果看退出码：0 成功，1 失败，2 参数不对，3 BetterGI 还开着</summary>
    internal bool Silent { get; private set; }
    /// <summary>--portable：不写注册表，不放快捷方式</summary>
    internal bool Portable { get; private set; }
    internal int CleanupFor { get; private set; }
    /// <summary>--from：从哪里点进反馈窗口的，写进诊断报告</summary>
    internal string From { get; private set; } = "双击";
    /// <summary>--text-file：只给测试用，不开窗口直接提交这个文件里的话</summary>
    internal string? TextFile { get; private set; }
    /// <summary>只给测试用，只认本机地址</summary>
    internal string? TestSource { get; private set; }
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
                case "--dir": dir = Next(); break;
                case "--cleanup": o.CleanupFor = int.Parse(Next()); break;
                case "--source": o.TestSource = Next(); break;
                case "--crash-after": o.CrashAfter = int.Parse(Next()); break;
                default: throw new ArgumentException(args[i]);
            }
        }

        if (o.TestSource is null)
        {
            o.CrashAfter = -1;
            o.TextFile = null;
        }
        else if (!o.TestSource.StartsWith("http://127.0.0.1:", StringComparison.Ordinal) || new Uri(o.TestSource).Host != "127.0.0.1")
        {
            throw new ArgumentException("--source");
        }

        var here = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        o.Dir = dir is not null ? Path.GetFullPath(dir).TrimEnd('\\') : Shell.IsOurs(here) || uninstall ? here : Shell.DefaultDir();
        o.Mode = feedback ? Mode.Feedback : uninstall ? Mode.Uninstall : Shell.IsOurs(o.Dir) ? Mode.Update : Mode.Install;
        return o;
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

        if (options.CleanupFor != 0)
        {
            return Cleanup(options);
        }

        Log.Write($"{options.Mode} {options.Dir}");
        if (options.Mode == Mode.Uninstall && !options.Silent && MoveToTemp(options))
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
        var downloader = new Downloader(options.TestSource, cancel);
        if (!DotNetRuntime.IsInstalled())
        {
            DotNetRuntime.Install(downloader, ui);
        }

        // AI 客户端开着也能换文件，但它内存里的还是旧服务端，要重启才会用新的。
        // 换掉 node.exe 以后旧进程的路径会变，所以换之前就要看
        var aiConnected = Shell.IsAiConnected(dir);
        var result = new Engine(dir, downloader, ui, cancel).Run(options.CrashAfter);
        var restartAi = result.Changed > 0 && (aiConnected || Shell.IsAiConnected(dir));
        if (restartAi)
        {
            Log.Write(Lang.T("restartAi"));
        }

        if (!options.Portable)
        {
            if (fresh)
            {
                Shell.Register(dir, result.Version, desktopShortcut);
            }
            else
            {
                Shell.UpdateRegistration(dir, result.Version);
            }
        }

        return result with { RestartAi = restartAi };
    }

    /// <summary>更新时换掉的可能就是正在运行的自己，删不掉。让新的那份等这个进程退出后来清</summary>
    internal static void CleanupLater(string dir)
    {
        var updater = Path.Combine(dir, Paths.UpdaterExe);
        if (!Directory.Exists(Path.Combine(dir, Paths.Stage)) || !File.Exists(updater))
        {
            return;
        }

        using var self = Process.GetCurrentProcess();
        Process.Start(new ProcessStartInfo(updater, $"--cleanup {self.Id} --dir \"{dir}\"")
        {
            UseShellExecute = false, WorkingDirectory = Path.GetTempPath(),
        })?.Dispose();
    }

    private static int Cleanup(Options options)
    {
        try
        {
            using var process = Process.GetProcessById(options.CleanupFor);
            process.WaitForExit(60_000);
        }
        catch (ArgumentException)
        {
            // 已经退出了
        }

        new Transaction(options.Dir).Clean();
        return 0;
    }

    /// <summary>卸载要删掉自己所在的文件夹，所以换到临时文件夹里运行</summary>
    private static bool MoveToTemp(Options options)
    {
        if (!Self.StartsWith(options.Dir + "\\", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var copy = Path.Combine(Path.GetTempPath(), "BetterGI-MCP-uninstall.exe");
        File.Copy(Self, copy, true);
        Process.Start(new ProcessStartInfo(copy, $"--uninstall --dir \"{options.Dir}\"")
        {
            UseShellExecute = false, WorkingDirectory = Path.GetTempPath(),
        })?.Dispose();
        return true;
    }

    private static int SendFeedback(Options options)
    {
        var report = new Report(options.Dir, options.From);
        var text = File.ReadAllText(options.TextFile!);
        try
        {
            Log.Write($"反馈编号 {FeedbackClient.Send(report, text, options.TestSource)}");
            return 0;
        }
        catch (IOException e)
        {
            Log.Write($"{e.Message} {FeedbackClient.Save(report, text, options.Dir)}");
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
                if (!ui.WaitForExit())
                {
                    return 3;
                }

                Shell.Uninstall(options.Dir);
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
            Log.Write(e.ToString());
            return 1;
        }
    }

    private sealed class SilentUi(string dir) : IProgressUi
    {
        public void Phase(Step step, string text, Meter meter) => Log.Write(text);
        public void Progress(long done, long total) { }
        public bool WaitForExit() => !Shell.IsRunning(dir);
    }
}
