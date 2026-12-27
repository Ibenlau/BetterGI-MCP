// 出岔子时不丢用户的东西：下载期间改了 User、断在半路、恢复日志坏了、两个窗口同时更新、下载站乱发、补丁工具被拦。由 test.mjs 带着跑。
//   node installer/test.mjs --tools <HDiffPatch 工具文件夹> --part safety

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { makeOnline } from '../release/online.mjs';

export async function safetyTests({ at, test, update, run, updater, tools, SOURCE, net, sha, usedOld, snapshot, expected, upgraded, oldDir, newDir }) {
  const EN = 'User/I18n/en.json', FIGHT = 'User/AutoFight/a.txt', ADDED = 'User/new-default.txt';
  const put = (dir, rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  const stage = (dir, ...p) => path.join(dir, '.bgimcp-update', ...p);
  const backup = (dir) => stage(dir, fs.readdirSync(stage(dir)).find((n) => n.startsWith('backup-')));
  /** 下载站上没有清单（404，不会重试，比断网快）：升不了，只会先处理上次留下的 */
  const offline = (dir) => run(updater, ['--silent', '--portable', '--dir', dir, '--source', `${SOURCE}none/`]);

  await test('下载期间改了、删了、自己新建了自带的 User 文件：都照用户的，其余照常更新', async () => {
    const dir = usedOld('edit-while-downloading');
    put(dir, FIGHT, '旧打法');
    net.onPack = () => { put(dir, EN, '{"我改的":1}'); fs.rmSync(path.join(dir, FIGHT)); put(dir, ADDED, '我自己建的'); };
    assert.equal(await update(dir), 0);
    assert.equal(net.onPack, null, '没碰上下载，这一项没测到');
    const { [FIGHT]: _gone, ...rest } = upgraded;
    const want = { ...rest, [EN]: sha('{"我改的":1}'), [ADDED]: sha('我自己建的') };
    assert.deepEqual(expected(dir), expected(dir, want));
    assert.ok(!fs.existsSync(path.join(dir, FIGHT)) && !fs.existsSync(stage(dir)));
    // 再更新一次也不动
    assert.equal(await update(dir), 0);
    assert.deepEqual(snapshot(dir), want);
  });

  await test('断在半路后用户改了 User 文件：退回旧版时留着，没改过的照样退回', async () => {
    for (const old of [false, true]) {
      const dir = usedOld(`edit-after-crash-${old}`);
      put(dir, FIGHT, '旧打法');
      const before = snapshot(dir);
      // 9 个要写的都写完了，正要删旧文件
      assert.equal(await update(dir, '--crash-after', '9'), 99);
      assert.equal(snapshot(dir)[FIGHT], sha('新打法'), '没换到 User 文件，这一项没测到');
      put(dir, EN, '{"我改的":1}');
      put(dir, ADDED, '我在新增的上面改的');
      // 以前的更新程序断在半路，没有这份记录：分不清的都留着
      if (old) fs.rmSync(stage(dir, 'user.txt'));
      assert.equal(await offline(dir), 1);
      const kept = { [EN]: sha('{"我改的":1}'), [ADDED]: sha('我在新增的上面改的'), ...(old ? { [FIGHT]: sha('新打法') } : {}) };
      assert.deepEqual(expected(dir), expected(dir, { ...before, ...kept }));
      assert.equal(snapshot(dir)['BetterGI.exe'], before['BetterGI.exe']);
      net.recent = [];
      assert.equal(await update(dir), 0);
      assert.deepEqual(expected(dir), expected(dir, { ...upgraded, ...kept, [FIGHT]: sha('新打法') }));
      assert.ok(!fs.existsSync(stage(dir)));
    }
  });

  await test('恢复日志坏了：说明新旧混着（退出码 4），备份留着；重新更新成功后才清', async () => {
    const damage = {
      'line-changed': (text) => text.replace(/^R\t/m, 'X\t'),
      'end-lost': (text) => text.slice(0, -6),
      zeroed: (text) => '\0'.repeat(text.length),
    };
    for (const [name, change] of Object.entries(damage)) {
      const dir = usedOld(name);
      assert.equal(await update(dir, '--crash-after', '4'), 99);
      const journal = stage(dir, 'journal.txt');
      fs.writeFileSync(journal, change(fs.readFileSync(journal, 'utf8')));
      const saved = snapshot(backup(dir));
      assert.ok(Object.keys(saved).length > 0);
      for (let i = 0; i < 2; i++) assert.equal(await offline(dir), 4, name);
      assert.equal(await run(updater, ['--silent', '--cleanup', '1', '--dir', dir]), 0);
      assert.deepEqual(snapshot(backup(dir)), saved, name);
      net.recent = [];
      assert.equal(await update(dir), 0);
      assert.deepEqual(expected(dir), upgraded);
      assert.ok(!fs.existsSync(stage(dir)));
    }
  });

  await test('恢复日志没写完、还没动过文件：当成没开始，退出码 1', async () => {
    const dir = usedOld('unfinished');
    const before = snapshot(dir);
    fs.mkdirSync(stage(dir, 'backup-2'), { recursive: true });
    // 更早一次没清掉的备份不算动过
    fs.mkdirSync(stage(dir, 'backup-1'));
    fs.writeFileSync(stage(dir, 'backup-1', '0'), '以前在用、没删掉的');
    fs.writeFileSync(stage(dir, 'journal.txt'), 'backup-2\nR\t0\tBetter');
    assert.equal(await offline(dir), 1);
    assert.deepEqual(snapshot(dir), before);
    net.recent = [];
    assert.equal(await update(dir), 0);
    assert.deepEqual(expected(dir), upgraded);
  });

  await test('同一个文件夹正在别处更新（包括另一个登录会话）：不动文件', async () => {
    const dir = usedOld('busy');
    const before = snapshot(dir);
    const name = `Global\\BetterGI-MCP.update.${sha(path.resolve(dir).toLowerCase()).slice(0, 16)}`;
    const p = spawn('powershell', ['-NoProfile', '-Command', `$m=[Threading.Mutex]::new($true,'${name}'); 'ok'; [Console]::In.ReadLine()`]);
    await new Promise((r) => p.stdout.once('data', r));
    const code = await update(dir);
    p.stdin.end('\n');
    await new Promise((r) => p.once('exit', r));
    assert.equal(code, 1);
    assert.deepEqual(snapshot(dir), before);
    assert.equal(await update(dir), 0);
  });

  await test('下载站一直发、不停：清单读到 64 MB 就停', async () => {
    const dir = usedOld('endless');
    const before = snapshot(dir);
    assert.equal(await run(updater, ['--silent', '--portable', '--dir', dir, '--source', `${SOURCE}endless/`]), 1);
    assert.ok(net.endless > 60 << 20 && net.endless < 100 << 20, `发了 ${net.endless} 字节`);
    assert.deepEqual(snapshot(dir), before);
  });

  await test('有一段下不到、别的还在等答复：马上停，不等它们超时', async () => {
    net.stuck = 1;
    const start = Date.now();
    assert.equal(await update(at('stuck')), 1);
    assert.ok(net.stuck > 2, '没有别的在等，这一项没测到');
    assert.ok(Date.now() - start < 15_000, `过了 ${Date.now() - start} 毫秒才停`);
  });

  await test('补丁工具用不了（比如被杀毒软件拦下）：改下完整的，照样装好', async () => {
    const exe = fs.readFileSync(updater), start = exe.indexOf(fs.readFileSync(path.join(tools, 'hpatchz.exe')));
    assert.ok(start > 0);
    fs.writeFileSync(at('no-patcher.exe'), exe.fill(0, start, start + 64));
    const dir = usedOld('no-patcher');
    assert.equal(await run(at('no-patcher.exe'), ['--silent', '--portable', '--dir', dir, '--source', SOURCE]), 0);
    assert.deepEqual(expected(dir), upgraded);
    assert.ok(net.bytes > 6 << 20, `只下了 ${net.bytes} 字节，这一项没测到`);
  });

  await test('旧发布包被动过：不拿它做差分，停下说清是哪个文件', async () => {
    const old = at('touched');
    fs.cpSync(oldDir, old, { recursive: true });
    fs.appendFileSync(path.join(old, 'BetterGI.exe'), '动过');
    await assert.rejects(makeOnline({ newDir, olds: [old], version: '0.68.0+mcp.20261220', tools, out: at('touched-online') }, () => {}), /BetterGI\.exe 和那一版的 SHA256SUMS\.txt 对不上/);
  });

  await test('静默卸载，从安装目录里运行：自己退出以后，文件夹也清掉', async () => {
    const dir = at('gone');
    assert.equal(await update(dir), 0);
    fs.copyFileSync(process.execPath, path.join(dir, 'BGI_MCP', 'node', 'node.exe'));
    fs.rmSync(path.join(dir, 'User'), { recursive: true });
    assert.equal(await run(path.join(dir, 'BetterGI-MCP.update.exe'), ['--silent', '--uninstall']), 0);
    for (let i = 0; i < 50 && fs.existsSync(dir); i++) await new Promise((r) => setTimeout(r, 200));
    assert.ok(!fs.existsSync(dir), '还剩着东西');
  });
}
