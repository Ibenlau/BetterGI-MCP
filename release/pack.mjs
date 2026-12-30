#!/usr/bin/env node
// 把现成的各部分拼成发布包文件夹，目录约定见下面各步的注释。
// 只拼装和检查，不编译、不下载。先把所有输入查一遍，有问题一次列全并停下，一个文件都不写；
// 查过了才复制到“输出目录.partial”，全部写完再改名成输出目录。
// 用法见 release/README.md。零依赖，Node 18.17 以上能跑。

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { brokenGuideLinks } from './guide-links.mjs';
import { collectLicenses } from './licenses.mjs';
import { zipDirectory } from './zip.mjs';

// 随包分发的 Node。换版本时三项一起改：哈希从同版本的 SHASUMS256.txt 里 win-x64/node.exe 那一行取。
export const NODE = {
  version: 'v26.15.0',
  url: 'https://nodejs.org/dist/v26.15.0/win-x64/node.exe',
  sha256: '833569f1bb586ea2e7547383f02b5f1fc3fb70fd9204399c40625603c3794588',
};

// 上游源码编译不出、要从同版本官方包里补的两个文件
const FROM_OFFICIAL = ['Assets/Map/Editor/index.html', 'Assets/Web/ScriptRepo/index.html'];
// 编译时带了 SelfContained=true 才会有的 WPF 原生库。v0.5 起不再自带 .NET，见到就说明编译参数不对
const isRuntimeDll = (rel) => /^[^/]+_cor3\.dll$/i.test(rel);
// 在线安装、更新、卸载用的程序，由 installer/build.mjs 编译。BetterGI 按这个名字找它
const UPDATER = 'BetterGI-MCP.update.exe';
// 双击入口：值是源文件在 BGI_MCP/ 下的哪个文件夹，打包时放到最外层。英文名的给非中文系统用，两个行为一样
const ENTRY_CMDS = { '接入AI客户端.cmd': 'setup', 'Connect-AI-Client.cmd': 'setup', '反馈问题.cmd': 'setup', 'Report-Problem.cmd': 'setup' };
// 使用说明：源文件在 docs/，放到最外层，文件名不变。简中是正本，英文是译本。AI_SETUP_AND_USAGE.md 是给 AI 看的，让它自己接入
const GUIDES = ['使用说明.html', 'guide.en.html', 'AI_SETUP_AND_USAGE.md'];
const TEXT_EXTS = new Set(['.json', '.js', '.mjs', '.cjs', '.html', '.htm', '.txt', '.md', '.ini', '.xml',
  '.config', '.yaml', '.yml', '.cmd', '.bat', '.ps1', '.xaml', '.csv', '.xshd', '.css', '.lua', '.py']);
const MAX_TEXT = 64 * 1024 * 1024;

const SECRET_RES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, '私钥'],
  [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/, 'API 密钥（sk- 开头）'],
  [/\bAIza[0-9A-Za-z_-]{35}/, 'Google API 密钥'],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,})/, 'GitHub 令牌'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS 密钥'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'Slack 令牌'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, '登录令牌（JWT）'],
];
// 别人家的路径：C:\Users\某人\、/home/某人/、/Users/某人/。示例里常见的占位名不算。
const USER_PATH_RES = [
  /\b[A-Za-z]:(?:\\\\|\\|\/)Users(?:\\\\|\\|\/)([^\\/\s"'<>%{}$*?|:]+)[\\/]/gi,
  /(?:^|[\s"'=(,`]|(?<!\b[A-Za-z]):)\/(?:home|Users)\/([^/\s"'<>%{}$*]+)\//gm,
];
const PLACEHOLDER_NAMES = new Set(['public', 'default', 'all users', 'default user', 'xxx', 'yourname',
  'your_name', 'username', 'user', 'name', 'runneradmin', 'runner', 'administrator', '你', '用户名', '你的用户名']);

const here = path.dirname(fileURLToPath(import.meta.url));
// 内部段落的标记。用转义写，免得导出公开源码时把这一行当成标记
const INTERNAL_RE = /<\/?\u5185\u90e8>/;
// 去掉内部段落的规则和导出公开源码时共用。公开出去的源码没有 tools/，那里的内容已经去过了，不用再去
const RULES = path.join(here, '..', 'tools', 'privacy-rules.mjs');
const { stripInternal } = fs.existsSync(RULES) ? await import(pathToFileURL(RULES).href) : { stripInternal: (text) => text };

function usage() {
  return `用法：
  node release/pack.mjs --publish <Release 产物目录> --deps <BetterGI.deps.json> --updater <BetterGI-MCP.update.exe> --official <同版本官方包的解压目录>
    --node <node.exe> --node-license <Node 许可证> --bgi-license <BetterGI 许可证>
    --source-url <源码地址> --version <版本号> --out <输出目录> [--zip]

  --version   写成“官方版本+mcp.日期”，如 0.68.0+mcp.20261213
  --nuget     NuGet 包目录，不填就用默认位置
  --zip       另外打成“输出目录.zip”
  详细说明见 release/README.md`;
}

export function parseArgs(argv) {
  const known = new Set(['publish', 'official', 'node', 'node-license', 'bgi-license', 'source-url',
    'version', 'out', 'repo', 'deps', 'nuget', 'updater']);
  const opts = { zip: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--zip') { opts.zip = true; continue; }
    if (a === '-h' || a === '--help') { opts.help = true; continue; }
    const m = /^--([a-z-]+)(?:=(.*))?$/s.exec(a);
    if (!m || !known.has(m[1])) throw new Error(`不认识的参数：${a}`);
    const value = m[2] ?? argv[++i];
    if (value === undefined || value === '') throw new Error(`--${m[1]} 后面要跟一个值`);
    opts[m[1]] = value;
  }
  return opts;
}

const toRel = (p) => p.split(path.sep).join('/');
const lower = (s) => s.toLowerCase();

function walk(root) {
  const files = [];
  (function go(dir) {
    for (const it of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, it.name);
      if (it.isDirectory()) go(full);
      else if (it.isFile()) files.push(toRel(path.relative(root, full)));
      else files.push(toRel(path.relative(root, full)) + '（不是普通文件）');
    }
  })(root);
  return files.sort();
}

const isInside = (child, parent) => {
  const r = path.relative(parent, child);
  return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
};

// 官方发布流程本来就不带的文件
function excludeReason(rel) {
  const base = lower(path.posix.basename(rel));
  if (base === 'bettergi.update.exe') return '官方更新程序，会换回官方版';
  if (base.endsWith('.pdb')) return '调试符号';
  if (base.endsWith('.lib')) return '链接库';
  if (base.endsWith('.dll') && base.includes('ffmpeg')) return 'ffmpeg，上游发布流程也不带';
  return null;
}

function secretFileReason(rel) {
  const base = lower(path.posix.basename(rel));
  if (base === '.env' || base.startsWith('.env.')) return '疑似密钥文件（.env）';
  if (/\.(pem|key|pfx|p12|snk)$/.test(base)) return '疑似密钥或证书文件';
  if (/^id_(rsa|dsa|ecdsa|ed25519)/.test(base)) return '疑似 SSH 私钥';
  return null;
}

// Release 产物里不许出现的东西：配置、日志、个人数据、第三方脚本、和发布包自己的文件重名
function forbiddenReason(rel) {
  const r = lower(rel);
  const segs = r.split('/');
  const dirs = segs.slice(0, -1);
  if (r === 'user/config.json') return 'BetterGI 的用户配置（User/config.json）';
  if (r.endsWith('.log') || dirs.some((d) => d === 'log' || d === 'logs')) return '日志';
  const secret = secretFileReason(rel);
  if (secret) return secret;
  if (dirs.some((d) => d.endsWith('.webview2') || d === 'ebwebview')) return '内置网页的浏览数据';
  if (['bgi_mcp', 'story-ref', 'repos'].includes(segs[0]) && segs.length > 1) return '第三方脚本或参考代码';
  if (segs[0] === 'user' && ['jsscript', 'autopathing', 'keymousescript', 'scriptgroup'].includes(segs[1]) && segs.length > 2) {
    return '用户下载或录制的脚本';
  }
  if (segs.length === 1 && [...Object.keys(ENTRY_CMDS), ...GUIDES, UPDATER, 'SHA256SUMS.txt'].map(lower).includes(r)) return '和发布包自己的文件重名';
  if (segs[0] === 'licenses' && segs.length > 1) return '和发布包自己的 LICENSES 文件夹重名';
  return null;
}

// 按字节转成小写再比：Windows 的路径不分大小写，有的程序会把它写成全大写、全小写
const foldCase = (buf) => buf.toString('latin1').toLowerCase();

// 本机用户目录的各种写法，都已经 foldCase 过
function homePatterns() {
  const homes = new Set([os.homedir(), process.env.USERPROFILE, process.env.HOME]
    .filter((h) => h && h.length > 3 && path.resolve(h) !== path.parse(path.resolve(h)).root)
    .map((h) => h.replace(/[\\/]+$/, '')));
  const texts = new Set();
  for (const h of homes) {
    for (const v of [h, h.replace(/\\/g, '/'), h.replace(/\//g, '\\'), h.replace(/\\/g, '\\\\')]) {
      for (const sep of ['/', '\\']) { texts.add(v + sep); texts.add(lower(v) + sep); }
    }
  }
  return [...new Set([...texts].flatMap((t) => [foldCase(Buffer.from(t, 'utf8')), foldCase(Buffer.from(t, 'utf16le'))]))];
}
const hasHome = (buf, home) => { const text = foldCase(buf); return home.some((p) => text.includes(p)); };

function lineOf(text, index) {
  let n = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

// 文本文件里不该有的：别人家的路径、密钥、内部段落
function textProblems(buf) {
  const found = [];
  const text = buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le') : buf.toString('utf8');
  for (const re of USER_PATH_RES) {
    const m = [...text.matchAll(re)].find(([, name]) => !PLACEHOLDER_NAMES.has(lower(name)));
    if (m) found.push(`第 ${lineOf(text, m.index)} 行有别人电脑上的路径：${m[0].trim().slice(0, 80)}`);
  }
  for (const [re, what] of SECRET_RES) {
    const m = re.exec(text);
    if (m) found.push(`第 ${lineOf(text, m.index)} 行像是${what}`);
  }
  const mark = INTERNAL_RE.exec(text);
  if (mark) found.push(`第 ${lineOf(text, mark.index)} 行有内部标记，那一段不能给用户`);
  return found;
}

// 读一遍文件：算 SHA-256，找本机用户目录；文本文件再看 textProblems 那几样。
function scanFile(src, rel, home, extraPats = []) {
  const hash = crypto.createHash('sha256');
  const found = [];
  const hits = new Set();
  let inHome = false;
  const size = fs.statSync(src).size;
  const ext = lower(path.extname(rel));
  if (TEXT_EXTS.has(ext) && size <= MAX_TEXT) {
    const buf = fs.readFileSync(src);
    hash.update(buf);
    inHome = hasHome(buf, home);
    for (const p of extraPats) if (buf.indexOf(p) >= 0) hits.add(p);
    found.push(...textProblems(buf));
  } else {
    const overlap = Math.max(1, ...[...home, ...extraPats].map((p) => p.length)) - 1;
    const chunk = Buffer.alloc(16 * 1024 * 1024 + overlap);
    const fd = fs.openSync(src, 'r');
    try {
      let carry = 0;
      for (;;) {
        const n = fs.readSync(fd, chunk, carry, chunk.length - carry, null);
        if (n === 0) break;
        hash.update(chunk.subarray(carry, carry + n));
        const view = chunk.subarray(0, carry + n);
        inHome ||= hasHome(view, home);
        for (const p of extraPats) if (!hits.has(p) && view.indexOf(p) >= 0) hits.add(p);
        carry = Math.min(overlap, view.length);
        view.copy(chunk, 0, view.length - carry);
      }
    } finally { fs.closeSync(fd); }
  }
  if (inHome) found.unshift('含本机用户目录（编译时漏了 PathMap，或混进了本机文件）');
  return { sha256: hash.digest('hex'), size, problems: found, hits };
}

function sha256File(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(4 * 1024 * 1024);
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) hash.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

// BGI_MCP 里缺了就不能用的入口：由 exe、cmd、窗口或别的进程按文件名打开，光查 import 查不出来
const MUST_HAVE = ['server/server.mjs', 'server/win.ps1', 'setup/setup.mjs', 'setup/gui.mjs', 'setup/undo.mjs',
  'setup/panel.ps1', 'setup/panel.xaml', 'setup/panel-row.xaml', 'setup/panel-lang.json',
  'setup/panel-common.ps1', 'setup/panel-styles.xaml', 'setup/panel-dark.json', 'setup/panel.ico',
  'server/attach.mjs']; // 老用户留着的切号器要用，见它开头的说明
// import "./a.mjs"、from "./a.mjs"、import("./a.mjs")，只看相对路径
const IMPORT_RE = /\b(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g;

// 只复制服务端和接入工具的代码与说明，不带测试和假程序。测试不论扩展名：test.mjs、test-x.ps1、test_x.json、x.test.mjs
function mcpFileReason(name) {
  if (name.startsWith('.')) return '隐藏文件';
  if (/^test([-_.].*)?\.[^.]+$/i.test(name) || /\.test\.[^.]+$/i.test(name) || /^fake-/i.test(name)) return '测试';
  if (name in ENTRY_CMDS) return null;
  if (!['.mjs', '.js', '.cjs', '.ps1', '.xaml', '.ico', '.md', '.json'].includes(lower(path.extname(name)))) return '不是代码或说明';
  return null;
}

// testing 只给 test.mjs 用：换掉 node.exe 的期望哈希，命令行改不了它
export function pack(opts, log = console.log, testing = {}) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); return cond; };
  const names = { publish: 'Release 产物目录', deps: 'BetterGI.deps.json', updater: UPDATER, official: '官方包目录', node: 'node.exe',
    'node-license': 'Node 许可证', 'bgi-license': 'BetterGI 许可证', 'source-url': '源码地址',
    version: '版本号', out: '输出目录' };
  for (const [k, label] of Object.entries(names)) need(opts[k], `缺参数 --${k}（${label}）`);
  if (problems.length) return { ok: false, problems };

  const repo = path.resolve(opts.repo ?? path.join(here, '..'));
  const dirs = { publish: path.resolve(opts.publish), official: path.resolve(opts.official) };
  const out = path.resolve(opts.out);
  const partial = out + '.partial';
  const zipPath = out + '.zip';
  need(/^\d+\.\d+\.\d+\+mcp\.\d{8}(\.[2-9])?$/.test(opts.version),
    `版本号“${opts.version}”不对，要写成“官方版本+mcp.8 位日期”，如 0.68.0+mcp.20261213；同一天再发一版时加 .2`);
  need(/^https:\/\/\S+$/.test(opts['source-url']), `源码地址“${opts['source-url']}”要是 https:// 开头的网址`);
  for (const [k, d] of Object.entries(dirs)) {
    if (need(fs.existsSync(d) && fs.statSync(d).isDirectory(), `${names[k]}不存在或不是文件夹：${d}`)) {
      need(!isInside(out, d) && !isInside(d, out), `输出目录不能和${names[k]}互相包含：${out}`);
    }
  }
  need(!fs.existsSync(out), `输出目录已经存在：${out}\n    不会覆盖，请换个名字，或自己确认后删掉它`);
  need(!fs.existsSync(partial), `上次没打完留下的半成品还在：${partial}\n    确认没用后删掉它再打`);
  if (opts.zip) {
    need(!fs.existsSync(zipPath), `压缩包已经存在：${zipPath}\n    不会覆盖，请换个输出目录名`);
    need(!fs.existsSync(zipPath + '.partial'), `上次没写完的压缩包还在：${zipPath}.partial\n    确认没用后删掉它再打`);
  }
  if (problems.length) return { ok: false, problems };

  // plan：发布包里的每个文件，rel 是包内路径，src 是来源（生成的文件用 data）
  const plan = [];
  const excluded = [];
  const skipped = [];
  const warnings = [];

  // 1. Release 产物
  const publishFiles = walk(dirs.publish);
  const official = new Set(FROM_OFFICIAL.map(lower));
  for (const rel of publishFiles) {
    if (rel.endsWith('（不是普通文件）')) { problems.push(`Release 产物里有链接或特殊文件：${rel}`); continue; }
    const ex = excludeReason(rel);
    if (ex) { excluded.push(`${rel}（${ex}）`); continue; }
    const bad = forbiddenReason(rel);
    if (bad) { problems.push(`Release 产物里混进了${bad}：${rel}`); continue; }
    if (official.has(lower(rel))) { warnings.push(`Release 产物里已有 ${rel}，以官方包里的为准`); continue; }
    plan.push({ rel, src: path.join(dirs.publish, rel), from: 'Release 产物' });
  }
  const have = new Set(publishFiles.map(lower));
  need(have.has('bettergi.exe'), `Release 产物里没有 BetterGI.exe：${dirs.publish}`);
  need(publishFiles.some((f) => lower(f).startsWith('assets/')), 'Release 产物里没有 Assets 文件夹');
  const runtimeDlls = publishFiles.filter(isRuntimeDll);
  need(!runtimeDlls.length, `Release 产物里有 ${runtimeDlls.join('、')}，说明把 .NET 打进去了，编译时要带 -p:SelfContained=false`);

  const updaterSrc = path.resolve(opts.updater);
  if (need(fs.existsSync(updaterSrc) && fs.statSync(updaterSrc).isFile(), `找不到 ${UPDATER}：${updaterSrc}`)) {
    plan.push({ rel: UPDATER, src: updaterSrc, from: 'installer' });
  }

  // 2. 官方包里补的两个网页
  for (const rel of FROM_OFFICIAL) {
    const src = path.join(dirs.official, ...rel.split('/'));
    if (need(fs.existsSync(src) && fs.statSync(src).isFile(), `官方包目录里缺 ${rel}`)) {
      plan.push({ rel, src, from: '官方包' });
    }
  }

  // 3. Node：只认固定版本的官方文件
  const nodeSrc = path.resolve(opts.node);
  if (need(fs.existsSync(nodeSrc) && fs.statSync(nodeSrc).isFile(), `找不到 node.exe：${nodeSrc}`)) {
    const got = sha256File(nodeSrc);
    need(got === (testing.nodeSha256 ?? NODE.sha256), `node.exe 不是官方 ${NODE.version} 的 win-x64 版本\n` +
      `    要的 SHA-256：${NODE.sha256}\n    实际 SHA-256：${got}\n    去这里下载：${NODE.url}`);
    plan.push({ rel: 'BGI_MCP/node/node.exe', src: nodeSrc, from: 'Node', sha256: got });
  }

  // 4. 许可证和源码地址
  for (const [k, rel] of [['bgi-license', 'LICENSES/BetterGI-GPL-3.0.txt'], ['node-license', 'LICENSES/Node.js-LICENSE.txt']]) {
    const src = path.resolve(opts[k]);
    if (need(fs.existsSync(src) && fs.statSync(src).isFile() && fs.statSync(src).size > 0, `${names[k]}文件不存在或是空的：${src}`)) {
      plan.push({ rel, src, from: names[k] });
    }
  }
  const depsFile = path.resolve(opts.deps);
  if (need(fs.existsSync(depsFile), `找不到 BetterGI.deps.json：${depsFile}`)) {
    const nuget = path.resolve(opts.nuget ?? process.env.NUGET_PACKAGES ?? path.join(os.homedir(), '.nuget', 'packages'));
    const lic = collectLicenses(depsFile, nuget);
    problems.push(...lic.problems);
    need(lic.version === opts.version, `BetterGI.deps.json 是 ${lic.version} 那次编译的，和 --version 不是同一次`);
    plan.push({ rel: 'LICENSES/第三方组件清单.txt', from: '生成', data: lic.list });
    plan.push({ rel: 'LICENSES/第三方许可证原文.txt', from: '生成', data: lic.texts });
  }
  plan.push({ rel: 'LICENSES/源码地址.txt', from: '生成', data: Buffer.from(
    `BetterGI-MCP ${opts.version}\r\n\r\n` +
    `本软件基于 BetterGI（GPL-3.0），是非官方修改版。源码在下面两个仓库，对应标签 v${opts.version}：\r\n\r\n` +
    `修改版 BetterGI：\r\n${opts['source-url']}\r\n\r\n` +
    `MCP 服务端、接入工具、打包脚本：\r\nhttps://github.com/Ibenlau/BetterGI-MCP\r\n\r\n` +
    `BGI_MCP\\node\\node.exe 是 Node.js ${NODE.version} 官方 Windows x64 版本，未修改，许可证见 Node.js-LICENSE.txt。\r\n`, 'utf8') });

  // 5. MCP 服务端、接入工具、双击入口、使用说明。里面的内部段落先去掉
  const fromRepo = (rel, src) => {
    const p = { rel, src, from: '仓库' };
    if (!TEXT_EXTS.has(lower(path.extname(rel)))) return p;
    const text = fs.readFileSync(src, 'utf8');
    if (!INTERNAL_RE.test(text)) return p;
    try { return { ...p, data: Buffer.from(stripInternal(text), 'utf8') }; } catch (e) { problems.push(`${rel}：${e.message}`); return p; }
  };
  for (const sub of ['server', 'setup']) {
    const dir = path.join(repo, 'BGI_MCP', sub);
    if (!need(fs.existsSync(dir), `仓库里没有 BGI_MCP/${sub}：${dir}`)) continue;
    for (const rel of walk(dir)) {
      const name = path.posix.basename(rel);
      const secret = secretFileReason(rel);
      if (secret) { problems.push(`BGI_MCP/${sub} 里有${secret}：${rel}`); continue; }
      // 本机的 accounts/data 可以是指向唯一账号库的链接，和子文件夹一样不带
      const why = rel.includes('/') || rel === 'data（不是普通文件）' ? '子文件夹' : mcpFileReason(name);
      if (why) { skipped.push(`BGI_MCP/${sub}/${rel}（${why}）`); continue; }
      if (name in ENTRY_CMDS) continue;
      plan.push(fromRepo(`BGI_MCP/${sub}/${rel}`, path.join(dir, rel)));
    }
  }
  const packed = new Set(plan.map((p) => p.rel));
  for (const f of MUST_HAVE) need(packed.has(`BGI_MCP/${f}`), `仓库里缺 BGI_MCP/${f}`);
  // 代码引用的文件都要在包里：新加的模块漏了，或者引用了测试、BGI_MCP 外面的东西，用户那边一打开就报错
  for (const p of plan.filter((q) => q.from === '仓库' && /\.[cm]?js$/i.test(q.rel))) {
    for (const [, target] of fs.readFileSync(p.src, 'utf8').matchAll(IMPORT_RE)) {
      const rel = path.posix.join(path.posix.dirname(p.rel), target);
      need(packed.has(rel), `${p.rel} 引用的 ${rel} 不在发布包里`);
    }
  }
  for (const [cmd, sub] of Object.entries(ENTRY_CMDS)) {
    const cmdSrc = path.join(repo, 'BGI_MCP', sub, cmd);
    if (!need(fs.existsSync(cmdSrc), `仓库里缺双击入口 BGI_MCP/${sub}/${cmd}`)) continue;
    const text = fs.readFileSync(cmdSrc, 'latin1');
    need(!/(^|[^\r])\n/.test(text), `${cmd} 的换行不是 CRLF，cmd 的 goto 和标签会出错。` +
      `检查 git 的换行设置（BGI_MCP/${sub}/.gitattributes）后重新检出`);
    plan.push(fromRepo(cmd, cmdSrc));
  }
  for (const guide of GUIDES) {
    const guideSrc = path.join(repo, 'docs', guide);
    if (need(fs.existsSync(guideSrc), `仓库里缺使用说明 docs/${guide}`)) plan.push(fromRepo(guide, guideSrc));
  }
  // 说明之间互相跳转的相对链接，都要在包里有对应文件
  const packageRels = [...plan.map((p) => p.rel), 'SHA256SUMS.txt'];
  for (const p of plan.filter((q) => GUIDES.includes(q.rel))) {
    for (const msg of brokenGuideLinks((p.data ?? fs.readFileSync(p.src)).toString('utf8'), p.rel, packageRels)) problems.push(`${p.rel} ${msg}`);
  }

  // 包内路径在 Windows 上不分大小写，不能撞名
  const seen = new Map();
  for (const p of plan) {
    const k = lower(p.rel);
    if (seen.has(k)) problems.push(`发布包里有两个同名文件：${p.rel}（来自${p.from}和${seen.get(k)}）`);
    else seen.set(k, p.from);
  }

  // 6. 逐个文件查内容。有问题的先全部列出来，一个都不写
  {
    const home = homePatterns();
    const versionPats = [Buffer.from(opts.version, 'utf16le'), Buffer.from(opts.version, 'utf8')];
    for (const p of plan) {
      const isExe = ['bettergi.exe', lower(UPDATER)].includes(lower(p.rel));
      const r = p.data
        ? scanBuffer(p.data, home, p.from === '仓库')
        : scanFile(p.src, p.rel, home, isExe ? versionPats : []);
      p.sha256 = r.sha256;
      p.size = r.size;
      for (const msg of r.problems) problems.push(`${p.rel}（来自${p.from}）${msg}`);
      if (isExe && !versionPats.some((v) => r.hits.has(v))) {
        warnings.push(`${p.rel} 里没找到版本号 ${opts.version}，确认编译时给的是这个版本号`);
      }
    }
  }
  if (problems.length) return { ok: false, problems, warnings };

  // 7. 写到 .partial，写完改名
  fs.mkdirSync(partial, { recursive: true });
  try {
    for (const p of plan) {
      const dst = path.join(partial, ...p.rel.split('/'));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      if (p.data) fs.writeFileSync(dst, p.data);
      else fs.copyFileSync(p.src, dst);
    }
    const sums = [...plan].sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
      .map((p) => `${p.sha256}  ${p.rel}\n`).join('');
    fs.writeFileSync(path.join(partial, 'SHA256SUMS.txt'), sums, 'utf8');
    // 杀毒软件常在扫描刚写出的文件，这时改不了名，等一等再试
    for (let left = 30; ; left--) {
      try { fs.renameSync(partial, out); break; } catch (err) {
        if (!left || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
      }
    }
  } catch (err) {
    fs.rmSync(partial, { recursive: true, force: true });
    throw err;
  }

  const total = plan.reduce((s, p) => s + p.size, 0);
  log(`发布包已生成：${out}`);
  log(`  ${plan.length} 个文件，共 ${(total / 1024 / 1024).toFixed(1)} MB，校验和写在 SHA256SUMS.txt`);
  if (excluded.length) log(`  按约定没带 ${excluded.length} 个：\n    ${excluded.join('\n    ')}`);
  if (skipped.length) log(`  仓库里没带进去的 ${skipped.length} 个：\n    ${skipped.join('\n    ')}`);
  let zip = null;
  if (opts.zip) {
    try { zip = zipDirectory(out, zipPath, path.basename(out)); } catch (err) {
      throw new Error(`文件夹已生成，但压缩失败：${err.message}`);
    }
    log(`压缩包已生成：${zipPath}（${(zip.bytes / 1024 / 1024).toFixed(1)} MB）`);
  }
  for (const w of warnings) log(`⚠ ${w}`);
  return { ok: true, out, zipPath: zip ? zipPath : null, files: plan.length, excluded, skipped, warnings };
}

function scanBuffer(buf, home, isText) {
  const problems = isText ? textProblems(buf) : [];
  if (hasHome(buf, home)) problems.push('含本机用户目录');
  return { sha256: crypto.createHash('sha256').update(buf).digest('hex'), size: buf.length, problems, hits: new Set() };
}

function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (err) {
    console.error(`${err.message}\n\n${usage()}`);
    return 2;
  }
  if (opts.help) { console.log(usage()); return 0; }
  let res;
  try { res = pack(opts); } catch (err) {
    console.error(`打包中途出错：${err.message}`);
    return 1;
  }
  if (!res.ok) {
    console.error(`没有打包，先处理下面 ${res.problems.length} 个问题：`);
    for (const p of res.problems) console.error(`  ✗ ${p}`);
    for (const w of res.warnings ?? []) console.error(`  ⚠ ${w}`);
    return 1;
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
