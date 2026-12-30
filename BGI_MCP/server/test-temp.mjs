// 测试收尾用：删掉自己建的临时文件夹。几个文件夹里的测试都用它，不随程序打包。
import { rmSync } from "node:fs";

/**
 * 刚退出的程序可能还占着文件夹，删不掉就过一会儿再试，最多等 10 秒。
 * 不用 rmSync 的 maxRetries：Node 24 在 Windows 上只重试、不等，一两毫秒就试完报错（v24.19 实测），电脑一忙测试就会误报没过
 */
export async function removeTemp(dir) {
  for (const end = Date.now() + 10_000; ; await new Promise((r) => setTimeout(r, 200))) {
    try { return rmSync(dir, { recursive: true, force: true }); } catch (e) { if (Date.now() > end) throw e; }
  }
}
