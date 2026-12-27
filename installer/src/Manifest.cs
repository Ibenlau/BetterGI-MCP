using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace BetterGiMcp.Installer;

/// <summary>
/// 一版的文件清单，由 release/online.mjs 生成。文件内容压缩后放在几个大包里，清单记着各自在哪一段
/// </summary>
internal sealed class Manifest
{
    public int format { get; set; }
    public string version { get; set; } = "";
    public List<Pack> packs { get; set; } = new();
    public List<Entry> files { get; set; } = new();
    /// <summary>以前的版本有、这一版没有的文件</summary>
    public List<Obsolete> obsolete { get; set; } = new();
    /// <summary>这一版的亮点，按语言分，更新完给用户看。没有也行</summary>
    public Dictionary<string, List<string>> highlights { get; set; } = new();

    internal IReadOnlyList<string> News => highlights.TryGetValue(Lang.Name, out var list) ? list : new List<string>();

    internal sealed class Pack
    {
        public string name { get; set; } = "";
        /// <summary>这个包随哪个 GitHub Release 发布</summary>
        public string tag { get; set; } = "";
        public long size { get; set; }
    }

    internal sealed class Entry
    {
        public string path { get; set; } = "";
        public long size { get; set; }
        public string sha256 { get; set; } = "";
        /// <summary>完整内容（deflate 压缩）：第几个包、起点、长度</summary>
        public long[] blob { get; set; } = Array.Empty<long>();
        /// <summary>从以前的版本升上来用的差分</summary>
        public List<Diff> diffs { get; set; } = new();
        /// <summary>只有 User 里的文件有：以前各版自带的内容。本机的和其中一个相同，说明用户没改过</summary>
        public List<string> known { get; set; } = new();
    }

    internal sealed class Diff
    {
        public string from { get; set; } = "";
        public long[] blob { get; set; } = Array.Empty<long>();
    }

    internal sealed class Obsolete
    {
        public string path { get; set; } = "";
        public List<string> sha256 { get; set; } = new();
    }

    /// <summary>包名会拼进下载地址和暂存文件名，标签会拼进 GitHub 的地址，只认 release/online.mjs 生成的写法</summary>
    private static readonly Regex PackName = new(@"^pack-[0-9]+\.[0-9]+\.[0-9]+-mcp\.[0-9]{8}(\.[0-9]+)?\.bin\z");

    private static readonly Regex PackTag = new(@"^v[0-9]+\.[0-9]+\.[0-9]+\+mcp\.[0-9]{8}(\.[0-9]+)?\z");

    private static readonly Regex Sha256 = new(@"^[0-9a-f]{64}\z");

    internal static Manifest Parse(string json)
    {
        try
        {
            var manifest = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 }.Deserialize<Manifest>(json);
            if (manifest.IsValid())
            {
                return manifest;
            }
        }
        catch (Exception e)
        {
            // 不是 JSON、该是数字的地方写了字、该有内容的是 null：抛出来的类型各不一样，都算清单不对
            Log.Write(e.Message);
        }

        throw new InvalidDataException(Lang.T("badManifest"));
    }

    /// <summary>每一项都查到：JSON 里写的 null 会顶掉上面的默认值，不在这里碰一下，就要到换文件时才出错</summary>
    private bool IsValid()
    {
        var paths = files.Select(f => f.path).Concat(obsolete.Select(o => o.path)).ToList();
        return format == 1 && files.Count > 0 && Versions.IsValid(version)
            && packs.All(p => PackName.IsMatch(p.name) && PackTag.IsMatch(p.tag) && p.size > 0)
            && paths.All(p => Paths.IsSafeRelative(p) && !Paths.IsLocalData(p))
            // Windows 不分大小写。同一个文件写两次，或者又写又删，会换到一半出错
            && paths.Distinct(StringComparer.OrdinalIgnoreCase).Count() == paths.Count
            && files.All(f => f.size >= 0 && IsInPack(f.blob) && f.diffs.All(d => IsInPack(d.blob)))
            && highlights.Values.All(lines => !lines.Contains(null!))
            && files.SelectMany(f => f.known.Concat(f.diffs.Select(d => d.from)).Concat(new[] { f.sha256 })).Concat(obsolete.SelectMany(o => o.sha256)).All(Sha256.IsMatch);
    }

    private bool IsInPack(long[] blob) => blob.Length == 3 && blob[0] >= 0 && blob[0] < packs.Count && blob[1] >= 0 && blob[2] > 0
        && blob[1] <= packs[(int)blob[0]].size - blob[2];
}

/// <summary>版本号：“官方版本+mcp.8 位日期”，同一天再发一版末尾加 .2</summary>
internal static class Versions
{
    internal static bool IsValid(string? version) => Parse(version) is not null;

    /// <summary>a 比 b 新。有一个认不出来就算不是</summary>
    internal static bool IsNewer(string? a, string? b) => Parse(a) is { } x && Parse(b) is { } y && x.CompareTo(y) > 0;

    private static (Version, long, int)? Parse(string? version)
    {
        var m = Regex.Match(version ?? "", @"^([0-9]+\.[0-9]+\.[0-9]+)\+mcp\.([0-9]{8})(?:\.([0-9]{1,4}))?\z");
        return m.Success ? (new Version(m.Groups[1].Value), long.Parse(m.Groups[2].Value), m.Groups[3].Success ? int.Parse(m.Groups[3].Value) : 1) : null;
    }
}

/// <summary>
/// 路径规则：哪些能写、哪些永远不动
/// </summary>
internal static class Paths
{
    internal const string MainExe = "BetterGI.exe";
    /// <summary>AI 客户端用它跑 MCP 服务端，它开着就说明接着 AI 客户端</summary>
    internal const string NodeExe = "BGI_MCP/node/node.exe";
    internal const string UpdaterExe = "BetterGI-MCP.update.exe";
    internal const string Sums = "SHA256SUMS.txt";
    /// <summary>下载、备份用的临时文件夹，放在安装目录里，这样替换文件只是改名</summary>
    internal const string Stage = ".bgimcp-update";

    /// <summary>BetterGI 内置浏览器的数据，谁都能改，更新程序从不碰</summary>
    internal const string BrowserData = "WebView2Data";

    /// <summary>Windows 的设备名，带扩展名也算：CON、nul.txt、COM1.a.b</summary>
    private static readonly Regex DeviceName = new(@"^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[0-9¹²³]) *(?:\.|\z)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    internal static bool IsSafeRelative(string path) =>
        path.Length > 0 && !path.Any(char.IsControl) && path.IndexOfAny(new[] { '\\', ':', '*', '?', '"', '<', '>', '|' }) < 0
        && path.Split('/').All(s => s.Length > 0 && s.Trim(' ', '.').Length > 0 && !s.EndsWith(".") && !s.EndsWith(" ") && !DeviceName.IsMatch(s))
        && !IsIn(path, Stage) && !IsIn(path, BrowserData);

    /// <summary>在这个文件夹里，或者就叫这个名字</summary>
    private static bool IsIn(string path, string folder) => path.StartsWith(folder, StringComparison.OrdinalIgnoreCase) && (path.Length == folder.Length || path[folder.Length] == '/');

    internal static bool IsUser(string path) => IsIn(path, "User");

    /// <summary>存过的账号，和脚本订阅源（里面有加密过的令牌）。发布包里不会有，清单里出现就是不对</summary>
    internal static bool IsLocalData(string path) => IsIn(path, "BGI_MCP/accounts/data") || IsIn(path, "BGI_MCP/share/data");

    /// <summary>用户自己的东西。更新、回滚、卸载都不删</summary>
    internal static bool IsProtected(string path) => IsUser(path) || IsLocalData(path);

    /// <summary>这一版装了哪些文件，看安装文件夹里的 SHA256SUMS.txt。没装过就是空的</summary>
    internal static List<string> Installed(string root)
    {
        var sums = Path.Combine(root, Sums);
        return !File.Exists(sums) ? new List<string>()
            : File.ReadAllLines(sums).Where(l => l.Length > 66).Select(l => l.Substring(66)).Where(IsSafeRelative).ToList();
    }

    internal static string Full(string root, string rel) => Path.Combine(root, rel.Replace('/', '\\'));

    internal static string? Hash(string file)
    {
        if (!File.Exists(file))
        {
            return null;
        }

        using var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 20, FileOptions.SequentialScan);
        using var sha = new SHA256Cng();
        return ToHex(sha.ComputeHash(stream));
    }

    internal static string ToHex(byte[] bytes) => BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();

    internal static void DeleteFile(string file)
    {
        if (File.Exists(file))
        {
            File.SetAttributes(file, FileAttributes.Normal);
            File.Delete(file);
        }
    }

    /// <summary>删不掉也不要紧的临时文件：多占点地方，下次再清</summary>
    internal static void TryDelete(string file)
    {
        try
        {
            DeleteFile(file);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Log.Write($"还在用，下次再清：{Path.GetFileName(file)}");
        }
    }

    /// <summary>从文件所在文件夹往上，把空了的删掉，到安装目录为止</summary>
    internal static void RemoveEmptyParents(string root, string rel)
    {
        for (var dir = Path.GetDirectoryName(Full(root, rel)); dir is not null && dir.Length > root.Length; dir = Path.GetDirectoryName(dir))
        {
            if (!Directory.Exists(dir))
            {
                continue;
            }

            if (Directory.EnumerateFileSystemEntries(dir).Any())
            {
                return;
            }

            try
            {
                Directory.Delete(dir);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                // 空文件夹有没有删掉不要紧
                return;
            }
        }
    }
}
