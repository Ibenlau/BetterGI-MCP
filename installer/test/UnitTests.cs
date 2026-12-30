using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;

namespace BetterGiMcp.Installer;

/// <summary>不用下载站、不用真的安装就能测的部分：脱敏、认 .NET，其余在 FileTests。用法见 test-unit.mjs</summary>
internal static class UnitTests
{
    private static int _failed;

    private static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        Secrets();
        Names();
        Numbers();
        Speed();
        Elevated();
        SystemDlls();
        Runtime(args[0]);
        OneDrive();
        FileTests.Run(args[0], Check);
        Console.WriteLine(_failed == 0 ? "安装程序的单元测试全部通过" : $"有 {_failed} 处不对");
        return _failed == 0 ? 0 : 1;
    }

    private static void OneDrive()
    {
        string? Env(string name) => name switch { "OneDrive" => @"D:\同步盘", "OneDriveCommercial" => @"E:\Work Files\", "OneDriveConsumer" => @"F:\", _ => null };
        string? None(string name) => null;
        foreach (var dir in new[] { @"D:\同步盘\BetterGI-MCP", @"d:\同步盘", @"E:\work files\x", @"C:\Home\OneDrive\x", @"C:\Home\onedrive - Contoso\x" })
        {
            Check(MainWindow.InOneDrive(dir, Env), $"没认出 OneDrive：{dir}");
        }

        foreach (var dir in new[] { @"D:\同步盘2\x", @"D:\BetterGI-MCP", @"E:\", @"F:\BetterGI-MCP" })
        {
            Check(!MainWindow.InOneDrive(dir, Env), $"误认成 OneDrive：{dir}");
        }

        string note = Lang.T("oneDrive"), nonAscii = Lang.T("nonAscii");
        Check(MainWindow.DirWarning(@"D:\BetterGI-MCP", null, Env) is null, "普通位置不该提醒");
        Check(MainWindow.DirWarning(@"D:\游戏", nonAscii, None) == nonAscii, "别的提醒要照旧");
        Check(MainWindow.DirWarning(@"C:\Home\OneDrive\x", Shell.CheckDir(@"C:\Home\OneDrive\x").Warning, None) == note, "OneDrive 只提醒一次");
        Check(MainWindow.DirWarning(@"D:\Sync\x", null, n => n == "OneDrive" ? @"D:\Sync" : null) == note, "改过名的同步文件夹也要提醒");
        var both = MainWindow.DirWarning(@"D:\同步盘\x", nonAscii, Env)!;
        Check(both.EndsWith(nonAscii) && both.Contains("OneDrive") && !both.Contains(note), "两样都有时都要说，只问一次");
    }

    private static readonly Redactor Redactor = new(@"D:\玩\BetterGI-MCP", new[] { "本机用户" }, new[] { "本机电脑" });

    private static void Check(bool ok, string what)
    {
        if (!ok)
        {
            _failed++;
            Console.WriteLine("✗ " + what);
        }
    }

    /// <summary>gone 不能出现，kept 必须还在。用户自己写的话只走前一半规则，inText 为 true 时两种都查</summary>
    private static void Line(string line, string[] gone, string[] kept, bool inText = true)
    {
        foreach (var output in inText ? new[] { Redactor.Report(line), Redactor.Text(line) } : new[] { Redactor.Report(line) })
        {
            Check(gone.All(g => output.IndexOf(g, StringComparison.OrdinalIgnoreCase) < 0), $"漏了：{line} → {output}");
            Check(kept.All(output.Contains), $"误删：{line} → {output}");
        }
    }

    private static void Secrets()
    {
        foreach (var key in new[]
                 {
                     "secret_key", "secretKey", "appSecret", "access_key", "accessKey", "access-key", "api_key", "apiKey", "x-api-key", "ticket", "login_ticket", "account_id", "account_id_v2",
                     "aid", "mid", "ltmid_v2", "account_mid_v2", "device_id", "deviceId", "device_fp", "x-rpc-device_fp", "stoken", "ltoken_v2", "password", "密码", "登录密码", "口令", "令牌", "授权码",
                 })
        {
            foreach (var text in new[] { $"{key}=zq12345678", $"{key}: zq12345678", $"{key}：zq12345678", $"\"{key}\":\"zq12345678\"", $"{{\\\"{key}\\\":\\\"zq12345678\\\"}}" })
            {
                Line($"开头 {text} 结尾", new[] { "zq12", "5678" }, new[] { "开头", key, "结尾" });
            }
        }

        Line("password=\"ab cd ef\" 结尾", new[] { "ab", "cd", "ef" }, new[] { "结尾" });
        Line("{\"password\":\"ab\\\"cd ef\",\"ok\":true}", new[] { "ab", "cd", "ef" }, new[] { "\"ok\":true" });
        Line("密码：“ab cd ef”，登不上", new[] { "ab", "cd", "ef" }, new[] { "，登不上" });
        Line("密码：abc12345，登不上", new[] { "abc12345" }, new[] { "，登不上" });
        // 日志一行太长会被截断，引号配不上
        Line("password=\"ab cd ef\n下一行", new[] { "ab", "cd", "ef" }, new[] { "下一行" });
        // JSON 套几层都要找对配对的引号。值里有引号、以反斜杠结尾，或者从半截断开，都不能漏出后半截
        foreach (var value in new[] { "zq1\"zq2 zq3", "zq1\\", "zq1\\\"zq2\\\\" })
        {
            var text = new JavaScriptSerializer().Serialize(new { password = value, ok = "留着" });
            for (var depth = 0; depth < 5; depth++, text = new JavaScriptSerializer().Serialize(new { body = text }))
            {
                Line(text, new[] { "zq" }, new[] { "password", "留着" });
                for (var end = text.IndexOf("zq", StringComparison.Ordinal); end < text.Length; end++)
                {
                    Line(text.Substring(0, end) + "…", new[] { "zq" }, new[] { "password" });
                }
            }
        }

        Line("{\\\"token\\\":\\\"\\\",\\\"ok\\\":\\\"留着\\\"}", Array.Empty<string>(), new[] { "\\\"token\\\":\\\"\\\",\\\"ok\\\":\\\"留着\\\"" });
        Line("代理 socks5://wang:zq12@zq34@127.0.0.1:1080 连不上", new[] { "wang", "zq" }, new[] { "代理 socks5://", "127.0.0.1:1080 连不上" });
        Line("请求头 Bearer abc.def-ghi 结尾", new[] { "abc", "def", "ghi" }, new[] { "Bearer", "结尾" });
        Line("Cookie：zq12345678 zq2", new[] { "zq1", "zq2" }, new[] { "Cookie" });
        // 拼起来写，免得被当成真的密钥
        Line("用了 " + "AKIA" + "ABCDEFGH12345678 和 " + "AIza" + new string('a', 35) + " 和 " + "eyJ" + "hbGciOiJIUzI1 结尾", new[] { "ABCDEFGH", "aaaa", "hbGci" }, new[] { "用了", "结尾" });
        Line("account_id=12345678; aid=87654321", new[] { "12345678", "87654321" }, new[] { "account_id", "aid" });

        // 很长的一串：又有大小写又有数字才算令牌，中间有减号、后面跟着等号都一样
        var run = string.Concat(Enumerable.Repeat("aB3-", 10));
        Line($"用了 {run} 和 {run}== 结尾", new[] { "aB3" }, new[] { "用了 <密钥> 和 <密钥> 结尾" });
        foreach (var plain in new[] { run.Substring(1), run.ToLowerInvariant(), run.Replace('3', 'c'), new string('-', 60) })
        {
            Line($"用了 {plain} 结尾", Array.Empty<string>(), new[] { $"用了 {plain} 结尾" });
        }

        foreach (var harmless in new[] { "Delay(Int32 ms, CancellationToken ct) in", "paid=12345 pyramid: 45678", "密码不对，登不上", "tokens=4096", "TextMid 无" })
        {
            Line(harmless, Array.Empty<string>(), new[] { harmless });
        }
    }

    private static void Names()
    {
        // 用户名和前面的路径拼起来写，免得被提交检查当成真的用户目录
        Line(@"C:\Users\" + @"wang.wu 打不开", new[] { "wang", ".wu" }, new[] { "打不开" });
        Line(@"C:\Users\" + @"赵六 说明见 readme.txt", new[] { "赵六" }, new[] { "说明见 readme.txt" });
        Line(@"C:\Users\" + @"Wang Wu 打不开", new[] { "Wang", "Wu" }, new[] { "打不开" });
        Line(@"C:\Users\" + @"wang.txt 打不开", new[] { "wang" }, new[] { "打不开" });
        Line(@"C:\\Users\\" + "wang.wu", new[] { "wang" }, Array.Empty<string>());
        Line(@"D:\Users\" + @"wang.wu\赵六\a.json 完成", new[] { "wang", "赵六" }, new[] { "a.json 完成" });
        Line("/c/Users/" + "wang.wu/赵六/a.json 完成", new[] { "wang", "赵六" }, new[] { "a.json 完成" });
        Line("/c/Users/" + "wang.wu 打不开", new[] { "wang" }, new[] { "打不开" });
        Line("/mnt/c/Users/" + "wang.wu 打不开", new[] { "wang" }, new[] { "打不开" });
        Line(@"在 Users\wang.wu 下面", new[] { "wang" }, new[] { "在", "下面" });
        Line(@"\\NAS\Users\wang.wu 打不开", new[] { "NAS", "wang" }, new[] { "打不开" });
        Line(@"D:\赵六.的 打不开", new[] { "赵六" }, new[] { "打不开" });
        Line(@"D:\赵六 说明见 readme.txt", new[] { "赵六" }, new[] { "说明见 readme.txt" });
        Line(@"移动 D:\赵六\a 到 E:/孙七/b/c.txt，成功", new[] { "赵六", "孙七" }, new[] { "c.txt，成功" });
        Line(@"in C:\src\TaskControl.cs:line 88", new[] { "src" }, new[] { "TaskControl.cs:line 88" });
        Line(@"D:\玩\BetterGI-MCP\User\JsScript\某脚本\main.js", new[] { "玩" }, new[] { @"<安装目录>\User\JsScript\某脚本\main.js" });
        Line("https://github.com/babalae/better-genshin-impact/issues 打不开", Array.Empty<string>(), new[] { "https://github.com/babalae/better-genshin-impact/issues" });
    }

    private static void Numbers()
    {
        foreach (var text in new[] { "账号.100000001", "100000001.1", "账号 100000001。", "(100000001)", "角色100000001上线", "13800138000.5", "手机.13800138000" })
        {
            Line(text, new[] { "100000001", "13800138000" }, Array.Empty<string>(), false);
        }

        foreach (var harmless in new[] { "距离过远（1.5,2.5）->（3,4.246801357）=5.975310864，重试", "Version=8.0.0.0", "T1766100000000" })
        {
            Line(harmless, Array.Empty<string>(), new[] { harmless }, false);
        }
    }

    /// <summary>日志最多十万字，里面写什么不可控，规则不能遇到怪内容就卡住</summary>
    private static void Speed()
    {
        var pieces = new[] { "\\", "token=\"\\", "token=\\\\\\\"", "://", "a@", "a_", "Users\\", "密码", "/c/Users/", "a.", "\"", " A", "a-", "1-", "-", "  " };
        // 一条一条量，慢的那条直接看得出来；先跑一遍不算，让正则编译好
        Redactor.Report("a");
        foreach (var text in pieces.Select(p => string.Concat(Enumerable.Repeat(p, 20_000 / p.Length))).SelectMany(t => new[] { t, "password=\"" + t, "兑换码" + t }))
        {
            // 电脑正忙时单次会偏慢，取三次里最快的；规则真会卡住的，三次都快不了
            var elapsed = long.MaxValue;
            for (var i = 0; i < 3 && elapsed >= 500; i++)
            {
                var watch = System.Diagnostics.Stopwatch.StartNew();
                Redactor.Report(text);
                elapsed = Math.Min(elapsed, watch.ElapsedMilliseconds);
            }

            Check(elapsed < 500, $"脱敏太慢：{elapsed} 毫秒，{text.Substring(0, 20)}");
        }
    }

    private static void Elevated()
    {
        var options = Options.Parse(new[] { "--portable", "-I", "--dir", @"C:\x", "--seed-dir", @"D:\a b\" });
        var args = options.ToElevated(@"C:\c d");
        Check(args == @"--elevated --dir ""C:\c d"" -I --portable --seed-dir ""D:\a b\\""", $"换管理员身份重开时参数不对：{args}");
    }

    /// <summary>系统 DLL 只从 System32 加载。“下载”文件夹里可能有别处来的同名文件</summary>
    private static void SystemDlls()
    {
        var paths = typeof(Privilege).Assembly.GetCustomAttributes(typeof(DefaultDllImportSearchPathsAttribute), false).Cast<DefaultDllImportSearchPathsAttribute>();
        Check(paths.SingleOrDefault()?.Paths == DllImportSearchPath.System32, "调系统 DLL 时会先找安装程序自己的文件夹");
        Check(Privilege.OnlySystemDlls(), "没能限定系统和 WPF 自己加载的 DLL 从哪找");
    }

    private static void Runtime(string temp)
    {
        var root = Path.Combine(temp, "dotnet");
        string Folder(string name) => Directory.CreateDirectory(Path.Combine(root, "shared", name, "8.0.99")).FullName;
        Check(!DotNetRuntime.IsInstalled(new[] { root }), "没有文件夹也算装了 .NET");
        var core = Folder("Microsoft.NETCore.App");
        var desktop = Folder("Microsoft.WindowsDesktop.App");
        Check(!DotNetRuntime.IsInstalled(new[] { root }), "空文件夹也算装了 .NET");
        File.WriteAllText(Path.Combine(core, "System.Private.CoreLib.dll"), "");
        Check(!DotNetRuntime.IsInstalled(new[] { root }), "桌面部分是空的也算装了 .NET");
        File.WriteAllText(Path.Combine(desktop, "WindowsBase.dll"), "");
        Check(DotNetRuntime.IsInstalled(new[] { root }), "装好的 .NET 没认出来");
    }
}
