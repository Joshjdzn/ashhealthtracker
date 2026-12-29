/* A plain .zip, written and read without a library: enough for the
   documents archive (server/app.mjs, /api/docs/archive).

   Writing stores files as they are (no compression: PDFs and photos are
   already compressed). Reading accepts stored and deflated entries, so an
   archive that was unzipped and zipped again on a computer still restores.
   Limits: no ZIP64 (under 4 GB, 65,535 files), no encryption, and every
   name is checked so nothing can point outside the archive. */

import { crc32, inflateRawSync } from "node:zlib";

/** files: [{ name, data: Buffer, date? }] → Buffer (a .zip) */
export function writeZip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const data = Buffer.from(f.data);
    const crc = crc32(data) >>> 0;
    const d = f.date ? new Date(f.date) : new Date();
    const dosTime = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() / 2) & 31);
    const dosDate = (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0, 8);
    lh.writeUInt16LE(dosTime, 10); lh.writeUInt16LE(dosDate, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, name, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(dosTime, 12); ch.writeUInt16LE(dosDate, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** A .zip → [{ name, data }], refusing anything unsafe or larger than maxEntry. */
export function readZip(buf, { maxEntry = 20 * 1024 * 1024, maxFiles = 5000 } = {}) {
  const b = Buffer.from(buf);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) if (b.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("That isn't a .zip file");
  const count = b.readUInt16LE(eocd + 10), cdOffset = b.readUInt32LE(eocd + 16);
  if (count > maxFiles) throw new Error("That archive has too many files");
  const out = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== 0x02014b50) throw new Error("That .zip is damaged");
    const method = b.readUInt16LE(p + 10), flags = b.readUInt16LE(p + 8);
    const csize = b.readUInt32LE(p + 20), size = b.readUInt32LE(p + 24);
    const nlen = b.readUInt16LE(p + 28), xlen = b.readUInt16LE(p + 30), clen = b.readUInt16LE(p + 32);
    const local = b.readUInt32LE(p + 42);
    const name = b.slice(p + 46, p + 46 + nlen).toString("utf8");
    p += 46 + nlen + xlen + clen;
    if (name.endsWith("/")) continue; // a folder
    if (flags & 1) throw new Error("Encrypted archives can't be read");
    if (name.includes("..") || name.startsWith("/") || /^[a-z]:/i.test(name) || name.includes("\\")) throw new Error("That archive has an unsafe file name");
    if (size > maxEntry || csize > maxEntry) throw new Error(`“${name.slice(0, 60)}” is larger than allowed`);
    if (b.readUInt32LE(local) !== 0x04034b50) throw new Error("That .zip is damaged");
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const raw = b.slice(start, start + csize);
    const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw, { maxOutputLength: maxEntry }) : null;
    if (!data) throw new Error("That .zip uses a compression method Ash HQ can't read");
    if (data.length !== size || (crc32(data) >>> 0) !== b.readUInt32LE(p - 46 - nlen - xlen - clen + 16)) throw new Error(`“${name.slice(0, 60)}” is damaged in the archive`);
    out.push({ name, data });
  }
  return out;
}
