using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security;
using System.Threading;
using Microsoft.Win32;

namespace BetterGiMcp.Installer;

/// <summary>
/// 电脑上已有的官方 BetterGI：里面和清单一模一样的文件直接复制过来，不用再下载。
/// 只读：不改、不挪、不占着它的任何文件，它开着也不受影响。哪个文件读不了、对不上，就照常下载哪个
/// </summary>
internal static class Seeds
{
    /// <summary>官方安装程序登记的名字，也是压缩包版默认的文件夹名</summary>
    private const string OfficialName = "BetterGI";
    private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + OfficialName;

    /// <summary>每个盘里常见的放法，空的是盘符根目录</summary>
    private static readonly string[] CommonParents = { "", "Program Files", "Program Files (x86)", "Games", "Software", "软件", "游戏" };

    /// <summary>可以借用的文件夹。用户指定了就只用他指定的，没有就自己找</summary>
    /// <param name="root">要装到的文件夹，不能拿它自己当来源</param>
    internal static List<string> Find(string root, Options options)
    {
        if (options.SeedDirs.Count > 0)
        {
            return Usable(options.SeedDirs, root, Directory.Exists);
        }

        // 测试时不能去看这台电脑上真的 BetterGI
        var found = options.TestSources.Count > 0
            ? options.TestDrives.SelectMany(InDrive)
            : Try(Registered).Concat(Try(Linked)).Concat(Try(InCommonFolders));
        return Usable(found, root, dir => IsOnFixedDrive(dir) && File.Exists(Path.Combine(dir, Paths.MainExe)));
    }

    private static List<string> Usable(IEnumerable<string?> found, string root, Func<string, bool> exists)
    {
        var dirs = found.Select(Normalize).Where(dir => dir is not null && !string.Equals(dir, Normalize(root), StringComparison.OrdinalIgnoreCase))
            .Select(dir => dir!).Distinct(StringComparer.OrdinalIgnoreCase).Where(exists).ToList();
        foreach (var dir in dirs)
        {
            Log.Write($"可以借用的 BetterGI：{dir}");
        }

        return dirs;
    }

    /// <summary>
    /// 把一个文件复制到暂存区，边复制边算哈希：核对的就是写下去的那些字节，来源中途变了也混不进来
    /// </summary>
    /// <returns>和清单完全一致才是 true。不是的话，写到一半的会删掉</returns>
    internal static bool TryCopy(string seed, Manifest.Entry entry, string target, CancellationToken cancel)
    {
        try
        {
            var source = Paths.Full(seed, entry.path);
            if (!File.Exists(source) || HasLink(seed, entry.path) || new FileInfo(source).Length != entry.size)
            {
                return false;
            }

            // 三种共享都放开：别的程序照样能读、写、删、改名
            using (var stream = new FileStream(source, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16, FileOptions.SequentialScan))
            {
                if (Engine.WriteAndHash(stream, target, entry.size, cancel) == entry.sha256)
                {
                    return true;
                }
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or SecurityException or NotSupportedException or ArgumentException)
        {
            Log.Write($"借用不了，改为下载：{entry.path}：{e.Message}");
        }

        Paths.TryDelete(target);
        return false;
    }

    /// <summary>从来源文件夹到这个文件，中间有没有符号链接、联接点或只在云端的占位文件。有就不跟过去</summary>
    private static bool HasLink(string seed, string rel)
    {
        var path = seed;
        foreach (var name in new[] { "" }.Concat(rel.Split('/')))
        {
            path = Path.Combine(path, name);
            if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            {
                Log.Write($"是链接，不借用，改为下载：{rel}");
                return true;
            }
        }

        return false;
    }

    /// <summary>官方安装程序的卸载登记，和 BetterGI 打开过就会注册的 bettergi:// 协议</summary>
    private static IEnumerable<string?> Registered()
    {
        foreach (var (hive, view) in new[]
                 {
                     (RegistryHive.CurrentUser, RegistryView.Registry64), (RegistryHive.LocalMachine, RegistryView.Registry64),
                     (RegistryHive.LocalMachine, RegistryView.Registry32),
                 })
        {
            using var hiveKey = RegistryKey.OpenBaseKey(hive, view);
            using var key = hiveKey.OpenSubKey(UninstallKey);
            yield return key?.GetValue("InstallLocation") as string;
        }

        yield return Shell.ProtocolDir();
    }

    /// <summary>桌面和开始菜单里名字带 BetterGI 的快捷方式指向哪里</summary>
    private static IEnumerable<string?> Linked()
    {
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")!)!;
        foreach (var folder in new[]
                 {
                     Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolder.CommonDesktopDirectory,
                     Environment.SpecialFolder.Programs, Environment.SpecialFolder.CommonPrograms,
                 }.Select(Environment.GetFolderPath).Where(Directory.Exists))
        {
            foreach (var link in Directory.EnumerateFiles(folder, $"*{OfficialName}*.lnk"))
            {
                // CreateShortcut 对已有的快捷方式只是读出来，不调 Save 就不会改它
                string target = shell.CreateShortcut(link).TargetPath;
                yield return target.Length > 0 && string.Equals(Path.GetFileName(target), Paths.MainExe, StringComparison.OrdinalIgnoreCase)
                    ? Path.GetDirectoryName(target) : null;
            }
        }
    }

    private static IEnumerable<string?> InCommonFolders()
    {
        var profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        return DriveInfo.GetDrives().Where(d => d.DriveType == DriveType.Fixed && d.IsReady).SelectMany(d => InDrive(d.Name))
            .Concat(new[]
            {
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Path.Combine(profile, "Downloads"),
                Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
            }.Select(dir => Path.Combine(dir, OfficialName)));
    }

    private static IEnumerable<string?> InDrive(string drive) => CommonParents.Select(parent => Path.Combine(drive, parent, OfficialName));

    /// <summary>网络盘、U 盘不自动找：可能很慢，断开的网络盘还会卡很久</summary>
    private static bool IsOnFixedDrive(string dir) => dir.Length > 3 && dir[1] == ':' && new DriveInfo(dir.Substring(0, 3)).DriveType == DriveType.Fixed;

    private static string? Normalize(string? dir)
    {
        try
        {
            dir = dir?.Trim().Trim('"');
            if (string.IsNullOrEmpty(dir))
            {
                return null;
            }

            dir = Path.GetFullPath(dir!);
            // 盘符要留着最后的反斜杠
            return dir.Length > 3 ? dir.TrimEnd('\\') : dir;
        }
        catch (Exception e) when (e is ArgumentException or NotSupportedException or IOException or SecurityException)
        {
            return null;
        }
    }

    /// <summary>找不到不算出错，照常下载</summary>
    private static List<string?> Try(Func<IEnumerable<string?>> find)
    {
        var found = new List<string?>();
        try
        {
            // 一个个加：半路出错时，前面找到的还能用
            foreach (var dir in find())
            {
                found.Add(dir);
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or SecurityException or ExternalException or ArgumentException)
        {
            Log.Write($"找已有的 BetterGI 时出错：{e.Message}");
        }

        return found;
    }
}
