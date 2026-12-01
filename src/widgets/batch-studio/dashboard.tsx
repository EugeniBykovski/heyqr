import { ArrowRightIcon, DownloadIcon, LayersIcon, PencilIcon, PlusIcon } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { fill, rowPayload, SAMPLE_IDS, sampleValues, type BatchPatterns } from "@/entities/batch";
import { readLayoutRecord, type LayoutRecordDesign } from "@/entities/qr/model/design-schema";
import { QrPreview } from "@/entities/qr";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { RemoveButton } from "./remove-button";
import { labelSize, withCaption } from "./size";

const card = "flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-1 sm:p-6";

export type DashboardTemplate = {
  id: string;
  name: string;
  revision: number;
  updatedAt: Date;
  runs: number;
  design: LayoutRecordDesign;
  patterns: BatchPatterns;
};

export type DashboardJob = {
  id: string;
  number: number;
  templateName: string;
  revision: number;
  createdAt: Date;
  status: "running" | "done" | "partial";
  total: number;
  verified: number;
  failed: number;
  processed: number;
  zipReady: boolean;
};

/**
 * HEY-213 Batch Studio dashboard (design BT-01, BT-02): saved templates with their revision, size, last edit and runs,
 * each with "Run another batch"; and the batch history with template revision, date, progress, result and the ZIP.
 * First visit: what a batch does and one way to start.
 */
export async function BatchDashboard({ templates, jobs }: { templates: DashboardTemplate[]; jobs: DashboardJob[] }) {
  const [t, format] = await Promise.all([getTranslations("batch"), getFormatter()]);
  const n = (v: number) => format.number(v);
  const date = (d: Date) => format.dateTime(d, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="mx-auto flex w-full max-w-wide flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-measure flex-col gap-1.5">
          <h1 className="text-h1">{t("title")}</h1>
          <p className="text-secondary-foreground">{t("lead")}</p>
        </div>
        {templates.length ? (
          <Button asChild variant="primary">
            <Link href="/batch/new">
              <PlusIcon aria-hidden />
              {t("newBatch")}
            </Link>
          </Button>
        ) : null}
      </header>

      {!templates.length && !jobs.length ? (
        <section aria-labelledby="batch-empty" className={card}>
          <LayersIcon aria-hidden className="size-8 text-accent-text" />
          <h2 id="batch-empty" className="text-h2">
            {t("empty.title")}
          </h2>
          <p className="max-w-measure text-secondary-foreground">{t("empty.text")}</p>
          <ul className="flex list-disc flex-col gap-1 ps-5 text-caption text-secondary-foreground">
            <li>{t("empty.point1")}</li>
            <li>{t("empty.point2")}</li>
          </ul>
          <Button asChild variant="primary" className="self-start">
            <Link href="/create">
              {t("empty.cta")}
              <ArrowRightIcon aria-hidden className="rtl:-scale-x-100" />
            </Link>
          </Button>
          <p className="text-caption text-muted-foreground">{t("empty.how")}</p>
        </section>
      ) : null}

      {templates.length ? (
        <section aria-labelledby="batch-templates" className="flex flex-col gap-3">
          <h2 id="batch-templates" className="text-h2">
            {t("templates.title")}
          </h2>
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 xl:grid-cols-3">
            {templates.map((tpl) => {
              const read = readLayoutRecord(tpl.design);
              const values = sampleValues(tpl.patterns, SAMPLE_IDS[0]);
              const payload = rowPayload(tpl.patterns, values);
              return (
                <li key={tpl.id} className={`${card} gap-3`}>
                  <div className="flex gap-4">
                    {read.ok ? (
                      <div className="flex size-24 shrink-0 items-center justify-center rounded-lg bg-subtle p-1.5">
                        <QrPreview
                          layout={withCaption(read.value.layout, fill(tpl.patterns.caption, values))}
                          value={payload.ok ? payload.payload : SAMPLE_IDS[0]}
                          label={t("templates.preview", { name: tpl.name })}
                          className="max-h-full w-full"
                        />
                      </div>
                    ) : null}
                    <div className="flex min-w-0 flex-col gap-1">
                      <b className="text-h3 [overflow-wrap:anywhere]">{tpl.name}</b>
                      <span className="text-caption text-secondary-foreground">
                        {t("templates.meta", {
                          revision: tpl.revision,
                          size: read.ok ? labelSize(read.value.layout) : "—",
                          date: format.dateTime(tpl.updatedAt, { dateStyle: "medium" }),
                          runs: tpl.runs,
                        })}
                      </span>
                      <code className="truncate font-mono text-micro text-muted-foreground" dir="ltr">
                        {tpl.patterns.kind === "text" ? t("templates.text", { content: tpl.patterns.content }) : tpl.patterns.content}
                      </code>
                    </div>
                  </div>
                  <div className="mt-auto flex flex-wrap gap-2">
                    <Button asChild variant="primary" size="sm">
                      <Link href={`/batch/new?template=${tpl.id}`}>{t("templates.run")}</Link>
                    </Button>
                    <Button asChild variant="secondary" size="sm">
                      <Link href={`/batch/templates/${tpl.id}`}>
                        <PencilIcon aria-hidden />
                        {t("templates.edit")}
                      </Link>
                    </Button>
                    <RemoveButton kind="template" id={tpl.id} name={tpl.name} runs={tpl.runs} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {jobs.length ? (
        <section aria-labelledby="batch-history" className={card}>
          <h2 id="batch-history" className="text-h2">
            {t("history.title")}
          </h2>
          {/* BT-01: a table on wide screens (Batch · Template · Started · Progress · Result), stacked rows on phones. */}
          <div
            aria-hidden
            className="hidden grid-cols-[8rem_minmax(0,1.4fr)_10rem_minmax(0,1.2fr)_minmax(0,1.2fr)_15rem] gap-x-4 border-b border-border pb-2 text-micro font-semibold tracking-wide text-muted-foreground uppercase lg:grid"
          >
            <span>{t("history.cols.batch")}</span>
            <span>{t("history.cols.template")}</span>
            <span>{t("history.cols.started")}</span>
            <span>{t("history.cols.progress")}</span>
            <span>{t("history.cols.result")}</span>
            <span />
          </div>
          <ul className="flex flex-col divide-y divide-border">
            {jobs.map((j) => {
              const pct = Math.round((j.processed / Math.max(1, j.total)) * 100);
              return (
                <li
                  key={j.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 lg:grid-cols-[8rem_minmax(0,1.4fr)_10rem_minmax(0,1.2fr)_minmax(0,1.2fr)_15rem]"
                >
                  <b className="font-mono">{t("history.number", { number: j.number })}</b>
                  <span className="text-caption text-secondary-foreground max-lg:col-span-2 max-lg:row-start-2">
                    {t("history.template", { name: j.templateName, revision: j.revision })}
                  </span>
                  <span className="text-caption text-secondary-foreground max-lg:col-span-2">{date(j.createdAt)}</span>
                  <span className="flex flex-col gap-1 max-lg:col-span-2">
                    <span
                      role="progressbar"
                      aria-label={t("history.progressLabel", { batch: t("history.number", { number: j.number }) })}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                      className="block h-1.5 overflow-hidden rounded-full bg-skeleton"
                    >
                      <span className="block h-full rounded-full bg-action-primary" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="text-micro text-muted-foreground">
                      {j.status === "running"
                        ? t("history.running", { processed: n(j.processed), total: n(j.total) })
                        : t("history.rows", { n: n(j.total) })}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5 max-lg:col-span-2">
                    {j.status === "running" ? (
                      <Badge variant="warning">{t("history.runningChip")}</Badge>
                    ) : (
                      <>
                        <Badge variant="success">{t("history.verified", { count: j.verified, n: n(j.verified) })}</Badge>
                        {j.failed ? <Badge variant="danger">{t("history.failed", { count: j.failed, n: n(j.failed) })}</Badge> : null}
                      </>
                    )}
                  </span>
                  <span className="col-start-2 row-start-1 flex flex-wrap justify-end gap-2 lg:col-start-auto lg:row-start-auto">
                    {j.zipReady ? (
                      <Button asChild variant="secondary" size="sm">
                        <a href={`/api/batch/jobs/${j.id}/zip`} download>
                          <DownloadIcon aria-hidden />
                          {t("history.zip")}
                        </a>
                      </Button>
                    ) : (
                      <Button variant="secondary" size="sm" disabled>
                        <DownloadIcon aria-hidden />
                        {t("history.zip")}
                      </Button>
                    )}
                    <Button asChild variant="ghost" size="sm">
                      <Link href={`/batch/${j.id}`}>{t("history.open")}</Link>
                    </Button>
                    <RemoveButton kind="job" id={j.id} name={t("history.number", { number: j.number })} disabled={j.status === "running"} />
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
