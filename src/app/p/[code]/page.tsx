import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { DEFAULT_DESIGN, designToLayout, formatMinutes, localParts, QrPreview, scheduledMenuAt } from "@/entities/qr";
import { HostedPage } from "@/entities/hosted-page";
import { env } from "@/env";
import { resolveShortLink } from "@/server/billing/access";
import { db } from "@/server/db";
import { publicHostedContent } from "@/server/qr/hosted";
import { soldOutIds } from "@/server/qr/menu-availability";
import { deviceFromUserAgent } from "@/server/qr/hosted-device";
import { shortLinkUrl } from "@/shared/lib/short-link";
import { applyVisitorLocale } from "../locale";
import { HostedShell } from "./shell";
import { Unavailable } from "./unavailable";

/*
 * Design 11.0: the public page of a hosted QR code, reached through its short link (/r/<code> counts the scan and
 * redirects here). Anonymous: only the latest published version, only while the code is live; drafts never show.
 * Never cached, so publishing, a pause or a plan ending shows on the very next visit.
 */
export const dynamic = "force-dynamic";

async function load(code: string) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(code)) return null;
  const answer = await resolveShortLink(db, code);
  return answer.kind === "hosted" ? answer : null;
}

export async function generateMetadata({ params }: PageProps<"/p/[code]">): Promise<Metadata> {
  const { code } = await params;
  await applyVisitorLocale();
  const answer = await load(code);
  const t = await getTranslations("hosted");
  if (!answer) return { title: t("unavailableTitle") };
  const c = answer.page.content;
  const name = "name" in c ? c.name : "title" in c ? c.title : "";
  return { title: name || "HeyQR" };
}

export default async function PublicHostedPage({ params }: PageProps<"/p/[code]">) {
  const { code } = await params;
  await applyVisitorLocale();
  const answer = await load(code);
  if (!answer) return <Unavailable />;
  const now = new Date();
  // HEY-215: sold-out dishes are read with every request (the page is never cached), so a change shows right away.
  const soldOut = answer.page.content.type === "menu" ? await soldOutIds(db, answer.qrCodeId) : new Set<string>();
  const content = publicHostedContent(answer.page.content, code, now, soldOut);
  // HEY-214: a scheduled menu says which menu is on and until when, on the café's clock (never the guest's).
  const scheduled = answer.page.content.type === "menu" ? scheduledMenuAt(answer.page.content, now).current : null;
  const tDays = await getTranslations("hosted.business.days");
  const until = (() => {
    if (!scheduled?.until) return null;
    const at = localParts(scheduled.until, scheduled.timeZone);
    const time = formatMinutes(at.minute);
    if (at.date === localParts(now, scheduled.timeZone).date) return time;
    return `${tDays((["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const)[at.weekday] ?? "mon")} ${time}`;
  })();
  const device = deviceFromUserAgent((await headers()).get("user-agent"));
  const desktop = content.type === "apps" && device === "other";
  const t = await getTranslations("hosted.apps");
  return (
    <HostedShell wide={desktop}>
      <HostedPage
        content={content}
        mode="public"
        now={now}
        menuNow={scheduled ? { name: scheduled.name, until } : undefined}
        desktop={desktop}
        desktopQr={
          desktop ? (
            <QrPreview
              layout={designToLayout(DEFAULT_DESIGN)}
              value={shortLinkUrl(env.NEXT_PUBLIC_SHORT_LINK_BASE, code)}
              label={t("qrLabel")}
              className="w-full"
            />
          ) : undefined
        }
        reportHref={`/p/${code}/report`}
      />
    </HostedShell>
  );
}
