using System;
using System.IO;
using System.Runtime.InteropServices;

namespace BetterGiMcp.Installer;

/// <summary>
/// 资源管理器样式的选文件夹窗口。.NET Framework 自带的只有老式的树形窗口，所以直接用系统的
/// </summary>
internal static class FolderPicker
{
    private const uint PickFolders = 0x20, ForceFileSystem = 0x40, NoChangeDir = 0x8;
    private const uint FileSystemPath = 0x80058000;

    /// <returns>没选就是 null</returns>
    internal static string? Show(IntPtr owner, string title, string start)
    {
        var dialog = (IFileDialog)new FileOpenDialog();
        try
        {
            dialog.SetOptions(PickFolders | ForceFileSystem | NoChangeDir);
            dialog.SetTitle(title);
            if (Existing(start) is { } dir)
            {
                var id = typeof(IShellItem).GUID;
                if (SHCreateItemFromParsingName(dir, IntPtr.Zero, ref id, out var item) == 0)
                {
                    dialog.SetFolder(item);
                }
            }

            if (dialog.Show(owner) != 0)
            {
                return null;
            }

            dialog.GetResult(out var result);
            result.GetDisplayName(FileSystemPath, out var path);
            return path;
        }
        finally
        {
            Marshal.FinalReleaseComObject(dialog);
        }
    }

    /// <summary>文件夹可能还没建，从最近的一层打开</summary>
    private static string? Existing(string path)
    {
        try
        {
            for (var dir = Path.GetFullPath(path); dir is not null; dir = Path.GetDirectoryName(dir))
            {
                if (Directory.Exists(dir))
                {
                    return dir;
                }
            }
        }
        catch (Exception e) when (e is ArgumentException or NotSupportedException or IOException)
        {
            // 输入框里写的不是路径
        }

        return null;
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SHCreateItemFromParsingName(string path, IntPtr context, ref Guid id, out IShellItem item);

    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
    private class FileOpenDialog;

    // 方法的顺序就是系统接口里的顺序，用不到的也要占位
    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileDialog
    {
        [PreserveSig] int Show(IntPtr owner);
        void SetFileTypes(uint count, IntPtr types);
        void SetFileTypeIndex(uint index);
        void GetFileTypeIndex(out uint index);
        void Advise(IntPtr events, out uint cookie);
        void Unadvise(uint cookie);
        void SetOptions(uint options);
        void GetOptions(out uint options);
        void SetDefaultFolder(IShellItem item);
        void SetFolder(IShellItem item);
        void GetFolder(out IShellItem item);
        void GetCurrentSelection(out IShellItem item);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
        void GetResult(out IShellItem item);
    }

    [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem
    {
        void BindToHandler(IntPtr context, ref Guid handler, ref Guid id, out IntPtr result);
        void GetParent(out IShellItem parent);
        void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name);
    }
}
