import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { QrEditor } from "@/features/qr-editor";
import { getSession } from "@/server/auth";
import { kitOf } from "@/server/cafe-kit/kit";
import { db } from "@/server/db";
import { redirect } from "@/i18n/navigation";
import { resolveLocale } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("editor");
  return { title: t("title") };
}

/** Design "editor": Type → Content → Design on one route; the step is in ?step=. */
export default async function CreatePage({ params, searchParams }: PageProps<"/[locale]/create">) {
  const locale = await resolveLocale(params);
  const [session, query] = await Promise.all([getSession(), searchParams]);
  // HEY-211: the Café Kit's menu builder belongs to its owner's kit; signed out, sign in and come back to it.
  const kitId = typeof query.kit === "string" ? query.kit : undefined;
  if (kitId && !session)
    return redirect({ href: `/sign-in?next=${encodeURIComponent(`/create?step=content&type=menu&kit=${kitId}`)}`, locale });
  const kit = kitId && session ? await kitOf(db, session.user.id, kitId) : null;

  return (
    // Each editor step renders its own h1 (Type, Content, Design).
    <QrEditor signedIn={Boolean(session)} resume={query.resume === "1"} kit={kit?.path === "menu" ? { id: kit.id } : undefined} />
  );
}
