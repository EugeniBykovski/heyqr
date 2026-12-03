"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";
import { Link } from "@/i18n/navigation";
import { onConsentSettings, openConsentSettings, setMarketingConsent, useMarketingConsent } from "@/shared/lib/consent";
import { Button } from "@/shared/ui/button";
import { BOTTOM_DOCK } from "@/shared/lib/bottom-dock";

/**
 * Cookie choices: necessary cookies (always on) and marketing (the Meta Pixel, off until allowed). Shown until the
 * visitor chooses, and again from "Cookie settings" in the footer to change or withdraw the choice. Both answers have
 * the same weight; closing without choosing keeps marketing off. Rendered only where the pixel is enabled.
 */
export function ConsentBanner() {
  const t = useTranslations("consent");
  const consent = useMarketingConsent();
  const [reopened, setReopened] = useState(false);
  const titleId = useId();
  useEffect(() => onConsentSettings(() => setReopened(true)), []);
  if (consent === undefined || (consent !== null && !reopened)) return null;

  const choose = (value: "granted" | "denied") => {
    setMarketingConsent(value);
    setReopened(false);
  };
  return (
    <section
      role="region"
      aria-labelledby={titleId}
      {...BOTTOM_DOCK}
      className="fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-xl flex-col gap-3 rounded-2xl border border-border bg-surface p-4 shadow-3 sm:inset-x-6 sm:p-5 print:hidden"
    >
      <h2 id={titleId} className="text-h3">
        {t("title")}
      </h2>
      <p className="text-caption text-secondary-foreground">{t("text")}</p>
      <dl className="flex flex-col gap-2 text-[0.875rem]">
        <div>
          <dt className="font-semibold">{t("necessary")}</dt>
          <dd className="text-caption text-secondary-foreground">{t("necessaryText")}</dd>
        </div>
        <div>
          <dt className="font-semibold">
            {t("marketing")}
            {consent ? <span className="ms-2 font-normal text-muted-foreground">{t(consent === "granted" ? "on" : "off")}</span> : null}
          </dt>
          <dd className="text-caption text-secondary-foreground">{t("marketingText")}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => choose("denied")}>
          {t("necessaryOnly")}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => choose("granted")}>
          {t("allow")}
        </Button>
        <Link href="/privacy#cookies" className="ms-auto text-caption font-semibold text-accent-text underline">
          {t("privacy")}
        </Link>
      </div>
    </section>
  );
}

/** Footer "Cookie settings": opens the banner again. */
export function ConsentSettingsButton({ className }: { className?: string }) {
  const t = useTranslations("consent");
  return (
    <button type="button" className={className} onClick={openConsentSettings}>
      {t("settings")}
    </button>
  );
}
