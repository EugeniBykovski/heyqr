import { layoutCapacity } from "@heyqr/qr-core";
import { describe, expect, it } from "vitest";
import { designToLayout, DEFAULT_DESIGN } from "../../qr";
import { manifestCsv } from "./manifest";
import { checkRows, guessMapping, rowPayload, suggestSuffix } from "./rows";
import { parseTable } from "./table";
import { filenameFor, templateProblems, templateVariables, withoutIllegal, type BatchPatterns } from "./template";

const URL_TPL: BatchPatterns = {
  kind: "url",
  content: "https://brand.com/products/{{id}}",
  caption: "Serial {{id}}",
  filename: "product-{{id}}.svg",
};
const TEXT_TPL: BatchPatterns = { kind: "text", content: "{{id}}", caption: "", filename: "bin-{{id}}.png" };
const layout = designToLayout({ ...DEFAULT_DESIGN, preset: "qr" });

const table = (text: string) => {
  const t = parseTable(text);
  if (!t.ok) throw new Error(t.problem);
  return t.table;
};

describe("Batch Studio sheet reading (HEY-213)", () => {
  it("keeps every cell as text, leading zeros included", () => {
    const t = table("serial,sku\n000124,BRD-MUG-350\n000125,BRD-MUG-350\n");
    expect(t.header).toEqual(["serial", "sku"]);
    expect(t.rows).toEqual([
      ["000124", "BRD-MUG-350"],
      ["000125", "BRD-MUG-350"],
    ]);
  });

  it("reads quoted fields, a BOM and CRLF, LF and CR line endings", () => {
    const t = table('﻿id,note\r\n000124,"a, b"\r\n"000125","say ""hi""\nnext line"\r000126,plain');
    expect(t.header).toEqual(["id", "note"]);
    expect(t.rows).toEqual([
      ["000124", "a, b"],
      ["000125", 'say "hi"\nnext line'],
      ["000126", "plain"],
    ]);
  });

  it("detects semicolons (European Excel) and tabs (a paste from a sheet)", () => {
    expect(table("id;lot\n000124;L24").delimiter).toBe(";");
    const pasted = table("serial\tsku\n000124\tBRD-MUG-350\n");
    expect(pasted.delimiter).toBe("\t");
    expect(pasted.rows[0]).toEqual(["000124", "BRD-MUG-350"]);
  });

  it("reads a single pasted column and skips blank lines", () => {
    const t = table("id\n000124\n\n000125\n");
    expect(t.rows).toEqual([["000124"], ["000125"]]);
  });

  it("refuses an unclosed quote, a duplicate column and a header without rows", () => {
    expect(parseTable('id\n"000124')).toEqual({ ok: false, problem: "unclosed_quote" });
    expect(parseTable("id,ID\n1,2")).toEqual({ ok: false, problem: "duplicate_column" });
    expect(parseTable("id\n")).toEqual({ ok: false, problem: "no_rows" });
  });
});

describe("Batch Studio templates (HEY-213)", () => {
  it("finds the variables of content, caption and filename", () => {
    expect(templateVariables(URL_TPL)).toEqual(["id"]);
    expect(templateVariables({ ...URL_TPL, caption: "{{ SKU }} · {{lot}}" })).toEqual(["id", "sku", "lot"]);
  });

  it("keeps the filename's extension in step with the format", () => {
    expect(filenameFor("product-{{id}}.svg", "png")).toBe("product-{{id}}.png");
    expect(filenameFor("product-{{id}}", "svg")).toBe("product-{{id}}.svg");
  });

  it("needs {{id}} in a legal filename and a URL pattern that makes an address", () => {
    expect(templateProblems("Labels", URL_TPL)).toEqual([]);
    expect(templateProblems("Labels", { ...URL_TPL, filename: "product.svg" })).toContain("filename_needs_id");
    expect(templateProblems("Labels", { ...URL_TPL, filename: "a/{{id}}.svg" })).toContain("filename_invalid");
    expect(templateProblems("Labels", { ...URL_TPL, content: "ftp://x/{{id}}" })).toContain("content_invalid_url");
    expect(templateProblems("", URL_TPL)).toContain("name_empty");
  });

  it("makes the exact payloads: a normalized website address, or the text as written", () => {
    expect(rowPayload(URL_TPL, { id: "000124" })).toEqual({ ok: true, payload: "https://brand.com/products/000124" });
    expect(rowPayload({ ...URL_TPL, content: "brand.com/p/{{id}}" }, { id: "7" })).toEqual({ ok: true, payload: "https://brand.com/p/7" });
    expect(rowPayload(TEXT_TPL, { id: "000124" })).toEqual({ ok: true, payload: "000124" });
    expect(rowPayload(URL_TPL, { id: "a b" })).toEqual({ ok: false });
  });
});

describe("Batch Studio row checks (HEY-213)", () => {
  const check = (rows: string[][], patterns = URL_TPL, header = ["serial", "sku"]) => {
    const r = checkRows({ patterns, layout, format: "svg", header, rows, mapping: { id: "serial", sku: "sku" } });
    if (!r.ok) throw new Error(r.problem);
    return r;
  };

  it("resolves payload, caption and filename per row and keeps 000124", () => {
    const r = check([["000124", "x"]]);
    expect(r.rows[0]).toMatchObject({
      sheetRow: 2,
      id: "000124",
      payload: "https://brand.com/products/000124",
      caption: "Serial 000124",
      filename: "product-000124.svg",
      issue: null,
    });
  });

  it("blocks an unmapped variable and guesses a column with the variable's name", () => {
    expect(checkRows({ patterns: URL_TPL, layout, format: "svg", header: ["serial"], rows: [["1"]], mapping: {} })).toEqual({
      ok: false,
      problem: "unmapped",
      unmapped: ["id"],
    });
    expect(guessMapping(URL_TPL, ["ID", "sku"])).toEqual({ id: "ID" });
  });

  it("flags blank IDs, missing values, duplicates, bad and colliding filenames, unsupported content", () => {
    const tpl = { ...URL_TPL, caption: "{{lot}}" };
    const r = checkRows({
      patterns: tpl,
      layout,
      format: "svg",
      header: ["serial", "lot"],
      mapping: { id: "serial", lot: "lot" },
      rows: [
        ["000124", "L1"],
        ["", "L1"],
        ["000125", ""],
        ["000124", "L1"],
        ["001121/", "L1"],
        ["001122-A", "L1"],
        ["001122-a", "L1"],
        ["a b", "L1"],
      ],
    });
    if (!r.ok) throw new Error();
    expect(r.rows.map((x) => x.issue)).toEqual([
      null,
      "blank_id",
      "missing_value",
      "duplicate_id",
      // "001121/" still makes a valid address; only the file name is refused.
      "invalid_filename",
      null,
      "filename_collision",
      "unsupported_content",
    ]);
    expect(r.rows[3]?.ref).toEqual({ sheetRow: 2 });
    expect(r.rows[6]?.ref).toEqual({ sheetRow: 7 });
    expect(r).toMatchObject({ valid: 2, invalid: 6 });
  });

  it("finds filename collisions after the ZIP's ASCII normalization", () => {
    const r = check([["café-1"], ["cafe-1"]], URL_TPL, ["serial"]);
    expect(r.rows.map((x) => [x.filename, x.issue])).toEqual([
      ["product-cafe-1.svg", null],
      ["product-cafe-1.svg", "filename_collision"],
    ]);
  });

  it("suggests a deterministic suffix for a colliding filename and revalidates once it's accepted (BT-12)", () => {
    const header = ["serial"];
    const rows = [["001122-A"], ["001122-a"], ["001122-a-2"]];
    const run = (suffixes?: (number | null)[]) => {
      const r = checkRows({ patterns: URL_TPL, layout, format: "svg", header, rows, mapping: { id: "serial" }, suffixes });
      if (!r.ok) throw new Error(r.problem);
      return r;
    };
    const before = run();
    expect(before.rows.map((x) => x.issue)).toEqual([null, "filename_collision", null]);
    // "-2" is taken by row 4 ("product-001122-a-2.svg"), so the first free suffix is 3, every time.
    expect(suggestSuffix(before.rows, 1, URL_TPL, "svg")).toBe(3);
    expect(suggestSuffix(before.rows, 1, URL_TPL, "svg")).toBe(3);
    const after = run([null, 3, null]);
    expect(after.rows.map((x) => [x.filename, x.issue])).toEqual([
      ["product-001122-a.svg", null],
      ["product-001122-a-3.svg", null],
      ["product-001122-a-2.svg", null],
    ]);
    // A suffix that collides again is caught by the same check.
    expect(run([null, 2, null]).rows[2]?.issue).toBe("filename_collision");
  });

  it("suggests the ID without the characters a filename can't hold (BT-11)", () => {
    expect(withoutIllegal("001121/")).toBe("001121");
    expect(withoutIllegal("a:b*c")).toBe("abc");
    expect(withoutIllegal("///")).toBe("");
  });

  it("refuses a payload just over the layout's capacity and accepts one at the limit", () => {
    const max = layoutCapacity(layout, "").maxBytes;
    const atLimit = "a".repeat(max);
    const over = "a".repeat(max + 1);
    const r = check(
      [
        ["1", atLimit],
        ["2", over],
      ],
      { kind: "text", content: "{{sku}}", caption: "", filename: "x-{{id}}" },
    );
    expect(r.rows.map((x) => x.issue)).toEqual([null, "too_long"]);
    expect(r.rows[1]?.ref).toEqual({ bytes: max + 1, maxBytes: max });
  });

  it("refuses more rows than the technical limit", () => {
    const rows = Array.from({ length: 10_001 }, (_, i) => [String(i)]);
    expect(checkRows({ patterns: URL_TPL, layout, format: "svg", header: ["serial"], rows, mapping: { id: "serial" } })).toMatchObject({
      ok: false,
      problem: "too_many_rows",
    });
  });
});

describe("Batch Studio manifest (HEY-213)", () => {
  it("quotes every field and keeps values exact", () => {
    const csv = manifestCsv([{ id: "000124", payload: 'say "hi", ok', filename: "a.svg", verification: "verified" }]);
    expect(csv).toBe('﻿"id","payload","filename","verification"\r\n"000124","say ""hi"", ok","a.svg","verified"\r\n');
  });
});
