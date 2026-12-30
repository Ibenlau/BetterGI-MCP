using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;

namespace BetterGiMcp.Installer;

/// <summary>
/// 写快捷方式。不用 WScript.Shell：它按系统代码页存路径，英文、繁中系统上装在 D:\游戏 会建不成，é 会悄悄变成 e，指向不存在的位置
/// </summary>
internal static class Shortcut
{
    internal static void Write(string link, string target, string folder)
    {
        var shell = (IShellLinkW)new ShellLink();
        shell.SetPath(target);
        shell.SetWorkingDirectory(folder);
        ((IPersistFile)shell).Save(link, true);
    }

    /// <summary>快捷方式指向哪，给测试核对用</summary>
    internal static string Read(string link)
    {
        var shell = (IShellLinkW)new ShellLink();
        ((IPersistFile)shell).Load(link, 0);
        var path = new StringBuilder(1024);
        shell.GetPath(path, path.Capacity, IntPtr.Zero, 4); // 4：原样给出，不替换
        return path.ToString();
    }

    [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
    private class ShellLink
    {
    }

    /// <summary>按顺序列到 SetPath 为止，用不到的参数从简，顺序不能动</summary>
    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellLinkW
    {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int size, IntPtr data, int flags);
        void GetIDList(out IntPtr list);
        void SetIDList(IntPtr list);
        void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder text, int size);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string text);
        void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder folder, int size);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string folder);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder text, int size);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string text);
        void GetHotkey(out short key);
        void SetHotkey(short key);
        void GetShowCmd(out int show);
        void SetShowCmd(int show);
        void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int size, out int index);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, int reserved);
        void Resolve(IntPtr window, int flags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
    }
}
