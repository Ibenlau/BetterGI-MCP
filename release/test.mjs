// 打包脚本的离线测试：在临时目录里造假的 Release 产物、官方包、仓库，测主路径和几条拦截。
// Linux、Windows 都能跑：node release/test.mjs

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { pack } from './pack.mjs';
import { makeUpgrade } from './upgrade.mjs';

const PACK = fileURLToPath(new URL('./pack.mjs', import.meta.url));
const VERSION = '0.68.0+mcp.20261213';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bgi-pack-test-'));
let passed = 0;
// 四份说明顶部互相跳转的语言链接，和真文件一样只写文件名，中文名做 URL 编码
const GUIDES = ['使用说明.html', 'guide.zh-Hant.html', 'guide.en.html', 'guide.ja.html'];
const LANG_NAV = '<nav><a href="%E4%BD%BF%E7%94%A8%E8%AF%B4%E6%98%8E.html">简体中文</a>'
  + ' <a href="guide.zh-Hant.html#faq">繁體中文</a> <a href=guide.en.html>English</a>'
  + " <a href='./guide.ja.html'>日本語</a> <a href=\"#faq\">FAQ</a>"
  + ' <a href="https://github.com/Ibenlau/BetterGI-MCP/issues">反馈</a></nav>';

function put(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

// 造一套齐全的输入，返回参数
function fixture(name) {
  const base = path.join(root, name);
  const pub = path.join(base, 'publish');
  put(path.join(pub, 'BetterGI.exe'), Buffer.concat([Buffer.from('MZ fake '), Buffer.from(VERSION, 'utf16le')]));
  for (const d of ['D3DCompiler_47_cor3.dll', 'PenImc_cor3.dll', 'PresentationNative_cor3.dll',
    'vcruntime140_cor3.dll', 'wpfgfx_cor3.dll', 'BetterGI.update.exe', 'BetterGI.pdb', 'avcodec-ffmpeg-61.dll', 'x.lib']) {
    put(path.join(pub, d), 'fake ' + d);
  }
  put(path.join(pub, 'Assets', 'Config', '示例.json'), '{"path":"C:\\\\Users\\\\xxx\\\\Desktop\\\\"}');
  put(path.join(pub, 'User', 'AutoFight', '战斗.txt'), 'ok');
  const off = path.join(base, 'official');
  put(path.join(off, 'Assets', 'Map', 'Editor', 'index.html'), '<html>map</html>');
  put(path.join(off, 'Assets', 'Web', 'ScriptRepo', 'index.html'), '<html>repo</html>');
  put(path.join(off, 'User', 'config.json'), '{"不该被带走":true}');
  const repo = path.join(base, 'repo');
  put(path.join(repo, 'BGI_MCP', 'server', 'server.mjs'), '// server');
  put(path.join(repo, 'BGI_MCP', 'server', 'win.ps1'), '# ps');
  put(path.join(repo, 'BGI_MCP', 'server', 'test.mjs'), '// test');
  put(path.join(repo, 'BGI_MCP', 'server', 'test-logic.mjs'), '// test');
  put(path.join(repo, 'BGI_MCP', 'setup', 'setup.mjs'), '// setup');
  put(path.join(repo, 'BGI_MCP', 'accounts', 'service.mjs'), '// accounts');
  put(path.join(repo, 'BGI_MCP', 'accounts', 'uac-free.ps1'), '# ps');
  put(path.join(repo, 'BGI_MCP', 'accounts', 'test.mjs'), '// test');
  put(path.join(repo, 'BGI_MCP', 'accounts', 'test-panel.ps1'), '# test');
  put(path.join(repo, 'BGI_MCP', 'accounts', 'panel.ps1'), '# panel');
  put(path.join(repo, 'BGI_MCP', 'accounts', 'panel-lang.json'), '{}');
  for (const x of ['panel.xaml', 'panel-card.xaml', 'panel.ico']) put(path.join(repo, 'BGI_MCP', 'accounts', x), '<x/>');
  for (const c of ['切换账号.cmd', 'Switch-Account.cmd']) put(path.join(repo, 'BGI_MCP', 'accounts', c), '@echo off\r\n');
  put(path.join(repo, 'BGI_MCP', 'accounts', 'data', 'accounts.json'), '{}');
  put(path.join(repo, 'BGI_MCP', 'setup', '.gitattributes'), '*.cmd text eol=crlf\n');
  put(path.join(repo, 'BGI_MCP', 'setup', 'lang-en.mjs'), 'export default {};');
  put(path.join(repo, 'BGI_MCP', 'setup', 'lang-zh-Hant.mjs'), 'export default {};');
  put(path.join(repo, 'BGI_MCP', 'setup', '接入AI客户端.cmd'), '@echo off\r\nchcp 65001 >nul\r\n');
  put(path.join(repo, 'BGI_MCP', 'setup', 'Connect-AI-Client.cmd'), '@echo off\r\nchcp 65001 >nul\r\n');
  for (const g of GUIDES) put(path.join(repo, 'docs', g), `<html>${LANG_NAV}<h2 id="faq">${g}</h2></html>`);
  put(path.join(base, 'node.exe'), 'fake node');
  put(path.join(base, 'NODE_LICENSE'), 'Node.js license');
  put(path.join(base, 'COPYING'), 'GPL-3.0');
  const lib = (type) => ({ type });
  const pkgs = { 'Has.License/1.0.0': 'Has own license text', 'YamlDotNet/16.3.0': null, 'Only.Empty/1.0.0': null };
  put(path.join(base, 'deps.json'), JSON.stringify({
    runtimeTarget: { name: 't' },
    targets: { t: { [`BetterGI/${VERSION}`]: {}, 'Has.License/1.0.0': { runtime: { 'a.dll': {} } }, 'YamlDotNet/16.3.0': { native: { 'b.dll': {} } }, 'Only.Empty/1.0.0': {} } },
    libraries: { [`BetterGI/${VERSION}`]: lib('project'), ...Object.fromEntries(Object.keys(pkgs).map((k) => [k, lib('package')])) },
  }));
  for (const [k, text] of Object.entries(pkgs)) {
    const dir = path.join(base, 'nuget', ...k.toLowerCase().split('/')), id = k.split('/')[0];
    put(path.join(dir, `${id.toLowerCase()}.nuspec`), `<package><license type="expression">MIT</license><copyright>${id} 作者</copyright></package>`);
    if (text) put(path.join(dir, 'LICENSE.txt'), text);
  }
  return {
    opts: {
      publish: pub, deps: path.join(base, 'deps.json'), nuget: path.join(base, 'nuget'), official: off, node: path.join(base, 'node.exe'),
      'node-license': path.join(base, 'NODE_LICENSE'), 'bgi-license': path.join(base, 'COPYING'),
      'source-url': 'https://github.com/example/source', version: VERSION,
      out: path.join(base, 'BetterGI-MCP'), repo,
    },
    nodeSha256: crypto.createHash('sha256').update('fake node').digest('hex'),
    base, pub, repo,
  };
}

function cli(opts, extra = []) {
  const args = Object.entries(opts).flatMap(([k, v]) => [`--${k}`, v]);
  return spawnSync(process.execPath, [PACK, ...args, ...extra], { encoding: 'utf8' });
}

function quiet(opts, nodeSha256) {
  const lines = [];
  const res = pack(opts, (l) => lines.push(l), { nodeSha256 });
  return { res, text: lines.join('\n') };
}

// 只为测试读 zip：列出条目，取出文件内容
function readZip(file) {
  const buf = fs.readFileSync(file);
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    const data = method === 8 ? zlib.inflateRawSync(raw) : raw;
    entries.set(name, { flags, crc, data });
    p += 46 + nlen + xlen + clen;
  }
  return entries;
}

function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('主路径：拼出第 10 节的目录，排除该排除的，写校验和、打 zip', () => {
    const f = fixture('ok');
    const { res, text } = quiet({ ...f.opts, zip: true }, f.nodeSha256);
    assert.equal(res.ok, true, JSON.stringify(res.problems));
    const out = f.opts.out;
    const has = (rel) => fs.existsSync(path.join(out, ...rel.split('/')));
    for (const rel of ['BetterGI.exe', 'wpfgfx_cor3.dll', 'Assets/Config/示例.json', 'User/AutoFight/战斗.txt',
      'Assets/Map/Editor/index.html', 'Assets/Web/ScriptRepo/index.html', '接入AI客户端.cmd', 'Connect-AI-Client.cmd',
      '切换账号.cmd', 'Switch-Account.cmd', 'BGI_MCP/accounts/panel.ps1', 'BGI_MCP/accounts/panel-lang.json', 'BGI_MCP/accounts/panel.xaml', 'BGI_MCP/accounts/panel-card.xaml', 'BGI_MCP/accounts/panel.ico', ...GUIDES, 'BGI_MCP/node/node.exe', 'BGI_MCP/server/server.mjs', 'BGI_MCP/server/win.ps1', 'BGI_MCP/setup/setup.mjs',
      'BGI_MCP/setup/lang-en.mjs', 'BGI_MCP/setup/lang-zh-Hant.mjs', 'BGI_MCP/accounts/service.mjs', 'BGI_MCP/accounts/uac-free.ps1',
      'LICENSES/BetterGI-GPL-3.0.txt', 'LICENSES/Node.js-LICENSE.txt', 'LICENSES/源码地址.txt', 'SHA256SUMS.txt']) {
      assert.ok(has(rel), `缺 ${rel}`);
    }
    for (const rel of ['BetterGI.update.exe', 'BetterGI.pdb', 'avcodec-ffmpeg-61.dll', 'x.lib', 'User/config.json',
      'BGI_MCP/server/test.mjs', 'BGI_MCP/server/test-logic.mjs', 'BGI_MCP/setup/.gitattributes',
      'BGI_MCP/accounts/test.mjs', 'BGI_MCP/accounts/test-panel.ps1', 'BGI_MCP/accounts/切换账号.cmd', 'BGI_MCP/accounts/data/accounts.json',
      'BGI_MCP/setup/接入AI客户端.cmd', 'BGI_MCP/setup/Connect-AI-Client.cmd']) {
      assert.ok(!has(rel), `不该有 ${rel}`);
    }
    assert.ok(!res.warnings.length, res.warnings.join('\n'));
    assert.match(text, /按约定没带 4 个/);
    assert.match(fs.readFileSync(path.join(out, 'LICENSES', '源码地址.txt'), 'utf8'), /github\.com\/example/);

    const lic = (n) => fs.readFileSync(path.join(out, 'LICENSES', n), 'utf8');
    assert.match(lic('第三方组件清单.txt'), /Has\.License 1\.0\.0[\s\S]*YamlDotNet 16\.3\.0\r\n {4}许可证：MIT\r\n {4}版权：YamlDotNet 作者/);
    assert.ok(!lic('第三方组件清单.txt').includes('Only.Empty'), '没带文件的空壳包不列');
    assert.match(lic('第三方许可证原文.txt'), /适用于：Has\.License 1\.0\.0\r\n[\s\S]*Has own license text[\s\S]*Antoine Aubry/);

    const sums = fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'utf8').trim().split('\n');
    assert.equal(sums.length, res.files);
    for (const line of sums) {
      const [hash, rel] = line.split('  ');
      const got = crypto.createHash('sha256').update(fs.readFileSync(path.join(out, ...rel.split('/')))).digest('hex');
      assert.equal(got, hash, rel);
    }

    const zip = readZip(res.zipPath);
    const cmd = zip.get('BetterGI-MCP/接入AI客户端.cmd');
    assert.ok(cmd, '压缩包里的中文文件名没读出来');
    assert.ok(cmd.flags & 0x0800, '没设 UTF-8 标志');
    assert.equal(cmd.data.toString('utf8'), '@echo off\r\nchcp 65001 >nul\r\n');
    assert.equal(zip.get('BetterGI-MCP/LICENSES/源码地址.txt').data.toString('utf8'),
      fs.readFileSync(path.join(out, 'LICENSES', '源码地址.txt'), 'utf8'));
    assert.ok(zip.has('BetterGI-MCP/BGI_MCP/node/node.exe'));
    assert.ok(zip.has('BetterGI-MCP/Connect-AI-Client.cmd') && zip.has('BetterGI-MCP/guide.ja.html'));
    assert.equal(zip.size, sums.length + 1 + [...zip.keys()].filter((k) => k.endsWith('/')).length);
  });

  test('输出目录已存在：不覆盖，请用户换名字', () => {
    const f = fixture('exists');
    put(path.join(f.opts.out, '旧文件.txt'), '旧的');
    const r = cli(f.opts);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /输出目录已经存在[\s\S]*换个名字/);
    assert.deepEqual(fs.readdirSync(f.opts.out), ['旧文件.txt']);
  });

  test('node.exe 不是固定版本：停下并给出下载地址', () => {
    const f = fixture('node');
    const r = cli(f.opts);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /node\.exe 不是官方 v26\.15\.0[\s\S]*nodejs\.org\/dist\/v26\.15\.0\/win-x64\/node\.exe/);
    assert.ok(!fs.existsSync(f.opts.out) && !fs.existsSync(f.opts.out + '.partial'));
  });

  test('混入配置、日志、本机路径、密钥：全部列出，一个文件都不写', () => {
    const f = fixture('dirty');
    put(path.join(f.pub, 'User', 'config.json'), '{}');
    put(path.join(f.pub, 'log', 'better-genshin-impact20261213.log'), 'log');
    put(path.join(f.pub, 'Assets', 'Config', '本机.json'), JSON.stringify({ p: path.join(os.homedir(), 'BetterGI') + path.sep }));
    put(path.join(f.pub, 'Assets', 'Config', '别人.json'), '{"p":"D:\\\\Users\\\\zhangsan\\\\Desktop\\\\a.png"}');
    put(path.join(f.pub, 'Assets', 'Config', 'key.txt'), 'key = sk-ant-abcdefghijklmnopqrstuvwxyz0123');
    put(path.join(f.repo, 'BGI_MCP', 'server', 'id_rsa'), 'x');
    put(path.join(f.repo, 'docs', 'guide.en.html'), `<html>${LANG_NAV}<p>C:\\Users\\lisi\\Desktop\\</p></html>`);
    put(path.join(f.pub, 'Connect-AI-Client.cmd'), 'echo old');
    const { res } = quiet(f.opts, f.nodeSha256);
    assert.equal(res.ok, false);
    const all = res.problems.join('\n');
    for (const re of [/User\/config\.json/, /日志：log\//, /本机\.json[\s\S]*本机用户目录/,
      /别人\.json[\s\S]*zhangsan/, /key\.txt[\s\S]*API 密钥/, /BGI_MCP\/server 里有疑似 SSH 私钥/,
      /guide\.en\.html（来自仓库）[\s\S]*lisi/, /重名：Connect-AI-Client\.cmd/]) {
      assert.match(all, re);
    }
    assert.ok(!fs.existsSync(f.opts.out) && !fs.existsSync(f.opts.out + '.partial'));
    assert.ok(fs.existsSync(path.join(f.pub, 'User', 'config.json')), '不能悄悄删掉用户的文件');
  });

  test('缺必需文件：说清缺什么', () => {
    const f = fixture('missing');
    fs.rmSync(path.join(f.repo, 'BGI_MCP', 'setup', '接入AI客户端.cmd'));
    fs.rmSync(path.join(f.repo, 'docs', '使用说明.html'));
    fs.rmSync(path.join(f.repo, 'docs', 'guide.ja.html'));
    put(path.join(f.repo, 'BGI_MCP', 'setup', 'Connect-AI-Client.cmd'), '@echo off\nchcp 65001 >nul\n');
    fs.rmSync(path.join(f.pub, 'PenImc_cor3.dll'));
    fs.rmSync(path.join(f.base, 'nuget', 'has.license', '1.0.0', 'LICENSE.txt'));
    fs.rmSync(path.join(f.base, 'official', 'Assets', 'Web'), { recursive: true });
    const { res } = quiet(f.opts, f.nodeSha256);
    assert.equal(res.ok, false);
    const all = res.problems.join('\n');
    for (const re of [/缺双击入口 BGI_MCP\/setup\/接入AI客户端\.cmd/, /缺使用说明 docs\/使用说明\.html/,
      /缺使用说明 docs\/guide\.ja\.html/, /Connect-AI-Client\.cmd 的换行不是 CRLF/, /PenImc_cor3\.dll[\s\S]*SelfContained/,
      /Has\.License 1\.0\.0 没有许可证原文/, /官方 0\.68\.0 目录里缺 Assets\/Web\/ScriptRepo\/index\.html/]) {
      assert.match(all, re);
    }
  });

  test('说明里的相对链接失效：指出哪份说明、哪个链接，一个文件都不写', () => {
    const f = fixture('links');
    const en = path.join(f.repo, 'docs', 'guide.en.html');
    put(en, fs.readFileSync(en, 'utf8').replace('guide.zh-Hant.html#faq', 'guide.zh-TW.html#faq')
      .replace(encodeURIComponent('使用说明.html'), encodeURIComponent('使用說明.html')) + '<a href="../outside.html">x</a>');
    const { res } = quiet(f.opts, f.nodeSha256);
    assert.equal(res.ok, false);
    const all = res.problems.join('\n');
    for (const re of [/guide\.en\.html .*guide\.zh-TW\.html#faq.*不在发布包里/, /guide\.en\.html .*使用說明\.html 不在发布包里/,
      /guide\.en\.html .*\.\.\/outside\.html.*发布包外面/]) {
      assert.match(all, re);
    }
    assert.equal(res.problems.length, 3, all);
    assert.ok(!fs.existsSync(f.opts.out) && !fs.existsSync(f.opts.out + '.partial'));
  });

  test('参数不对：版本号格式、少参数', () => {
    const f = fixture('args');
    const bad = cli({ ...f.opts, version: '0.68.0-mcp' });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /版本号.*0\.68\.0\+mcp\.20261213/);
    assert.equal(cli({ ...f.opts, version: '0.68.0+mcp.20261213.10' }).status, 1);
    const { out, ...rest } = f.opts;
    void out;
    assert.match(cli(rest).stderr, /缺参数 --out/);
  });

  test('升级包：只装变了的文件，不套文件夹；会盖掉用户文件就停', () => {
    const base = path.join(root, 'upgrade');
    const sums = (dir, files) => {
      for (const [rel, text] of Object.entries(files)) put(path.join(dir, ...rel.split('/')), text);
      put(path.join(dir, 'SHA256SUMS.txt'), Object.entries(files).map(([rel, text]) => `${crypto.createHash('sha256').update(text).digest('hex')}  ${rel}\n`).join(''));
      return path.join(dir, 'SHA256SUMS.txt');
    };
    const same = { 'Assets/大图.bin': '不变', 'User/AutoFight/战斗.txt': '用户可能改过' };
    const v1 = sums(path.join(base, 'v1'), { ...same, 'BetterGI.exe': '1', 'User/I18n/en.json': '1', '旧.txt': 'x' });
    const v2 = sums(path.join(base, 'v2'), { ...same, 'BetterGI.exe': '2', 'User/I18n/en.json': '3' });
    const newDir = path.join(base, 'v3');
    sums(newDir, { ...same, 'BetterGI.exe': '3', 'User/I18n/en.json': '3', '切换账号.cmd': '新' });
    const out = path.join(base, 'up.zip');
    const r = makeUpgrade({ newDir, olds: [v1, v2], out }, () => {});
    assert.deepEqual(r.left, ['旧.txt']);
    const files = [...readZip(out).keys()].filter((k) => !k.endsWith('/')).sort();
    assert.deepEqual(files, ['BetterGI.exe', 'SHA256SUMS.txt', 'User/I18n/en.json', '切换账号.cmd'].sort());

    sums(newDir, { ...same, 'BetterGI.exe': '3', 'User/AutoFight/战斗.txt': '新版改了' });
    assert.throws(() => makeUpgrade({ newDir, olds: [v2], out: path.join(base, 'bad.zip') }, () => {}), /战斗\.txt/);
  });

  console.log(`\n全部通过：${passed} 项`);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
