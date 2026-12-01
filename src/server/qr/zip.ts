import { asciiEntryName } from "../../shared/lib/zip-name";

export { asciiEntryName };

/*
 * A minimal ZIP writer (stored entries, no compression): PNG and SVG files are already compact, and this keeps
 * "Download all" (design 4.3) free of another dependency. Plain module so tests read back what the route sends.
 */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const dosStamp = (now: Date) => ({
  time: ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xffff,
  date: (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff,
});

/**
 * HEY-213: the same ZIP, written entry by entry, so a large archive (a Batch Studio run of thousands of labels) streams
 * to storage instead of being held in memory twice. `entry` returns the bytes to write for one file; `end` the central
 * directory. Stored entries; up to 65,535 entries and 4 GB (no ZIP64), which the callers' limits stay well under.
 */
export class ZipWriter {
  private offset = 0;
  private readonly centrals: Buffer[] = [];
  private count = 0;
  private readonly stamp: { time: number; date: number };

  constructor(now = new Date()) {
    this.stamp = dosStamp(now);
  }

  entry(fileName: string, data: Uint8Array): Buffer[] {
    const name = Buffer.from(fileName, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(this.stamp.time, 10);
    local.writeUInt16LE(this.stamp.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(this.stamp.time, 12);
    central.writeUInt16LE(this.stamp.date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(this.offset, 42);
    this.centrals.push(central, name);
    this.offset += 30 + name.length + data.length;
    this.count++;
    return [local, name, Buffer.from(data.buffer, data.byteOffset, data.byteLength)];
  }

  end(): Buffer {
    const dir = Buffer.concat(this.centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.count, 8);
    end.writeUInt16LE(this.count, 10);
    end.writeUInt32LE(dir.length, 12);
    end.writeUInt32LE(this.offset, 16);
    return Buffer.concat([dir, end]);
  }
}

/** A ZIP archive of the given files (names are UTF-8; each name should be unique). */
export function zipFiles(files: { name: string; data: Uint8Array }[], now = new Date()): Buffer {
  const zip = new ZipWriter(now);
  const parts = files.flatMap((f) => zip.entry(f.name, f.data));
  return Buffer.concat([...parts, zip.end()]);
}

/**
 * Names for the entries of one ZIP: ASCII (asciiEntryName) and unique after that normalization ("Café menu" and
 * "Cafe menu" are both "cafe-menu" → the second is "cafe-menu-2"), compared without case, so no file overwrites
 * another when it's extracted on a case-insensitive disk.
 */
export function zipEntryNamer(fallback = "qr-code") {
  const used = new Set<string>();
  return (base: string, ext: string) => {
    const first = asciiEntryName(base, ext, fallback);
    const dot = first.lastIndexOf(".");
    let name = first;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${first.slice(0, dot)}-${i}${first.slice(dot)}`;
    used.add(name.toLowerCase());
    return name;
  };
}
