"use client";

import { DownloadIcon, LoaderCircleIcon, RotateCwIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";

export type FileState = {
  qrCodeId: string;
  layoutId: string;
  format: "png" | "svg";
  name: string;
  status: "ready" | "failed" | "pending";
  error: string | null;
};
export type PlacementRow = { qrCodeId: string; name: string };

/*
 * HEY-210 design 6–7 "Codes created · ZIP": one ZIP of every placement's PNG and SVG. Preparing renders what isn't
 * ready (the server keeps finished files), then the ZIP downloads with the files that are ready. When some fail, the
 * page says which; Retry renders only those, so links, slots and the ready files stay as they are.
 */
export function PlacementZip({
  sourceQrCodeId,
  placements,
  initial,
}: {
  sourceQrCodeId: string;
  placements: PlacementRow[];
  initial: FileState[];
}) {
  const t = useTranslations("placements.zip");
  const [files, setFiles] = useState(initial);
  const [state, setState] = useState<"idle" | "building" | "error">("idle");
  const [downloaded, setDownloaded] = useState(false);

  const failed = files.filter((f) => f.status === "failed");
  const ready = files.filter((f) => f.status === "ready");
  const failedPlacements = placements.filter((p) => failed.some((f) => f.qrCodeId === p.qrCodeId));
  const statusOf = (id: string) => {
    const mine = files.filter((f) => f.qrCodeId === id);
    if (mine.some((f) => f.status === "failed")) return "failed" as const;
    if (mine.length && mine.every((f) => f.status === "ready")) return "ready" as const;
    return "pending" as const;
  };

  const build = async () => {
    if (state === "building") return;
    setState("building");
    setDownloaded(false);
    try {
      const res = await fetch(`/api/placements/${sourceQrCodeId}/files`, { method: "POST" });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { files: FileState[] };
      setFiles(data.files);
      setState("idle");
      if (data.files.some((f) => f.status === "ready")) {
        // The ZIP of the ready files, saved by the browser under the server's name.
        const a = document.createElement("a");
        a.href = `/api/placements/${sourceQrCodeId}/zip`;
        a.click();
        setDownloaded(true);
      }
    } catch {
      setState("error");
    }
  };

  return (
    <section aria-labelledby="placements-zip" className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-1">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 id="placements-zip" className="text-h3">
            {t("title", { count: placements.length })}
          </h2>
          <span className="text-caption text-muted-foreground">{t("contents")}</span>
        </div>
        <Button variant="primary" loading={state === "building"} loadingText={t("building")} onClick={() => void build()}>
          <DownloadIcon aria-hidden />
          {t("action")}
        </Button>
      </div>
      <div role="status" aria-live="polite">
        {failed.length && state !== "building" ? (
          <div className="flex flex-col items-start gap-2 rounded-lg bg-warning-soft p-3 text-[0.875rem]">
            <span>
              <b>{t("partial.title", { ready: placements.length - failedPlacements.length, total: placements.length })}</b>{" "}
              {t("partial.text", { names: failedPlacements.map((p) => p.name).join(", ") })}
            </span>
            <Button size="sm" onClick={() => void build()}>
              <RotateCwIcon aria-hidden />
              {failedPlacements.length === 1 ? t("partial.retryOne", { name: failedPlacements[0]?.name ?? "" }) : t("partial.retry")}
            </Button>
          </div>
        ) : downloaded && !failed.length ? (
          <p className="rounded-lg bg-success-soft p-3 text-[0.875rem] text-success">
            {t("done", { files: ready.length, count: placements.length })}
          </p>
        ) : state === "error" ? (
          <p className="rounded-lg bg-danger-soft p-3 text-[0.875rem] text-danger">{t("error")}</p>
        ) : null}
      </div>
      <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
        {placements.map((p) => {
          const s = state === "building" && statusOf(p.qrCodeId) !== "ready" ? "building" : statusOf(p.qrCodeId);
          return (
            <li key={p.qrCodeId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-[0.875rem]">
              <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{p.name}</span>
              <Badge variant={s === "ready" ? "success" : s === "failed" ? "danger" : "neutral"}>
                {s === "building" ? <LoaderCircleIcon aria-hidden className="animate-spin motion-reduce:animate-none" /> : null}
                {t(`file.${s}`)}
              </Badge>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
