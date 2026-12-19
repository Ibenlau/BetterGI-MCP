// 零依赖的 zip 写入：只用 Node 自带的 zlib。
// 文件名一律按 UTF-8 写，并设通用标志第 11 位；另附 Info-ZIP 的 Unicode 路径扩展字段（0x7075），
// 照顾只认这个字段的老解压工具。中文文件名在 Windows 资源管理器里解压是否正常，还没在 Windows 上验证。
// 不支持 ZIP64：条目超过 65535 个或压缩包超过 4 GB 时直接报错，不会写出坏包。

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const LIMIT32 = 0xffffffff;

let crcTable;
export function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const y = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((y - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function unicodePathExtra(nameBuf) {
  const extra = Buffer.alloc(4 + 5 + nameBuf.length);
  extra.writeUInt16LE(0x7075, 0);
  extra.writeUInt16LE(5 + nameBuf.length, 2);
  extra.writeUInt8(1, 4);
  extra.writeUInt32LE(crc32(nameBuf), 5);
  nameBuf.copy(extra, 9);
  return extra;
}

// 把 srcDir 整个打进 zipPath，压缩包里的顶层文件夹叫 topName，给空字符串就不套文件夹。
// 先写到 zipPath.partial，写完再改名，中途出错不会留下看似完整的包。
export function zipDirectory(srcDir, zipPath, topName) {
  const entries = [];
  (function walk(dir, rel) {
    const items = fs.readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const it of items) {
      const r = rel ? rel + '/' + it.name : it.name;
      const full = path.join(dir, it.name);
      if (it.isDirectory()) { entries.push({ name: r + '/', full, dir: true }); walk(full, r); }
      else if (it.isFile()) entries.push({ name: r, full, dir: false });
    }
  })(srcDir, topName);
  if (topName) entries.unshift({ name: topName + '/', full: srcDir, dir: true });
  if (entries.length > 0xffff) {
    throw new Error(`文件太多（${entries.length} 个），这个脚本不支持 ZIP64，请改用其他工具压缩`);
  }

  const tmp = zipPath + '.partial';
  const fd = fs.openSync(tmp, 'wx');
  const central = [];
  let offset = 0;
  const write = (buf) => { fs.writeSync(fd, buf); offset += buf.length; };
  try {
    for (const e of entries) {
      const nameBuf = Buffer.from(e.name, 'utf8');
      const extra = unicodePathExtra(nameBuf);
      const { time, date } = dosDateTime(fs.statSync(e.full).mtime);
      let data = Buffer.alloc(0), method = 0, crc = 0, usize = 0;
      if (!e.dir) {
        const raw = fs.readFileSync(e.full);
        if (raw.length >= LIMIT32) throw new Error(`${e.name} 超过 4 GB，不支持`);
        crc = crc32(raw);
        usize = raw.length;
        const deflated = zlib.deflateRawSync(raw);
        if (deflated.length < raw.length) { data = deflated; method = 8; } else data = raw;
      }
      if (offset + 30 + nameBuf.length + extra.length + data.length >= LIMIT32) {
        throw new Error('压缩包超过 4 GB，这个脚本不支持 ZIP64，请改用其他工具压缩');
      }
      const head = Buffer.alloc(30);
      head.writeUInt32LE(0x04034b50, 0);
      head.writeUInt16LE(20, 4);
      head.writeUInt16LE(0x0800, 6);
      head.writeUInt16LE(method, 8);
      head.writeUInt16LE(time, 10);
      head.writeUInt16LE(date, 12);
      head.writeUInt32LE(crc, 14);
      head.writeUInt32LE(data.length, 18);
      head.writeUInt32LE(usize, 22);
      head.writeUInt16LE(nameBuf.length, 26);
      head.writeUInt16LE(extra.length, 28);
      const localOffset = offset;
      write(head); write(nameBuf); write(extra); write(data);

      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(20, 4);
      cd.writeUInt16LE(20, 6);
      cd.writeUInt16LE(0x0800, 8);
      cd.writeUInt16LE(method, 10);
      cd.writeUInt16LE(time, 12);
      cd.writeUInt16LE(date, 14);
      cd.writeUInt32LE(crc, 16);
      cd.writeUInt32LE(data.length, 20);
      cd.writeUInt32LE(usize, 24);
      cd.writeUInt16LE(nameBuf.length, 28);
      cd.writeUInt16LE(extra.length, 30);
      cd.writeUInt32LE(e.dir ? 0x10 : 0, 38);
      cd.writeUInt32LE(localOffset, 42);
      central.push(cd, nameBuf, extra);
    }
    const cdStart = offset;
    for (const b of central) write(b);
    if (offset >= LIMIT32) throw new Error('压缩包超过 4 GB，这个脚本不支持 ZIP64，请改用其他工具压缩');
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(offset - cdStart, 12);
    end.writeUInt32LE(cdStart, 16);
    write(end);
    fs.closeSync(fd);
  } catch (err) {
    fs.closeSync(fd);
    fs.rmSync(tmp, { force: true });
    throw err;
  }
  fs.renameSync(tmp, zipPath);
  return { entries: entries.length, bytes: offset };
}
