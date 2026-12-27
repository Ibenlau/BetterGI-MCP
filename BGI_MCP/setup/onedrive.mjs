// 认出放在 OneDrive 同步文件夹里的目录。账号库放在那里，加密的登录记录和锁文件会被传上云，还会冒出冲突副本。
// 体检（checks.mjs）用；安装程序里也有同样规则的一份（installer/src/MainWindow.cs）。只看路径文字，不碰磁盘。
const VARS = ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"];
const parts = (p) => String(p ?? "").replace(/^\\\\\?\\/, "").split(/[\\/]+/).filter(Boolean);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

/** 在里面时返回同步文件夹的路径，不在是 null。先按环境变量认（同步文件夹可以改名），再看路径里有没有带 OneDrive 的一段 */
export function oneDriveRoot(dir, env = process.env) {
  const at = parts(dir);
  for (const name of VARS) {
    const root = parts(env[name]);
    if (root.length > 1 && root.every((x, i) => at[i] !== undefined && same(x, at[i]))) return env[name];
  }
  const i = at.findIndex((x) => /onedrive/i.test(x));
  return i < 0 ? null : at.slice(0, i + 1).join("\\");
}
