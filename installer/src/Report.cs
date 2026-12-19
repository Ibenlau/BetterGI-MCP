using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace BetterGiMcp.Installer;

/// <summary>
/// 诊断报告：版本和环境、体检结论、最近的日志。出来的内容都已经脱敏。
/// 不读 User 里的配置和脚本、不读 BGI_MCP/accounts/data、不截图
/// </summary>
internal sealed class Report
{
    private const int MaxInfo = 10_000;
    private const int MaxLog = 100_000;
    private const int MaxLine = 600;
    private const int TailLines = 200;
    private const int MaxProblems = 60;
    private const long MaxRead = 8L << 20;

    private readonly Redactor _redactor;

    /// <summary>重试时不变，服务器靠它认出是同一条，不会开两个</summary>
    private readonly string _id = Guid.NewGuid().ToString("N");
    private readonly string _version;
    private readonly string _info;
    private readonly string _log;

    internal Report(string root, string from)
    {
        _redactor = new Redactor(root);
        _version = Engine.InstalledVersion(root) ?? SelfVersion;
        _info = Cut(_redactor.Report(Info(root, from)), MaxInfo);
        _log = _redactor.Report(Logs(root));
        if (_log.Length > MaxLog)
        {
            // 越靠后越有用，从前面删
            _log = "（前面太长，省略）\n" + _log.Substring(_log.Length - MaxLog);
        }
    }

    private static string SelfVersion => Assembly.GetExecutingAssembly().GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion ?? "?";

    private static string Cut(string text, int max) => text.Length <= max ? text : text.Substring(0, max) + "…";

    internal string ToJson(string text) => new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Serialize(new Dictionary<string, string>
    {
        ["id"] = _id, ["version"] = _version, ["text"] = _redactor.Text(text), ["info"] = _info, ["log"] = _log,
    });

    /// <summary>给用户看的全文，和发出去的一样</summary>
    internal string Preview(string text) => $"{_redactor.Text(text)}\n\n{_info}\n\n{_log}\n".Replace("\r\n", "\n").Replace("\n", "\r\n");

    private static string Info(string root, string from)
    {
        var ours = Shell.IsOurs(root);
        var lines = new List<string>
        {
            $"版本：{Engine.InstalledVersion(root) ?? "没装"}，更新程序 {SelfVersion}，入口 {from}",
            $"系统：{Windows()}，{(Environment.Is64BitOperatingSystem ? "64" : "32")} 位，语言 {CultureInfo.CurrentUICulture.Name}，.NET 8：{string.Join("、", DotNetRuntime.Versions().DefaultIfEmpty("没有"))}",
            $"显示：{Display()}",
            $"安装位置：{Location(root)}",
            $"BetterGI：{(Shell.IsRunning(root) ? "开着" : "没开")}；游戏：{Game()}",
        };
        if (ours)
        {
            lines.Add("\n体检：\n" + Check(root));
        }

        return string.Join("\n", lines);
    }

    private static string Windows()
    {
        using var key = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64).OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
        var build = key?.GetValue("CurrentBuild") as string ?? "?";
        // Windows 11 的 ProductName 写的仍是 Windows 10，只能看版本号
        return $"Windows {(int.TryParse(build, out var n) && n >= 22000 ? "11" : "10")} {key?.GetValue("EditionID")} {key?.GetValue("DisplayVersion")}（{build}.{key?.GetValue("UBR")}）";
    }

    private static string Display()
    {
        using var g = Graphics.FromHwnd(IntPtr.Zero);
        return string.Join("、", Screen.AllScreens.Select(s => $"{s.Bounds.Width}x{s.Bounds.Height}{(s.Primary ? "（主）" : "")}")) + $"，主屏缩放 {g.DpiX / 96:P0}";
    }

    /// <summary>只说有没有常见的坑，不写路径</summary>
    private static string Location(string root)
    {
        var traits = new List<string>();
        if (root.Any(c => c > 127)) traits.Add("有英文以外的字");
        if (root.IndexOf("OneDrive", StringComparison.OrdinalIgnoreCase) >= 0) traits.Add("在 OneDrive 里");
        if (root.IndexOf("Program Files", StringComparison.OrdinalIgnoreCase) >= 0) traits.Add("在 Program Files 里");
        if (Directory.Exists(root) && !Shell.CanWrite(root)) traits.Add("没有写入权限");
        return traits.Count == 0 ? "正常" : string.Join("，", traits);
    }

    private static string Game()
    {
        var found = new[] { ("YuanShen", "国服"), ("GenshinImpact", "国际服") }.Where(g => Process.GetProcessesByName(g.Item1).Length > 0).Select(g => g.Item2).ToList();
        return found.Count == 0 ? "没开" : string.Join("、", found) + "，开着";
    }

    /// <summary>接入工具自带的体检，只读，不启动 BetterGI。它坏了也不影响反馈</summary>
    private static string Check(string root)
    {
        var node = Paths.Full(root, Paths.NodeExe);
        var setup = Path.Combine(root, @"BGI_MCP\setup\setup.mjs");
        if (!File.Exists(node) || !File.Exists(setup))
        {
            return "缺少体检工具，安装不完整";
        }

        try
        {
            using var process = new Process
            {
                StartInfo = new ProcessStartInfo(node, $"\"{setup}\" check --lang zh-Hans --bgi-root \"{root}\"")
                {
                    UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
                },
            };
            var output = new StringBuilder();
            void Collect(object _, DataReceivedEventArgs e)
            {
                lock (output)
                {
                    output.AppendLine(e.Data);
                }
            }

            process.OutputDataReceived += Collect;
            process.ErrorDataReceived += Collect;
            process.Start();
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            if (process.WaitForExit(25_000))
            {
                process.WaitForExit();
            }
            else
            {
                process.Kill();
                output.AppendLine("（体检超过 25 秒没做完）");
            }

            lock (output)
            {
                return output.ToString().Trim();
            }
        }
        catch (Exception e)
        {
            return $"体检没跑起来：{e.Message}";
        }
    }

    private static string Logs(string root)
    {
        var parts = new List<string>();
        var dir = Path.Combine(root, "log");
        if (Directory.Exists(dir))
        {
            // 每天一个文件，名字里是日期。昨天崩了今天才来反馈的很常见，所以带上前一个
            var files = new DirectoryInfo(dir).GetFiles("better-genshin-impact*.log").OrderByDescending(f => f.Name).Take(2).ToList();
            parts.AddRange(files.Where((f, i) => i == 0 || f.LastWriteTime > DateTime.Now.AddDays(-2)).Reverse().Select(f => $"== {f.Name} ==\n{Digest(Read(f.FullName))}"));
        }

        if (File.Exists(Log.File))
        {
            var lines = Read(Log.File);
            parts.Add("== 安装更新程序 ==\n" + string.Join("\n", lines.Skip(Math.Max(0, lines.Count - 60)).Select(l => Cut(l, MaxLine))));
        }

        return parts.Count == 0 ? "没有日志" : string.Join("\n\n", parts);
    }

    private static List<string> Read(string file)
    {
        try
        {
            using var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            var skipped = stream.Length > MaxRead;
            if (skipped)
            {
                stream.Seek(-MaxRead, SeekOrigin.End);
            }

            using var reader = new StreamReader(stream, Encoding.UTF8);
            var lines = reader.ReadToEnd().Split('\n').Select(l => l.TrimEnd()).Where(l => l.Length > 0);
            return (skipped ? lines.Skip(1) : lines).ToList();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return new List<string> { $"读不了：{e.GetType().Name}" };
        }
    }

    private static readonly Regex Head = new(@"^(\[\d\d:\d\d:\d\d\.\d+\] \[(\w{3})\]) \[[^\]]*\] ?", RegexOptions.Compiled);

    /// <summary>最后约 200 行全留，再往前只留警告和错误，连着重复的合成一条</summary>
    private static string Digest(List<string> lines)
    {
        var entries = new List<(string Head, string Level, List<string> Body)>();
        foreach (var line in lines)
        {
            var m = Head.Match(line);
            if (m.Success)
            {
                entries.Add((m.Groups[1].Value, m.Groups[2].Value, new List<string> { line.Substring(m.Length) }));
            }
            else if (entries.Count > 0)
            {
                entries[entries.Count - 1].Body.Add(Cut(line, MaxLine));
            }
        }

        var tail = entries.Count;
        for (var n = 0; tail > 0 && n < TailLines; n += entries[tail].Body.Count)
        {
            tail--;
        }

        var problems = new List<(string Head, string Text, int Count)>();
        foreach (var e in entries.Take(tail).Where(e => e.Level is "WRN" or "ERR" or "FTL"))
        {
            var text = string.Join("\n", e.Body.Take(MaxProblems));
            if (problems.Count > 0 && problems[problems.Count - 1].Text == text)
            {
                var (head, _, count) = problems[problems.Count - 1];
                problems[problems.Count - 1] = (head, text, count + 1);
            }
            else
            {
                problems.Add((e.Head, text, 1));
            }
        }

        var output = new List<string>();
        if (problems.Count > 0)
        {
            output.Add("-- 较早的警告和错误 --");
            output.AddRange(problems.Skip(Math.Max(0, problems.Count - MaxProblems)).Select(p => $"{p.Head} {p.Text}{(p.Count > 1 ? $"\n（连续 {p.Count} 次）" : "")}"));
        }

        output.Add("-- 最后的日志 --");
        output.AddRange(entries.Skip(tail).Select(e => $"{e.Head} {string.Join("\n", e.Body)}"));
        return string.Join("\n", output);
    }
}
