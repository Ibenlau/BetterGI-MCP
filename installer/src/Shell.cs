using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32;

namespace BetterGiMcp.Installer;

/// <summary>日志，只写在本机临时文件夹里，不上传</summary>
internal static class Log
{
    internal static readonly string File = Path.Combine(Path.GetTempPath(), "BetterGI-MCP-update.log");
    private static readonly object Gate = new();

    internal static void Write(string text)
    {
        lock (Gate)
        {
            try
            {
                System.IO.File.AppendAllText(File, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {text}\r\n", Encoding.UTF8);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                // 写不了日志不影响安装
            }
        }
    }
}

/// <summary>
/// 和 Windows 打交道的部分：安装位置、正在运行的 BetterGI、快捷方式、卸载登记。
/// 登记用自己的名字，和官方 BetterGI 互不影响
/// </summary>
internal static class Shell
{
    private const string AppName = "BetterGI-MCP";
    private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + AppName;

    /// <summary>是不是增强版的文件夹。官方版没有 BGI_MCP</summary>
    internal static bool IsOurs(string dir) => File.Exists(Path.Combine(dir, Paths.MainExe)) && Directory.Exists(Path.Combine(dir, "BGI_MCP"));

    private static bool HasStage(string dir) => Directory.Exists(Path.Combine(dir, Paths.Stage));

    internal static bool HasFiles(string dir) => Directory.Exists(dir) && Directory.EnumerateFileSystemEntries(dir).Any();

    /// <summary>
    /// 默认装到哪：装过就用原来的位置，没有就用系统盘根目录下的 BetterGI-MCP。
    /// 不用“文档”“桌面”和用户目录，那里可能有中文用户名，也可能被 OneDrive 同步
    /// </summary>
    internal static string DefaultDir()
    {
        using (var key = Registry.CurrentUser.OpenSubKey(UninstallKey))
        {
            if (key?.GetValue("InstallLocation") is string dir && IsOurs(dir))
            {
                return dir;
            }
        }

        // 压缩包版没有登记，看协议
        return ProtocolDir() is { } opened && IsOurs(opened) ? opened : Path.Combine(Path.GetPathRoot(Environment.SystemDirectory)!, AppName);
    }

    /// <summary>BetterGI 打开过就会注册 bettergi:// 协议，从里面看它在哪个文件夹。可能是官方版，也可能是增强版</summary>
    internal static string? ProtocolDir()
    {
        using var key = Registry.ClassesRoot.OpenSubKey(@"bettergi\shell\open\command");
        var exe = (key?.GetValue("") as string)?.TrimStart('"').Split('"')[0];
        return !string.IsNullOrEmpty(exe) && exe!.IndexOfAny(Path.GetInvalidPathChars()) < 0 ? Path.GetDirectoryName(exe) : null;
    }

    /// <summary>检查安装位置。有 Error 不能装；有 Warning 能装，但最好换</summary>
    internal static (string Dir, string? Error, string? Warning) CheckDir(string input)
    {
        string dir;
        try
        {
            input = input.Trim().Trim('"');
            if (input.Length < 3 || input[1] != ':' || input[2] != '\\')
            {
                return (input, Lang.T("badDir"), null);
            }

            dir = Path.GetFullPath(input);
        }
        catch (Exception e) when (e is ArgumentException or NotSupportedException or PathTooLongException)
        {
            return (input, Lang.T("badDir"), null);
        }

        // 盘符要留着最后的反斜杠
        if (dir.Length > 3)
        {
            dir = dir.TrimEnd('\\');
        }

        // 没有这个盘。不在这里拦下，后面会当成没有权限，白弹一次管理员权限框
        if (!Directory.Exists(Path.GetPathRoot(dir)))
        {
            return (dir, Lang.T("badDir"), null);
        }

        try
        {
            if (!IsOurs(dir) && !HasStage(dir))
            {
                if (File.Exists(Path.Combine(dir, Paths.MainExe)))
                {
                    return (dir, Lang.T("officialDir"), null);
                }

                // 选了盘符或放着别的东西的文件夹，就在里面建一个，不和别的文件混在一起
                if (dir.Length <= 3 || HasFiles(dir))
                {
                    dir = Path.Combine(dir, AppName);
                    if (HasFiles(dir) && !IsOurs(dir) && !HasStage(dir))
                    {
                        return (dir, Lang.T("notEmpty", dir), null);
                    }
                }
            }
        }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException)
        {
            // 里面有什么都看不了，比如 C:\Recovery
            return (dir, Lang.T("badDir"), null);
        }

        if (dir.StartsWith(Environment.GetFolderPath(Environment.SpecialFolder.Windows) + "\\", StringComparison.OrdinalIgnoreCase))
        {
            return (dir, Lang.T("badDir"), null);
        }

        var warning = dir.Any(c => c > 127) ? Lang.T("nonAscii")
            : dir.IndexOf("OneDrive", StringComparison.OrdinalIgnoreCase) >= 0 ? Lang.T("oneDrive") : null;
        return (dir, null, warning);
    }

    internal static bool CanWrite(string dir)
    {
        var probe = Path.Combine(dir, $".write-{Guid.NewGuid():N}");
        var created = !Directory.Exists(dir);
        try
        {
            Directory.CreateDirectory(dir);
            File.WriteAllText(probe, "");
            File.Delete(probe);
            if (created)
            {
                Directory.Delete(dir);
            }

            return true;
        }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException)
        {
            return false;
        }
    }

    /// <summary>这个文件夹里的 BetterGI 是不是开着。别处的 BetterGI 不管</summary>
    internal static bool IsRunning(string root) => IsRunning(root, Paths.MainExe);

    /// <summary>
    /// 这个用户的另一个桌面（BetterGI 的桌面分身）里有没有开着 BetterGI。Windows 不让跨桌面看它的路径，分不清是不是这个文件夹里的，
    /// 所以有就算：当它没开的话，文件还被占着，会更新到一半出错。别的 Windows 用户开的不算
    /// </summary>
    internal static bool IsRunningOnOtherDesktop()
    {
        var mine = SessionOf(Process.GetCurrentProcess());
        var others = Process.GetProcessesByName(Path.GetFileNameWithoutExtension(Paths.MainExe)).Select(SessionOf).Where(x => x != mine).Distinct().ToList();
        return others.Count > 0 && others.Any(x => IsSameUser(SessionUser(mine), SessionUser(x)));
    }

    /// <summary>查不出是谁的，当作同一个用户：多拦一次只是要用户看一眼</summary>
    internal static bool IsSameUser(string? mine, string? other) => mine is null || other is null || string.Equals(mine, other, StringComparison.OrdinalIgnoreCase);

    private static int SessionOf(Process process)
    {
        using (process)
        {
            return process.SessionId;
        }
    }

    /// <summary>这个会话登录的是谁，“域\\用户名”。查不出来为 null</summary>
    internal static string? SessionUser(int session)
    {
        return Query(7) is { } domain && Query(5) is { } name ? domain + "\\" + name : null;

        string? Query(int info)
        {
            if (!WTSQuerySessionInformation(IntPtr.Zero, session, info, out var buffer, out _))
            {
                return null;
            }

            try
            {
                return Marshal.PtrToStringUni(buffer);
            }
            finally
            {
                WTSFreeMemory(buffer);
            }
        }
    }

    /// <summary>是不是有 AI 客户端正在用这个文件夹里的 MCP 服务端</summary>
    internal static bool IsAiConnected(string root) => IsRunning(root, Paths.NodeExe);

    private static bool IsRunning(string root, string file)
    {
        var target = Path.GetFullPath(Paths.Full(root, file));
        foreach (var process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(target)))
        {
            using (process)
            {
                // 只要有限查询权限，对方以管理员运行也能查到
                var handle = OpenProcess(0x1000, false, process.Id);
                if (handle == IntPtr.Zero)
                {
                    continue;
                }

                try
                {
                    var path = new StringBuilder(32768);
                    var size = path.Capacity;
                    if (QueryFullProcessImageName(handle, 0, path, ref size) && string.Equals(path.ToString(), target, StringComparison.OrdinalIgnoreCase))
                    {
                        return true;
                    }
                }
                finally
                {
                    CloseHandle(handle);
                }
            }
        }

        return false;
    }

    internal static void Register(string root, string version, bool desktopShortcut)
    {
        using var key = Registry.CurrentUser.CreateSubKey(UninstallKey);
        key.SetValue("DisplayName", AppName);
        key.SetValue("DisplayVersion", version);
        key.SetValue("Publisher", "Ibenlau");
        key.SetValue("DisplayIcon", Path.Combine(root, Paths.MainExe));
        key.SetValue("InstallLocation", root);
        key.SetValue("UninstallString", $"\"{Path.Combine(root, Paths.UpdaterExe)}\" --uninstall");
        key.SetValue("URLInfoAbout", "https://github.com/Ibenlau/BetterGI-MCP");
        key.SetValue("NoModify", 1);
        key.SetValue("NoRepair", 1);
        // 放在登记后面：这一步出错，Windows 里照样能卸载
        foreach (var link in Shortcuts(desktopShortcut))
        {
            Shortcut.Write(link, Path.Combine(root, Paths.MainExe), root);
        }
    }

    /// <summary>从这里装的才更新登记的版本号；压缩包版没有登记，不替用户加</summary>
    internal static void UpdateRegistration(string root, string version)
    {
        using var key = Registry.CurrentUser.OpenSubKey(UninstallKey, true);
        if (string.Equals(key?.GetValue("InstallLocation") as string, root, StringComparison.OrdinalIgnoreCase))
        {
            key!.SetValue("DisplayVersion", version);
        }
    }

    internal static void Unregister(string root)
    {
        using (var key = Registry.CurrentUser.OpenSubKey(UninstallKey))
        {
            if (!string.Equals(key?.GetValue("InstallLocation") as string, root, StringComparison.OrdinalIgnoreCase))
            {
                return;
            }
        }

        Registry.CurrentUser.DeleteSubKey(UninstallKey, false);
        foreach (var link in Shortcuts(true).Where(File.Exists))
        {
            File.Delete(link);
        }
    }

    private static IEnumerable<string> Shortcuts(bool desktop)
    {
        yield return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppName + ".lnk");
        if (desktop)
        {
            yield return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppName + ".lnk");
        }
    }

    [DllImport("wtsapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool WTSQuerySessionInformation(IntPtr server, int session, int info, out IntPtr buffer, out int bytes);

    [DllImport("wtsapi32.dll")]
    private static extern void WTSFreeMemory(IntPtr memory);

    [DllImport("kernel32.dll")]
    private static extern IntPtr OpenProcess(int access, bool inherit, int id);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder path, ref int size);

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);
}
