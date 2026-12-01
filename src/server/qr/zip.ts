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

/** A ZIP archive of the given files (names are UTF-8; each name should be unique). */
export function zipFiles(files: { name: string; data: Uint8Array }[], now = new Date()): Buffer {
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xffff;
  const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(f.data.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, Buffer.from(f.data));
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(f.data.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + f.data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

/**
 * A ZIP entry's file name in plain ASCII ("Little Fern Café Table tent" → "little-fern-cafe-table-tent.png"). The UTF-8
 * flag is right, but command-line extractors at print shops and on macOS (Info-ZIP unzip 6.00) ignore it and fail to
 * create non-ASCII names, so those files never come out. Accents are dropped, other characters become dashes, the
 * extension is kept, and a name with nothing left (all Cyrillic or CJK, say) becomes `fallback`.
 */
export function asciiEntryName(base: string, ext: string, fallback = "qr-code"): string {
  const stem = base
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^A-Za-z0-9.]+/g, "-")
    // A dot stays only between digits (145.8x145.8mm); any other dot would read as an extension.
    .replace(/(?<![0-9])\.|\.(?![0-9])/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 120)
    .replace(/-$/, "");
  return `${stem || fallback}.${ext.replace(/[^A-Za-z0-9]/g, "").toLowerCase() || "bin"}`;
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
