"use client";

import type { Layout } from "@heyqr/qr-core";
import { CheckIcon, CircleAlertIcon, ClipboardPasteIcon, FileUpIcon, ShieldCheckIcon, SparklesIcon } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useMemo, useRef, useState } from "react";
import {
  BATCH_MAX_ROWS,
  BATCH_MAX_UPLOAD_BYTES,
  checkRows,
  filenameFor,
  guessMapping,
  ID_VARIABLE,
  parseTable,
  ROW_ISSUES,
  entryName,
  rowFilename,
  suggestSuffix,
  withoutIllegal,
  templateVariables,
  type BatchFormat,
  type BatchPatterns,
  type CheckedRow,
  type ColumnMapping,
  type RowIssue,
  type Table,
} from "@/entities/batch";
import { QrPreview } from "@/entities/qr";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { Segmented } from "@/shared/ui/segmented";
import { Textarea } from "@/shared/ui/textarea";
import { withCaption } from "./size";

export type WizardTemplate = {
  id: string;
  name: string;
  revision: number;
  layout: Layout;
  patterns: BatchPatterns;
  size: string;
  updated: string;
  runs: number;
};

const STEPS = ["template", "import", "map", "check", "review"] as const;
type Step = (typeof STEPS)[number];
const panel = "flex min-w-0 flex-col gap-5 rounded-2xl border border-border bg-surface p-5 shadow-1 sm:p-6";

/** One key per review: a double click or a resent request launches the same batch once (server idempotency). */
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

/**
 * HEY-213 New batch (design BT-05 … BT-14): choose a template, import rows (CSV upload or a paste from Excel), match
 * columns to the template's variables, check every row (counts, issue chips, a row's detail with Skip and a fixed ID),
 * then review format and technical limits and generate. The same checks run again on the server at launch.
 */
export function BatchWizard({ templates, initialTemplate }: { templates: WizardTemplate[]; initialTemplate?: string }) {
  const t = useTranslations("batch.wizard");
  const tIssue = useTranslations("batch.issues");
  const format = useFormatter();
  const router = useRouter();
  const ids = useId();
  const n = (v: number) => format.number(v);
  const preset = templates.find((x) => x.id === initialTemplate);
  const [step, setStep] = useState<Step>(preset ? "import" : "template");
  const [templateId, setTemplateId] = useState(preset?.id ?? templates[0]?.id ?? "");
  const tpl = templates.find((x) => x.id === templateId);
  const [src, setSrc] = useState<"csv" | "paste">("csv");
  const [paste, setPaste] = useState("");
  const [table, setTable] = useState<(Table & { name: string }) | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [edits, setEdits] = useState<Record<number, string>>({});
  // BT-12: accepted collision fixes, by sheet row index: the file name gets "-2", "-3", …
  const [suffixes, setSuffixes] = useState<Record<number, number>>({});
  const [filter, setFilter] = useState<RowIssue | "skipped" | "all">("all");
  const [selected, setSelected] = useState<number | null>(null);
  const [draftId, setDraftId] = useState("");
  const [fmt, setFmt] = useState<BatchFormat>(tpl?.patterns.filename.toLowerCase().endsWith(".png") ? "png" : "svg");
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const key = useRef(newKey());
  const top = useRef<HTMLDivElement>(null);

  const go = (s: Step) => {
    setStep(s);
    setSelected(null);
    top.current?.scrollIntoView({ block: "start" });
    top.current?.focus({ preventScroll: true });
  };

  const vars = tpl ? templateVariables(tpl.patterns) : [];
  const idColumn = mapping[ID_VARIABLE];
  const idIndex = table && idColumn ? table.header.indexOf(idColumn) : -1;

  // The rows as they'll be generated: edits applied, skipped rows left out (their sheet row numbers kept).
  const included = useMemo(() => {
    if (!table) return { rows: [] as string[][], sheetRows: [] as number[], index: [] as number[], suffixes: [] as (number | null)[] };
    const rows: string[][] = [];
    const sheetRows: number[] = [];
    const index: number[] = [];
    const sfx: (number | null)[] = [];
    table.rows.forEach((r, i) => {
      if (skip.has(i)) return;
      rows.push(idIndex >= 0 && edits[i] !== undefined ? r.map((c, j) => (j === idIndex ? (edits[i] ?? c) : c)) : r);
      sheetRows.push(i + 2);
      index.push(i);
      sfx.push(suffixes[i] ?? null);
    });
    return { rows, sheetRows, index, suffixes: sfx };
  }, [table, skip, edits, idIndex, suffixes]);

  // Every row checked with the template's rules (the server runs the same check at launch).
  const result = useMemo(() => {
    const current = templates.find((x) => x.id === templateId);
    if (!current || !table) return null;
    return checkRows({
      patterns: current.patterns,
      layout: current.layout,
      format: fmt,
      header: table.header,
      rows: included.rows,
      mapping,
      sheetRows: included.sheetRows,
      suffixes: included.suffixes,
    });
  }, [templates, templateId, table, included, mapping, fmt]);
  const checked = result?.ok ? result : null;
  const problems = checked
    ? checked.rows.map((r, i) => ({ row: r, index: included.index[i] ?? 0, pos: i })).filter((x) => x.row.issue)
    : [];
  const skippedRows = table ? [...skip].sort((a, b) => a - b) : [];
  const shown = filter === "skipped" ? [] : problems.filter((p) => filter === "all" || p.row.issue === filter);
  const sel = selected === null ? null : (problems.find((p) => p.index === selected) ?? null);

  /** Opens a row's detail with its current ID in the fix field. */
  const pick = (p: { index: number; row: CheckedRow }) => {
    setSelected(p.index);
    setDraftId(edits[p.index] ?? p.row.id);
  };

  const load = (text: string, name: string) => {
    const parsed = parseTable(text);
    if (!parsed.ok) {
      setReadError(t(`readErrors.${parsed.problem}`));
      return;
    }
    if (parsed.table.rows.length > BATCH_MAX_ROWS) {
      setReadError(t("readErrors.too_many_rows", { max: n(BATCH_MAX_ROWS), rows: n(parsed.table.rows.length) }));
      return;
    }
    setReadError(null);
    setTable({ ...parsed.table, name });
    setMapping(tpl ? guessMapping(tpl.patterns, parsed.table.header) : {});
    setSkip(new Set());
    setEdits({});
    setSuffixes({});
    go("map");
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > BATCH_MAX_UPLOAD_BYTES) {
      setReadError(t("readErrors.too_big", { mb: BATCH_MAX_UPLOAD_BYTES / 1024 / 1024 }));
      return;
    }
    load(await file.text(), file.name);
  };

  const issueLabel = (issue: RowIssue | "skipped") => tIssue(`${issue}.label`);
  const explain = (r: CheckedRow) =>
    r.issue
      ? tIssue(`${r.issue}.text`, {
          row: r.ref?.sheetRow ?? 0,
          variable: `{{${r.ref?.variable ?? ""}}}`,
          bytes: n(r.ref?.bytes ?? 0),
          max: n(r.ref?.maxBytes ?? 0),
          file: r.filename,
        })
      : "";

  type Problem = (typeof problems)[number];
  type Suggestion = { kind: "suffix"; n: number } | { kind: "id"; value: string } | { kind: "keep"; row: number } | { kind: "skip" };
  /** The suggested fix for a row (BT-11/BT-12), computed from the current check; nothing changes until it's accepted. */
  const suggestionFor = (p: Problem, rows: CheckedRow[] = checked?.rows ?? []): Suggestion => {
    if (p.row.issue === "filename_collision" && tpl) {
      const n = suggestSuffix(rows, p.pos, tpl.patterns, fmt);
      if (n) return { kind: "suffix", n };
    }
    if (p.row.issue === "invalid_filename") {
      const value = withoutIllegal(p.row.id);
      if (value && value !== p.row.id) return { kind: "id", value };
    }
    if (p.row.issue === "duplicate_id" && p.row.ref?.sheetRow) return { kind: "keep", row: p.row.ref.sheetRow };
    return { kind: "skip" };
  };
  const accept = (p: Problem, s2: Suggestion) => {
    if (s2.kind === "suffix") setSuffixes((m) => ({ ...m, [p.index]: s2.n }));
    else if (s2.kind === "id") setEdits((m) => ({ ...m, [p.index]: s2.value }));
    else setSkip((cur) => new Set([...cur, p.index]));
  };
  /** "Apply all suggested fixes": every row's suggestion at once (suffixes chosen so they don't collide with each other). */
  const applyAll = () => {
    if (!checked || !tpl) return;
    const rows = checked.rows.map((r) => ({ ...r }));
    const sfx: Record<number, number> = {};
    const ids: Record<number, string> = {};
    const skips: number[] = [];
    for (const p of problems) {
      const sug = suggestionFor(p, rows);
      if (sug.kind === "suffix") {
        sfx[p.index] = sug.n;
        const file = rowFilename(tpl.patterns.filename, p.row.values, sug.n);
        const row = rows[p.pos];
        if (file.ok && row) row.filename = entryName(file.raw, fmt);
      } else if (sug.kind === "id") ids[p.index] = sug.value;
      else skips.push(p.index);
    }
    setSuffixes((m) => ({ ...m, ...sfx }));
    setEdits((m) => ({ ...m, ...ids }));
    setSkip((cur) => new Set([...cur, ...skips]));
    setSelected(null);
    setFilter("all");
  };

  const launch = async () => {
    if (!tpl || !table || !checked || checked.invalid || !checked.valid) return;
    setLaunching(true);
    setLaunchError(null);
    // Only the mapped columns travel; every value stays a string.
    const header = [...new Set(vars.map((v) => mapping[v]).filter((c): c is string => Boolean(c)))];
    const cols = header.map((h) => table.header.indexOf(h));
    const body = {
      templateId: tpl.id,
      revision: tpl.revision,
      format: fmt,
      idempotencyKey: key.current,
      sourceName: table.name,
      header,
      rows: included.rows.map((r) => cols.map((c) => r[c] ?? "")),
      sheetRows: included.sheetRows,
      suffixes: included.suffixes,
      mapping: Object.fromEntries(vars.map((v) => [v, mapping[v] ?? ""])),
      skipped: skip.size,
    };
    const res = await fetch("/api/batch/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { jobId?: string; error?: string } | null;
    if (res?.ok && data?.jobId) {
      router.push(`/batch/${data.jobId}`);
      return;
    }
    setLaunching(false);
    setLaunchError(
      t(
        `launchErrors.${data?.error === "rows_invalid" || data?.error === "storage_unavailable" || data?.error === "not_found" ? data.error : "failed"}`,
      ),
    );
  };

  const stepIndex = STEPS.indexOf(step);
  const canReach = (s: Step) => STEPS.indexOf(s) < stepIndex;

  if (!templates.length)
    return (
      <section className={panel} aria-labelledby={`${ids}-none`}>
        <h1 id={`${ids}-none`} className="text-h1">
          {t("noTemplates.title")}
        </h1>
        <p className="text-secondary-foreground">{t("noTemplates.text")}</p>
        <Button asChild variant="primary" className="self-start">
          <Link href="/create">{t("noTemplates.cta")}</Link>
        </Button>
      </section>
    );

  return (
    <div className="mx-auto flex w-full max-w-wide flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link href="/batch">{t("back")}</Link>
        </Button>
        {tpl ? (
          <span className="text-caption text-secondary-foreground">{t("templateRev", { name: tpl.name, revision: tpl.revision })}</span>
        ) : null}
      </div>
      <ol aria-label={t("steps.label")} className="flex [scrollbar-width:none] gap-1.5 overflow-x-auto">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-none">
            <button
              type="button"
              aria-current={s === step ? "step" : undefined}
              disabled={!canReach(s)}
              onClick={() => go(s)}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border px-3 text-label text-secondary-foreground",
                "enabled:cursor-pointer enabled:hover:border-border-hover disabled:opacity-60 aria-[current=step]:border-accent-strong aria-[current=step]:bg-accent aria-[current=step]:text-accent-foreground",
              )}
            >
              {i < stepIndex ? <CheckIcon aria-hidden className="size-3.5" /> : <span aria-hidden>{i + 1}</span>}
              <span>
                {i < stepIndex ? <span className="sr-only">{t("steps.done")} </span> : null}
                {t(`steps.${s}`)}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div ref={top} tabIndex={-1} className="outline-none" />

      {step === "template" ? (
        <section aria-labelledby={`${ids}-s0`} className={panel}>
          <header className="flex flex-col gap-1">
            <h1 id={`${ids}-s0`} className="text-h1">
              {t("template.title")}
            </h1>
            <p className="text-secondary-foreground">{t("template.lead")}</p>
          </header>
          <div role="group" aria-label={t("template.title")} className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {templates.map((x) => (
              <button
                key={x.id}
                type="button"
                aria-pressed={x.id === templateId}
                onClick={() => {
                  setTemplateId(x.id);
                  setFmt(x.patterns.filename.toLowerCase().endsWith(".png") ? "png" : "svg");
                }}
                className="flex cursor-pointer items-center gap-3 rounded-xl border border-border p-3 text-start hover:border-border-hover aria-pressed:border-accent-strong aria-pressed:bg-accent"
              >
                <span className="flex size-18 shrink-0 items-center justify-center rounded-lg bg-subtle p-1">
                  <QrPreview layout={withCaption(x.layout, "")} value={x.patterns.content} label="" className="max-h-full w-full" />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <b className="[overflow-wrap:anywhere]">{x.name}</b>
                  <span className="text-caption text-secondary-foreground">
                    {t("template.meta", { revision: x.revision, size: x.size, runs: x.runs })}
                  </span>
                </span>
              </button>
            ))}
            <Link
              href="/create"
              className="flex min-h-24 flex-col justify-center gap-0.5 rounded-xl border border-dashed border-border p-3 hover:border-border-hover"
            >
              <b>{t("template.new")}</b>
              <span className="text-caption text-secondary-foreground">{t("template.newHint")}</span>
            </Link>
          </div>
          <Button variant="primary" className="self-start" disabled={!tpl} onClick={() => go("import")}>
            {t("template.next")}
          </Button>
        </section>
      ) : null}

      {step === "import" && tpl ? (
        <section aria-labelledby={`${ids}-s1`} className={panel}>
          <header className="flex flex-col gap-1">
            <h1 id={`${ids}-s1`} className="text-h1">
              {t("import.title")}
            </h1>
            <p className="text-secondary-foreground">{t.rich("import.lead", { b: (c) => <b>{c}</b> })}</p>
          </header>
          <Segmented
            label={t("import.method")}
            value={src}
            onChange={setSrc}
            className="sm:w-fit"
            options={[
              { value: "csv", label: t("import.csv") },
              { value: "paste", label: t("import.paste") },
            ]}
          />
          {src === "csv" ? (
            <label
              htmlFor={`${ids}-csv`}
              className="flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border border-dashed border-border-strong p-5 focus-within:outline-2 focus-within:outline-ring hover:border-border-hover"
            >
              <FileUpIcon aria-hidden className="size-6 text-accent-text" />
              <b>{t("import.csvTitle")}</b>
              <span className="text-caption text-secondary-foreground">{t("import.csvHint", { max: n(BATCH_MAX_ROWS) })}</span>
              <input
                id={`${ids}-csv`}
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                className="sr-only"
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
            </label>
          ) : (
            <div className="flex flex-col gap-3">
              <Field id={`${ids}-paste`} label={t("import.pasteLabel")} hint={t("import.pasteHint")}>
                <Textarea
                  id={`${ids}-paste`}
                  rows={8}
                  spellCheck={false}
                  dir="ltr"
                  value={paste}
                  placeholder={"serial\tsku\n000124\tBRD-MUG-350"}
                  className="font-mono"
                  onChange={(e) => setPaste(e.target.value)}
                />
              </Field>
              <Button variant="primary" className="self-start" disabled={!paste.trim()} onClick={() => load(paste, t("import.pastedName"))}>
                <ClipboardPasteIcon aria-hidden />
                {t("import.read")}
              </Button>
            </div>
          )}
          {readError ? (
            <p role="alert" className="flex items-start gap-1.5 text-caption font-medium text-danger">
              <CircleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              {readError}
            </p>
          ) : null}
        </section>
      ) : null}

      {step === "map" && tpl && table ? (
        <section aria-labelledby={`${ids}-s2`} className={panel}>
          <header className="flex flex-col gap-1">
            <h1 id={`${ids}-s2`} className="text-h1">
              {t("map.title")}
            </h1>
            <p className="text-secondary-foreground">
              {t("map.lead", { file: table.name, rows: n(table.rows.length), columns: table.header.join(", ") })}
            </p>
          </header>
          <div className="flex flex-col gap-4">
            {vars.map((v) => (
              <div key={v} className="flex flex-col gap-2">
                <span className="text-label" id={`${ids}-v-${v}`}>
                  <code className="font-mono">{`{{${v}}}`}</code> · {t("map.usedIn")}
                </span>
                <Segmented
                  label={t("map.column", { variable: `{{${v}}}` })}
                  value={mapping[v]}
                  onChange={(c) => setMapping((m) => ({ ...m, [v]: c }))}
                  className="sm:w-fit"
                  options={table.header.map((h) => ({ value: h, label: h }))}
                />
              </div>
            ))}
          </div>
          {result && !result.ok && result.problem === "unmapped" ? (
            <div role="alert" className="flex items-start gap-2 rounded-xl bg-warning-soft p-3.5 text-caption">
              <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
              <span>
                <b>{t("map.missing", { variables: result.unmapped.map((v) => `{{${v}}}`).join(", ") })}</b>{" "}
                {t("map.missingHint", { columns: table.header.join(", ") })}
              </span>
            </div>
          ) : null}
          {checked ? (
            <div className="flex flex-col gap-2">
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-xl text-start text-caption">
                  <caption className="sr-only">{t("map.previewCaption")}</caption>
                  <thead className="bg-subtle text-secondary-foreground">
                    <tr>
                      <th scope="col" className="p-2.5 text-start">
                        {t("map.row")}
                      </th>
                      <th scope="col" className="p-2.5 text-start">
                        {idColumn}
                      </th>
                      <th scope="col" className="p-2.5 text-start">
                        {t("map.payload")}
                      </th>
                      <th scope="col" className="p-2.5 text-start">
                        {t("map.caption")}
                      </th>
                      <th scope="col" className="p-2.5 text-start">
                        {t("map.file")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {checked.rows.slice(0, 4).map((r) => (
                      <tr key={r.sheetRow}>
                        <td className="p-2.5 text-muted-foreground">{r.sheetRow}</td>
                        <td className="p-2.5 font-mono">
                          <bdi dir="ltr">{r.id}</bdi>
                        </td>
                        <td className="p-2.5 font-mono [overflow-wrap:anywhere]">
                          <bdi dir="ltr">{r.payload}</bdi>
                        </td>
                        <td className="p-2.5">{r.caption || "—"}</td>
                        <td className="p-2.5 font-mono">
                          <bdi dir="ltr">{r.filename}</bdi>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-caption text-muted-foreground">
                {t("map.previewNote", { shown: Math.min(4, checked.rows.length), rows: n(table.rows.length) })}
              </p>
              <ul aria-label={t("map.labels")} className="grid grid-cols-3 gap-2 sm:max-w-xl">
                {checked.rows.slice(0, 3).map((r) => (
                  <li key={r.sheetRow} className="rounded-lg border border-border bg-subtle p-2">
                    <QrPreview
                      layout={withCaption(tpl.layout, r.caption)}
                      value={r.payload}
                      label={t("map.labelPreview", { id: r.id })}
                      className="w-full"
                    />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <Button variant="primary" className="self-start" disabled={!checked} onClick={() => go("check")}>
            {t("map.next")}
          </Button>
        </section>
      ) : null}

      {step === "check" && tpl && table && checked ? (
        <section aria-labelledby={`${ids}-s3`} className={panel}>
          <header className="flex flex-col gap-1">
            <h1 id={`${ids}-s3`} className="text-h1">
              {t("check.title")}
            </h1>
            <p className="text-secondary-foreground" aria-live="polite">
              {t("check.summary", {
                rows: n(table.rows.length),
                valid: n(checked.valid),
                invalid: checked.invalid,
                invalidN: n(checked.invalid),
                skipped: skip.size,
                skippedN: n(skip.size),
              })}
            </p>
          </header>
          {checked.invalid ? (
            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label={t("check.filter")} className="flex flex-wrap gap-1.5">
                {ROW_ISSUES.filter((k) => checked.counts[k]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={filter === k}
                    onClick={() => setFilter(filter === k ? "all" : k)}
                    className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-label aria-pressed:border-accent-strong aria-pressed:bg-accent"
                  >
                    <b>{n(checked.counts[k])}</b> {issueLabel(k)}
                  </button>
                ))}
              </div>
              <Button size="sm" variant="secondary" onClick={applyAll}>
                {t("check.applyAll")}
              </Button>
            </div>
          ) : (
            <div role="status" className="flex items-start gap-2 rounded-xl bg-success-soft p-3.5 text-caption">
              <CheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
              <span>
                <b>{t("check.allReady", { valid: n(checked.valid) })}</b>{" "}
                {skip.size || Object.keys(edits).length || Object.keys(suffixes).length
                  ? t("check.fixSummary", { skipped: skip.size, fixed: Object.keys(edits).length + Object.keys(suffixes).length })
                  : null}
              </span>
            </div>
          )}
          <div className={cn("grid min-w-0 gap-4", sel && "lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]")}>
            {sel ? (
              <aside
                aria-labelledby={`${ids}-det`}
                className="flex flex-col gap-3 rounded-xl border border-border bg-subtle p-4 lg:order-2"
              >
                <Button variant="ghost" size="sm" className="self-start" onClick={() => setSelected(null)}>
                  {t("check.allRows")}
                </Button>
                <h2 id={`${ids}-det`} className="text-h3">
                  {t("check.rowTitle", { row: sel.row.sheetRow })}
                </h2>
                {sel.row.issue ? <Badge variant="danger">{issueLabel(sel.row.issue)}</Badge> : null}
                <p className="text-caption">{explain(sel.row)}</p>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-caption">
                  {vars.map((v) => (
                    <div key={v} className="contents">
                      <dt className="text-muted-foreground">{mapping[v]}</dt>
                      <dd className="font-mono [overflow-wrap:anywhere]">
                        <bdi dir="ltr">{sel.row.values[v] || t("check.blank")}</bdi>
                      </dd>
                    </div>
                  ))}
                  <dt className="text-muted-foreground">{t("map.payload")}</dt>
                  <dd className="font-mono [overflow-wrap:anywhere]">
                    <bdi dir="ltr">{sel.row.payload || "—"}</bdi>
                  </dd>
                  <dt className="text-muted-foreground">{t("map.file")}</dt>
                  <dd className="font-mono [overflow-wrap:anywhere]">
                    <bdi dir="ltr">{sel.row.filename || "—"}</bdi>
                  </dd>
                </dl>
                {idIndex >= 0 ? (
                  <form
                    className="flex flex-col gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      setEdits((m) => ({ ...m, [sel.index]: draftId.trim() }));
                    }}
                  >
                    <Field id={`${ids}-fix`} label={t("check.fixId")}>
                      <div className="flex gap-2">
                        <Input id={`${ids}-fix`} value={draftId} dir="ltr" aria-invalid onChange={(e) => setDraftId(e.target.value)} />
                        <Button type="submit" variant="secondary">
                          {t("check.save")}
                        </Button>
                      </div>
                    </Field>
                  </form>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {(() => {
                    const sug = suggestionFor(sel);
                    if (sug.kind === "skip") return null;
                    return (
                      <Button variant="primary" size="sm" onClick={() => accept(sel, sug)}>
                        {sug.kind === "suffix"
                          ? t("check.suggestSuffix", { n: sug.n })
                          : sug.kind === "id"
                            ? t("check.suggestId", { id: sug.value })
                            : t("check.suggestKeep", { row: sug.row })}
                      </Button>
                    );
                  })()}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSkip((cur) => new Set([...cur, sel.index]));
                      setSelected(null);
                    }}
                  >
                    {t("check.skip")}
                  </Button>
                </div>
              </aside>
            ) : null}
            <div className="flex min-w-0 flex-col gap-2">
              {shown.length ? (
                <ul
                  aria-label={t("check.listLabel")}
                  className="flex max-h-[32rem] flex-col divide-y divide-border overflow-y-auto rounded-xl border border-border"
                >
                  {shown.slice(0, 200).map((p) => (
                    <li key={p.index}>
                      <button
                        type="button"
                        aria-pressed={selected === p.index}
                        onClick={() => pick(p)}
                        className="flex w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 p-3 text-start hover:bg-subtle aria-pressed:bg-accent"
                      >
                        <span className="min-w-16 text-caption text-muted-foreground">{t("check.row", { row: p.row.sheetRow })}</span>
                        <span className="min-w-24 font-mono text-caption" dir="ltr">
                          {p.row.id || t("check.blank")}
                        </span>
                        {p.row.issue ? <Badge variant="danger">{issueLabel(p.row.issue)}</Badge> : null}
                        <span className="w-full text-caption text-secondary-foreground sm:w-auto sm:flex-1">{explain(p.row)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {shown.length > 200 ? (
                <p className="text-caption text-muted-foreground">{t("check.more", { n: n(shown.length - 200) })}</p>
              ) : null}
              {skippedRows.length ? (
                <details className="rounded-xl border border-border p-3">
                  <summary className="cursor-pointer text-label">
                    {t("check.skippedTitle", { count: skippedRows.length, n: n(skippedRows.length) })}
                  </summary>
                  <ul className="mt-2 flex flex-col gap-1">
                    {skippedRows.slice(0, 200).map((i) => (
                      <li key={i} className="flex items-center justify-between gap-2 text-caption">
                        <span>{t("check.row", { row: i + 2 })}</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setSkip((cur) => {
                              const next = new Set(cur);
                              next.delete(i);
                              return next;
                            })
                          }
                        >
                          {t("check.undoSkip")}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" disabled={checked.invalid > 0 || !checked.valid} onClick={() => go("review")}>
              {t("check.next", { valid: n(checked.valid) })}
            </Button>
            {checked.invalid ? <span className="text-caption text-muted-foreground">{t("check.blocked")}</span> : null}
          </div>
        </section>
      ) : null}

      {step === "review" && tpl && table && checked ? (
        <section aria-labelledby={`${ids}-s4`} className={panel}>
          <header className="flex flex-col gap-1">
            <h1 id={`${ids}-s4`} className="text-h1">
              {t("review.title")}
            </h1>
            <p className="text-secondary-foreground">{t("review.lead")}</p>
          </header>
          <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
            <div className="flex min-w-0 flex-col gap-4">
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-body">
                <dt className="text-secondary-foreground">{t("review.valid")}</dt>
                <dd>
                  <b>{n(checked.valid)}</b>
                </dd>
                <dt className="text-secondary-foreground">{t("review.skipped")}</dt>
                <dd>{n(skip.size)}</dd>
                <dt className="text-secondary-foreground">{t("review.type")}</dt>
                <dd>{t(`review.types.${tpl.patterns.kind}`)}</dd>
                <dt className="text-secondary-foreground">{t("review.size")}</dt>
                <dd>{tpl.size}</dd>
                <dt className="text-secondary-foreground">{t("review.template")}</dt>
                <dd>{t("templateRev", { name: tpl.name, revision: tpl.revision })}</dd>
                <dt className="text-secondary-foreground">{t("review.files")}</dt>
                <dd className="font-mono">
                  <bdi dir="ltr">{filenameFor(tpl.patterns.filename, fmt)}</bdi>
                </dd>
              </dl>
              <div className="flex flex-col gap-2">
                <span className="text-label">{t("review.format")}</span>
                <Segmented
                  label={t("review.format")}
                  value={fmt}
                  onChange={setFmt}
                  className="sm:w-fit"
                  options={[
                    { value: "svg", label: t("review.svg") },
                    { value: "png", label: t("review.png") },
                  ]}
                />
                <p className="text-caption text-muted-foreground">{t(fmt === "png" ? "review.pngNote" : "review.svgNote")}</p>
              </div>
            </div>
            <div className="flex flex-col gap-3">
              <section aria-labelledby={`${ids}-lim`} className="flex flex-col gap-2 rounded-xl border border-border p-4">
                <h2 id={`${ids}-lim`} className="text-label">
                  {t("review.limits")}
                </h2>
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-caption">
                  <dt className="text-secondary-foreground">{t("review.limitRows")}</dt>
                  <dd>{t("review.upTo", { max: n(BATCH_MAX_ROWS) })}</dd>
                  <dt className="text-secondary-foreground">{t("review.thisBatch")}</dt>
                  <dd>{t("review.codes", { count: checked.valid, n: n(checked.valid) })}</dd>
                  <dt className="text-secondary-foreground">{t("review.limitType")}</dt>
                  <dd>{t("review.staticOnly")}</dd>
                  <dt className="text-secondary-foreground">{t("review.limitFormats")}</dt>
                  <dd>SVG · PNG</dd>
                </dl>
                <p className="text-caption text-muted-foreground">{t("review.notInPlans")}</p>
              </section>
              <p className="flex items-start gap-2 rounded-xl bg-subtle p-4 text-caption">
                <ShieldCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
                <span>
                  <b>{t("review.checkedTitle")}</b> {t("review.checkedText")}
                </span>
              </p>
            </div>
          </div>
          {launchError ? (
            <p role="alert" className="flex items-start gap-1.5 text-caption font-medium text-danger">
              <CircleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              {launchError}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" size="lg" loading={launching} loadingText={t("review.starting")} onClick={() => void launch()}>
              <SparklesIcon aria-hidden />
              {t("review.generate", { count: checked.valid, n: n(checked.valid) })}
            </Button>
            <span className="text-caption text-muted-foreground">{t("review.background")}</span>
          </div>
        </section>
      ) : null}
    </div>
  );
}
