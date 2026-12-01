"use client";

import { AlertTriangleIcon, CheckIcon, Clock3Icon, FileDownIcon, RotateCwIcon, SmartphoneIcon } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PrintSettings } from "@/entities/qr";
import type { PolledTest, SpecimenView, StartedTest } from "@/server/phone-test/service";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import henny from "./henny-head-240.webp";

/** Why this preview can't be tested on a phone (server/phone-test/specimen.ts testDestination). */
export type PhoneTestReason = "not_web" | "no_destination" | "hosted_unpublished" | "inactive";

/** What the server knows when Print Preview opens: whether a test is possible, and the latest answered one. */
export type PhoneTestOffer =
  { available: true; destination: string; last: (PolledTest & { id: string }) | null } | { available: false; reason: PhoneTestReason };

/** Bounded polling: every 2 s while the test code waits, and never past its expiry. */
const POLL_MS = 2000;

const pad = (n: number) => String(n).padStart(2, "0");
const shownUrl = (u: string) => u.replace(/^https?:\/\//, "").replace(/\/$/, "");

/*
 * HEY-208 design 1–7 "Test on your phone" (PhoneTestCard): at the top of Print Preview's side panel, free and before
 * any purchase. Start → the test code of this layout at these print settings (the production renderer, the printed
 * code's density), its expected destination, what is tested and a 10-minute countdown; then the phone's progress and
 * its answer. The result belongs to the attempt that was started here, for the tested revision, size and destination:
 * a later change shows it as out of date. Status changes are announced politely; the countdown is a timer.
 */
export function PhoneTestCard({
  offer,
  sample,
  layoutId,
  settings,
  finished,
  layoutName,
}: {
  offer: PhoneTestOffer;
  sample: boolean;
  layoutId: string;
  settings: PrintSettings;
  /** The preview's current finished size (mm), to see a result go out of date when the size changes. */
  finished: { width: number; height: number };
  layoutName: string;
}) {
  const t = useTranslations("phoneTest.card");
  const tPhone = useTranslations("phoneTest.phone");
  const format = useFormatter();
  const [attempt, setAttempt] = useState<StartedTest | null>(null);
  const [answer, setAnswer] = useState<PolledTest | null>(null);
  const [last, setLast] = useState(offer.available ? offer.last : null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<"failed" | "limited" | null>(null);
  const [proof, setProof] = useState<"idle" | "preparing" | "failed">("idle");
  const [now, setNow] = useState(() => Date.now());
  const current = useRef<string | null>(null);
  // The button that was pressed is replaced by the next state: keyboard focus moves to the card's heading instead of
  // falling back to the page.
  const heading = useRef<HTMLHeadingElement>(null);
  const keepFocus = () => window.requestAnimationFrame(() => heading.current?.focus());

  const status = attempt ? (answer?.status ?? "waiting") : null;
  const expiresAt = attempt ? Date.parse(answer?.expiresAt ?? attempt.expiresAt) : 0;
  const pending = status === "waiting" || status === "scanned";
  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const shownStatus = pending && left === 0 ? "expired" : status;

  // The result on screen: this attempt's, else the latest answered one for this layout.
  const result = attempt && answer && (answer.status === "passed" || answer.status === "problem") ? answer : !attempt ? last : null;
  const spec: SpecimenView | null = attempt?.specimen ?? result?.specimen ?? null;
  const sizeChanged = spec !== null && (spec.finished.width !== finished.width || spec.finished.height !== finished.height);
  const changed = (attempt ? answer : result)?.changed ?? { revision: false, destination: false };
  const stale = spec !== null && (sizeChanged || changed.revision || changed.destination);

  const poll = useCallback(async (a: StartedTest) => {
    try {
      const res = await fetch(`/api/phone-test/${a.id}`, { headers: { "x-phone-test-key": a.key }, cache: "no-store" });
      if (!res.ok) return null;
      return (await res.json()) as PolledTest;
    } catch {
      return null;
    }
  }, []);

  // Poll while the test code waits and the result can still count: stop on an answer, expiry, an out-of-date preview,
  // a hidden tab (resumes when it's shown again) or leaving Print Preview.
  // The started attempt stays the same object while its answers arrive, so a poll result never restarts the loop.
  useEffect(() => {
    if (!attempt || !pending || stale) return;
    let timer = 0;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      // At expiry: one last poll (an answer sent in the final seconds still counts), then stop.
      const last = Date.now() >= Date.parse(attempt.expiresAt);
      if (document.visibilityState === "visible" || last) {
        const polled = await poll(attempt);
        if (stopped || current.current !== attempt.id) return;
        if (polled) setAnswer(polled);
        if (polled && polled.status !== "waiting" && polled.status !== "scanned") return;
      }
      if (last) return;
      timer = window.setTimeout(() => void tick(), Math.min(POLL_MS, Math.max(0, Date.parse(attempt.expiresAt) - Date.now())));
    };
    timer = window.setTimeout(() => void tick(), POLL_MS);
    const onShow = () => {
      if (document.visibilityState === "visible") {
        window.clearTimeout(timer);
        void tick();
      }
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [attempt, pending, stale, poll]);

  // The countdown, once a second while the code waits.
  useEffect(() => {
    if (!pending) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [pending]);

  const start = async () => {
    if (starting) return;
    setStarting(true);
    setStartError(null);
    setProof("idle");
    try {
      const res = await fetch("/api/phone-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sample ? { sample: true, settings } : { layoutId, settings }),
      });
      if (res.status === 429) {
        setStartError("limited");
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as StartedTest;
      // A retry is a fresh attempt: whatever the previous one answers later is ignored here (and the server superseded it).
      current.current = data.id;
      setNow(Date.now());
      setAnswer(null);
      setAttempt(data);
      keepFocus();
    } catch {
      setStartError("failed");
    } finally {
      setStarting(false);
    }
  };

  const cancel = () => {
    current.current = null;
    if (attempt && answer && (answer.status === "passed" || answer.status === "problem")) setLast({ ...answer, id: attempt.id });
    setAttempt(null);
    keepFocus();
  };

  const downloadProof = async () => {
    if (!attempt || proof === "preparing") return;
    setProof("preparing");
    try {
      const res = await fetch(`/api/phone-test/${attempt.id}/proof`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: attempt.key, token: attempt.token }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "heyqr-phone-test-proof.pdf";
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setProof("idle");
    } catch {
      setProof("failed");
    }
  };

  const subjectOf = (s: SpecimenView) => {
    const size = `${s.finished.width}\u00a0×\u00a0${s.finished.height}\u00a0mm`;
    if (sample) return t("subjectSample", { size });
    const saved = format.dateTime(new Date(s.revision), { dateStyle: "medium", timeStyle: "short" });
    return t("subject", { name: layoutName, size, saved });
  };
  const scopeOf = (s: SpecimenView) =>
    s.testModules === s.printModules
      ? t("scope", { qr: s.qrMm, modules: s.printModules, module: s.moduleMm })
      : t("scopeDenser", { qr: s.qrMm, test: s.testModules, modules: s.printModules });

  if (!offer.available)
    return (
      <section aria-labelledby="pt-title" className="flex flex-col gap-2.5 rounded-2xl border border-border bg-surface p-5">
        <Head title={t("title")} />
        <p className="text-caption text-secondary-foreground">{t(`unavailable.${offer.reason}`)}</p>
      </section>
    );

  // The single line announced to screen readers when the test moves on.
  const announce = stale
    ? t("outdated.title")
    : shownStatus === "waiting"
      ? t("waiting.status")
      : shownStatus === "scanned"
        ? t("scanned.title")
        : shownStatus === "passed"
          ? t("passed.title")
          : shownStatus === "problem"
            ? t("problem.title")
            : shownStatus === "expired"
              ? t("expired.title")
              : shownStatus === "superseded"
                ? t("superseded.title")
                : !attempt && result
                  ? result.status === "passed"
                    ? t("passed.title")
                    : t("problem.title")
                  : "";

  const resultView = (r: PolledTest) => {
    const s = r.specimen;
    if (stale)
      return (
        <Result tone="warn" icon={<AlertTriangleIcon aria-hidden className="size-5 shrink-0" />} title={t("outdated.title")}>
          <span>
            {t(r.status === "passed" ? "outdated.passed" : "outdated.problem", { subject: subjectOf(s) })}{" "}
            {sizeChanged
              ? t("outdated.size", { size: `${finished.width}\u00a0×\u00a0${finished.height}\u00a0mm` })
              : changed.destination
                ? t("outdated.destination")
                : t("outdated.revision")}{" "}
            {t("outdated.again")}
          </span>
        </Result>
      );
    if (r.status === "passed")
      return (
        <div className="flex flex-col gap-2.5">
          {/* HEY-217: Henny's "Good scan!" once the owner confirmed on the phone; the result and its details follow. */}
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- a small decorative image, no optimizer needed. */}
            <img src={henny.src} alt="" width={56} height={56} className="size-14 shrink-0 rounded-full bg-subtle object-cover" />
            <b className="text-h3">{tPhone("passed.title")}</b>
          </div>
          <Result tone="ok" icon={<CheckIcon aria-hidden className="size-5 shrink-0" />} title={t("passed.title")}>
            <span>
              {[
                r.device ?? t("passed.phone"),
                r.answeredAt ? format.dateTime(new Date(r.answeredAt), { timeStyle: "short" }) : null,
                subjectOf(s),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span>
              {t("passed.opened")} <bdi dir="ltr">{shownUrl(s.destination)}</bdi>
            </span>
            <span className="text-muted-foreground">{scopeOf(s)}</span>
          </Result>
        </div>
      );
    return (
      <Result tone="bad" icon={<AlertTriangleIcon aria-hidden className="size-5 shrink-0" />} title={t("problem.title")}>
        <span>{t(r.problem === "wrong_page" ? "problem.wrongPage" : "problem.hardScan")}</span>
      </Result>
    );
  };

  return (
    <section aria-labelledby="pt-title" className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5">
      <Head
        title={t("title")}
        headingRef={heading}
        badge={
          stale ? (
            <Badge variant="warning">{t("badge.outdated")}</Badge>
          ) : shownStatus === "passed" || (!attempt && result?.status === "passed") ? (
            <Badge variant="success">{t("badge.passed")}</Badge>
          ) : shownStatus === "problem" || (!attempt && result?.status === "problem") ? (
            <Badge variant="warning">{t("badge.problem")}</Badge>
          ) : shownStatus === "expired" ? (
            <Badge variant="warning">{t("badge.expired")}</Badge>
          ) : pending ? (
            <Badge>{t("badge.waiting")}</Badge>
          ) : null
        }
      />
      <span className="sr-only" role="status">
        {announce}
      </span>

      {!attempt ? (
        <>
          {result ? (
            resultView(result)
          ) : (
            <>
              <Badge variant="success" className="self-start">
                {t("free")}
              </Badge>
              <p className="text-caption text-secondary-foreground">
                {t.rich("intro", { dest: shownUrl(offer.destination), b: (c) => <b className="[overflow-wrap:anywhere]">{c}</b> })}
              </p>
            </>
          )}
          <Button variant={result && !stale ? "secondary" : "primary"} loading={starting} onClick={() => void start()}>
            <SmartphoneIcon aria-hidden />
            {result ? (stale ? t("outdated.action") : result.status === "passed" ? t("passed.action") : t("problem.action")) : t("action")}
          </Button>
        </>
      ) : stale && answer?.status !== "passed" && answer?.status !== "problem" ? (
        <>
          <Result tone="warn" icon={<AlertTriangleIcon aria-hidden className="size-5 shrink-0" />} title={t("outdated.title")}>
            <span>
              {sizeChanged
                ? t("outdated.size", { size: `${finished.width}\u00a0×\u00a0${finished.height}\u00a0mm` })
                : changed.destination
                  ? t("outdated.destination")
                  : t("outdated.revision")}{" "}
              {t("outdated.again")}
            </span>
          </Result>
          <Button variant="primary" loading={starting} onClick={() => void start()}>
            {t("outdated.action")}
          </Button>
        </>
      ) : shownStatus === "waiting" || shownStatus === "scanned" ? (
        <>
          <div className="flex flex-col gap-3 sm:flex-row lg:flex-col xl:flex-row">
            <div
              className="mx-auto w-full max-w-full shrink-0 self-start overflow-hidden rounded-md bg-white ring-1 ring-border sm:w-auto xl:w-auto [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
              // CSS millimetres: about actual size on most screens, never wider than the panel.
              style={{ width: `${attempt.specimen.finished.width}mm`, maxWidth: "min(100%, 15rem)" }}
              role="img"
              aria-label={t("waiting.qrLabel")}
              // The artwork is drawn as printed: a right-to-left page must not reorder its text.
              dir="ltr"
              dangerouslySetInnerHTML={{ __html: attempt.svg.replace(/width="[^"]*mm" height="[^"]*mm"/, "") }}
            />
            <div className="flex min-w-0 flex-col gap-1.5">
              {shownStatus === "scanned" ? (
                <>
                  <Badge variant="success" className="self-start">
                    {t("scanned.title")}
                  </Badge>
                  <span className="text-caption text-secondary-foreground">
                    {t("scanned.text", { device: answer?.device ?? t("passed.phone") })}
                  </span>
                </>
              ) : (
                <b className="text-[0.875rem]">{t("waiting.title")}</b>
              )}
              <span className="text-caption text-secondary-foreground">
                {t("waiting.expected")}{" "}
                <b className="[overflow-wrap:anywhere]">{<bdi dir="ltr">{shownUrl(attempt.specimen.destination)}</bdi>}</b>
              </span>
              <span className="text-caption text-secondary-foreground">
                {t("waiting.testing")} <b>{subjectOf(attempt.specimen)}</b>
              </span>
              <span
                role="timer"
                className="inline-flex items-center gap-1.5 self-start rounded-full bg-subtle px-2.5 py-1 text-caption font-semibold tabular-nums"
              >
                <Clock3Icon aria-hidden className="size-3.5" />
                {t("waiting.expires", { left: `${Math.floor(left / 60)}:${pad(left % 60)}` })}
              </span>
              {shownStatus === "waiting" ? <span className="text-caption text-muted-foreground">{t("waiting.status")}</span> : null}
            </div>
          </div>
          <p className="text-caption text-muted-foreground">
            {scopeOf(attempt.specimen)} {t("waiting.screen")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={proof === "preparing"} onClick={() => void downloadProof()}>
              <FileDownIcon aria-hidden />
              {t("waiting.proof")}
            </Button>
            <Button size="sm" variant="ghost" onClick={cancel}>
              {t("waiting.cancel")}
            </Button>
          </div>
          {proof === "failed" ? (
            <p role="alert" className="text-caption text-danger">
              {t("waiting.proofFailed")}
            </p>
          ) : null}
        </>
      ) : shownStatus === "passed" || shownStatus === "problem" ? (
        <>
          {answer ? resultView(answer) : null}
          <Button variant={shownStatus === "passed" && !stale ? "secondary" : "primary"} loading={starting} onClick={() => void start()}>
            <RotateCwIcon aria-hidden />
            {stale ? t("outdated.action") : shownStatus === "passed" ? t("passed.action") : t("problem.action")}
          </Button>
        </>
      ) : (
        <>
          <Result
            tone="warn"
            icon={<Clock3Icon aria-hidden className="size-5 shrink-0" />}
            title={shownStatus === "superseded" ? t("superseded.title") : t("expired.title")}
          >
            <span>{shownStatus === "superseded" ? t("superseded.text") : t("expired.text")}</span>
          </Result>
          <Button variant="primary" loading={starting} onClick={() => void start()}>
            {t("expired.action")}
          </Button>
        </>
      )}

      {startError ? (
        <p role="alert" className="text-caption text-danger">
          {t(`errors.${startError}`)}
        </p>
      ) : null}
      <p className="text-caption text-muted-foreground">{t("footnote")}</p>
    </section>
  );
}

function Head({ title, badge, headingRef }: { title: string; badge?: React.ReactNode; headingRef?: React.Ref<HTMLHeadingElement> }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="pt-title" ref={headingRef} tabIndex={-1} className="text-h3 outline-none">
        {title}
      </h2>
      {badge}
    </div>
  );
}

function Result({
  tone,
  icon,
  title,
  children,
}: {
  tone: "ok" | "warn" | "bad";
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 rounded-lg p-3 text-caption",
        tone === "ok" && "bg-success-soft text-success",
        tone === "warn" && "bg-warning-soft text-warning",
        tone === "bad" && "bg-danger-soft text-danger",
      )}
    >
      {icon}
      <span className="flex min-w-0 flex-col gap-1 text-secondary-foreground">
        <b className={cn("text-[0.875rem]", tone === "ok" ? "text-success" : tone === "warn" ? "text-warning" : "text-danger")}>{title}</b>
        {children}
      </span>
    </div>
  );
}
