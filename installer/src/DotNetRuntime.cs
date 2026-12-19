using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace BetterGiMcp.Installer;

/// <summary>
/// BetterGI 要的 .NET 8 桌面运行时：没有就从微软官网下载安装，核对过微软的数字签名才运行
/// </summary>
internal static class DotNetRuntime
{
    private const string Base = "https://builds.dotnet.microsoft.com/dotnet/WindowsDesktop/";
    private static readonly string[] Frameworks = { "Microsoft.NETCore.App", "Microsoft.WindowsDesktop.App" };

    internal static bool IsInstalled()
    {
        return Roots().Any(root => Frameworks.All(f =>
        {
            var dir = Path.Combine(root, "shared", f);
            return Directory.Exists(dir) && Directory.EnumerateDirectories(dir, "8.0.*").Any();
        }));
    }

    /// <summary>装了哪些 .NET 8 桌面运行时，写进诊断报告</summary>
    internal static IEnumerable<string> Versions() => Roots().Select(root => Path.Combine(root, "shared", Frameworks[1])).Where(Directory.Exists)
        .SelectMany(dir => Directory.EnumerateDirectories(dir, "8.0.*")).Select(Path.GetFileName).Distinct();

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

    internal static void Install(Downloader downloader, IProgressUi ui)
    {
        ui.Phase(Step.DotNet, Lang.T("dotnetDownload"), Meter.Download);
        var dir = Path.Combine(Path.GetTempPath(), "BetterGI-MCP-dotnet");
        Directory.CreateDirectory(dir);
        var version = downloader.GetText(Base + "8.0/latest.version").Trim();
        if (!Regex.IsMatch(version, @"^8\.0\.\d{1,3}$"))
        {
            throw new InvalidDataException(Lang.T("dotnetFailed", version));
        }

        var name = $"windowsdesktop-runtime-{version}-win-x64.exe";
        var file = Path.Combine(dir, name);
        downloader.FetchFile($"{Base}{version}/{name}", file, ui.Progress);

        // 核对签名到启动之间占着文件，不让别的程序换掉它
        using (new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            if (!IsSignedByMicrosoft(file))
            {
                throw new InvalidDataException(Lang.T("dotnetSignature"));
            }

            ui.Phase(Step.DotNet, Lang.T("dotnetInstall"), Meter.Unknown);
            Log.Write($"安装 {name}");
            int code;
            try
            {
                using var process = Process.Start(new ProcessStartInfo(file, "/install /quiet /norestart") { UseShellExecute = true, Verb = "runas" })!;
                process.WaitForExit();
                code = process.ExitCode;
            }
            catch (Win32Exception e) when (e.NativeErrorCode == 1223)
            {
                throw new IOException(Lang.T("dotnetDenied"));
            }

            // 3010、1641：装好了，要重启才完全生效；1638：已经有更新的
            if (code is not (0 or 3010 or 1641 or 1638) || !IsInstalled())
            {
                throw new IOException(Lang.T("dotnetFailed", code));
            }
        }

        File.Delete(file);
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

        return Regex.IsMatch(X509Certificate.CreateFromSignedFile(file).Subject, @"(^|, )O=Microsoft Corporation(,|$)");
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
