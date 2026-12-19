using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;

namespace BetterGiMcp.Installer;

/// <summary>给用户看的几步，按先后排。文字在 Lang.cs 的 step…</summary>
internal enum Step { DotNet, Download, Verify, Replace }

/// <summary>Unknown：不知道要多久；Percent：百分比；Download：百分比、大小和网速</summary>
internal enum Meter { Unknown, Percent, Download }

/// <param name="Changed">换了几个文件，0 表示已经是最新</param>
/// <param name="Highlights">这一版的亮点，当前界面语言</param>
/// <param name="RestartAi">要不要提醒重启 AI 客户端</param>
internal sealed record InstallResult(string Version, int Changed, IReadOnlyList<string> Highlights, bool RestartAi = false);

internal interface IProgressUi
{
    /// <param name="step">到了哪一步</param>
    /// <param name="text">正在做什么</param>
    /// <param name="meter">进度怎么显示</param>
    void Phase(Step step, string text, Meter meter);
    void Progress(long done, long total);
    /// <summary>BetterGI 还开着时问用户，等他退出。返回 false 表示取消</summary>
    bool WaitForExit();
}

/// <summary>
/// 安装、更新、修复是同一件事：对照清单，把不一样的文件换掉
/// </summary>
internal sealed class Engine(string root, Downloader downloader, IProgressUi ui, CancellationToken cancel)
{
    private readonly string _stage = Path.Combine(root, Paths.Stage);
    private readonly Transaction _transaction = new(root);

    private sealed class Item(Manifest.Entry entry, int index, Manifest.Diff? diff)
    {
        internal Manifest.Entry Entry { get; } = entry;
        internal int Index { get; } = index;
        internal Manifest.Diff? Diff { get; set; } = diff;
        internal long[] Blob => Diff?.blob ?? Entry.blob;
    }

    internal InstallResult Run(int crashAfter = -1)
    {
        Directory.CreateDirectory(root);
        using var mutex = new Mutex(false, "BetterGI-MCP.update." + Paths.ToHex(SHA256.Create().ComputeHash(
            System.Text.Encoding.UTF8.GetBytes(Path.GetFullPath(root).ToLowerInvariant()))).Substring(0, 16));
        try
        {
            if (!mutex.WaitOne(0))
            {
                throw new IOException(Lang.T("alreadyRunning"));
            }
        }
        catch (AbandonedMutexException)
        {
            // 上一个中途退出了，接着用
        }

        try
        {
            return RunLocked(crashAfter);
        }
        finally
        {
            mutex.ReleaseMutex();
        }
    }

    private InstallResult RunLocked(int crashAfter)
    {
        ui.Phase(Step.Download, Lang.T("checking"), Meter.Percent);
        if (File.Exists(Path.Combine(_stage, "journal.txt")) && !ui.WaitForExit())
        {
            throw new OperationCanceledException();
        }

        _transaction.Recover();
        var manifest = downloader.GetManifest();
        if (IsNewer(InstalledVersion(root), manifest.version))
        {
            return new InstallResult(InstalledVersion(root)!, 0, manifest.News);
        }

        var items = Plan(manifest);
        var deletes = FindObsolete(manifest);
        if (items.Count == 0 && deletes.Count == 0)
        {
            _transaction.Clean();
            return new InstallResult(manifest.version, 0, manifest.News);
        }

        Log.Write($"目标 {manifest.version}：写 {items.Count} 个文件（差分 {items.Count(i => i.Diff is not null)} 个），删 {deletes.Count} 个");
        CheckDisk(items);
        Directory.CreateDirectory(Path.Combine(_stage, "new"));
        DownloadAndUnpack(manifest, items);

        cancel.ThrowIfCancellationRequested();
        if (!ui.WaitForExit())
        {
            throw new OperationCanceledException();
        }

        ui.Phase(Step.Replace, Lang.T("replacing"), Meter.Unknown);
        _transaction.Commit(items.Select(i => (i.Entry.path, i.Index)).ToList(), deletes, crashAfter);
        _transaction.Clean();
        Log.Write("完成");
        return new InstallResult(manifest.version, items.Count + deletes.Count, manifest.News);
    }

    private List<Item> Plan(Manifest manifest)
    {
        var items = new List<Item>();
        long done = 0, total = manifest.files.Sum(f => f.size);
        for (var i = 0; i < manifest.files.Count; i++)
        {
            cancel.ThrowIfCancellationRequested();
            var entry = manifest.files[i];
            var hash = Paths.Hash(Paths.Full(root, entry.path));
            ui.Progress(done += entry.size, total);
            // User 里的文件：和以前自带的一样才换，用户改过的留着
            if (hash == entry.sha256 || hash is not null && Paths.IsUser(entry.path) && !entry.known.Contains(hash))
            {
                continue;
            }

            items.Add(new Item(entry, i, entry.diffs.FirstOrDefault(d => d.from == hash)));
        }

        return items;
    }

    private List<string> FindObsolete(Manifest manifest) => manifest.obsolete
        .Where(o => !Paths.IsProtected(o.path) && Paths.Hash(Paths.Full(root, o.path)) is { } hash && o.sha256.Contains(hash))
        .Select(o => o.path).ToList();

    private void CheckDisk(List<Item> items)
    {
        var need = items.Sum(i => i.Blob[2] + i.Entry.size) + (200L << 20);
        var drive = Path.GetPathRoot(Path.GetFullPath(root))!;
        if (drive.StartsWith(@"\\", StringComparison.Ordinal))
        {
            return;
        }

        var free = new DriveInfo(drive).AvailableFreeSpace;
        if (free < need)
        {
            throw new IOException(Lang.T("noSpace", drive, Size(need), Size(free)));
        }
    }

    private void DownloadAndUnpack(Manifest manifest, List<Item> items)
    {
        for (var round = 0; items.Count > 0; round++)
        {
            var dir = Path.Combine(_stage, "dl");
            var segments = Downloader.Plan(manifest, items.Select(i => i.Blob));
            long done = 0, total = segments.Sum(s => s.Length);
            ui.Phase(Step.Download, Lang.T("downloading"), Meter.Download);
            downloader.Fetch(segments, dir, n => ui.Progress(Interlocked.Add(ref done, n), total));

            ui.Phase(Step.Verify, Lang.T("unpacking"), Meter.Percent);
            done = 0;
            total = items.Sum(i => i.Entry.size);
            var bad = new List<Item>();
            Parallel.ForEach(items, new ParallelOptions { MaxDegreeOfParallelism = 4, CancellationToken = cancel }, item =>
            {
                if (!Unpack(item, dir, segments))
                {
                    lock (bad)
                    {
                        bad.Add(item);
                    }
                }

                ui.Progress(Interlocked.Add(ref done, item.Entry.size), total);
            });
            if (bad.Count == 0)
            {
                return;
            }

            Log.Write($"{bad.Count} 个文件校验不对，重新下载：{string.Join("、", bad.Take(5).Select(b => b.Entry.path))}");
            if (round == 2)
            {
                throw new InvalidDataException(Lang.T("badDownload"));
            }

            // 差分用不了就下完整的；完整的也不对，说明下坏了，删掉重下
            foreach (var segment in segments.Where(s => bad.Any(b => b.Blob[0] == s.PackIndex && b.Blob[1] < s.End && b.Blob[1] + b.Blob[2] > s.Start)))
            {
                Paths.DeleteFile(Path.Combine(dir, segment.FileName));
            }

            foreach (var item in bad)
            {
                item.Diff = null;
            }

            items = bad;
        }
    }

    private bool Unpack(Item item, string dir, List<Segment> segments)
    {
        var target = _transaction.NewFile(item.Index);
        try
        {
            if (item.Diff is null)
            {
                using var source = new DeflateStream(new BlobStream(dir, segments, item.Blob), CompressionMode.Decompress);
                return WriteAndHash(source, target) == item.Entry.sha256;
            }

            using (var source = new BlobStream(dir, segments, item.Blob))
            using (var diff = File.Create(target + ".diff"))
            {
                source.CopyTo(diff);
            }

            RunPatch(item, target);
            File.Delete(target + ".diff");
            return Paths.Hash(target) == item.Entry.sha256;
        }
        catch (InvalidDataException)
        {
            return false;
        }
    }

    private static string WriteAndHash(Stream source, string target)
    {
        using var sha = new SHA256Cng();
        using var file = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16);
        var buffer = new byte[128 << 10];
        int read;
        while ((read = source.Read(buffer, 0, buffer.Length)) > 0)
        {
            sha.TransformBlock(buffer, 0, read, null, 0);
            file.Write(buffer, 0, read);
        }

        sha.TransformFinalBlock(buffer, 0, 0);
        return Paths.ToHex(sha.Hash);
    }

    private static readonly object PatchLock = new();

    private void RunPatch(Item item, string target)
    {
        var tool = Path.Combine(_stage, "hpatchz.exe");
        lock (PatchLock)
        {
            if (!File.Exists(tool))
            {
                using var source = typeof(Engine).Assembly.GetManifestResourceStream("hpatchz.exe")!;
                using var file = File.Create(tool);
                source.CopyTo(file);
            }
        }

        // 用相对路径传参，安装目录里有中文也不受影响
        var old = @"..\" + item.Entry.path.Replace('/', '\\');
        var name = @"new\" + item.Index;
        using var process = Process.Start(new ProcessStartInfo(tool, $"-f \"{old}\" {name}.diff {name}")
        {
            WorkingDirectory = _stage, UseShellExecute = false, CreateNoWindow = true,
        })!;
        process.WaitForExit();
        if (process.ExitCode != 0)
        {
            Log.Write($"差分还原失败（{process.ExitCode}）：{item.Entry.path}");
            throw new InvalidDataException("hpatchz");
        }
    }

    internal static string? InstalledVersion(string root)
    {
        var exe = Path.Combine(root, Paths.MainExe);
        return File.Exists(exe) ? FileVersionInfo.GetVersionInfo(exe).ProductVersion : null;
    }

    /// <summary>本机的比清单还新，就不动（GitHub 或下载站有一边还没更新时会遇到）</summary>
    internal static bool IsNewer(string? installed, string target)
    {
        var (a, b) = (Parse(installed), Parse(target));
        return a is not null && b is not null && a.Value.CompareTo(b.Value) > 0;
    }

    private static (Version, long, int)? Parse(string? version)
    {
        var m = System.Text.RegularExpressions.Regex.Match(version ?? "", @"^(\d+\.\d+\.\d+)\+mcp\.(\d{8})(?:\.(\d+))?$");
        return m.Success ? (new Version(m.Groups[1].Value), long.Parse(m.Groups[2].Value), m.Groups[3].Success ? int.Parse(m.Groups[3].Value) : 1) : null;
    }

    internal static string Size(long bytes) => bytes >= 1L << 30 ? $"{bytes / (double)(1L << 30):F1} GB" : $"{Math.Max(1, bytes >> 20)} MB";
}
