using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace BetterGiMcp.Installer;

/// <summary>
/// BetterGI 要的 .NET 8 桌面运行时：没有就从微软官网下载安装，核对过微软公布的校验值和数字签名才运行
/// </summary>
internal static class DotNetRuntime
{
    private const string Base = "https://builds.dotnet.microsoft.com/dotnet/WindowsDesktop/";
    private const string Releases = "https://builds.dotnet.microsoft.com/dotnet/release-metadata/8.0/releases.json";
    /// <summary>要有的两个部分，和各自少不了的一个文件</summary>
    private static readonly (string Name, string KeyFile)[] Frameworks =
    {
        ("Microsoft.NETCore.App", "System.Private.CoreLib.dll"), ("Microsoft.WindowsDesktop.App", "WindowsBase.dll"),
    };

    internal static bool IsInstalled() => IsInstalled(Roots());

    internal static bool IsInstalled(IEnumerable<string> roots) => roots.Any(root => Frameworks.All(f => Installed(root, f).Any()));

    /// <summary>装好的 8.0 版本。卸载后可能留下空文件夹，所以要看关键文件在不在</summary>
    private static IEnumerable<string> Installed(string root, (string Name, string KeyFile) framework)
    {
        var dir = Path.Combine(root, "shared", framework.Name);
        return !Directory.Exists(dir) ? Array.Empty<string>()
            : Directory.EnumerateDirectories(dir, "8.0.*").Where(d => File.Exists(Path.Combine(d, framework.KeyFile))).Select(Path.GetFileName);
    }

    /// <summary>装了哪些 .NET 8 桌面运行时，写进诊断报告</summary>
    internal static IEnumerable<string> Versions() => Roots().SelectMany(root => Installed(root, Frameworks[1])).Distinct();

    private static IEnumerable<string> Roots()
    {
        using var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry32);
        using var key = hklm.OpenSubKey(@"SOFTWARE\dotnet\Setup\InstalledVersions\x64");
        if (key?.GetValue("InstallLocation") is string location)
        {
            yield return location;
        }

        yield return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "dotnet");
    }

    /// <summary>帮手进程的退出码：安装包没通过核对</summary>
    private const int BadPackage = -2;
    private const long MaxPackage = 256L << 20;

    internal static void Install(Downloader downloader, IProgressUi ui)
    {
        ui.Phase(Step.DotNet, Lang.T("dotnetDownload"), Meter.Download);
        var package = FindPackages(downloader.GetText(Releases))[0];
        using var folder = new PrivateFolder();
        var file = folder.File("windowsdesktop-runtime.exe");
        downloader.FetchFile(package.url, file, ui.Progress);

        ui.Phase(Step.DotNet, Lang.T("dotnetInstall"), Meter.Unknown);
        Log.Write($"安装 {package.url}");
        var code = Privilege.IsElevated ? RunSetup(file) : RunSetupElevated(file);
        if (code == BadPackage)
        {
            throw new InvalidDataException(Lang.T("dotnetSignature"));
        }

        // 3010、1641：装好了，要重启才完全生效；1638：已经有更新的
        if (code is not (0 or 3010 or 1641 or 1638) || !IsInstalled())
        {
            throw new IOException(Lang.T("dotnetFailed", code));
        }
    }

    /// <summary>用管理员权限打开自己，只做 <see cref="RunSetup"/> 这一步</summary>
    private static int RunSetupElevated(string file)
    {
        try
        {
            using var process = Process.Start(new ProcessStartInfo(Program.Self, "--dotnet-setup " + Privilege.Quote(file)) { UseShellExecute = true, Verb = "runas" })!;
            process.WaitForExit();
            return process.ExitCode;
        }
        catch (Win32Exception e) when (e.NativeErrorCode == 1223)
        {
            throw new IOException(Lang.T("dotnetDenied"));
        }
    }

    /// <summary>
    /// 要管理员权限的那一步：把安装包复制进只有管理员能改的新文件夹，在那里核对，再运行。
    /// 校验值自己向微软查，不听调用方的；签名也要是微软的
    /// </summary>
    internal static int RunSetup(string source)
    {
        using var input = OpenPackage(source);
        var hash = input is null ? "" : Hash(input);
        // 下载完到用户点“是”之间，微软可能刚好又发了一版。所以公布过的 8.0 都认，不只认最新的
        var package = input is null ? null
            : FindPackages(new Downloader(Array.Empty<string>(), default).GetText(Releases)).Find(p => string.Equals(p.hash, hash, StringComparison.OrdinalIgnoreCase));
        if (package is null)
        {
            Log.Write(".NET 安装包和微软公布的校验值对不上");
            return BadPackage;
        }

        using var folder = new PrivateFolder();
        var file = folder.File(Path.GetFileName(new Uri(package.url).LocalPath));
        using (var copy = new FileStream(file, FileMode.CreateNew, FileAccess.Write, FileShare.None))
        {
            input!.Position = 0;
            input.CopyTo(copy);
        }

        using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            if (Hash(stream) != hash || !IsSignedByMicrosoft(file))
            {
                Log.Write(".NET 安装包的内容变了，或者签名不是微软的");
                return BadPackage;
            }

            using var process = Process.Start(new ProcessStartInfo(file, "/install /quiet /norestart") { UseShellExecute = false })!;
            process.WaitForExit();
            return process.ExitCode;
        }
    }

    /// <summary>安装包约 56 MB。大得离谱的不要，免得复制时把系统盘填满；是链接也不要</summary>
    internal static FileStream? OpenPackage(string file)
    {
        if ((File.GetAttributes(file) & FileAttributes.ReparsePoint) == 0)
        {
            var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read);
            if (stream.Length <= MaxPackage)
            {
                return stream;
            }

            stream.Dispose();
        }

        return null;
    }

    private static string Hash(Stream stream)
    {
        using var sha = new SHA512Cng();
        return Paths.ToHex(sha.ComputeHash(stream));
    }

    /// <summary>微软公布的发布清单里，各版 8.0 桌面运行时的安装包，最新的在最前</summary>
    internal static List<Package> FindPackages(string releases)
    {
        var index = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 }.Deserialize<ReleaseIndex>(releases);
        var found = (index?.releases ?? new()).Select(r => r?.windowsdesktop).Where(d => d is { version: not null, files: not null } && Regex.IsMatch(d.version, @"^8\.0\.[0-9]{1,3}\z"))
            .OrderByDescending(d => new Version(d!.version))
            .SelectMany(d => d!.files.Where(f => f is { name: "windowsdesktop-runtime-win-x64.exe", url: not null, hash: not null }
                && f.url.StartsWith(Base + d.version + "/", StringComparison.Ordinal) && Regex.IsMatch(f.hash, @"^[0-9A-Fa-f]{128}\z")))
            .ToList();
        return found.Count > 0 ? found : throw new InvalidDataException(Lang.T("dotnetFailed", "releases.json"));
    }

    internal sealed class ReleaseIndex
    {
        public List<Release> releases { get; set; } = new();
    }

    internal sealed class Release
    {
        public Component? windowsdesktop { get; set; }
    }

    internal sealed class Component
    {
        public string version { get; set; } = "";
        public List<Package> files { get; set; } = new();
    }

    internal sealed class Package
    {
        public string name { get; set; } = "";
        public string url { get; set; } = "";
        /// <summary>SHA-512</summary>
        public string hash { get; set; } = "";
    }

    private static bool IsSignedByMicrosoft(string file)
    {
        var info = new WinTrustFileInfo { Size = (uint)Marshal.SizeOf(typeof(WinTrustFileInfo)), Path = file };
        var infoPtr = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WinTrustFileInfo)));
        try
        {
            Marshal.StructureToPtr(info, infoPtr, false);
            // UIChoice 2：不弹窗；UnionChoice 1：查文件
            var data = new WinTrustData { Size = (uint)Marshal.SizeOf(typeof(WinTrustData)), UiChoice = 2, UnionChoice = 1, File = infoPtr };
            var action = new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");
            if (WinVerifyTrust(new IntPtr(-1), ref action, ref data) != 0)
            {
                return false;
            }
        }
        finally
        {
            Marshal.DestroyStructure(infoPtr, typeof(WinTrustFileInfo));
            Marshal.FreeHGlobal(infoPtr);
        }

        using var certificate = X509Certificate.CreateFromSignedFile(file);
        return Regex.IsMatch(certificate.Subject, @"(^|, )O=Microsoft Corporation(,|$)");
    }

    [DllImport("wintrust.dll", CharSet = CharSet.Unicode)]
    private static extern int WinVerifyTrust(IntPtr window, ref Guid action, ref WinTrustData data);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WinTrustFileInfo
    {
        internal uint Size;
        [MarshalAs(UnmanagedType.LPWStr)] internal string Path;
        internal IntPtr Handle;
        internal IntPtr KnownSubject;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WinTrustData
    {
        internal uint Size;
        internal IntPtr PolicyCallback;
        internal IntPtr SipClient;
        internal uint UiChoice;
        internal uint RevocationChecks;
        internal uint UnionChoice;
        internal IntPtr File;
        internal uint StateAction;
        internal IntPtr StateData;
        internal IntPtr UrlReference;
        internal uint ProviderFlags;
        internal uint UiContext;
        internal IntPtr SignatureSettings;
    }
}
