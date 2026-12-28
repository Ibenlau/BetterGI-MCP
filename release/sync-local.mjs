#!/usr/bin/env node
// 把一份打好的发布包同步到本机已经装好的那一份上，不走更新程序。给维护者用：开发版没有签名清单，更新程序不收。
//   node release/sync-local.mjs --from <发布包文件夹> --target <装好的文件夹> [--sync-i18n] [--backup <放备份的文件夹>] [--dry-run]
//   --from       pack.mjs 打出来的，或下载的完整压缩包解压后的文件夹：里面（或唯一的下一层）要有 SHA256SUMS.txt
//   --sync-i18n  另外更新 User/I18n/ 里的界面译文。只加、只换，不删
//   --backup     默认是目标旁边的“<目标>-backup”。每次在里面新建一个带时间的文件夹
//   --dry-run    只说会改什么，什么都不写
// 只动清单里写着的文件：新的换上去；上一版清单里有、这一版没有、内容也没被改过的清掉。换掉和清掉的先备份。
// User/、切号器（程序、账号库和两个双击入口）、订阅源、浏览数据、缓存和日志一律不碰，见 isProtected。
// 切号器已经独立，发布包里没有它：不能因此把老版本留下的删掉。
// 目标里的 BetterGI 开着，或者要换的文件正被占用，就一个文件都不动。中途出错会照备份还原。
// 退出码：0 做完（或只看），1 没做或已还原，2 参数不对。零依赖。

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { inTestScope } from '../BGI_MCP/server/bgi.mjs';
import { runPs } from '../BGI_MCP/server/ps.mjs';

const SUMS = 'SHA256SUMS.txt', EXE = 'BetterGI.exe', TMP = '.sync-tmp';
// 发布包从来不带、装过官方版的文件夹里会有的：留着它，点更新会换回官方版
const RETIRED = ['BetterGI.update.exe'];
const WIN_PS1 = fileURLToPath(new URL('../BGI_MCP/server/win.ps1', import.meta.url));

const isI18n = (rel) => /^user\/i18n\//i.test(rel);
export const isProtected = (rel) => /^(user|webview2data|cache|log|bgi_mcp\/(accounts|share\/data)|切换账号\.cmd|switch-account\.cmd)(\/|$)/i.test(rel);
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const at = (root, rel) => path.join(root, ...rel.split('/'));
const inside = (child, parent) => { const r = path.relative(parent, child); return !r || (r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r)); };

/** 清单：小写路径 → { rel, hash }。写得不对就停下，不猜 */
function readSums(dir) {
  const map = new Map();
  for (const line of fs.readFileSync(path.join(dir, SUMS), 'utf8').split(/\r?\n/).filter(Boolean)) {
    const [, hash, rel] = /^([0-9a-f]{64}) [ *](.+)$/i.exec(line) ?? [];
    if (!rel || /[\\:]/.test(rel) || rel.split('/').some((p) => !p || /^\.+$/.test(p))) throw new Error(`${path.join(dir, SUMS)} 里有一行不对：${line.slice(0, 120)}`);
    if (map.has(rel.toLowerCase())) throw new Error(`${path.join(dir, SUMS)} 里 ${rel} 写了两次`);
    map.set(rel.toLowerCase(), { rel, hash: hash.toLowerCase() });
  }
  if (!map.size) throw new Error(`${path.join(dir, SUMS)} 是空的`);
  return map;
}

function findPackage(from) {
  if (!fs.existsSync(from)) throw new Error(`找不到 --from：${from}`);
  const dirs = [from, ...fs.readdirSync(from, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(from, d.name))].filter((d) => fs.existsSync(path.join(d, SUMS)));
  if (dirs[0] === from) return from;
  if (dirs.length !== 1) throw new Error(`${from} 里${dirs.length ? '有不止一份发布包，写到具体那一份' : `没有 ${SUMS}，不是打好的发布包`}`);
  return dirs[0];
}

/** 杀毒软件常在扫描刚写出、刚退出的程序，这时改不了名也删不掉，等一等再试，最多 10 秒 */
function retry(fn) {
  for (let left = 20; ; left--) {
    try { return fn(); } catch (e) {
      if (!left || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
  }
}

/** 正在运行、又在目标文件夹里的 BetterGI。一直读不出路径的也算，宁可不做 */
export async function runningIn(target) {
  if (process.platform !== 'win32') return [];
  for (let left = 3; ; left--) {
    const r = await runPs(['-File', WIN_PS1, '-Action', 'procs']);
    let found;
    try { found = JSON.parse(r.stdout.trim()); } catch { /* 下面一起报 */ }
    if (!Array.isArray(found?.processes)) throw new Error(`查不了有没有 BetterGI 在运行，没有动任何文件：${(found?.error ?? r.stderr).trim().slice(0, 300)}`);
    const all = inTestScope(found.processes).filter((p) => p.name === 'BetterGI'), here = all.filter((p) => p.path && inside(path.resolve(p.path).toLowerCase(), target.toLowerCase()));
    // 正在退出的进程读不出路径，过一秒就没了
    const unknown = all.filter((p) => !p.path);
    if (here.length || !unknown.length || !left) return [...here, ...unknown].map((p) => p.pid);
    await new Promise((ok) => setTimeout(ok, 1000));
  }
}

/** 从目标往下到这个文件，路上有链接就停：顺着它会写到、删到别处 */
function refuseLinks(target, rel) {
  let p = target;
  for (const part of rel.split('/')) {
    p = path.join(p, part);
    const st = fs.lstatSync(p, { throwIfNoEntry: false });
    if (!st) return;
    if (st.isSymbolicLink()) throw new Error(`${p} 是链接，不顺着它改`);
  }
  if (!fs.lstatSync(p).isFile()) throw new Error(`${p} 应该是文件，却是文件夹`);
}

function isBusy(file) {
  if (!fs.existsSync(file)) return false;
  try { fs.closeSync(fs.openSync(file, 'r+')); return false; } catch { return true; }
}

/** 哪些文件一直被占着。刚退出的程序、杀毒软件扫描会占一小会儿，等 5 秒再下结论 */
async function busyOf(target, rels) {
  for (let left = 10; ; left--) {
    rels = rels.filter((rel) => isBusy(at(target, rel)));
    if (!rels.length || !left) return rels;
    await new Promise((ok) => setTimeout(ok, 500));
  }
}

/** 比出要做什么，只读 */
function makePlan(from, target, syncI18n) {
  const now = readSums(from), before = fs.existsSync(path.join(target, SUMS)) ? readSums(target) : new Map();
  if (!now.has(EXE.toLowerCase())) throw new Error(`发布包的清单里没有 ${EXE}：${from}`);
  const plan = { write: [], remove: [], kept: [], same: 0, skipped: 0, wanted: [] };
  const wanted = [...now.values()].filter(({ rel }) => !isProtected(rel) || (syncI18n && isI18n(rel)));
  plan.skipped = now.size - wanted.length;
  // 清单自己也要换，放在最后：前面没做完时，旧清单还在，再跑一次照样认得出旧文件
  for (const { rel, hash } of [...wanted, { rel: SUMS, hash: sha256(path.join(from, SUMS)) }]) {
    const src = at(from, rel), dst = at(target, rel);
    if (!fs.existsSync(src) || sha256(src) !== hash) throw new Error(`发布包里的 ${rel} 缺了，或和 ${SUMS} 对不上`);
    refuseLinks(target, rel);
    plan.wanted.push({ rel, hash });
    if (fs.existsSync(dst) && sha256(dst) === hash) plan.same++;
    else plan.write.push({ rel, hash, had: fs.existsSync(dst) });
  }
  const old = [...before.values(), ...RETIRED.filter((rel) => !before.has(rel.toLowerCase())).map((rel) => ({ rel, hash: null }))];
  for (const { rel, hash } of old) {
    if (now.has(rel.toLowerCase()) || isProtected(rel) || rel.toLowerCase() === SUMS.toLowerCase() || !fs.existsSync(at(target, rel))) continue;
    refuseLinks(target, rel);
    // 用户改过的，或者碰巧同名的，不删
    if (hash && sha256(at(target, rel)) !== hash) plan.kept.push(rel);
    else plan.remove.push({ rel });
  }
  return plan;
}

function copyChecked(src, dst, hash) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  if (sha256(dst) !== hash) throw new Error(`${dst} 写完读回来不一样`);
}

function removeEmptyParents(target, rel) {
  for (let dir = path.dirname(at(target, rel)); dir !== target && inside(dir, target); dir = path.dirname(dir)) {
    if (fs.readdirSync(dir).length) return;
    fs.rmdirSync(dir);
  }
}

function restore({ target, saved, backup, done }) {
  const failed = [];
  for (const rel of [...done].reverse()) {
    try {
      const dst = at(target, rel), had = saved.get(rel);
      if (!had) { retry(() => fs.rmSync(dst, { force: true })); removeEmptyParents(target, rel); }
      else if (!fs.existsSync(dst) || sha256(dst) !== had) retry(() => copyChecked(at(backup, rel), dst, had));
    } catch (e) { failed.push(`${rel}（${e.code ?? e.message}）`); }
  }
  return failed;
}

const stamp = (d = new Date()) => { const n = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}${n(d.getMonth() + 1)}${n(d.getDate())}-${n(d.getHours())}${n(d.getMinutes())}${n(d.getSeconds())}`; };

/** testing 只给 test-sync.mjs 用：换掉查进程，或在写到某个文件之前出错 */
export async function sync({ from, target, backup, syncI18n = false, dryRun = false }, log = console.log, testing = {}) {
  target = path.resolve(target);
  from = findPackage(path.resolve(from));
  if (!fs.existsSync(path.join(target, EXE))) throw new Error(`目标里没有 ${EXE}，不像装好的 BetterGI：${target}`);
  target = fs.realpathSync.native(target);
  from = fs.realpathSync.native(from);
  const backupRoot = path.resolve(backup ?? `${target}-backup`);
  if (inside(from, target) || inside(target, from)) throw new Error('--from 和 --target 不能是同一个文件夹，也不能一个在另一个里面');
  if (inside(backupRoot, target) || inside(backupRoot, from) || inside(target, backupRoot)) throw new Error(`备份不能放在目标或发布包里面，也不能把它们包在里面：${backupRoot}`);

  const pids = await (testing.running ?? runningIn)(target);
  if (pids.length || (await busyOf(target, [EXE])).length) throw new Error(`目标里的 BetterGI 正在运行${pids.length ? `（PID ${pids.join('、')}）` : '，或它的 exe 被占用'}，没有动任何文件。先从托盘退出它`);

  const plan = makePlan(from, target, syncI18n);
  const replace = plan.write.filter((f) => f.had), touched = [...replace, ...plan.remove];
  const busy = await busyOf(target, touched.map((f) => f.rel));
  if (busy.length) throw new Error(`这些文件正被占用，或没有权限改，没有动任何文件：${busy.join('、')}。node.exe 被占用时，先退出接着它的 AI 客户端`);

  log(`${dryRun ? '只看不写。' : ''}从 ${from}\n  到 ${target}`);
  log(`  新增 ${plan.write.length - replace.length} 个，换掉 ${replace.length} 个，清掉 ${plan.remove.length} 个，本来就一样 ${plan.same} 个；用户数据、切号器等不碰的 ${plan.skipped} 个`);
  for (const { rel } of plan.remove) log(`  - 清掉 ${rel}`);
  for (const rel of plan.kept) log(`  ! 旧文件 ${rel} 被改过，留着没删`);
  const result = { from, target, plan, backup: null };
  if (dryRun) { for (const { rel, had } of plan.write) log(`  ${had ? '~ 换掉' : '+ 新增'} ${rel}`); return result; }
  if (!plan.write.length && !plan.remove.length) { log('已经是这一版，没有要改的'); return result; }

  const saved = new Map();
  if (touched.length) {
    result.backup = path.join(backupRoot, `${path.basename(target)}-${stamp()}`);
    fs.mkdirSync(backupRoot, { recursive: true });
    fs.mkdirSync(result.backup); // 已经有了就报错，不和别的备份混在一起
    for (const { rel } of touched) { const hash = sha256(at(target, rel)); copyChecked(at(target, rel), at(result.backup, rel), hash); saved.set(rel, hash); }
    log(`  已备份 ${saved.size} 个旧文件：${result.backup}`);
  }

  const done = [];
  try {
    for (const { rel, hash } of plan.write.filter((f) => f.rel !== SUMS)) put(rel, hash);
    for (const { rel } of plan.remove) { testing.before?.(rel); done.push(rel); retry(() => fs.rmSync(at(target, rel))); removeEmptyParents(target, rel); }
    for (const { rel, hash } of plan.write.filter((f) => f.rel === SUMS)) put(rel, hash);
    const wrong = plan.wanted.filter(({ rel, hash }) => !fs.existsSync(at(target, rel)) || sha256(at(target, rel)) !== hash).map((f) => f.rel);
    const left = plan.remove.filter(({ rel }) => fs.existsSync(at(target, rel))).map((f) => f.rel);
    if (wrong.length || left.length) throw new Error(`核对不过：${[...wrong, ...left].join('、')}`);
  } catch (e) {
    const failed = restore({ target, saved, backup: result.backup, done });
    throw new Error(failed.length ? `中途出错：${e.message}。还原时这几个没成，请从备份 ${result.backup} 手动放回：${failed.join('、')}` : `中途出错，已照备份还原成原来的样子：${e.message}`);
  }
  log(`做完了：${plan.wanted.length} 个文件逐个核对过，内容和发布包一致`);
  return result;

  function put(rel, hash) {
    testing.before?.(rel);
    const dst = at(target, rel), tmp = `${dst}${TMP}`;
    done.push(rel);
    try { copyChecked(at(from, rel), tmp, hash); retry(() => fs.renameSync(tmp, dst)); } finally { retry(() => fs.rmSync(tmp, { force: true })); }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let v;
  try {
    v = parseArgs({ options: { from: { type: 'string' }, target: { type: 'string' }, backup: { type: 'string' }, 'sync-i18n': { type: 'boolean' }, 'dry-run': { type: 'boolean' } } }).values;
    if (!v.from || !v.target) throw new Error('--from 和 --target 都要写');
  } catch (e) {
    console.error(`${e.message}\n用法：node release/sync-local.mjs --from <发布包文件夹> --target <装好的文件夹> [--sync-i18n] [--backup <放备份的文件夹>] [--dry-run]`);
    process.exit(2);
  }
  try { await sync({ from: v.from, target: v.target, backup: v.backup, syncI18n: v['sync-i18n'], dryRun: v['dry-run'] }); } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exitCode = 1;
  }
}
