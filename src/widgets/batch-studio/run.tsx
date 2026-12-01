"use client";

import { CheckIcon, CircleCheckIcon, DownloadIcon, RotateCwIcon, TriangleAlertIcon } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import { RemoveButton } from "./remove-button";
import type { BatchJobView as JobStatus } from "@/entities/batch";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";

const panel = "flex min-w-0 flex-col gap-5 rounded-2xl border border-border bg-surface p-5 shadow-1 sm:p-6";
const POLL_MS = 1500;
const ROW_ERRORS = [
  "decode_mismatch",
  "undecodable",
  "decode_failed",
  "render_failed",
  "render_size",
  "storage_failed",
  "worker_interrupted",
  "template_missing",
  "file_missing",
] as const;
const isRowError = (code: string): code is (typeof ROW_ERRORS)[number] => (ROW_ERRORS as readonly string[]).includes(code);

/**
 * HEY-213 a batch's own page (design BT-15 … BT-17): live progress while it runs in the background (processed,
 * verified, failed), then the result: every file verified, or a partial result with each failed row's reason and
 * "Retry failed rows" (only those, with the revision the batch launched with). The ZIP holds the verified files and
 * manifest.csv; a partial ZIP says so in its name. "Run another batch" starts from the same template.
 */
export function BatchRun({ initial }: { initial: JobStatus }) {
  const t = useTranslations("batch.run");
  const tErr = useTranslations("batch.rowErrors");
  const tSteps = useTranslations("batch.wizard.steps");
  const format = useFormatter();
  const n = (v: number) => format.number(v);
  const [job, setJob] = useState(initial);
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState(false);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/batch/jobs/${job.id}`, { cache: "no-store" }).catch(() => null);
    if (res?.ok) setJob((await res.json()) as JobStatus);
  }, [job.id]);

  useEffect(() => {
    if (job.status !== "running") return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [job.status, refresh]);

  const retry = async () => {
    setRetrying(true);
    setRetryError(false);
    const res = await fetch(`/api/batch/jobs/${job.id}/retry`, { method: "POST" }).catch(() => null);
    setRetrying(false);
    if (!res?.ok) return setRetryError(true);
    await refresh();
  };

  const running = job.status === "running";
  const pct = Math.round((job.processed / Math.max(1, job.total)) * 100);
  const errorText = (code: string | null) => (code && isRowError(code) ? tErr(code) : tErr("unknown"));

  return (
    <div className="mx-auto flex w-full max-w-wide flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link href="/batch">{t("back")}</Link>
        </Button>
        <span className="text-caption text-secondary-foreground">
          {t("meta", { number: job.number, name: job.template.name, revision: job.template.revision, format: job.format.toUpperCase() })}
        </span>
      </div>

      <ol aria-label={t("stepsLabel")} className="flex [scrollbar-width:none] gap-1.5 overflow-x-auto">
        {(["template", "import", "map", "check", "review", "generate"] as const).map((s) => (
          <li key={s} className="flex-none">
            <span
              aria-current={s === "generate" ? "step" : undefined}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border px-3 text-label text-secondary-foreground aria-[current=step]:border-accent-strong aria-[current=step]:bg-accent aria-[current=step]:text-accent-foreground"
            >
              <CheckIcon aria-hidden className="size-3.5" />
              {tSteps(s)}
            </span>
          </li>
        ))}
      </ol>

      {running ? (
        <section aria-labelledby="run-title" className={panel}>
          <header className="flex flex-col gap-1">
            <h1 id="run-title" className="text-h1">
              {job.retries ? t("retryingTitle") : t("runningTitle", { count: job.total, n: n(job.total) })}
            </h1>
            <p className="text-secondary-foreground">
              {job.retries ? t("retryingText", { revision: job.template.revision }) : t("runningText", { revision: job.template.revision })}
            </p>
          </header>
          <div aria-live="polite" className="flex flex-col gap-3">
            <div
              role="progressbar"
              aria-label={t("progress")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              className="h-2 overflow-hidden rounded-full bg-skeleton"
            >
              <span
                className="block h-full rounded-full bg-action-primary transition-[width] duration-(--motion-panel)"
                style={{ width: `${pct}%` }}
              />
            </div>
            <dl className="grid grid-cols-3 gap-3">
              {[
                [t("processed"), n(job.processed)],
                [t("verified"), n(job.verified)],
                [t("failed"), n(job.failed)],
              ].map(([label, value]) => (
                <div key={label} className="flex flex-col gap-0.5 rounded-xl bg-subtle p-3">
                  <dd className="text-h2">{value}</dd>
                  <dt className="text-caption text-secondary-foreground">{label}</dt>
                </div>
              ))}
            </dl>
          </div>
          <p className="text-caption text-secondary-foreground">{t("closeNote")}</p>
        </section>
      ) : (
        <section aria-labelledby="res-title" className={panel}>
          <header className="flex items-start gap-3">
            {job.failed ? (
              <TriangleAlertIcon aria-hidden className="mt-1 size-6 shrink-0 text-warning" />
            ) : (
              <CircleCheckIcon aria-hidden className="mt-1 size-6 shrink-0 text-success" />
            )}
            <div className="flex flex-col gap-1">
              <h1 id="res-title" className="text-h1">
                {job.failed
                  ? t("partialTitle", { verified: n(job.verified), total: n(job.total) })
                  : t("doneTitle", { count: job.total, n: n(job.total) })}
              </h1>
              <p className="text-secondary-foreground">
                {job.failed ? t("partialText", { count: job.failed, n: n(job.failed) }) : job.retries ? t("doneAfterRetry") : t("doneText")}
              </p>
            </div>
          </header>
          <dl className="grid grid-cols-3 gap-3">
            {[
              [t("verifiedFiles"), n(job.verified)],
              [t("failed"), n(job.failed)],
              [t("retries"), n(job.retries)],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5 rounded-xl bg-subtle p-3">
                <dd className="text-h2">{value}</dd>
                <dt className="text-caption text-secondary-foreground">{label}</dt>
              </div>
            ))}
          </dl>

          {job.failed ? (
            <section aria-labelledby="res-failed" className="flex flex-col gap-3 rounded-xl border border-border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="res-failed" className="text-h3">
                  {t("failedTitle", { count: job.failed, n: n(job.failed) })}
                </h2>
                <Button variant="primary" loading={retrying} loadingText={t("retrying")} onClick={() => void retry()}>
                  <RotateCwIcon aria-hidden />
                  {t("retry")}
                </Button>
              </div>
              <ul className="flex max-h-80 flex-col divide-y divide-border overflow-y-auto">
                {job.failures.map((f) => (
                  <li key={`${f.sheetRow}-${f.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-caption">
                    <span className="font-mono" dir="ltr">
                      {f.id}
                    </span>
                    <span className="text-muted-foreground">{t("sheetRow", { row: f.sheetRow })}</span>
                    <span className="w-full text-secondary-foreground sm:w-auto sm:flex-1">{errorText(f.error)}</span>
                  </li>
                ))}
              </ul>
              <p className="text-caption text-muted-foreground">
                {t("retryNote", { revision: job.template.revision, verified: n(job.verified) })}
              </p>
              {retryError ? (
                <p role="alert" className="text-caption font-medium text-danger">
                  {t("retryFailed")}
                </p>
              ) : null}
            </section>
          ) : null}

          <section aria-labelledby="res-zip" className="flex flex-col gap-3">
            <h2 id="res-zip" className="text-h3">
              {t("download")}
            </h2>
            {job.zip ? (
              <div className="flex flex-col gap-2 rounded-xl bg-subtle p-4">
                <span className="flex flex-wrap items-center gap-2">
                  <b className="font-mono [overflow-wrap:anywhere]" dir="ltr">
                    {job.zip.name}
                  </b>
                  {job.zip.partial ? (
                    <Badge variant="warning">{t("partialBadge")}</Badge>
                  ) : (
                    <Badge variant="success">{t("completeBadge")}</Badge>
                  )}
                </span>
                <span className="text-caption text-secondary-foreground">
                  {t(job.zip.partial ? "zipPartial" : "zipComplete", { files: n(job.zip.files ?? 0), total: n(job.total) })}
                </span>
                <Button asChild variant={job.failed ? "secondary" : "primary"} className="self-start">
                  <a href={`/api/batch/jobs/${job.id}/zip`} download>
                    <DownloadIcon aria-hidden />
                    {t(job.zip.partial ? "downloadPartial" : "downloadZip", { files: n(job.zip.files ?? 0) })}
                  </a>
                </Button>
              </div>
            ) : (
              <p className="text-caption text-muted-foreground">{t("zipPreparing")}</p>
            )}
            {job.manifest.length ? (
              <div className="flex flex-col gap-2">
                <span className="font-mono text-label">{t("manifestTitle")}</span>
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full min-w-xl text-start text-caption">
                    <caption className="sr-only">{t("manifestCaption")}</caption>
                    <thead className="bg-subtle text-secondary-foreground">
                      <tr>
                        {(["id", "payload", "filename", "verification"] as const).map((c) => (
                          <th key={c} scope="col" className="p-2.5 text-start font-mono font-medium">
                            {t(`manifestCols.${c}`)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {job.manifest.map((m) => (
                        <tr key={`${m.id}-${m.filename}`}>
                          <td className="p-2.5 font-mono">
                            <bdi dir="ltr">{m.id}</bdi>
                          </td>
                          <td className="p-2.5 font-mono [overflow-wrap:anywhere]">
                            <bdi dir="ltr">{m.payload}</bdi>
                          </td>
                          <td className="p-2.5 font-mono">
                            <bdi dir="ltr">{m.filename}</bdi>
                          </td>
                          <td className="p-2.5">
                            {m.status === "verified" ? (
                              <Badge variant="success">{m.round ? t("manifestRetried", { n: m.round }) : t("manifestVerified")}</Badge>
                            ) : (
                              <Badge variant="danger">{t("manifestFailed")}</Badge>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-caption text-muted-foreground">{t("manifestNote", { total: n(job.total) })}</p>
              </div>
            ) : null}
          </section>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary">
              <Link href={`/batch/new?template=${job.template.id}`}>{t("runAgain")}</Link>
            </Button>
            <RemoveButton kind="job" id={job.id} name={`B-${job.number}`} onRemoved={() => router.push("/batch")} />
            {job.template.latest !== job.template.revision ? (
              <span className="self-center text-caption text-muted-foreground">
                {t("newerRevision", { revision: job.template.latest })}
              </span>
            ) : null}
          </div>
        </section>
      )}
    </div>
  );
}
