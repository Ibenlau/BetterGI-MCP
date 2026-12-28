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
/// 诊断报告：版本和环境、AI 客户端的使用摘要、体检结论、最近的日志。出来的内容都已经脱敏。
/// 不读 User 里的配置和脚本、不读 BGI_MCP/accounts/data、不截图
/// </summary>
internal sealed class Report
{
    private const int MaxInfo = 10_000;
    private const int MaxLog = 100_000;
    private const int MaxLine = 600;
    private const int MaxModel = 80;
    private const int MaxSessions = 3;
    private const int MaxSession = 1500;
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
        _log = _redactor.KnowsGroups ? _redactor.Report(LastLines(Logs(root), MaxLog * 4)) : "（没有权限读配置组的名字，没法从日志里去掉，所以没带日志）";
        if (_log.Length > MaxLog)
        {
            // 越靠后越有用，从前面删
            _log = "（前面太长，省略）\n" + _log.Substring(_log.Length - MaxLog);
        }
    }

    private static string SelfVersion => Assembly.GetExecutingAssembly().GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion ?? "?";

    private static string Cut(string text, int max) => text.Length <= max ? text : text.Substring(0, max) + "…";

    /// <summary>脱敏之前先截短一些，免得几 MB 的日志算很久。只能整行去掉：从令牌中间断开，剩下的半截就认不出来了</summary>
    private static string LastLines(string text, int max) => text.Length <= max ? text : text.Substring(text.IndexOf('\n', text.Length - max) + 1);

    /// <param name="text">用户写的话</param>
    /// <param name="model">用户选填的模型名称，MCP 协议里拿不到，只能请用户写</param>
    internal string ToJson(string text, string model) => new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Serialize(new Dictionary<string, string>
    {
        ["id"] = _id, ["version"] = _version, ["text"] = _redactor.Text(text), ["info"] = InfoWith(model), ["log"] = _log,
    });

    /// <summary>给用户看的全文，和发出去的一样</summary>
    internal string Preview(string text, string model) => $"{_redactor.Text(text)}\n\n{InfoWith(model)}\n\n{_log}\n".Replace("\r\n", "\n").Replace("\n", "\r\n");

    private string InfoWith(string model)
    {
        var name = Cut(_redactor.Report(Regex.Replace(model, @"\s+", " ").Trim()), MaxModel);
        return $"当前使用的模型：{(name.Length == 0 ? "没填" : name)}\n{_info}";
    }

    private static string Info(string root, string from)
    {
        var ours = Shell.IsOurs(root);
        var lines = new List<string>
        {
            $"版本：{Engine.InstalledVersion(root) ?? "没装"}，更新程序 {SelfVersion}，入口 {from}",
            $"系统：{Windows()}，{(Environment.Is64BitOperatingSystem ? "64" : "32")} 位，语言 {CultureInfo.CurrentUICulture.Name}，.NET 8：{string.Join("、", DotNetRuntime.Versions().DefaultIfEmpty("没有"))}",
            $"显示：{Display()}",
            $"安装位置：{Location(root)}",
            $"BetterGI：{(Shell.IsRunning(root) ? "开着" : "没开")}{(Shell.IsRunningOnOtherDesktop() ? "，桌面分身里也开着" : "")}；游戏：{Game()}",
        };
        lines.Add("\nAI 客户端使用摘要（只有次数和大小）：\n" + Sessions(root));
        if (ours)
        {
            lines.Add("\n体检：\n" + Check(root));
        }

        return string.Join("\n", lines);
    }

    /// <summary>MCP 服务端在本机记的次数，见 BGI_MCP/server/session-stats.mjs。每开一次客户端一份，只带最近几天的几份</summary>
    private static string Sessions(string root)
    {
        try
        {
            var dir = new DirectoryInfo(Path.Combine(root, "log", "mcp-summary"));
            var files = !dir.Exists ? new List<FileInfo>()
                : dir.GetFiles("mcp-*.txt").Where(f => f.LastWriteTime > DateTime.Now.AddDays(-3)).OrderByDescending(f => f.LastWriteTime).Take(MaxSessions).ToList();
            return files.Count == 0 ? "最近没用过" : string.Join("\n\n", files.Select(f => Cut(string.Join("\n", Read(f.FullName)), MaxSession)));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return $"读不了：{e.GetType().Name}";
        }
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
                StartInfo = new ProcessStartInfo(node, $"{Privilege.Quote(setup)} check --lang zh-Hans --bgi-root {Privilege.Quote(root)}")
                {
                    UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
                },
            };
            // 两路输出各在自己的线程上来，超时以后也还会来
            var output = new StringBuilder();
            void Add(string? line)
            {
                lock (output)
                {
                    output.AppendLine(line);
                }
            }

            process.OutputDataReceived += (_, e) => Add(e.Data);
            process.ErrorDataReceived += (_, e) => Add(e.Data);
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
                Add("（体检超过 25 秒没做完）");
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
            try
            {
                // 每天一个文件，名字里是日期。昨天崩了今天才来反馈的很常见，所以带上前一个
                var files = new DirectoryInfo(dir).GetFiles("better-genshin-impact*.log").OrderByDescending(f => f.Name).Take(2).ToList();
                parts.AddRange(files.Where((f, i) => i == 0 || f.LastWriteTime > DateTime.Now.AddDays(-2)).Reverse().Select(f => $"== {f.Name} ==\n{Digest(Read(f.FullName))}"));
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                parts.Add($"日志文件夹读不了：{e.GetType().Name}");
            }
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
                entries.Add((m.Groups[1].Value, m.Groups[2].Value, new List<string> { Cut(line.Substring(m.Length), MaxLine) }));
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
