using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace BetterGiMcp.Installer;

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
    internal string NewFile(int index) => Path.Combine(_stage, "new", index.ToString());

    /// <summary>接上次没做完的：没换完就退回旧版，换完了就清掉旧文件</summary>
    /// <returns>是否退回过</returns>
    internal bool Recover()
    {
        if (!Directory.Exists(_stage))
        {
            return false;
        }

        var rolledBack = false;
        if (File.Exists(Journal) && !File.Exists(Committed))
        {
            var lines = File.ReadAllLines(Journal, Encoding.UTF8);
            // 最后一行是 end 才说明日志写全了；没写全时还没开始动文件
            if (lines.Length > 1 && lines[lines.Length - 1] == "end")
            {
                Rollback(lines[0], lines.Skip(1).Take(lines.Length - 2));
                rolledBack = true;
                Log.Write("上次没换完，已退回原来的版本");
            }
        }

        // 先删日志再删完成标记，中间断了也不会把新版误退回去
        Paths.DeleteFile(Journal);
        Paths.DeleteFile(Committed);
        return rolledBack;
    }

    /// <summary>清掉临时文件。旧的程序还在运行时删不掉，留到下次</summary>
    internal void Clean()
    {
        if (!Directory.Exists(_stage) || File.Exists(Journal) && !File.Exists(Committed))
        {
            return;
        }

        Paths.DeleteFile(Journal);
        Paths.DeleteFile(Committed);
        foreach (var file in Directory.EnumerateFiles(_stage, "*", SearchOption.AllDirectories).ToList())
        {
            try
            {
                Paths.DeleteFile(file);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                Log.Write($"还在用，下次再清：{Path.GetFileName(file)}");
            }
        }

        foreach (var dir in Directory.EnumerateDirectories(_stage, "*", SearchOption.AllDirectories).OrderByDescending(d => d.Length).Concat(new[] { _stage }).ToList())
        {
            if (!Directory.EnumerateFileSystemEntries(dir).Any())
            {
                Directory.Delete(dir);
            }
        }
    }

    /// <param name="writes">要写的文件：包内路径和它在 new 里的编号</param>
    /// <param name="deletes">要删的旧版残留</param>
    /// <param name="crashAfter">只给测试用：做完几步后直接结束进程</param>
    internal void Commit(IReadOnlyList<(string Path, int Index)> writes, IReadOnlyList<string> deletes, int crashAfter = -1)
    {
        var backup = "backup-" + DateTime.UtcNow.Ticks;
        Directory.CreateDirectory(Path.Combine(_stage, backup));
        var steps = writes.Select(w => (Kind: File.Exists(Paths.Full(root, w.Path)) ? Replace : Add, w.Index, w.Path))
            .Concat(deletes.Where(d => !Paths.IsProtected(d)).Select((d, i) => (Kind: Delete, Index: 1_000_000 + i, Path: d))).ToList();
        using (var stream = new FileStream(Journal, FileMode.Create, FileAccess.Write, FileShare.None))
        {
            var lines = new[] { backup }.Concat(steps.Select(s => $"{s.Kind}\t{s.Index}\t{s.Path}")).Concat(new[] { "end" });
            var bytes = new UTF8Encoding(false).GetBytes(string.Join("\n", lines));
            stream.Write(bytes, 0, bytes.Length);
            stream.Flush(true);
        }

        try
        {
            foreach (var (kind, index, path) in steps)
            {
                if (crashAfter-- == 0)
                {
                    Environment.Exit(99);
                }

                var target = Paths.Full(root, path);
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
            Log.Write($"替换失败，退回原来的版本：{e.Message}");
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
    }

    private void Rollback(string backup, IEnumerable<string> steps)
    {
        foreach (var step in steps.Reverse())
        {
            var parts = step.Split('\t');
            var (kind, index, path) = (parts[0], parts[1], parts[2]);
            var target = Paths.Full(root, path);
            var old = Path.Combine(_stage, backup, index);
            if (kind != Add && File.Exists(old))
            {
                Paths.DeleteFile(target);
                File.Move(old, target);
            }
            else if (kind == Add && !File.Exists(Path.Combine(_stage, "new", index)))
            {
                // new 里已经没有，说明挪到位了；替换前这里没有文件，所以删掉就是退回
                Paths.DeleteFile(target);
                Paths.RemoveEmptyParents(root, path);
            }
        }
    }
}
