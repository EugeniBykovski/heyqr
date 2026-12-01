"use client";

import { AlertTriangleIcon, CheckIcon, Clock3Icon, ExternalLinkIcon, LinkIcon, RefreshCwIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import type { PhoneView } from "@/server/phone-test/service";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import henny from "./henny-head-240.webp";

type State = "open" | "passed" | "problem" | "expired" | "superseded" | "missing";

const stateOf = (status: PhoneView["status"] | null): State =>
  status === null
    ? "missing"
    : status === "waiting" || status === "scanned"
      ? "open"
      : status === "passed"
        ? "passed"
        : status === "problem"
          ? "problem"
          : status;

/*
 * HEY-208 design "Phone side · test scan" (PhoneTestPage): after the test code is scanned. It says what is tested and
 * where the printed code leads, lets the person open that page in a new tab (this screen stays, so they can come back)
 * and asks them to confirm it. The page reports that it opened with one script request; only the buttons answer.
 */
export function PhoneTestPage({ token, view }: { token: string; view: PhoneView | null }) {
  const t = useTranslations("phoneTest.phone");
  const [state, setState] = useState<State>(stateOf(view?.status ?? null));
  const [opened, setOpened] = useState(false);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [askProblem, setAskProblem] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!view || stateOf(view.status) !== "open") return;
    // "Seen": the page opened on a phone that ran its script. A link preview or a scanner's prefetch never gets here.
    void fetch(`/api/test-scan/${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "seen" }),
      keepalive: true,
    })
      .then((r) => (r.ok ? (r.json() as Promise<{ status: PhoneView["status"] }>) : null))
      .then((r) => r && setState(stateOf(r.status)))
      .catch(() => undefined);
  }, [token, view]);

  // Each result is a new screen: move focus to its heading so a screen reader reads it.
  useEffect(() => {
    if (state !== "open") heading.current?.focus();
  }, [state]);

  const answer = async (body: { result: "passed" } | { result: "problem"; problem: "hard_scan" | "wrong_page" }) => {
    if (sending) return;
    setSending(true);
    setFailed(false);
    try {
      const res = await fetch(`/api/test-scan/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "answer", ...body }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { status: PhoneView["status"] };
      setState(stateOf(data.status));
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  };

  // The result screens (an open test without its data reads as a link that doesn't work).
  const end: Exclude<State, "open"> = state === "open" ? "missing" : state;
  const destination = view?.destination ?? "";
  const shown = destination.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const subject = view
    ? t("subject", {
        name: view.sample ? t("sampleName") : (view.layoutName ?? t("unnamed")),
        size: `${view.finished.width}\u00a0×\u00a0${view.finished.height}\u00a0mm`,
      })
    : "";

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[26rem] flex-col gap-5 px-4 py-8">
      <p className="flex items-center gap-1.5 self-start rounded-full bg-surface px-3 py-1 text-caption text-muted-foreground ring-1 ring-border">
        <LinkIcon aria-hidden className="size-3.5" />
        {t("badge")}
      </p>
      {state === "open" && view ? (
        <section aria-labelledby="pt-phone-title" className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-1">
          <Badge variant="accent" className="self-start">
            {t("kicker")}
          </Badge>
          <h1 id="pt-phone-title" className="text-h1">
            {t("title")}
          </h1>
          <p className="text-secondary-foreground">{subject}</p>
          <div className="flex flex-col gap-1 rounded-xl bg-subtle p-3.5">
            <span className="text-caption text-muted-foreground">{t("opens")}</span>
            <b className="[overflow-wrap:anywhere]">
              <bdi dir="ltr">{shown}</bdi>
            </b>
          </div>
          <Button asChild variant={opened ? "secondary" : "primary"} size="lg">
            <a href={destination} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}>
              {opened ? t("openAgain") : t("open")}
              <ExternalLinkIcon aria-hidden />
            </a>
          </Button>
          <p className="text-caption text-muted-foreground">{t("openHint")}</p>
          <div role="group" aria-labelledby="pt-phone-q" className="flex flex-col gap-2.5 border-t border-border pt-4">
            <p id="pt-phone-q" className="text-label">
              {t("question")}
            </p>
            <Button variant="primary" size="lg" loading={sending} onClick={() => void answer({ result: "passed" })}>
              <CheckIcon aria-hidden />
              {t("yes")}
            </Button>
            {askProblem ? (
              <>
                <Button variant="secondary" disabled={sending} onClick={() => void answer({ result: "problem", problem: "wrong_page" })}>
                  {t("wrongPage")}
                </Button>
                <Button variant="secondary" disabled={sending} onClick={() => void answer({ result: "problem", problem: "hard_scan" })}>
                  {t("hardScan")}
                </Button>
              </>
            ) : (
              <Button variant="ghost" disabled={sending} onClick={() => setAskProblem(true)}>
                {t("no")}
              </Button>
            )}
            {failed ? (
              <p role="alert" className="text-caption text-danger">
                {t("failed")}
              </p>
            ) : null}
          </div>
          <p className="text-caption text-muted-foreground">{t("notCounted")}</p>
        </section>
      ) : (
        <section
          aria-labelledby="pt-phone-title"
          className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-surface p-6 text-center shadow-1"
        >
          {end === "passed" ? (
            <span className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- a small decorative image, no optimizer needed. */}
              <img src={henny.src} alt="" width={120} height={120} className="size-30 rounded-full bg-subtle object-cover" />
              <span className="absolute end-0 bottom-1 grid size-8 place-items-center rounded-full bg-success text-inverse-foreground ring-4 ring-surface">
                <CheckIcon aria-hidden className="size-4" strokeWidth={3} />
              </span>
            </span>
          ) : (
            <span className="grid size-12 place-items-center rounded-full bg-warning-soft text-warning">
              {end === "expired" ? (
                <Clock3Icon aria-hidden className="size-6" />
              ) : end === "superseded" ? (
                <RefreshCwIcon aria-hidden className="size-6" />
              ) : (
                <AlertTriangleIcon aria-hidden className="size-6" />
              )}
            </span>
          )}
          <h1 id="pt-phone-title" ref={heading} tabIndex={-1} className="text-h1 outline-none">
            {t(`${end}.title`)}
          </h1>
          <p className="text-secondary-foreground" role="status">
            {t(`${end}.text`)}
          </p>
          {end === "passed" && destination ? (
            <Button asChild variant="secondary">
              <a href={destination} target="_blank" rel="noopener noreferrer">
                {t("openAgain")}
                <ExternalLinkIcon aria-hidden />
              </a>
            </Button>
          ) : null}
        </section>
      )}
    </div>
  );
}
