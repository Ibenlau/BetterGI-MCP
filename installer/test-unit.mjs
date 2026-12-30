// 安装更新程序里不用真的安装就能测的部分：脱敏、认 .NET 8。不用签名公钥和补丁工具。
//   node installer/test-unit.mjs
// 只能在装了 .NET SDK 8 的 Windows 上跑。只写系统临时文件夹。

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { removeTemp } from '../BGI_MCP/server/test-temp.mjs';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bgi-installer-unit-'));
try {
  const project = fileURLToPath(new URL('test/Installer.UnitTest.csproj', import.meta.url));
  execFileSync('dotnet', ['build', project, '-c', 'Release', '-nologo', '-clp:ErrorsOnly', '-o', path.join(temp, 'bin')], { stdio: 'inherit' });
  process.exitCode = spawnSync(path.join(temp, 'bin', 'Installer.UnitTest.exe'), [temp], { stdio: 'inherit' }).status ?? 1;
} finally {
  await removeTemp(temp);
}
