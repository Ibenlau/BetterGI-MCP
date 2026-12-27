import { readdirSync, rmdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const isBackup = (name) => /^backup-\d+$/.test(name);

/**
 * 清掉更新时换下来的旧文件，服务端启动时调一次。
 * 换 node.exe 时，正开着的 AI 客户端还在用旧的那个，更新程序删不掉（约 90 MB）。客户端重启以后旧的已经退出，正好在这里删。
 * 还有客户端在用就下次再删；更新没做完、正在做的，一点不动，留给更新程序。
 */
export function clearReplaced(root) {
  const stage = join(root, ".bgimcp-update");
  try {
    // 先记下备份里有什么，再看暂存区是不是只剩备份：恢复日志总比备份先写、后删，所以记下的一定是换完了的
    const old = readdirSync(stage).filter(isBackup).map((name) => join(stage, name)).map((dir) => ({ dir, files: readdirSync(dir) })).filter((x) => x.files.length);
    if (!old.length || !readdirSync(stage).every(isBackup)) return;
    for (const { dir, files } of old) {
      for (const f of files) try { rmSync(join(dir, f)); } catch { /* 还在用 */ }
      if (!readdirSync(dir).length) rmdirSync(dir);
    }
    if (!readdirSync(stage).length) rmdirSync(stage);
  } catch { /* 没更新过，或者没有权限删 */ }
}
