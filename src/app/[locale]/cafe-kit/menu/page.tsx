import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { MenuStart } from "@/features/cafe-kit";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/i18n/server";
import { kitOf } from "@/server/cafe-kit/kit";
import { db } from "@/server/db";
import { getQrCode } from "@/server/qr/repository";
import { Button } from "@/shared/ui/button";
import { KitHeader } from "@/widgets/cafe-kit";
import { requireAccount } from "../../(account)/require-account";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("cafeKit");
  return { title: `${t("steps.menu")} · ${t("meta.title")}`, robots: { index: false } };
}

/**
 * Design HEY-211 · 7 "New menu · handoff": the round trip (build → publish → back to the kit), then the existing Hosted
 * Menu editor. With ?kit= (Back from the builder, a cancelled build, a later visit) it is the same kit, with its menu.
 */
export default async function KitMenuPage({ params, searchParams }: PageProps<"/[locale]/cafe-kit/menu">) {
  const locale = await resolveLocale(params);
  const query = await searchParams;
  const user = await requireAccount(locale, "/cafe-kit/menu", query);
  const t = await getTranslations("cafeKit.menu");
  const kit = typeof query.kit === "string" ? await kitOf(db, user.id, query.kit) : null;
  const own = kit?.path === "menu" ? kit : null;
  const qr = own?.qrCodeId ? await getQrCode(user.id, own.qrCodeId) : undefined;
  const steps = [
    { n: 1, title: t("s1"), text: t("s1Text") },
    { n: 2, title: t("s2"), text: t("s2Text") },
    { n: 3, title: t("s3"), text: t("s3Text") },
  ];
  return (
    <div className="mx-auto flex w-full max-w-wide flex-col gap-8 px-4 py-8 sm:px-6">
      <KitHeader
        path="menu"
        step="menu"
        reached={own ? (own.step as "menu") : "menu"}
        kitId={own?.id ?? null}
        backHref="/cafe-kit"
        kicker={t("kicker")}
        title={t("title")}
        lead={t("lead")}
      />
      <ol className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-3">
        {steps.map((s) => (
          <li key={s.n} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-1">
            <span
              aria-hidden
              className="grid size-8 place-items-center rounded-full bg-accent text-[0.875rem] font-semibold text-accent-foreground"
            >
              {s.n}
            </span>
            <b className="text-[1rem]">{s.title}</b>
            <p className="text-caption text-secondary-foreground">{s.text}</p>
          </li>
        ))}
      </ol>
      <p className="max-w-measure rounded-lg bg-info-soft p-3.5 text-[0.875rem]">{t("planNote")}</p>
      <div className="flex flex-wrap items-center gap-3">
        <MenuStart kitId={own?.id} content={qr?.content ?? null} label={qr ? t("resume") : t("open")} />
        {qr && own ? (
          <Button asChild>
            <Link href={`/cafe-kit/${own.id}/brand`}>{t("s3")}</Link>
          </Button>
        ) : null}
        <Button asChild variant="ghost">
          <Link href="/cafe-kit/link">{t("useLink")}</Link>
        </Button>
      </div>
    </div>
  );
}
