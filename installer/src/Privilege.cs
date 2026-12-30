using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;

// 我们自己的 DllImport 只从 System32 加载。不写的话先找程序自己的文件夹，“下载”里被人放了同名 DLL 就会带着管理员权限加载它
[assembly: DefaultDllImportSearchPaths(DllImportSearchPath.System32)]

namespace BetterGiMcp.Installer;

/// <summary>
/// 更新程序用哪种权限干活。平时一律用普通权限动安装文件夹：
/// BetterGI 以管理员身份拉起更新程序时，先换回桌面用户的普通权限再开始。
/// 只有普通权限写不进去的文件夹（比如在 Program Files 里）才用管理员身份，动手前由 <see cref="FolderGuard"/> 检查
/// </summary>
internal static class Privilege
{
    /// <summary>现在是不是管理员权限</summary>
    internal static bool IsElevated { get; } = IsElevatedToken(OpenToken(Process.GetCurrentProcess().Handle));

    /// <summary>
    /// 现在的权限是不是比桌面用户高。关了 UAC 的电脑上，桌面本来就是管理员权限，换不下来，也没有区别。
    /// 找不到桌面时按“高”算
    /// </summary>
    internal static bool IsAboveUser { get; } = IsElevated && !IsShellElevated();

    /// <summary>管理员权限是用户在我们弹的权限框里给的，也就是普通权限写不进那个文件夹</summary>
    internal static bool AskedByUs { get; set; }

    /// <summary>用桌面用户的普通权限重新打开自己</summary>
    /// <param name="wait">等它做完，返回它的退出码；不等就返回 0</param>
    /// <returns>换不了权限时返回 null，由调用方决定怎么办</returns>
    internal static int? RestartAsUser(string[] args, bool wait)
    {
        var token = IntPtr.Zero;
        var environment = IntPtr.Zero;
        try
        {
            token = OpenShellToken(0x018B); // ASSIGN_PRIMARY | DUPLICATE | QUERY | ADJUST_DEFAULT | ADJUST_SESSIONID
            if (token == IntPtr.Zero)
            {
                Log.Write("没能换回普通权限：找不到桌面");
                return null;
            }

            if (!CreateEnvironmentBlock(out environment, token, false))
            {
                throw new Win32Exception();
            }

            var startup = new StartupInfo { Size = Marshal.SizeOf(typeof(StartupInfo)) };
            var command = new StringBuilder(string.Join(" ", new[] { Program.Self }.Concat(args).Select(Quote)));
            // 0x400：环境变量是 Unicode 的
            if (!CreateProcessWithTokenW(token, 0, Program.Self, command, 0x400, environment, Path.GetDirectoryName(Program.Self), ref startup, out var info))
            {
                throw new Win32Exception();
            }

            CloseHandle(info.Thread);
            // 让新窗口能出现在最前面
            AllowSetForegroundWindow(info.ProcessId);
            try
            {
                return !wait ? 0 : WaitForSingleObject(info.Process, -1) == 0 && GetExitCodeProcess(info.Process, out var code) ? code : 1;
            }
            finally
            {
                CloseHandle(info.Process);
            }
        }
        catch (Win32Exception e)
        {
            Log.Write($"没能换回普通权限：{e.Message}");
            return null;
        }
        finally
        {
            DestroyEnvironmentBlock(environment);
            CloseHandle(token);
        }
    }

    /// <summary>按 Windows 的规则给命令行参数加引号</summary>
    internal static string Quote(string arg)
    {
        if (arg.Length > 0 && arg.IndexOfAny(new[] { ' ', '\t', '"' }) < 0)
        {
            return arg;
        }

        var text = new StringBuilder("\"");
        var slashes = 0;
        foreach (var c in arg)
        {
            if (c == '\\')
            {
                slashes++;
                continue;
            }

            // 引号前面的反斜杠要写两遍
            text.Append('\\', c == '"' ? slashes * 2 + 1 : slashes).Append(c);
            slashes = 0;
        }

        return text.Append('\\', slashes * 2).Append('"').ToString();
    }

    private static bool IsShellElevated()
    {
        var token = OpenShellToken(0x0008);
        return token != IntPtr.Zero && IsElevatedToken(token);
    }

    /// <summary>桌面（资源管理器）用的令牌</summary>
    private static IntPtr OpenShellToken(int access)
    {
        GetWindowThreadProcessId(GetShellWindow(), out var id);
        var process = id == 0 ? IntPtr.Zero : OpenProcess(0x1000, false, id);
        try
        {
            return process == IntPtr.Zero ? IntPtr.Zero : OpenToken(process, access);
        }
        finally
        {
            CloseHandle(process);
        }
    }

    private static IntPtr OpenToken(IntPtr process, int access = 0x0008) => OpenProcessToken(process, access, out var token) ? token : IntPtr.Zero;

    private static bool IsElevatedToken(IntPtr token)
    {
        try
        {
            // 20：TokenElevation
            return GetTokenInformation(token, 20, out var elevated, sizeof(int), out _) && elevated != 0;
        }
        finally
        {
            CloseHandle(token);
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct StartupInfo
    {
        internal int Size;
        internal IntPtr Reserved, Desktop, Title;
        internal int X, Y, Width, Height, CharsX, CharsY, Fill, Flags;
        internal short Show, Reserved2Size;
        internal IntPtr Reserved2, Input, Output, Error;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInfo
    {
        internal IntPtr Process, Thread;
        internal int ProcessId, ThreadId;
    }

    /// <summary>WPF 和系统自己加载的 DLL（profapi、dwmapi、d3d9）不归上面的 DefaultDllImportSearchPaths 管，在程序一开始时一起限定。限定不了就算了</summary>
    internal static bool OnlySystemDlls() => SetDefaultDllDirectories(0x800);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetDefaultDllDirectories(int flags);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool OpenProcessToken(IntPtr process, int access, out IntPtr token);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool GetTokenInformation(IntPtr token, int kind, out int value, int size, out int needed);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CreateProcessWithTokenW(IntPtr token, int logon, string program, StringBuilder command, int flags, IntPtr environment,
        string? directory, ref StartupInfo startup, out ProcessInfo info);

    [DllImport("userenv.dll", SetLastError = true)]
    private static extern bool CreateEnvironmentBlock(out IntPtr environment, IntPtr token, bool inherit);

    [DllImport("userenv.dll")]
    private static extern bool DestroyEnvironmentBlock(IntPtr environment);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(int access, bool inherit, int id);

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);

    [DllImport("kernel32.dll")]
    private static extern int WaitForSingleObject(IntPtr handle, int milliseconds);

    [DllImport("kernel32.dll")]
    private static extern bool GetExitCodeProcess(IntPtr process, out int code);

    [DllImport("user32.dll")]
    private static extern IntPtr GetShellWindow();

    [DllImport("user32.dll")]
    private static extern int GetWindowThreadProcessId(IntPtr window, out int process);

    [DllImport("user32.dll")]
    private static extern bool AllowSetForegroundWindow(int process);
}

/// <summary>
/// 用管理员权限动一个文件夹之前，确认别的普通程序改不了它：它和上级、下级文件夹都只有管理员能改，里面也没有指向别处的链接
/// </summary>
internal static class FolderGuard
{
    private const int Write = 0x2 | 0x4, DeleteChild = 0x40, Delete = 0x10000, ChangeOwnerOrRules = 0x40000 | 0x80000, Generic = 0x50000000;

    // 管理员组、系统、TrustedInstaller
    private static readonly string[] Trusted =
        { "S-1-5-32-544", "S-1-5-18", "S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464" };

    private const string CreatorOwner = "S-1-3-0";

    /// <summary>权限不比桌面用户高时什么也不查：那时别的程序本来就能做一样的事</summary>
    internal static void Require(string root)
    {
        if (Privilege.IsAboveUser && Problem(root) is { } problem)
        {
            Log.Write($"不能用管理员权限动 {root}：{problem}");
            throw new IOException(Lang.T(Privilege.AskedByUs ? "unsafeDirMove" : "unsafeDir", root));
        }
    }

    private static string? Problem(string root)
    {
        // 还没有的文件夹，检查它会继承到什么权限：先建出来再看
        var created = !Directory.Exists(root);
        Directory.CreateDirectory(root);
        var problem = FindProblem(root);
        if (created && problem is not null)
        {
            Directory.Delete(root);
        }

        return problem;
    }

    private static string? FindProblem(string root)
    {
        // 能给上级文件夹改名、删除，就能把整个安装文件夹换掉
        for (var up = Directory.GetParent(root); up is not null; up = up.Parent)
        {
            var mask = DeleteChild | ChangeOwnerOrRules | Generic | (up.Parent is null ? 0 : Delete);
            if (IsLink(up) || !IsTrusted(Descriptor(up), mask, false))
            {
                return $"上级文件夹 {up.FullName}";
            }
        }

        var folders = new Stack<DirectoryInfo>(new[] { new DirectoryInfo(root) });
        while (folders.Count > 0)
        {
            var folder = folders.Pop();
            if (IsLink(folder) || !IsTrusted(Descriptor(folder), Write | DeleteChild | Delete | ChangeOwnerOrRules | Generic, true))
            {
                return folder.FullName;
            }

            // 文件也可能是链接，那一头不一定只有管理员能改
            if (folder.EnumerateFiles().FirstOrDefault(IsLink) is { } link)
            {
                return link.FullName;
            }

            foreach (var sub in folder.EnumerateDirectories())
            {
                // BetterGI 把内置浏览器的数据文件夹对所有人放开。更新程序从不碰它，见 Paths.IsSafeRelative
                if (!string.Equals(sub.FullName, Path.Combine(root, Paths.BrowserData), StringComparison.OrdinalIgnoreCase))
                {
                    folders.Push(sub);
                }
            }
        }

        return null;
    }

    private static bool IsLink(FileSystemInfo item) => (item.Attributes & FileAttributes.ReparsePoint) != 0;

    private static RawSecurityDescriptor Descriptor(DirectoryInfo folder) =>
        new(folder.GetAccessControl(AccessControlSections.Owner | AccessControlSections.Access).GetSecurityDescriptorBinaryForm(), 0);

    /// <summary>除了管理员和系统，有没有人拿得到 mask 里的任何一种权限。没有访问规则等于谁都能改</summary>
    /// <param name="inherited">只传给下级、对它自己不生效的规则也算</param>
    internal static bool IsTrusted(RawSecurityDescriptor descriptor, int mask, bool inherited)
    {
        if (descriptor.Owner is null || !Trusted.Contains(descriptor.Owner.Value) || descriptor.DiscretionaryAcl is null)
        {
            return false;
        }

        return descriptor.DiscretionaryAcl.Cast<GenericAce>().All(ace =>
        {
            if (ace is not QualifiedAce { AceQualifier: AceQualifier.AccessAllowed } allow || (allow.AccessMask & mask) == 0)
            {
                return true;
            }

            var who = allow.SecurityIdentifier.Value;
            // “创建者”只对以后新建的东西生效，而新建的都是我们自己的
            return Trusted.Contains(who) || (ace.AceFlags & AceFlags.InheritOnly) != 0 && (!inherited || who == CreatorOwner);
        });
    }
}

/// <summary>
/// 每次新建的随机文件夹，放要运行的程序，用完删掉。有管理员权限时建在 ProgramData 里，只有管理员能进
/// </summary>
internal sealed class PrivateFolder : IDisposable
{
    private readonly string _path;

    internal PrivateFolder()
    {
        var name = "BetterGI-MCP-" + Guid.NewGuid().ToString("N");
        if (!Privilege.IsElevated)
        {
            _path = Path.Combine(Path.GetTempPath(), name);
            Directory.CreateDirectory(_path);
            return;
        }

        // 不能放临时文件夹：那里归用户管，别的程序能把整个文件夹换掉
        _path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), name);
        var security = new DirectorySecurity();
        security.SetSecurityDescriptorSddlForm("O:BAG:BAD:P(A;OICI;FA;;;BA)(A;OICI;FA;;;SY)");
        // 建的时候就带着权限，没有先开放、后收紧的空档
        Directory.CreateDirectory(_path, security);
    }

    internal string File(string name) => Path.Combine(_path, name);

    /// <summary>里面的程序还要接着运行，删不了：有管理员权限时让 Windows 下次重启时删，没有就留在用户的临时文件夹里</summary>
    internal void DeleteOnReboot(string file)
    {
        MoveFileEx(file, null, 4);
        MoveFileEx(_path, null, 4);
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern bool MoveFileEx(string from, string? to, int flags);

    public void Dispose()
    {
        try
        {
            Directory.Delete(_path, true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Log.Write($"临时文件夹没删掉：{e.Message}");
        }
    }
}
