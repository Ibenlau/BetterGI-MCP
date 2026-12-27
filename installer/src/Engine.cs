using System;
using System.Collections.Generic;
using System.ComponentModel;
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
/// <param name="OneSided">没有要换的，但两个下载来源只读到一个，另一个可能有更新的版本</param>
/// <param name="Reused">从电脑上已有的 BetterGI 复用了多少，给用户看的一句话。没有就是空的</param>
/// <param name="Registered">快捷方式和卸载登记写成功了。文件已经装好，所以没写成功也不算失败</param>
internal sealed record InstallResult(string Version, int Changed, IReadOnlyList<string> Highlights, bool OneSided = false, bool RestartAi = false, bool Registered = true,
    string Reused = "");

/// <summary>没做成。State 是安装文件夹现在的样子，按它告诉用户还能不能用</summary>
internal sealed class FolderException(FolderState state, Exception inner) : Exception(inner.Message, inner)
{
    internal FolderState State { get; } = state;
}

internal interface IProgressUi
{
    /// <param name="step">到了哪一步</param>
    /// <param name="text">正在做什么</param>
    /// <param name="meter">进度怎么显示</param>
    void Phase(Step step, string text, Meter meter);
    void Progress(long done, long total);
    /// <summary>BetterGI 还开着时问用户，等他退出。返回 false 表示取消。不替用户关：可能正在录制，关了会丢</summary>
    bool WaitForExit();
}

/// <summary>
/// 安装、更新、修复是同一件事：对照清单，把不一样的文件换掉
/// </summary>
/// <param name="findSeeds">找电脑上已有的 BetterGI，见 <see cref="Seeds"/>。有文件要换时才去找</param>
internal sealed class Engine(string root, Downloader downloader, IProgressUi ui, Func<IReadOnlyList<string>> findSeeds, CancellationToken cancel)
{
    private readonly string _stage = Path.Combine(root, Paths.Stage);
    private readonly Transaction _transaction = new(root);

    private sealed class Item(Manifest.Entry entry, int index, string? was, Manifest.Diff? diff)
    {
        internal Manifest.Entry Entry { get; } = entry;
        internal int Index { get; } = index;
        /// <summary>本机现在那份的哈希，没有就是 null</summary>
        internal string? Was { get; } = was;
        internal Manifest.Diff? Diff { get; set; } = diff;
        internal long[] Blob => Diff?.blob ?? Entry.blob;
    }

    internal InstallResult Run(int crashAfter = -1)
    {
        FolderGuard.Require(root);
        Directory.CreateDirectory(root);
        return Exclusive(root, () =>
        {
            try
            {
                return RunLocked(crashAfter);
            }
            catch (Exception e) when (e is not OperationCanceledException || _transaction.State != FolderState.Untouched)
            {
                // 几个文件同时做时，错误外面会包一层，里面那个才说得清是怎么回事
                throw new FolderException(_transaction.State, (e as AggregateException)?.Flatten().InnerExceptions[0] ?? e);
            }
        });
    }

    /// <summary>同一个文件夹，同时只让一个窗口安装、更新或卸载。Global\：切换用户、远程桌面里打开的也算</summary>
    internal static T Exclusive<T>(string root, Func<T> work)
    {
        var name = @"Global\BetterGI-MCP.update." + Paths.ToHex(SHA256.Create().ComputeHash(
            System.Text.Encoding.UTF8.GetBytes(Path.GetFullPath(root).ToLowerInvariant()))).Substring(0, 16);
        Mutex mutex;
        try
        {
            mutex = new Mutex(false, name);
        }
        catch (UnauthorizedAccessException)
        {
            // 另一个是用管理员权限，或者别的用户打开的
            throw new IOException(Lang.T("alreadyRunning"));
        }

        using (mutex)
        {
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
                return work();
            }
            finally
            {
                mutex.ReleaseMutex();
            }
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
        var installed = InstalledVersion(root);
        if (Versions.IsNewer(installed, manifest.version))
        {
            // 新旧混着又没有这一版的清单，修不了，不能说成“已是最新”
            if (_transaction.IsBroken)
            {
                throw new IOException(Lang.T("oldManifest", manifest.version));
            }

            return new InstallResult(installed!, 0, manifest.News, downloader.MissedSource);
        }

        // 清单比更新程序自己还旧，说明两边都还没换上新版，或者有人拿旧清单来顶替。不往回装
        if (Versions.IsNewer(FileVersionInfo.GetVersionInfo(Program.Self).ProductVersion, manifest.version))
        {
            throw new IOException(Lang.T("oldManifest", manifest.version));
        }

        var items = Plan(manifest);
        var deletes = FindObsolete(manifest);
        if (items.Count == 0 && deletes.Count == 0)
        {
            _transaction.MarkWhole();
            _transaction.Clean();
            return new InstallResult(manifest.version, 0, manifest.News, downloader.MissedSource);
        }

        Log.Write($"目标 {manifest.version}：写 {items.Count} 个文件（差分 {items.Count(i => i.Diff is not null)} 个），删 {deletes.Count} 个");
        var todo = items.Except(FindReady(items)).ToList();
        // 不管是借来的还是下载的，都要在暂存区放一份
        CheckDisk(todo.Sum(i => i.Entry.size));
        var (missing, reused) = todo.Count == 0 ? (todo, "") : Reuse(manifest, todo);
        if (missing.Count > 0)
        {
            DownloadAndUnpack(manifest, missing, reused);
        }

        cancel.ThrowIfCancellationRequested();
        if (!ui.WaitForExit())
        {
            throw new OperationCanceledException();
        }

        ui.Phase(Step.Replace, Lang.T("replacing"), Meter.Unknown);
        var kept = _transaction.Commit(items.Select(i => new NewContent(i.Entry.path, i.Index, i.Was, i.Entry.sha256)).ToList(), deletes, crashAfter);
        _transaction.Clean();
        Log.Write("完成");
        return new InstallResult(manifest.version, items.Count - kept + deletes.Count, manifest.News, Reused: reused);
    }

    private List<Item> Plan(Manifest manifest)
    {
        var items = new List<Item>();
        // 自带的 User 文件，上一版装过、现在没有了，就是用户自己删的，不再补。User 整个没了的按重新装处理
        var before = new HashSet<string>(Directory.Exists(Path.Combine(root, "User")) ? Paths.Installed(root).Where(Paths.IsUser) : Array.Empty<string>(),
            StringComparer.OrdinalIgnoreCase);
        long done = 0, total = manifest.files.Sum(f => f.size);
        for (var i = 0; i < manifest.files.Count; i++)
        {
            cancel.ThrowIfCancellationRequested();
            var entry = manifest.files[i];
            var hash = Paths.Hash(Paths.Full(root, entry.path));
            ui.Progress(done += entry.size, total);
            // User 里的文件：和以前自带的一样才换，用户改过的、删掉的都照他的
            if (hash == entry.sha256 || Paths.IsUser(entry.path) && (hash is null ? before.Contains(entry.path) : !entry.known.Contains(hash)))
            {
                continue;
            }

            items.Add(new Item(entry, i, hash, entry.diffs.FirstOrDefault(d => d.from == hash)));
        }

        return items;
    }

    private List<string> FindObsolete(Manifest manifest) => manifest.obsolete
        .Where(o => !Paths.IsProtected(o.path) && Paths.Hash(Paths.Full(root, o.path)) is { } hash && o.sha256.Contains(hash))
        .Select(o => o.path).ToList();

    /// <summary>上次解压好、没来得及换上的，内容对就接着用，不用再下载。别的删掉，腾出地方</summary>
    private List<Item> FindReady(List<Item> items)
    {
        var wanted = items.ToDictionary(i => i.Index.ToString());
        var ready = new List<Item>();
        foreach (var file in Directory.CreateDirectory(Path.Combine(_stage, "new")).GetFiles())
        {
            cancel.ThrowIfCancellationRequested();
            if (wanted.TryGetValue(file.Name, out var item) && file.Length == item.Entry.size && Paths.Hash(file.FullName) == item.Entry.sha256)
            {
                ready.Add(item);
            }
            else
            {
                Paths.TryDelete(file.FullName);
            }
        }

        return ready;
    }

    private void CheckDisk(long bytes)
    {
        var need = bytes + (200L << 20);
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

    /// <summary>电脑上已有的 BetterGI 里有一模一样的文件，就复制到暂存区</summary>
    /// <returns>还要下载的，和给用户看的一句话</returns>
    private (List<Item> Missing, string Text) Reuse(Manifest manifest, List<Item> items)
    {
        var seeds = findSeeds();
        if (seeds.Count == 0)
        {
            return (items, "");
        }

        ui.Phase(Step.Download, Lang.T("reusing"), Meter.Percent);
        var missing = new List<Item>();
        long done = 0, total = items.Sum(i => i.Entry.size);
        Parallel.ForEach(items, new ParallelOptions { MaxDegreeOfParallelism = 4, CancellationToken = cancel }, item =>
        {
            if (!seeds.Any(seed => Seeds.TryCopy(seed, item.Entry, _transaction.NewFile(item.Index), cancel)))
            {
                lock (missing)
                {
                    missing.Add(item);
                }
            }

            ui.Progress(Interlocked.Add(ref done, item.Entry.size), total);
        });
        if (missing.Count == items.Count)
        {
            Log.Write("已有的 BetterGI 里没有能复用的文件");
            return (items, "");
        }

        // 按真的要发的请求算，不拿文件大小充数
        long Bytes(List<Item> list) => Downloader.Plan(manifest, list.Select(i => i.Blob)).Sum(s => s.Length);
        var saved = Bytes(items) - Bytes(missing);
        var text = Lang.T("reused", items.Count - missing.Count, saved >= 1 << 20 ? Size(saved) : $"{saved >> 10} KB");
        Log.Write(text);
        return (missing, text);
    }

    private void DownloadAndUnpack(Manifest manifest, List<Item> items, string reused)
    {
        // 没有差分要还原就不释放补丁工具：有的杀毒软件见到陌生的程序会拦
        using var tools = items.Any(i => i.Diff is not null) ? new PrivateFolder() : null;
        using var patcher = tools is null ? null : OpenPatcher(tools.File("hpatchz.exe"));
        if (patcher is null)
        {
            items.ForEach(i => i.Diff = null);
        }

        var dir = Path.Combine(_stage, "dl");
        for (var round = 0; ; round++)
        {
            var segments = Downloader.Plan(manifest, items.Select(i => i.Blob));
            var kept = Downloader.Tidy(segments, dir);
            CheckDisk(segments.Sum(s => s.Length) - kept + items.Sum(i => i.Entry.size));
            long done = 0, total = segments.Sum(s => s.Length);
            ui.Phase(Step.Download, (Lang.T("downloading") + " " + reused).TrimEnd(), Meter.Download);
            downloader.Fetch(segments, dir, n => ui.Progress(Interlocked.Add(ref done, n), total));

            ui.Phase(Step.Verify, Lang.T("unpacking"), Meter.Percent);
            done = 0;
            total = items.Sum(i => i.Entry.size);
            var bad = new List<Item>();
            Parallel.ForEach(items, new ParallelOptions { MaxDegreeOfParallelism = 4, CancellationToken = cancel }, item =>
            {
                if (!Unpack(item, dir, segments, patcher?.Name))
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
                // 要的都在 new 里了。等用户关掉 BetterGI 可能要很久，不占着这几百 MB
                Downloader.Tidy(Array.Empty<Segment>(), dir);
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

    private bool Unpack(Item item, string dir, List<Segment> segments, string? patcher)
    {
        var target = _transaction.NewFile(item.Index);
        if (item.Diff is null)
        {
            try
            {
                using var source = new DeflateStream(new BlobStream(dir, segments, item.Blob), CompressionMode.Decompress);
                return WriteAndHash(source, target, item.Entry.size, cancel) == item.Entry.sha256;
            }
            catch (InvalidDataException)
            {
                return false;
            }
        }

        var patch = target + ".diff";
        try
        {
            using (var source = new BlobStream(dir, segments, item.Blob))
            using (var diff = File.Create(patch))
            {
                source.CopyTo(diff);
            }

            RunPatch(patcher!, item);
            using (var written = new FileStream(target, FileMode.Open, FileAccess.Write, FileShare.None))
            {
                written.Flush(true);
            }

            return Paths.Hash(target) == item.Entry.sha256;
        }
        catch (Exception e) when (e is InvalidDataException or Win32Exception or IOException or UnauthorizedAccessException)
        {
            // 比如杀毒软件拦下了补丁工具。改下完整的；要是磁盘真的有问题，那时会照实报错
            Log.Write($"差分用不了，改下完整的：{item.Entry.path}：{e.Message}");
            return false;
        }
        finally
        {
            Paths.TryDelete(patch);
        }
    }

    /// <summary>写完就落盘：完成标记是落盘的，不能标记在、文件却是空的</summary>
    /// <param name="source">内容</param>
    /// <param name="target">写到哪</param>
    /// <param name="size">清单里写的大小。超出就停：传坏了的内容解压出来可能没完没了</param>
    /// <param name="cancel">用户取消</param>
    /// <returns>哈希，超出大小时是空的</returns>
    internal static string WriteAndHash(Stream source, string target, long size, CancellationToken cancel)
    {
        using var sha = new SHA256Cng();
        using var file = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16);
        var buffer = new byte[128 << 10];
        int read;
        while ((read = source.Read(buffer, 0, buffer.Length)) > 0)
        {
            cancel.ThrowIfCancellationRequested();
            if (file.Position + read > size)
            {
                return "";
            }

            sha.TransformBlock(buffer, 0, read, null, 0);
            file.Write(buffer, 0, read);
        }

        file.Flush(true);
        sha.TransformFinalBlock(buffer, 0, 0);
        return Paths.ToHex(sha.Hash);
    }

    /// <summary>每次重新释放补丁工具，和嵌在程序里的逐字节比对。返回的文件一直打开着，用完之前别的程序换不掉它</summary>
    /// <returns>释放不出来（多半是杀毒软件拦的）就是 null，改成下载完整的文件</returns>
    private static FileStream? OpenPatcher(string file)
    {
        FileStream? opened = null;
        try
        {
            using var source = typeof(Engine).Assembly.GetManifestResourceStream("hpatchz.exe")!;
            using (var target = new FileStream(file, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                source.CopyTo(target);
            }

            opened = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read);
            source.Position = 0;
            using var sha = new SHA256Cng();
            if (sha.ComputeHash(source).SequenceEqual(sha.ComputeHash(opened)))
            {
                return opened;
            }

            Log.Write("补丁工具被改过，不用它");
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Log.Write($"补丁工具释放不出来：{e.Message}");
        }

        opened?.Dispose();
        return null;
    }

    private void RunPatch(string tool, Item item)
    {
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

    internal static string Size(long bytes) => bytes >= 1L << 30 ? $"{bytes / (double)(1L << 30):F1} GB" : $"{Math.Max(1, bytes >> 20)} MB";
}
