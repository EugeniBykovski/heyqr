import "server-only";
import { getTranslations } from "next-intl/server";
import { env } from "@/env";
import type { LoadedKit } from "@/server/cafe-kit/service";
import { shortLinkUrl } from "@/shared/lib/short-link";

const bare = (u: string) => u.replace(/^https?:\/\//, "").replace(/\/$/, "");

/** What guests open, in words: the external menu's address, or the HeyQR menu at its short link. */
export async function destinationLabel(qr: NonNullable<LoadedKit["qr"]>, hosted: LoadedKit["hosted"], destination: string | null) {
  if (hosted) {
    const t = await getTranslations("cafeKit.review");
    const link = qr.shortCode ? bare(shortLinkUrl(env.NEXT_PUBLIC_SHORT_LINK_BASE, qr.shortCode)) : null;
    return link ? t("hostedAt", { link }) : t("hostedDraft");
  }
  return bare(destination ?? (qr.content.type === "website" ? qr.content.url : ""));
}
