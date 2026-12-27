using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security;
using System.Text;
using System.Web.Script.Serialization;

namespace BetterGiMcp.Installer;

/// <summary>
/// 卸载，分两步：先撤掉留在别处的东西（AI 客户端里的接入配置、计划任务、给 AI 的权限设置），再删程序文件。
/// 顺序不能反：能撤掉它们的工具就在要删的文件里。
/// 只删我们装进去的文件（按安装目录里的 SHA256SUMS.txt），User、账号数据和用户自己放进来的都留着
/// </summary>
internal static class Uninstaller
{
    private const string UndoScript = "BGI_MCP/setup/undo.mjs";

    /// <summary>撤掉 AI 接入、计划任务和给 AI 的权限设置，由接入工具自己做。开过“不再弹框”、改过权限的会弹权限框</summary>
    /// <returns>给人看的几行字。Done：撤掉了的；Left：没撤掉的。没有就是空的</returns>
    internal static (string Done, string Left) Undo(string root)
    {
        FolderGuard.Require(root);
        if (Shell.CanWrite(root))
        {
            // 上次断在半路的先恢复完整，不然接入工具可能正好不在
            Engine.Exclusive(root, () =>
            {
                new Transaction(root).Recover();
                return true;
            });
        }

        try
        {
            var (code, output, error) = RunNode(root, UndoScript);
            var result = new JavaScriptSerializer().Deserialize<UndoResult>(output.Trim().Split('\n').Last());
            if (result is null)
            {
                throw new InvalidDataException($"{code} {error}");
            }

            foreach (var line in result.done.Concat(result.failed))
            {
                Log.Write(line);
            }

            return (string.Join("\n", result.done), string.Join("\n", result.failed));
        }
        catch (Exception e) when (e is Win32Exception or IOException or InvalidDataException or ArgumentException or InvalidOperationException)
        {
            Log.Write(e.ToString());
            return ("", Lang.T("undoBroken"));
        }
    }

    /// <summary>
    /// 删程序文件。先全部挪进暂存文件夹，都挪动了才真的删；有一个挪不动就全部放回去，不会删到一半
    /// </summary>
    /// <returns>文件夹里还剩不剩东西</returns>
    internal static bool Remove(string root)
    {
        FolderGuard.Require(root);
        return Engine.Exclusive(root, () =>
        {
            var transaction = new Transaction(root);
            try
            {
                return Remove(root, transaction);
            }
            catch (Exception e)
            {
                throw new FolderException(transaction.State, e);
            }
        });
    }

    private static bool Remove(string root, Transaction transaction)
    {
        // 上次更新或卸载断在半路的，先恢复完整，不然认不出这是谁的文件夹
        transaction.Recover();
        if (!Shell.IsOurs(root) || !File.Exists(Path.Combine(root, Paths.Sums)))
        {
            throw new IOException(Lang.T("notInstalled", root));
        }

        // 更新程序、清单、主程序排在最后：断在半路时，Windows 里的“卸载”还能再打开它，也还认得出这是我们的文件夹
        var last = new[] { Paths.UpdaterExe, Paths.Sums, Paths.MainExe };
        var files = Paths.Installed(root).Except(last).Concat(last)
            .Where(p => !Paths.IsProtected(p) && File.Exists(Paths.Full(root, p))).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        transaction.Commit(Array.Empty<NewContent>(), files);

        // 到这里程序文件已经删了，后面的出错也不能说成“没有卸载”
        foreach (var step in new Action[] { transaction.Clean, () => Shell.Unregister(root), () => DeleteIfEmpty(root) })
        {
            try
            {
                step();
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or SecurityException)
            {
                Log.Write(e.Message);
            }
        }

        return Shell.HasFiles(root);
    }

    internal static void DeleteIfEmpty(string root)
    {
        if (Directory.Exists(root) && !Shell.HasFiles(root))
        {
            Directory.Delete(root);
        }
    }

    private static (int Code, string Output, string Error) RunNode(string root, string script)
    {
        using var process = Process.Start(new ProcessStartInfo(Paths.Full(root, Paths.NodeExe), $"{Privilege.Quote(Paths.Full(root, script))} --lang {Lang.Name}")
        {
            UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetTempPath(), RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
        })!;
        var error = process.StandardError.ReadToEndAsync();
        var output = process.StandardOutput.ReadToEnd();
        process.WaitForExit();
        return (process.ExitCode, output, error.Result);
    }

    internal sealed class UndoResult
    {
        public List<string> done { get; set; } = new();
        public List<string> failed { get; set; } = new();
    }
}
