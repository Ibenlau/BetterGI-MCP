using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;

namespace BetterGiMcp.Installer;

/// <summary>
/// 安装、更新、卸载的窗口：选位置、看进度、看结果
/// </summary>
internal sealed class MainWindow : IProgressUi
{
    private readonly Options _options;
    private readonly ProgressPanel _progress;
    private readonly TextBlock _info;
    private readonly TextBox _dir;
    private readonly CheckBox _desktop;
    private readonly Button _go, _close, _guide, _feedback;
    private CancellationTokenSource? _work;
    private TaskCompletionSource<bool>? _question;
    private bool _finished;
    private bool _cancelled;
    /// <summary>卸载时已经撤掉的 AI 接入、计划任务和权限设置，没卸载成也要告诉用户</summary>
    private string _undone = "";

    /// <summary>工作线程也要用，所以开始时从输入框取出来存着</summary>
    private string _root;

    internal MainWindow(Options options)
    {
        _options = options;
        _root = options.Dir;
        var title = Lang.T(options.Mode switch { Mode.Install => "titleInstall", Mode.Update => "titleUpdate", _ => "titleUninstall" });
        Window = Ui.Load("main.xaml", title);
        _progress = new ProgressPanel(Window);
        (_info, _dir, _desktop) = (Get<TextBlock>("Info"), Get<TextBox>("Dir"), Get<CheckBox>("Desktop"));
        (_go, _close, _guide, _feedback) = (Get<Button>("Go"), Get<Button>("Close"), Get<Button>("Guide"), Get<Button>("Feedback"));

        Get<TextBlock>("Heading").Text = title;
        Get<Image>("Logo").Source = Ui.AppIcon(128);
        Get<TextBlock>("LocationHead").Text = Lang.T("location");
        Get<Button>("Browse").Content = Lang.T("browse");
        _desktop.Content = Lang.T("desktop");
        _close.Content = Lang.T("cancel");
        _guide.Content = Lang.T("guide");
        _feedback.Content = Lang.T("fbButton");
        _dir.Text = options.Dir;
        Show("Location", options.Mode == Mode.Install);
        _info.Text = options.Mode switch
        {
            Mode.Install => Lang.T("introInstall"),
            Mode.Update => Lang.T("introUpdate", Engine.InstalledVersion(options.Dir) ?? "?"),
            _ => Lang.T("introUninstall", options.Dir),
        };
        _go.Content = Lang.T(options.Mode switch { Mode.Install => "install", Mode.Update => "update", _ => "uninstall" });

        Get<Button>("Browse").Click += (_, _) => Browse();
        _go.Click += (_, _) => Start();
        _close.Click += (_, _) => Window.Close();
        _guide.Click += (_, _) => Open(Lang.T("guideFile"));
        _feedback.Click += (_, _) => Feedback();
        Get<Button>("AskYes").Click += (_, _) => Answer(true);
        Get<Button>("AskNo").Click += (_, _) => Answer(false);
        Window.Closing += OnClosing;
        Window.ContentRendered += (_, _) =>
        {
            // 带管理员身份重开的，用户在上一个窗口里已经点过按钮
            if (options.Auto && options.Mode == Mode.Update || options.Elevated && options.Mode != Mode.Install)
            {
                Start();
            }
        };
    }

    internal Window Window { get; }

    private void Browse()
    {
        if (FolderPicker.Show(new WindowInteropHelper(Window).Handle, Lang.T("location"), _dir.Text) is { } dir)
        {
            _dir.Text = Shell.CheckDir(dir).Dir;
        }
    }

    private async void Start()
    {
        if (_finished)
        {
            if (Open(Paths.MainExe))
            {
                Window.Close();
            }

            return;
        }

        if (_options.Mode == Mode.Install && !await ConfirmDir() || _options.Mode == Mode.Uninstall && !_options.Elevated && !await UndoAsync()
            || !_options.Elevated && !Shell.CanWrite(_root) && Elevate())
        {
            return;
        }

        SetBusy(true);
        _cancelled = false;
        Show("Feedback", false);
        using var work = _work = new CancellationTokenSource();
        var (ok, text, result) = await RunAsync(work.Token);
        _work = null;
        Finish(ok, text, result);
    }

    /// <summary>卸载前先撤掉 AI 接入和计划任务。要在换成管理员身份之前做，那些设置是当前用户的</summary>
    /// <returns>接不接着删文件</returns>
    private async Task<bool> UndoAsync()
    {
        SetBusy(true);
        _cancelled = false;
        Show("Feedback", false);
        using var work = _work = new CancellationTokenSource();
        string? stopped = null;
        try
        {
            var left = await Task.Run(() =>
            {
                if (!WaitForExit())
                {
                    return null;
                }

                Phase(Step.Replace, Lang.T("undoing"), Meter.Unknown);
                var (done, text) = Uninstaller.Undo(_root);
                _undone = string.Join("\n", new[] { _undone, done }.Where(s => s.Length > 0));
                return text;
            });
            // 撤的时候点了取消，也要停在这里
            var go = left is not null && !work.IsCancellationRequested
                && (left.Length == 0 || await Ask(Lang.T("undoFailed", left), Lang.T("cancel"), Lang.T("uninstallAnyway")));
            if (!go)
            {
                _cancelled = true;
                stopped = CancelledUninstall();
            }
        }
        catch (Exception e)
        {
            Log.Write(e.ToString());
            stopped = Failure(e);
        }

        _work = null;
        if (stopped is null)
        {
            SetBusy(false);
            return true;
        }

        Finish(false, stopped, null);
        return false;
    }

    private string CancelledUninstall() => Lang.T("cancelledUninstall") + Undone();

    private string Undone() => _undone.Length > 0 ? "\n" + Lang.T("undone", _undone) : "";

    private async Task<(bool Ok, string Text, InstallResult? Result)> RunAsync(CancellationToken cancel)
    {
        var desktop = _desktop.IsChecked == true;
        try
        {
            if (_options.Mode == Mode.Uninstall)
            {
                if (!await Task.Run(WaitForExit))
                {
                    _cancelled = true;
                    return (false, CancelledUninstall(), null);
                }

                Phase(Step.Replace, Lang.T("removing"), Meter.Unknown);
                return (true, await Task.Run(() => Uninstaller.Remove(_root)) ? Lang.T("leftover", _root) : Lang.T("doneUninstall"), null);
            }

            var fresh = !Shell.IsOurs(_root);
            var result = await Task.Run(() => Program.Install(_options, _root, this, desktop, cancel));
            return (true, Lang.T(result.OneSided ? "latestOneSided" : result.Changed == 0 ? "latest" : fresh ? "doneInstall" : "doneUpdate", result.Version)
                + (result.Reused.Length > 0 ? "\n" + result.Reused : "") + (result.RestartAi ? "\n" + Lang.T("restartAi") : "") + (result.Registered ? "" : "\n" + Lang.T("notRegistered")), result);
        }
        catch (OperationCanceledException)
        {
            _cancelled = true;
            return (false, Lang.T("cancelled"), null);
        }
        catch (Exception e)
        {
            Log.Write(e.ToString());
            return (false, Failure(e), null);
        }
    }

    /// <summary>没做成时照实说：文件夹没动过、已经退回，还是新旧混着</summary>
    private string Failure(Exception e)
    {
        var uninstall = _options.Mode == Mode.Uninstall;
        var key = Program.StateAfter(_root, e) switch
        {
            FolderState.Mixed => uninstall ? "failedUninstallMixed" : "failedMixed",
            FolderState.RolledBack when !uninstall => "failedRolledBack",
            _ => uninstall ? "failedUninstall" : "failed",
        };
        return Lang.T(key, e is FolderException { InnerException: OperationCanceledException } ? Lang.T("stopped") : e.Message)
            + Undone() + "\n" + Lang.T("logAt", Log.File);
    }

    private void Finish(bool ok, string text, InstallResult? result)
    {
        SetBusy(false);
        _info.Text = text;
        _close.Content = Lang.T("close");
        if (!ok)
        {
            _go.Content = Lang.T("retry");
            Show("Feedback", !_cancelled);
            return;
        }

        Show("Location", false);
        if (_options.Mode == Mode.Uninstall)
        {
            Show("Go", false);
            return;
        }

        _finished = true;
        _go.Content = Lang.T("launch");
        Show("Guide", _options.Mode == Mode.Install);
        var news = _options.Mode == Mode.Update && result!.Changed > 0 ? result.Highlights : Array.Empty<string>();
        ShowNews(news);
        if (_options.Auto && Open(Paths.MainExe))
        {
            // 有话要给用户看（这次更新了什么、要重启 AI 客户端、有一边没读到）时窗口留着
            Show("Go", false);
            if (!result!.RestartAi && !result.OneSided && result.Registered && news.Count == 0)
            {
                Window.Close();
            }
        }
    }

    private void ShowNews(IReadOnlyList<string> news)
    {
        var list = Get<Panel>("NewsList");
        list.Children.Clear();
        Get<TextBlock>("NewsHead").Text = Lang.T("news");
        foreach (var item in news)
        {
            var row = new DockPanel { Margin = new Thickness(0, 8, 0, 0) };
            var dot = new TextBlock { Text = "•", Margin = new Thickness(1, 0, 9, 0), Foreground = Ui.Brush("#0067C0") };
            DockPanel.SetDock(dot, Dock.Left);
            row.Children.Add(dot);
            row.Children.Add(new TextBlock { Text = item, TextWrapping = TextWrapping.Wrap, LineHeight = 21 });
            list.Children.Add(row);
        }

        Show("News", news.Count > 0);
    }

    private async Task<bool> ConfirmDir()
    {
        var (dir, error, warning) = Shell.CheckDir(_dir.Text);
        if (error is not null)
        {
            await Ask(error, Lang.T("close"), null);
            return false;
        }

        _dir.Text = _root = dir;
        warning = DirWarning(dir, warning, Environment.GetEnvironmentVariable);
        return warning is null || await Ask(warning, Lang.T("back"), Lang.T("installHere"));
    }

    /// <summary>装在 OneDrive 里要提醒：账号库会跟着同步。Shell.CheckDir 只看文件夹名，路径里有中文时还只提醒中文，这里补齐</summary>
    internal static string? DirWarning(string dir, string? warning, Func<string, string?> env)
    {
        if (!InOneDrive(dir, env))
        {
            return warning;
        }

        var oneDrive = Lang.T("oneDrive");
        // 两样都有时，最后只问一次“仍要装在这里吗”
        return warning is null || warning == oneDrive ? oneDrive : oneDrive.Substring(0, oneDrive.LastIndexOf('\n')) + "\n\n" + warning;
    }

    /// <summary>规则和 BGI_MCP/setup/onedrive.mjs 一样：先按环境变量认（同步文件夹可以改名），再看路径里有没有带 OneDrive 的一段</summary>
    internal static bool InOneDrive(string dir, Func<string, string?> env)
    {
        static string[] Parts(string? path) => (path ?? "").Split(new[] { '\\', '/' }, StringSplitOptions.RemoveEmptyEntries);
        var at = Parts(dir);
        return new[] { "OneDrive", "OneDriveConsumer", "OneDriveCommercial" }.Select(name => Parts(env(name)))
                .Any(root => root.Length > 1 && at.Take(root.Length).SequenceEqual(root, StringComparer.OrdinalIgnoreCase))
            || at.Any(part => part.IndexOf("OneDrive", StringComparison.OrdinalIgnoreCase) >= 0);
    }

    /// <summary>在窗口里问一句。yes 不给就只有一个按钮</summary>
    private Task<bool> Ask(string text, string no, string? yes)
    {
        Get<TextBlock>("AskText").Text = text;
        Get<Button>("AskNo").Content = no;
        Get<Button>("AskYes").Content = yes;
        Show("AskYes", yes is not null);
        Show("Overlay", true);
        Get<UIElement>("Main").IsEnabled = false;
        Get<Button>("AskNo").Focus();
        _question = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        return _question.Task;
    }

    private void Answer(bool yes)
    {
        Show("Overlay", false);
        Get<UIElement>("Main").IsEnabled = true;
        _question?.TrySetResult(yes);
        _question = null;
    }

    /// <summary>目录写不进去（比如在 Program Files）：换管理员身份重开自己</summary>
    private bool Elevate()
    {
        // 装好的那一份在普通程序改不了的文件夹里，用它；全新安装、它比这份旧（不认识新参数）时用正在运行的这份
        var installed = Path.Combine(_root, Paths.UpdaterExe);
        var useInstalled = File.Exists(installed)
            && !Versions.IsNewer(FileVersionInfo.GetVersionInfo(Program.Self).ProductVersion, FileVersionInfo.GetVersionInfo(installed).ProductVersion);
        try
        {
            Process.Start(new ProcessStartInfo(useInstalled ? installed : Program.Self, _options.ToElevated(_root)) { UseShellExecute = true, Verb = "runas" })?.Dispose();
            Window.Close();
            return true;
        }
        catch (Win32Exception)
        {
            // 用户没允许，照常往下走，会报出写不进去
            return false;
        }
    }

    /// <summary>另开一个自己，失败的这个窗口留着，用户还能重试</summary>
    private void Feedback()
    {
        Process.Start(new ProcessStartInfo(Program.Self, $"--feedback --from 安装更新失败 --dir {Privilege.Quote(_root)}") { UseShellExecute = false })?.Dispose();
    }

    private bool Open(string file)
    {
        try
        {
            Process.Start(new ProcessStartInfo(Path.Combine(_root, file)) { UseShellExecute = true, WorkingDirectory = _root })?.Dispose();
            return true;
        }
        catch (Win32Exception e)
        {
            Log.Write($"没打开 {file}：{e.Message}");
            return false;
        }
    }

    private void SetBusy(bool busy)
    {
        _go.IsEnabled = !busy;
        Show("Location", !busy && _options.Mode == Mode.Install);
        _close.Content = Lang.T("cancel");
        if (!busy)
        {
            _progress.Stop();
            return;
        }

        var steps = new List<Step>();
        if (_options.Mode != Mode.Uninstall)
        {
            if (!DotNetRuntime.IsInstalled())
            {
                steps.Add(Step.DotNet);
            }

            steps.AddRange(new[] { Step.Download, Step.Verify, Step.Replace });
        }

        _progress.Start(steps);
    }

    public void Phase(Step step, string text, Meter meter)
    {
        Log.Write(text);
        Window.Dispatcher.BeginInvoke(new Action(() => _progress.Phase(step, text, meter)));
    }

    public void Progress(long done, long total) => _progress.Report(done, total);

    /// <summary>只在工作线程上调用</summary>
    public bool WaitForExit()
    {
        // 从 BetterGI 里拉起时，它正在退出，先等一会儿
        for (var i = 0; i < 40 && _options.Auto && (Shell.IsRunning(_root) || Shell.IsRunningOnOtherDesktop()); i++)
        {
            Thread.Sleep(500);
        }

        return Wait(() => Shell.IsRunning(_root), "running") && Wait(Shell.IsRunningOnOtherDesktop, "runningDesktop") && (_options.Mode != Mode.Uninstall || Wait(() => Shell.IsAiConnected(_root), "runningAi"));
    }

    private bool Wait(Func<bool> busy, string text)
    {
        while (busy())
        {
            if (!Window.Dispatcher.Invoke(() => Ask(Lang.T(text), Lang.T("cancel"), Lang.T("retry"))).Result)
            {
                return false;
            }
        }

        return true;
    }

    private void OnClosing(object sender, CancelEventArgs e)
    {
        if (_work is not null)
        {
            // 先停下来，停稳了窗口还在，用户看得到结果
            _work.Cancel();
            Answer(false);
            e.Cancel = true;
        }
        else if (_finished)
        {
            Program.CleanupLater(_root);
        }
    }

    private void Show(string name, bool visible) => Get<UIElement>(name).Visibility = visible ? Visibility.Visible : Visibility.Collapsed;

    private T Get<T>(string name) => (T)Window.FindName(name);
}
