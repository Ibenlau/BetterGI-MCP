using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;

namespace BetterGiMcp.Installer;

/// <summary>清单、路径、恢复、下载暂存里不用下载站就能测的部分，由 UnitTests 带着跑</summary>
internal static class FileTests
{
    private static readonly string Hash = new('a', 64);
    private const string Pack = "{\"name\":\"pack-0.68.0-mcp.20261220.bin\",\"tag\":\"v0.68.0+mcp.20261220\",\"size\":100}";

    internal static void Run(string temp, Action<bool, string> check)
    {
        Manifests(check);
        Names(check);
        DotNet(Directory.CreateDirectory(Path.Combine(temp, "net")).FullName, check);
        Rollback(Path.Combine(temp, "rollback"), check);
        Stage(Directory.CreateDirectory(Path.Combine(temp, "stage")).FullName, check);
        LongLog(Path.Combine(temp, "log-test"), check);
        NoAccess(Path.Combine(temp, "no-access"), check);
        BadPlaces(Path.Combine(temp, "no-list"), check);
        Shortcuts(Path.Combine(temp, "快捷方式 เก"), check);
        OtherDesktop(check);
    }

    private static void OtherDesktop(Action<bool, string> check)
    {
        var session = System.Diagnostics.Process.GetCurrentProcess().SessionId;
        var me = Shell.SessionUser(session);
        check(me is not null && me.EndsWith("\\" + Environment.UserName, StringComparison.OrdinalIgnoreCase), "没查出当前会话登录的是谁");
        check(!Shell.IsSameUser(me, Shell.SessionUser(0)), "系统会话被当成了这个用户的桌面");
        check(Shell.IsSameUser("PC\\a", "pc\\A") && !Shell.IsSameUser("PC\\a", "PC\\b") && Shell.IsSameUser("PC\\a", null), "分不清是不是同一个用户");
    }

    private static string Json(string files, string obsolete = "[]", string packs = "[" + Pack + "]") =>
        $"{{\"format\":1,\"version\":\"0.68.0+mcp.20261220\",\"packs\":{packs},\"obsolete\":{obsolete},\"files\":{files}}}";

    private static string File_(string path = "a.txt", string size = "5", string? hash = null, string blob = "[0,0,100]", string more = "") =>
        $"{{\"path\":\"{path}\",\"size\":{size},\"sha256\":\"{hash ?? Hash}\",\"blob\":{blob}{more}}}";

    private static void Manifests(Action<bool, string> check)
    {
        string Old(string path, string? hash = null) => $"[{{\"path\":\"{path}\",\"sha256\":[\"{hash ?? Hash}\"]}}]";
        var good = Json($"[{File_()},{File_("User/b.txt", "0", null, "[0,99,1]", $",\"known\":[\"{Hash}\"],\"diffs\":[{{\"from\":\"{Hash}\",\"blob\":[0,1,2]}}]")}]", Old("old/c.dll"));
        try
        {
            check(Manifest.Parse(good).files.Count == 2, "好的清单没读出来");
        }
        catch (InvalidDataException)
        {
            check(false, "好的清单被当成坏的");
        }

        var bad = new Dictionary<string, string>
        {
            ["不是 JSON"] = "{", ["空的"] = "null", ["文件列表是 null"] = Json("null"), ["有一项是 null"] = Json($"[{File_()},null]"),
            ["路径是 null"] = Json($"[{File_().Replace("\"a.txt\"", "null")}]"), ["亮点是 null"] = good.Replace("\"format\":1", "\"format\":1,\"highlights\":null"), ["有一种语言的亮点是 null"] = good.Replace("\"format\":1", "\"format\":1,\"highlights\":{\"ja\":null}"), ["以前的内容是 null"] = Json($"[{File_(more: ",\"known\":null")}]"), ["格式写成了字"] = good.Replace("\"format\":1", "\"format\":\"x\""),
            ["起点加长度溢出"] = Json($"[{File_(blob: $"[0,{long.MaxValue},1]")}]"), ["长度溢出"] = Json($"[{File_(blob: $"[0,1,{long.MaxValue}]")}]"), ["超出包的大小"] = Json($"[{File_(blob: "[0,1,100]")}]"),
            ["没有这个包"] = Json($"[{File_(blob: "[1,0,1]")}]"), ["大小是负的"] = Json($"[{File_(size: "-1")}]"), ["哈希太短"] = Json($"[{File_(hash: "abc")}]"), ["差分的来源不是哈希"] = Json($"[{File_(more: ",\"diffs\":[{\"from\":\"x\",\"blob\":[0,1,2]}]")}]"),
            ["同一个文件写两次"] = Json($"[{File_()},{File_("A.TXT")}]"), ["又写又删"] = Json($"[{File_()}]", Old("A.txt")), ["旧文件的哈希不对"] = Json($"[{File_()}]", Old("b.txt", "x")),
            ["有账号数据"] = Json($"[{File_("BGI_MCP/accounts/data/accounts.json")}]"), ["有订阅源"] = Json($"[{File_("BGI_MCP/share/data/sources.json")}]"),
        };
        foreach (var pair in bad)
        {
            var got = "没有报错";
            try
            {
                Manifest.Parse(pair.Value);
            }
            catch (Exception e)
            {
                got = e.GetType().Name;
            }

            check(got == nameof(InvalidDataException), $"坏清单（{pair.Key}）应该拒绝：{got}");
        }
    }

    private static void Names(Action<bool, string> check)
    {
        foreach (var path in new[] { "CON", "a/nul.txt", "Com1.a.b", "aux ", "LPT9 .x/b", ".bgimcp-update", ".BGIMCP-update/x", "WebView2Data", "webview2data/x", "../a", "a/../b", "a.", "a\\b", "" })
        {
            check(!Paths.IsSafeRelative(path), $"不能写的路径放行了：{path}");
        }

        foreach (var path in new[] { "console.txt", "com10.txt", "nul-1.js", ".bgimcp-update.txt", "WebView2Data2/x", "Assets/Map/auxiliary.png", "User" })
        {
            check(Paths.IsSafeRelative(path), $"正常的路径被拒绝：{path}");
        }

        foreach (var path in new[] { "User", "user/config.json", "BGI_MCP/accounts/data", "bgi_mcp/accounts/data/a.json", "BGI_MCP/share/data", "BGI_MCP/share/data/sources.json" })
        {
            check(Paths.IsProtected(path), $"用户自己的东西没有保护：{path}");
        }

        foreach (var path in new[] { "UserData/a", "BGI_MCP/accounts/core.mjs", "BGI_MCP/share/data.mjs", "BGI_MCP/accounts/database.txt" })
        {
            check(!Paths.IsProtected(path), $"程序文件被当成用户的：{path}");
        }
    }

    private static void DotNet(string temp, Action<bool, string> check)
    {
        const string site = "https://builds.dotnet.microsoft.com/dotnet/WindowsDesktop/";
        string Version(string version, char hash, string name = "windowsdesktop-runtime-win-x64.exe", string? url = null) =>
            $"{{\"windowsdesktop\":{{\"version\":\"{version}\",\"files\":[{{\"name\":\"{name}\",\"url\":\"{url ?? site + version + "/a.exe"}\",\"hash\":\"{new string(hash, 128)}\"}},{{\"name\":\"windowsdesktop-runtime-win-x64.exe\",\"url\":null,\"hash\":null}}]}}}}";
        var found = DotNetRuntime.FindPackages("{\"releases\":[" + string.Join(",", Version("8.0.9", 'b'), Version("8.0.10", 'c'), "{\"windowsdesktop\":null}", "null", Version("8.0.0-rc.1.2", 'd'),
            Version("9.0.0", 'e'), Version("8.0.11", 'f', "windowsdesktop-runtime-win-x86.exe"), Version("8.0.12", '1', url: "https://example.com/8.0.12/a.exe"), Version("8.0.8", 'z')) + "]}");
        // 刚下载完微软又发了一版时，前一版也要认
        check(string.Join(" ", found.Select(p => p.hash[0])) == "c b", "微软公布过的 8.0 安装包没认对：" + string.Join(" ", found.Select(p => p.url)));

        var file = Path.Combine(temp, "big.exe");
        using (var big = File.Create(file))
        {
            big.SetLength((256L << 20) + 1);
        }

        using (var opened = DotNetRuntime.OpenPackage(file))
        {
            check(opened is null, "大得离谱的安装包也收");
        }

        File.WriteAllText(file, "x");
        using (var opened = DotNetRuntime.OpenPackage(file))
        {
            check(opened is not null, "正常的安装包没打开");
        }
    }

    /// <summary>退回旧版时，要挪过去的名字已经有一份、还被别的程序占着</summary>
    private static void Rollback(string root, Action<bool, string> check)
    {
        string At(string rel, string? text = null)
        {
            var file = Path.Combine(root, rel);
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            if (text is not null)
            {
                File.WriteAllText(file, text);
            }

            return file;
        }

        At("a.txt", "新");
        At("added.txt", "新增的");
        At(@".bgimcp-update\backup-1\0", "旧");
        At(@".bgimcp-update\journal.txt", "backup-1\nR\t0\ta.txt\nA\t1\tadded.txt\nend");
        // 以前挪到 backup-1\0.new，现在挪到 new\0：两个都占住
        using (File.Open(At(@".bgimcp-update\backup-1\0.new", "占着"), FileMode.Open, FileAccess.Read, FileShare.Read))
        using (File.Open(At(@".bgimcp-update\new\0", "占着"), FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            var problem = "";
            try
            {
                new Transaction(root).Recover();
            }
            catch (IOException e)
            {
                problem = e.Message;
            }

            check(problem == "" && File.ReadAllText(At("a.txt")) == "旧", $"名字被占着就退不回去了：{problem}");
        }

        check(!File.Exists(At("added.txt")) && File.Exists(At(@".bgimcp-update\new\1")) && File.ReadAllText(At(@".bgimcp-update\new\1")) == "新增的", "换下来的新版没有放回去，再试时要重新下载");
    }

    private static void Stage(string temp, Action<bool, string> check)
    {
        var pack = new Manifest.Pack { name = "pack-0.68.0-mcp.20261220.bin", size = 100 };
        var segments = new[] { new Segment(0, pack, 0, 40), new Segment(0, pack, 60, 100) };
        foreach (var (name, size) in new[] { (segments[0].FileName, 40), (segments[1].FileName + ".part", 7), ("pack-0.67.0-mcp.20261101.bin.0-40", 40), (pack.name + ".0-39", 39), ("别的.part", 3) })
        {
            File.WriteAllBytes(Path.Combine(temp, name), new byte[size]);
        }

        var kept = Downloader.Tidy(segments, temp);
        check(kept == 47 && Directory.GetFiles(temp).Length == 2, $"下到一半的没留对：{kept}，{string.Join("、", Directory.GetFiles(temp).Select(Path.GetFileName))}");
        check(Downloader.Tidy(Array.Empty<Segment>(), temp) == 0 && Directory.GetFiles(temp).Length == 0, "解压完没清掉");

        // 解压出来比清单写的大：写到那个大小就停
        var target = Path.Combine(temp, "bomb");
        check(Engine.WriteAndHash(new MemoryStream(new byte[3 << 20]), target, 1 << 20, CancellationToken.None) == "" && new FileInfo(target).Length <= 1 << 20, "超出清单里的大小还在写");
        check(Engine.WriteAndHash(new MemoryStream(Encoding.ASCII.GetBytes("abc")), target, 3, CancellationToken.None) == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "哈希不对");
        // 借到一半取消、来源大小对而内容不对：不留残片
        Directory.CreateDirectory(Path.Combine(temp, "seed"));
        File.WriteAllText(Path.Combine(temp, "seed", "a.txt"), "12345");
        check(!Seeds.TryCopy(Path.Combine(temp, "seed"), new Manifest.Entry { path = "a.txt", size = 5, sha256 = Hash }, target, CancellationToken.None) && !File.Exists(target), "内容不对的残片还留着");
    }

    /// <summary>一行就有几百万字，或者一条有几 MB：要截断，整理报告也不能卡住</summary>
    private static void LongLog(string root, Action<bool, string> check)
    {
        Directory.CreateDirectory(Path.Combine(root, "log"));
        var line = string.Concat(Enumerable.Repeat("a-", 300_000));
        var log = Path.Combine(root, "log", "better-genshin-impact20261220.log");
        string Make(string content)
        {
            File.WriteAllText(log, content);
            var watch = System.Diagnostics.Stopwatch.StartNew();
            var report = new Report(root, "测试").Preview("", "");
            check(watch.ElapsedMilliseconds < 2000, $"整理报告太慢：{watch.ElapsedMilliseconds} 毫秒");
            return report;
        }

        var text = Make($"[12:00:00.000] [ERR] [X] 开头{line}\n{line}\n[12:00:01.000] [INF] [X] 最后一句\n");
        check(text.Contains("[12:00:00.000] [ERR] 开头a-a-") && text.Contains("最后一句") && !text.Contains(string.Concat(Enumerable.Repeat("a-", 400))), "很长的一行没有截断");
        text = Make("[12:00:00.000] [ERR] [X] 开头\n" + string.Concat(Enumerable.Repeat("用时 35 毫秒，坐标 (1234.56, 789.01)，Delay(Int32 ms, CancellationToken ct)\n", 80_000)) + "倒数第一行\n");
        check(text.Length is > 90_000 and < 110_000 && text.Contains("倒数第一行"), $"几 MB 的一条日志没截对：{text.Length} 字");
    }

    /// <summary>有的文件夹没有权限读，反馈也要能发。读不到配置组的名字就没法把它们去掉，这时不带日志</summary>
    private static void NoAccess(string root, Action<bool, string> check)
    {
        var groups = Directory.CreateDirectory(Path.Combine(root, "User", "ScriptGroup"));
        var log = Directory.CreateDirectory(Path.Combine(root, "log"));
        File.WriteAllText(Path.Combine(groups.FullName, "小号日常.json"), "{}");
        File.WriteAllText(Path.Combine(log.FullName, "better-genshin-impact20261220.log"), "[12:00:00.000] [INF] [X] 启动配置组 小号日常\n");
        string Without(DirectoryInfo folder) => Unlisted(folder, () => new Report(root, "测试").Preview("我的话", ""));

        var text = Without(groups);
        check(text.Contains("我的话") && text.Contains("没带日志") && !text.Contains("小号日常"), $"读不到配置组的名字，日志还带着：{text}");
        text = Without(log);
        check(text.Contains("我的话") && text.Contains("日志文件夹读不了"), $"日志文件夹没有权限时不对：{text}");
    }

    /// <summary>让自己暂时看不了这个文件夹里有什么，做完再改回来</summary>
    private static T Unlisted<T>(DirectoryInfo folder, Func<T> work)
    {
        var rule = new FileSystemAccessRule(WindowsIdentity.GetCurrent().User!, FileSystemRights.ListDirectory, AccessControlType.Deny);
        var security = folder.GetAccessControl();
        security.AddAccessRule(rule);
        folder.SetAccessControl(security);
        try
        {
            return work();
        }
        finally
        {
            security.RemoveAccessRule(rule);
            folder.SetAccessControl(security);
        }
    }

    /// <summary>不存在的盘、没有权限看的文件夹：当场请用户换一个，不弹权限框，窗口也不能出错</summary>
    private static void BadPlaces(string root, Action<bool, string> check)
    {
        var free = "ZYXWVUTSRQPONMLKJIHGFED".First(c => !Directory.Exists(c + @":\"));
        check(Shell.CheckDir(free + @":\BetterGI-MCP").Error == Lang.T("badDir"), "没有这个盘，也说能装");
        string? error;
        try
        {
            error = Unlisted(Directory.CreateDirectory(root), () => Shell.CheckDir(root).Error);
        }
        catch (UnauthorizedAccessException)
        {
            error = "抛了异常";
        }

        check(error == Lang.T("badDir"), $"没有权限看的文件夹：{error}");
    }

    /// <summary>系统代码页认不出的字也要写得进去、读得回来。目标不用真的存在</summary>
    private static void Shortcuts(string root, Action<bool, string> check)
    {
        var link = Path.Combine(Directory.CreateDirectory(root).FullName, "BetterGI-MCP.lnk");
        foreach (var folder in new[] { @"D:\Games", @"D:\游戏\BetterGI-MCP", @"D:\เกม 게임", @"D:\Jeux été" })
        {
            var target = Path.Combine(folder, "BetterGI.exe");
            try
            {
                Shortcut.Write(link, target, folder);
                check(Shortcut.Read(link) == target, $"快捷方式指向的位置变了：{target} → {Shortcut.Read(link)}");
            }
            catch (Exception e)
            {
                check(false, $"快捷方式没建成：{target}，{e.GetType().Name}");
            }
        }
    }
}
