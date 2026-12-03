import { getTranslations } from "next-intl/server";
import { ConsentSettingsButton } from "@/features/consent";
import { Link } from "@/i18n/navigation";
import { metaPixelId } from "@/server/marketing/meta-pixel";
import { supportEmail } from "@/server/support";
import { HideOnHome } from "./hide-on-home";
import { BOTTOM_DOCK } from "@/shared/lib/bottom-dock";

const linkClass = "rounded-xs underline-offset-3 transition-colors duration-(--motion-fast) hover:text-foreground hover:underline";

/** Design "foot": one hairline row in the page container: copyright, then Pricing / Privacy / Terms. Not on home (HomeFooter). */
export async function SiteFooter() {
  const t = await getTranslations("footer");
  const support = supportEmail();
  return (
    <HideOnHome>
      <footer {...BOTTOM_DOCK} className="mx-auto w-full max-w-page px-4 sm:px-6 lg:px-8 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-border pt-5 pb-8 text-caption text-muted-foreground">
          <span>{t("rights", { year: new Date().getFullYear() })}</span>
          <nav aria-label={t("label")} className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link href="/pricing" className={linkClass}>
              {t("pricing")}
            </Link>
            <Link href="/privacy" className={linkClass}>
              {t("privacy")}
            </Link>
            <Link href="/terms" className={linkClass}>
              {t("terms")}
            </Link>
            {/* Marketing consent: change or withdraw it (only where the Meta Pixel is on). */}
            {metaPixelId() ? <ConsentSettingsButton className={linkClass} /> : null}
            {/* HEY-109: the confirmed support contact, the same one Pricing and Export show; none until configured. */}
            {support ? (
              <a href={`mailto:${support}`} className={linkClass}>
                {t("support")}
              </a>
            ) : null}
          </nav>
        </div>
      </footer>
    </HideOnHome>
  );
}
