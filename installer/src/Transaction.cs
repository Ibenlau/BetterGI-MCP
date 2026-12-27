using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace BetterGiMcp.Installer;

/// <summary>没做成时，安装文件夹是什么样子</summary>
internal enum FolderState
{
    /// <summary>没动过</summary>
    Untouched,
    /// <summary>动过，已经退回原来的版本</summary>
    RolledBack,
    /// <summary>有的换了、有的没换，还没退干净</summary>
    Mixed,
}

/// <summary>要写的一个文件</summary>
/// <param name="Path">包内路径</param>
/// <param name="Index">它在 new 里的编号</param>
/// <param name="Was">决定要写它时，本机那份的哈希，没有就是 null</param>
/// <param name="Sha256">新内容的哈希</param>
internal sealed record NewContent(string Path, int Index, string? Was, string Sha256);

/// <summary>
/// 一次替换：要么全换成新的，要么全退回旧的。
/// 动手前先把要做的事写进 journal.txt；旧文件只改名挪走，不删。中途断电或被结束，下次打开时照着它退回去。
/// 正在运行的程序也能改名，所以 AI 客户端开着时换 node.exe 不会失败
/// </summary>
internal sealed class Transaction(string root)
{
    private const string Replace = "R", Add = "A", Delete = "D";
    private readonly string _stage = Path.Combine(root, Paths.Stage);

    private string Journal => Path.Combine(_stage, "journal.txt");
    private string Committed => Path.Combine(_stage, "committed");
    /// <summary>内容不对的恢复日志改成这个名字。它在，就说明文件夹可能新旧混着，备份要留着</summary>
    private string Broken => Path.Combine(_stage, "journal.broken");
    /// <summary>
    /// 这次写的 User 文件各是什么内容，退回时靠它认出用户后来改过的。
    /// 不写进 journal.txt：以前的更新程序认不出多一列的日志，会当成没有
    /// </summary>
    private string UserHashes => Path.Combine(_stage, "user.txt");
    internal string NewFile(int index) => Path.Combine(_stage, "new", index.ToString());

    /// <summary>这一次退回过旧版</summary>
    internal bool HasRolledBack { get; private set; }

    /// <summary>安装文件夹现在的样子。换到一半的日志还在，就是没退干净</summary>
    internal FolderState State
    {
        get
        {
            try
            {
                return IsBroken || ReadJournal().Kind != JournalKind.None ? FolderState.Mixed : HasRolledBack ? FolderState.RolledBack : FolderState.Untouched;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                return FolderState.Mixed;
            }
        }
    }

    /// <summary>以前有一次的恢复日志坏了，退不回去，之后也还没有完整换好过</summary>
    internal bool IsBroken => File.Exists(Broken) && !File.Exists(Committed);

    /// <summary>每个文件都和清单一样了，以前坏掉的恢复日志不用再管</summary>
    internal void MarkWhole() => Paths.DeleteFile(Broken);

    /// <summary>接上次没做完的：没换完就退回旧版，换完了就清掉旧文件。日志坏了退不了，留着备份，等完整换好一次再清</summary>
    internal void Recover()
    {
        if (!Directory.Exists(_stage))
        {
            return;
        }

        var (kind, backup, steps) = ReadJournal();
        if (kind == JournalKind.Broken)
        {
            Log.Write("恢复日志的内容不对，不照着它退，备份先留着");
            Paths.DeleteFile(Broken);
            File.Move(Journal, Broken);
            return;
        }

        if (kind == JournalKind.Pending)
        {
            Rollback(backup, steps);
            HasRolledBack = true;
            Log.Write("上次没换完，已退回原来的版本");
        }

        if (File.Exists(Committed))
        {
            Paths.DeleteFile(Broken);
        }

        // 先删日志再删完成标记，中间断了也不会把新版误退回去
        Paths.DeleteFile(Journal);
        Paths.DeleteFile(Committed);
    }

    /// <summary>None：没有、已经换完，或者没写全（还没开始动文件）；Pending：换到一半；Broken：动过文件，但内容不对</summary>
    private enum JournalKind { None, Pending, Broken }

    /// <summary>
    /// 换到一半的日志。它放在安装文件夹里，内容不能全信：有一行不是我们会写的样子，整份不用
    /// </summary>
    private (JournalKind Kind, string Backup, List<(string Kind, string Index, string Path)> Steps) ReadJournal()
    {
        var none = (JournalKind.None, "", new List<(string, string, string)>());
        var broken = none with { Item1 = JournalKind.Broken };
        if (!File.Exists(Journal) || File.Exists(Committed))
        {
            return none;
        }

        var lines = File.ReadAllLines(Journal, Encoding.UTF8);
        if (lines.Length < 2 || lines[lines.Length - 1] != "end")
        {
            // 日志写全了才动文件。结尾没了、备份里却有东西，就是后来坏的
            return HasMoved() ? broken : none;
        }

        var steps = lines.Skip(1).Take(lines.Length - 2).Select(l => l.Split('\t')).ToList();
        if (!Regex.IsMatch(lines[0], @"^backup-[0-9]{1,20}\z") || steps.Any(s => s.Length != 3 || s[0] is not (Replace or Add or Delete)
            || !Regex.IsMatch(s[1], @"^[0-9]{1,9}\z") || !Paths.IsSafeRelative(s[2]) || Paths.IsLocalData(s[2])))
        {
            return broken;
        }

        return (JournalKind.Pending, lines[0], steps.Select(s => (s[0], s[1], s[2])).ToList());
    }

    /// <summary>最近一次的备份文件夹里有没有东西。更早的可能是当时还在用、没清掉的，不算</summary>
    private bool HasMoved() => Directory.EnumerateDirectories(_stage, "backup-*").OrderByDescending(d => d.Length).ThenByDescending(d => d, StringComparer.Ordinal)
        .Take(1).Any(d => Directory.EnumerateFileSystemEntries(d).Any());

    /// <summary>清掉临时文件。旧的程序还在运行时删不掉，留到下次。清不掉不算失败：文件早就换好了</summary>
    internal void Clean()
    {
        if (!Directory.Exists(_stage) || State == FolderState.Mixed)
        {
            return;
        }

        void Try(string path, Action<string> delete)
        {
            try
            {
                delete(path);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                Log.Write($"还在用，下次再清：{Path.GetFileName(path)}");
            }
        }

        // 完成标记要留到日志删掉以后：日志删不掉时，不能让下次以为没换完
        Try(Journal, Paths.DeleteFile);
        Try(Broken, Paths.DeleteFile);
        if (File.Exists(Journal) || File.Exists(Broken))
        {
            return;
        }

        foreach (var file in Directory.EnumerateFiles(_stage, "*", SearchOption.AllDirectories).ToList())
        {
            Try(file, Paths.DeleteFile);
        }

        foreach (var dir in Directory.EnumerateDirectories(_stage, "*", SearchOption.AllDirectories).OrderByDescending(d => d.Length).Concat(new[] { _stage }).ToList())
        {
            if (!Directory.EnumerateFileSystemEntries(dir).Any())
            {
                Try(dir, Directory.Delete);
            }
        }
    }

    /// <param name="writes">要写的文件</param>
    /// <param name="deletes">要删的旧版残留</param>
    /// <param name="crashAfter">只给测试用：做完几步后直接结束进程</param>
    /// <returns>有几个没换：User 里的文件，用户在下载期间改过、删掉或自己放了一份的，照他的</returns>
    internal int Commit(IReadOnlyList<NewContent> writes, IReadOnlyList<string> deletes, int crashAfter = -1)
    {
        var kept = 0;
        var users = writes.Where(w => Paths.IsUser(w.Path)).ToDictionary(w => w.Index);
        var backup = "backup-" + DateTime.UtcNow.Ticks;
        Directory.CreateDirectory(Path.Combine(_stage, backup));
        WriteThrough(UserHashes, users.Values.Select(w => $"{w.Index}\t{w.Sha256}"));
        var steps = writes.Select(w => (Kind: File.Exists(Paths.Full(root, w.Path)) ? Replace : Add, w.Index, w.Path))
            .Concat(deletes.Where(d => !Paths.IsProtected(d)).Select((d, i) => (Kind: Delete, Index: 1_000_000 + i, Path: d))).ToList();
        WriteThrough(Journal, new[] { backup }.Concat(steps.Select(s => $"{s.Kind}\t{s.Index}\t{s.Path}")).Concat(new[] { "end" }));

        try
        {
            foreach (var (kind, index, path) in steps)
            {
                if (crashAfter-- == 0)
                {
                    Environment.Exit(99);
                }

                var target = Paths.Full(root, path);
                // 不换的这一步在备份和 new 里都看得出没做过，退回时不会动到它
                if (kind != Delete && users.TryGetValue(index, out var user) && Paths.Hash(target) != user.Was)
                {
                    Log.Write($"下载期间用户改过，不换：{path}");
                    kept++;
                    continue;
                }

                if (kind != Add)
                {
                    File.Move(target, Path.Combine(_stage, backup, index.ToString()));
                }

                if (kind != Delete)
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                    File.Move(NewFile(index), target);
                }
            }
        }
        catch (Exception e)
        {
            Log.Write($"没做完，退回原来的样子：{e.Message}");
            Recover();
            throw;
        }

        using (var stream = new FileStream(Committed, FileMode.Create))
        {
            stream.Flush(true);
        }

        foreach (var path in deletes)
        {
            Paths.RemoveEmptyParents(root, path);
        }

        return kept;
    }

    /// <summary>写完马上落盘，断电也不丢</summary>
    private static void WriteThrough(string file, IEnumerable<string> lines)
    {
        using var stream = new FileStream(file, FileMode.Create, FileAccess.Write, FileShare.None);
        var bytes = new UTF8Encoding(false).GetBytes(string.Join("\n", lines));
        stream.Write(bytes, 0, bytes.Length);
        stream.Flush(true);
    }

    /// <summary>挪走而不是删掉：正在运行的程序删不掉，但能改名。那个名字被占着、删不掉就换一个，不能因为它退不回去</summary>
    private static void MoveAway(string file, string to)
    {
        if (File.Exists(file))
        {
            Directory.CreateDirectory(Path.GetDirectoryName(to)!);
            Paths.TryDelete(to);
            File.Move(file, File.Exists(to) ? $"{to}.{Guid.NewGuid():N}" : to);
        }
    }

    /// <summary>倒着退回。有一个退不了时，其余的照样退，最后再报错；日志留着，下次接着退</summary>
    private void Rollback(string backup, List<(string Kind, string Index, string Path)> steps)
    {
        Exception? failed = null;
        // 没有这份记录（以前的更新程序留下的），就分不清是不是用户改的，一律当成是
        var ours = File.Exists(UserHashes) ? new HashSet<string>(File.ReadAllLines(UserHashes, Encoding.UTF8)) : new HashSet<string>();
        foreach (var (kind, index, path) in Enumerable.Reverse(steps))
        {
            try
            {
                var target = Paths.Full(root, path);
                var old = Path.Combine(_stage, backup, index);
                if (Paths.IsUser(path) && Paths.Hash(target) is { } now && !ours.Contains($"{index}\t{now}"))
                {
                    // 还没换到的也会走到这里，那份本来就是用户的
                    continue;
                }

                // 换下来的新版放回 new 里，再试一次时不用重新下载
                var fresh = Path.Combine(_stage, "new", index);
                if (kind != Add && File.Exists(old))
                {
                    MoveAway(target, fresh);
                    Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                    File.Move(old, target);
                }
                else if (kind == Add && !File.Exists(fresh))
                {
                    // new 里已经没有，说明挪到位了；替换前这里没有文件，所以挪走就是退回
                    MoveAway(target, fresh);
                    Paths.RemoveEmptyParents(root, path);
                }
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                Log.Write($"退不回去：{path}：{e.Message}");
                failed ??= e;
            }
        }

        if (failed is not null)
        {
            throw new IOException(failed.Message, failed);
        }
    }
}
