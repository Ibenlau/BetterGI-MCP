using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace BetterGiMcp.Installer;

/// <summary>
/// 窗口的样子。按钮、输入框的样式和深浅配色直接用设置窗口、切号窗口那两份文件（panel-styles.xaml、panel-dark.json），编译时嵌进来
/// </summary>
internal static class Ui
{
    private static readonly Dictionary<string, string>? Dark = IsDark() ? new JavaScriptSerializer().Deserialize<Dictionary<string, string>>(Read("panel-dark.json")) : null;

    internal static Window Load(string name, string title)
    {
        var xaml = Read(name).Replace("<!-- panel-styles.xaml -->", Read("panel-styles.xaml")).Replace("<!-- ask.xaml -->", Read("ask.xaml"));
        var window = (Window)XamlReader.Parse(Colors(xaml));
        window.Title = title;
        window.Icon = AppIcon(32);
        window.SourceInitialized += (_, _) =>
        {
            var on = 1;
            if (Dark is not null)
            {
                // 标题栏也变深。Windows 10 2004 之前没有这个设置，失败就还是浅色
                DwmSetWindowAttribute(new WindowInteropHelper(window).Handle, 20, ref on, sizeof(int));
            }
        };
        return window;
    }

    /// <summary>参数写浅色的颜色，深色模式下换成对应的</summary>
    internal static Brush Brush(string color) => (Brush)new BrushConverter().ConvertFromString(Colors(color))!;

    /// <summary>程序图标，按要的大小取，高分屏上也清楚</summary>
    internal static ImageSource? AppIcon(int size)
    {
        // 32512 是编译器给程序图标的固定编号
        var icon = LoadImage(GetModuleHandle(null), new IntPtr(32512), 1, size, size, 0);
        if (icon == IntPtr.Zero)
        {
            return null;
        }

        var image = Imaging.CreateBitmapSourceFromHIcon(icon, Int32Rect.Empty, BitmapSizeOptions.FromEmptyOptions());
        DestroyIcon(icon);
        return image;
    }

    private static string Colors(string text) => Dark is null ? text
        : Regex.Replace(text, @"#([0-9A-F]{8}|[0-9A-F]{6})\b", m => Dark.TryGetValue(m.Value, out var dark) ? dark : m.Value);

    private static string Read(string name)
    {
        using var reader = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream(name)!);
        return reader.ReadToEnd();
    }

    private static bool IsDark()
    {
        // 环境变量只给截图和测试用
        if (Environment.GetEnvironmentVariable("BGI_MCP_THEME") is { Length: > 0 } theme)
        {
            return theme == "dark";
        }

        return Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1) is 0;
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr GetModuleHandle(string? name);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr LoadImage(IntPtr module, IntPtr name, uint type, int width, int height, uint flags);

    [DllImport("user32.dll")]
    private static extern bool DestroyIcon(IntPtr icon);
}
