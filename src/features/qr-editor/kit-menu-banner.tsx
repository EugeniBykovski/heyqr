import { CoffeeIcon } from "lucide-react";
import { useTranslations } from "next-intl";

/** Design HEY-211 · 8: the regular Menu content step, marked as the Café Kit's menu, with what happens on publish. */
export function KitMenuBanner() {
  const t = useTranslations("cafeKit.menu");
  return (
    <div role="note" className="flex items-start gap-3 rounded-lg border border-accent-strong bg-accent p-3.5 text-accent-foreground">
      <CoffeeIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <b className="text-[0.875rem]">{t("banner")}</b>
        <span className="text-caption">{t("bannerText")}</span>
      </span>
    </div>
  );
}
