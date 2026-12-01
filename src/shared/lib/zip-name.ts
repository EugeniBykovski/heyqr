/*
 * HEY-211 ZIP entry names, shared: the server's ZIP writers (server/qr/zip.ts) and HEY-213's Batch Studio checks in
 * the browser use the same normalization, so a filename collision is found before launch exactly as the ZIP would
 * produce it.
 */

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
