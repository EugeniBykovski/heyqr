"use client";

import { ArrowRightIcon, CircleAlertIcon, CircleCheckIcon, ExternalLinkIcon, LoaderCircleIcon, TriangleAlertIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useId, useRef, useState, useTransition } from "react";
import { urlProblem } from "@/entities/qr";
import { DRAFT_LIMIT } from "@/shared/config/catalog-core";
import { Link, useRouter } from "@/i18n/navigation";
import type { MenuLinkCheck } from "@/server/cafe-kit/destination";
import { checkKitLink, startLinkKitAction, updateKitLinkAction } from "@/server/actions/cafe-kit";
import { Button } from "@/shared/ui/button";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { KitPhone } from "./kit-stage";

const KEY = "heyqr:cafe-kit:link-start";

/** This browser's key for the next "Continue": the same key until a kit is made, so a retry never makes a second one. */
function startKey(): string {
  try {
    const k = window.sessionStorage.getItem(KEY);
    if (k) return k;
    const fresh = crypto.randomUUID().replaceAll("-", "");
    window.sessionStorage.setItem(KEY, fresh);
    return fresh;
  } catch {
    return crypto.randomUUID().replaceAll("-", "");
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`).host;
  } catch {
    return url;
  }
};

/**
 * Design HEY-211 · 3–4 "Existing link · Step 1": the café's name and the menu link, checked with the same rules as the
 * editor's website field (same messages) and then opened by the server's link check. The phone shows the real page
 * when the site allows being shown inside another page; otherwise it says so and links to it.
 */
export function LinkStep({
  kitId,
  initialUrl = "",
  initialVenue = "",
  lockedUrl,
}: {
  /** A kit already made from this step: Continue updates it. */
  kitId?: string;
  initialUrl?: string;
  initialVenue?: string;
  /** The code is live: its link changes from QR details (Change destination). */
  lockedUrl?: boolean;
}) {
  const t = useTranslations("cafeKit.link");
  const tErr = useTranslations("editor.errors");
  const tErrors = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const urlId = useId();
  const venueId = useId();
  const urlRef = useRef<HTMLInputElement>(null);
  const venueRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(initialUrl);
  const [venue, setVenue] = useState(initialVenue);
  const [tried, setTried] = useState(false);
  const [check, setCheck] = useState<MenuLinkCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, start] = useTransition();
  const problem = urlProblem(url);
  const venueProblem = venue.trim() ? null : t("venueRequired");
  const showUrlError = (tried || /\s/.test(url.trim())) && problem;
  const checkedFor = useRef("");

  const runCheck = async (value: string) => {
    if (urlProblem(value)) return;
    checkedFor.current = value;
    setChecking(true);
    const r = await checkKitLink(value).catch(() => null);
    if (checkedFor.current !== value) return;
    setChecking(false);
    setCheck(r?.ok ? r.data : null);
  };

  // Checked once for a link that's already there (a revisit of this step).
  const checkInitial = useEffectEvent(() => {
    if (initialUrl && !urlProblem(initialUrl)) void runCheck(initialUrl);
  });
  useEffect(() => {
    const id = window.setTimeout(checkInitial, 0);
    return () => window.clearTimeout(id);
  }, []);

  const submit = () => {
    setTried(true);
    if (venueProblem) return venueRef.current?.focus();
    if (problem) return urlRef.current?.focus();
    start(async () => {
      setFailed(null);
      if (kitId) {
        const u = await updateKitLinkAction({ kitId, url, venue }).catch(() => null);
        if (!u?.ok) {
          setFailed(u?.field === "destination" ? "url" : "generic");
          return;
        }
        router.push(`/cafe-kit/${kitId}/brand`);
        return;
      }
      const r = await startLinkKitAction({ url, venue, startKey: startKey(), locale }).catch(() => null);
      if (!r?.ok) {
        setFailed(r?.error === "draft_limit" ? "draft_limit" : r?.field === "destination" ? "url" : "generic");
        if (r?.field === "destination") urlRef.current?.focus();
        return;
      }
      try {
        window.sessionStorage.removeItem(KEY);
      } catch {}
      router.push(`/cafe-kit/${r.data.kitId}/brand`);
    });
  };

  const ok = check?.ok ? check : null;
  const host = hostOf(ok?.finalUrl ?? url);
  return (
    <div className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex min-w-0 flex-col gap-5"
      >
        <Field id={venueId} label={t("venue")} hint={t("venueHint")} error={tried && venueProblem ? venueProblem : undefined}>
          <Input
            ref={venueRef}
            id={venueId}
            value={venue}
            maxLength={60}
            autoComplete="organization"
            aria-invalid={Boolean(tried && venueProblem) || undefined}
            aria-describedby={tried && venueProblem ? `${venueId}-error` : `${venueId}-hint`}
            onChange={(e) => setVenue(e.target.value)}
          />
        </Field>
        <Field
          id={urlId}
          label={t("url")}
          error={showUrlError ? tErr(problem) : failed === "url" ? tErr("urlInvalid") : undefined}
          hint={t("dynamicNote")}
        >
          <Input
            ref={urlRef}
            id={urlId}
            dir="ltr"
            inputMode="url"
            autoComplete="url"
            placeholder="https://"
            value={url}
            readOnly={lockedUrl}
            aria-invalid={Boolean(showUrlError) || undefined}
            aria-describedby={showUrlError ? `${urlId}-error` : `${urlId}-hint`}
            onChange={(e) => {
              setUrl(e.target.value);
              setCheck(null);
            }}
            onBlur={() => void runCheck(url)}
          />
        </Field>
        <div role="status" aria-live="polite" className="min-h-6">
          {checking ? (
            <p className="flex items-center gap-1.5 text-caption text-muted-foreground">
              <LoaderCircleIcon aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
              {t("checking")}
            </p>
          ) : ok?.outcome === "ok" ? (
            <p className="flex flex-wrap items-center gap-1.5 text-caption">
              <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 font-semibold text-success">
                <CircleCheckIcon aria-hidden className="size-3.5" />
                {t("opens")}
              </span>
              <span className="text-muted-foreground">{t("opensIn", { status: ok.status ?? 200, ms: ok.ms })}</span>
            </p>
          ) : ok?.outcome === "fail" ? (
            <div className="flex flex-col gap-0.5 rounded-lg bg-danger-soft p-3 text-caption">
              <b className="flex items-center gap-1.5 text-danger">
                <CircleAlertIcon aria-hidden className="size-3.5" />
                {t("fail")}
              </b>
              <span>{t("failText", { reason: ok.status ? `HTTP ${ok.status}` : ok.reason })}</span>
            </div>
          ) : ok?.outcome === "inconclusive" ? (
            <div className="flex flex-col gap-0.5 rounded-lg bg-warning-soft p-3 text-caption">
              <b className="flex items-center gap-1.5">
                <TriangleAlertIcon aria-hidden className="size-3.5" />
                {t("warn")}
              </b>
              <span>{t("warnText", { reason: ok.status ? `HTTP ${ok.status}` : ok.reason })}</span>
            </div>
          ) : null}
        </div>
        {failed && failed !== "url" ? (
          <p role="alert" className="rounded-lg bg-danger-soft p-3 text-caption text-danger">
            {failed === "draft_limit" ? tErrors("draft_limit", { limit: DRAFT_LIMIT }) : tErrors("generic")}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" loading={saving} loadingText={t("continue")}>
            {t("continue")}
            <ArrowRightIcon aria-hidden className="rtl:-scale-x-100" />
          </Button>
          <Button asChild variant="ghost">
            <Link href="/cafe-kit/menu">{t("noLink")}</Link>
          </Button>
        </div>
      </form>

      <section aria-label={t("preview")} className="flex min-w-0 flex-col gap-3">
        <h2 className="text-label">{t("preview")}</h2>
        <KitPhone address={ok ? host : url ? hostOf(url) : "https://"} label={t("preview")}>
          {ok?.embeddable ? (
            <iframe
              src={ok.finalUrl}
              title={t("previewLive", { host })}
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
              referrerPolicy="no-referrer"
              loading="lazy"
              className="h-full w-full border-0"
            />
          ) : ok ? (
            <div className="flex h-full flex-col items-start justify-center gap-3 p-5">
              <b className="text-[0.9375rem] [overflow-wrap:anywhere]">{t("noEmbed", { host })}</b>
              <p className="text-caption text-secondary-foreground">{t("noEmbedText")}</p>
              <a
                href={ok.finalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-caption font-semibold text-accent-text underline"
              >
                {t("openSite", { host })}
                <ExternalLinkIcon aria-hidden className="size-3.5" />
              </a>
            </div>
          ) : (
            <p className="grid h-full place-items-center p-5 text-center text-caption text-muted-foreground">{t("previewEmpty")}</p>
          )}
        </KitPhone>
      </section>
    </div>
  );
}
