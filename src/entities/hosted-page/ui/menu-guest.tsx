"use client";

import { CheckIcon, FilterIcon, GlobeIcon, XIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState, useSyncExternalStore } from "react";
import {
  allergenStatus,
  allergenVerdict,
  formatHostedPrice,
  hostedImageSrc,
  MENU_ALLERGENS,
  menuLanguageCookie,
  type MenuAllergen,
  type MenuContent,
  type MenuDish,
  type MenuLanguage,
} from "@/entities/qr";
import { cn } from "@/shared/lib/utils";

/** HEY-216: the public menu's language and allergen controls (absent in the editor preview and on old menus). */
export type MenuGuestProps = {
  /** The code (for the remembered language and filters). */
  code: string;
  /** Published languages with their own names, the default first; fewer than two: no switcher. */
  languages: { code: MenuLanguage; name: string }[];
  lang: MenuLanguage | null;
  /** "Polski isn't available yet. Showing English." */
  fallback: { wanted: string; shown: string } | null;
};

const filtersKey = (code: string) => `hq_menu_filters_${code}`;
const FILTERS_EVENT = "hq-menu-filters";
const readRaw = (code: string | undefined) => {
  if (!code) return "[]";
  try {
    return sessionStorage.getItem(filtersKey(code)) ?? "[]";
  } catch {
    return "[]";
  }
};
const parseFilters = (raw: string): MenuAllergen[] => {
  try {
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list) ? MENU_ALLERGENS.filter((a) => list.includes(a)) : [];
  } catch {
    return [];
  }
};
const subscribe = (onChange: () => void) => {
  window.addEventListener(FILTERS_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(FILTERS_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
};

/**
 * The guest's manual choice, remembered for this menu only (its own path) for a year, then the same page again in that
 * language (labels, `lang`, direction). /p/<code> doesn't count scans; the filters come back from session storage.
 */
function rememberLanguage(code: string, lang: MenuLanguage) {
  document.cookie = `${menuLanguageCookie(code)}=${lang}; path=/p/${code}; max-age=31536000; samesite=lax`;
  window.location.reload();
}

const pill =
  "flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[0.8125rem] font-semibold transition-colors hover:border-border-hover";

/**
 * Design HEY-216 guest menu: a language switcher (only the published languages), an allergen filter that hides dishes
 * listing any selected allergen and, while filtering, dishes whose information can't answer (explained, never
 * silently), each dish's declared status, and the venue's disclaimer. Wording describes the venue's information, never
 * "safe" or "allergen-free". Filters survive a language change; switching reloads /p/<code> (no scan counted).
 */
export function MenuGuest({
  content,
  mode,
  guest,
  venue,
}: {
  content: MenuContent;
  mode: "preview" | "public";
  guest?: MenuGuestProps;
  venue: string;
}) {
  const t = useTranslations("hosted.menu");
  const ta = useTranslations("hosted.menu.allergens");
  const locale = useLocale();
  const [switching, setSwitching] = useState(false);
  // Filters live for the visit (session storage, per menu): kept across a language switch or a reload. The server
  // renders without filters; the phone applies the stored ones after hydration.
  const [memory, setMemory] = useState<string>("[]");
  const [open, setOpen] = useState<"lang" | "filter" | null>(null);
  const langPanel = useId();
  const filterPanel = useId();
  const code = guest?.code;

  const stored = useSyncExternalStore(
    subscribe,
    () => readRaw(code),
    () => "[]",
  );
  const without = parseFilters(code && stored !== "[]" ? stored : memory);
  const setFilters = (next: MenuAllergen[]) => {
    const raw = JSON.stringify(next);
    setMemory(raw);
    try {
      if (code) sessionStorage.setItem(filtersKey(code), raw);
    } catch {
      // Private mode: the filters still work for this page view (below).
    }
    window.dispatchEvent(new Event(FILTERS_EVENT));
  };
  const toggle = (a: MenuAllergen) => setFilters(without.includes(a) ? without.filter((x) => x !== a) : [...without, a]);

  const chooseLanguage = (lang: MenuLanguage) => {
    if (!code) return;
    setOpen(null);
    setSwitching(true);
    rememberLanguage(code, lang);
  };

  const dishes = content.sections.flatMap((s) => s.dishes);
  const hasAllergenInfo = dishes.some((d) => allergenStatus(d).kind === "declared");
  const showControls = mode === "public" && guest;
  const filtering = without.length > 0;
  const omitted = dishes.filter((d) => allergenVerdict(d, without) === "unknown").length;
  const sections = content.sections
    .map((s) => ({ ...s, dishes: s.dishes.filter((d) => allergenVerdict(d, without) === "shown") }))
    .filter((s) => s.dishes.length > 0);
  const shownCount = sections.reduce((n, s) => n + s.dishes.length, 0);
  const languages = guest?.languages ?? [];
  const current = languages.find((l) => l.code === guest?.lang);

  return (
    <>
      {showControls && guest.fallback ? (
        <p role="status" className="mx-3 rounded-[0.75rem] bg-warning-soft px-3 py-2 text-[0.8125rem] text-warning">
          {t("fallback", { wanted: guest.fallback.wanted, shown: guest.fallback.shown })}
        </p>
      ) : null}
      {showControls && (languages.length > 1 || hasAllergenInfo) ? (
        <div className="mx-3 flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            {languages.length > 1 ? (
              <button
                type="button"
                className={cn(pill, open === "lang" && "border-accent-text text-accent-text")}
                aria-expanded={open === "lang"}
                aria-controls={langPanel}
                aria-busy={switching || undefined}
                onClick={() => setOpen(open === "lang" ? null : "lang")}
              >
                <GlobeIcon aria-hidden className="size-4 shrink-0" />
                <span className="truncate">{current?.name ?? t("language")}</span>
                <span className="sr-only">{t("languageLabel")}</span>
              </button>
            ) : (
              <span />
            )}
            {hasAllergenInfo ? (
              <button
                type="button"
                className={cn(pill, (open === "filter" || filtering) && "border-accent-text text-accent-text")}
                aria-expanded={open === "filter"}
                aria-controls={filterPanel}
                onClick={() => setOpen(open === "filter" ? null : "filter")}
              >
                <FilterIcon aria-hidden className="size-4 shrink-0" />
                <span className="truncate">{t("allergensButton")}</span>
                {filtering ? (
                  <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent-text text-[0.6875rem] text-surface">
                    {without.length}
                  </span>
                ) : null}
              </button>
            ) : null}
          </div>
          {open === "lang" ? (
            <div id={langPanel} className="flex flex-col gap-1 rounded-[0.875rem] bg-subtle p-1.5">
              <ul className="flex flex-col">
                {languages.map((l) => (
                  <li key={l.code}>
                    <button
                      type="button"
                      lang={l.code}
                      aria-current={l.code === guest.lang ? "true" : undefined}
                      className={cn(
                        "flex min-h-11 w-full items-center justify-between gap-2 rounded-[0.625rem] px-3 text-start text-[0.875rem]",
                        l.code === guest.lang ? "bg-accent-soft font-semibold" : "hover:bg-surface",
                      )}
                      onClick={() => chooseLanguage(l.code)}
                    >
                      {l.name}
                      {l.code === guest.lang ? <CheckIcon aria-hidden className="size-4 text-accent-text" /> : null}
                    </button>
                  </li>
                ))}
              </ul>
              <p className="px-3 pb-1 text-[0.75rem] text-muted-foreground">{t("languagesNote", { venue, count: languages.length })}</p>
            </div>
          ) : null}
          {open === "filter" ? (
            <div
              id={filterPanel}
              role="group"
              aria-label={t("filterTitle")}
              className="flex flex-col gap-2 rounded-[0.875rem] bg-subtle p-3"
            >
              <p className="text-[0.8125rem] text-secondary-foreground">{t("filterTitle")}</p>
              <div className="flex flex-wrap gap-1.5">
                {MENU_ALLERGENS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={without.includes(a)}
                    className={cn(
                      "min-h-11 rounded-full border px-3.5 text-[0.8125rem] font-medium",
                      without.includes(a) ? "border-inverse bg-inverse text-inverse-foreground" : "border-border bg-surface",
                    )}
                    onClick={() => toggle(a)}
                  >
                    {ta(a)}
                  </button>
                ))}
              </div>
              {filtering ? (
                <button
                  type="button"
                  className="min-h-11 self-start text-[0.8125rem] font-semibold text-accent-text underline"
                  onClick={() => setFilters([])}
                >
                  {t("clearFilters")}
                </button>
              ) : null}
            </div>
          ) : null}
          {filtering ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[0.75rem] text-muted-foreground">{t("without")}</span>
              {without.map((a) => (
                <button
                  key={a}
                  type="button"
                  className="bg-accent-soft flex min-h-11 items-center gap-1 rounded-full px-3 text-[0.75rem] font-semibold text-accent-text"
                  aria-label={t("removeFilter", { allergen: ta(a) })}
                  onClick={() => toggle(a)}
                >
                  {ta(a)}
                  <XIcon aria-hidden className="size-3.5" />
                </button>
              ))}
            </div>
          ) : null}
          <p aria-live="polite" className="sr-only">
            {filtering ? t("resultCount", { shown: shownCount, total: dishes.length }) : ""}
          </p>
        </div>
      ) : null}
      {sections.length > 1 ? (
        <nav aria-label={t("sections")} className="flex [scrollbar-width:none] gap-1.5 overflow-x-auto px-3">
          {sections.map((s, i) => (
            <a
              key={s.id}
              href={mode === "public" ? `#menu-${s.id}` : undefined}
              className={cn(
                "flex min-h-8 shrink-0 items-center rounded-full px-3 text-[0.75rem] font-semibold whitespace-nowrap",
                i === 0 ? "bg-inverse text-inverse-foreground" : "bg-subtle",
              )}
            >
              {s.name.trim() || "—"}
            </a>
          ))}
        </nav>
      ) : null}
      {filtering && shownCount === 0 ? (
        <div className="mx-3 flex flex-col items-center gap-2 rounded-[0.875rem] bg-subtle p-4 text-center">
          <b className="text-[0.9375rem]">{t("noMatch")}</b>
          <span className="text-[0.8125rem] text-secondary-foreground">{t("noMatchHint")}</span>
          <button
            type="button"
            className="min-h-11 rounded-full bg-inverse px-4 text-[0.8125rem] font-semibold text-inverse-foreground"
            onClick={() => setFilters(without.slice(0, -1))}
          >
            {t("removeLast")}
          </button>
          <button type="button" className="min-h-11 px-4 text-[0.8125rem] font-semibold underline" onClick={() => setFilters([])}>
            {t("clearFilters")}
          </button>
        </div>
      ) : null}
      {sections.map((s) => (
        <section key={s.id} id={`menu-${s.id}`} aria-label={s.name || undefined} className="mx-3 flex scroll-mt-4 flex-col">
          <h2 className="py-1 text-[0.6875rem] font-bold tracking-[0.08em] text-muted-foreground uppercase">
            {s.name.trim() || (mode === "preview" ? <span aria-hidden className="block h-2.5 w-1/3 rounded-full bg-skeleton" /> : null)}
          </h2>
          <ul className="flex flex-col">
            {s.dishes.map((d) => (
              <Dish
                key={d.id}
                dish={d}
                price={formatHostedPrice(d.price, content.currency, locale)}
                mode={mode}
                showAllergens={hasAllergenInfo}
              />
            ))}
          </ul>
        </section>
      ))}
      {filtering && omitted > 0 ? (
        <p className="mx-3 rounded-[0.75rem] bg-subtle px-3 py-2 text-[0.75rem] text-secondary-foreground">
          {t("omitted", { count: omitted, venue })}
        </p>
      ) : null}
      {hasAllergenInfo ? <p className="mx-3 text-[0.6875rem] leading-[1.45] text-muted-foreground">{t("disclaimer", { venue })}</p> : null}
    </>
  );
}

function Dish({
  dish: d,
  price,
  mode,
  showAllergens,
}: {
  dish: MenuDish;
  price: string;
  mode: "preview" | "public";
  showAllergens: boolean;
}) {
  const t = useTranslations("hosted.menu");
  const ta = useTranslations("hosted.menu.allergens");
  const s = allergenStatus(d);
  const list = s.kind === "declared" ? s.contains.map((a) => ta(a)).join(", ") : "";
  const status =
    s.kind === "unknown"
      ? t("statusUnknown")
      : s.contains.length === 0
        ? t("statusNone")
        : s.complete
          ? t("statusContains", { list })
          : t("statusContainsPartial", { list });
  return (
    <li className="flex items-start gap-2.5 border-b border-border py-2.5 last:border-b-0">
      {d.photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- owner uploads served by HeyQR (data URLs while editing)
        <img src={hostedImageSrc(d.photo)} alt="" className="size-14 shrink-0 rounded-[0.625rem] bg-subtle object-cover" loading="lazy" />
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {d.name.trim() ? (
          <b className="text-[0.875rem] [overflow-wrap:anywhere]">{d.name}</b>
        ) : mode === "preview" ? (
          <span aria-hidden className="block h-3 w-2/3 rounded-full bg-skeleton" />
        ) : null}
        {d.desc.trim() ? (
          <span className="text-[0.75rem] leading-[1.4] [overflow-wrap:anywhere] text-secondary-foreground">{d.desc}</span>
        ) : null}
        {showAllergens ? (
          <span
            className={cn(
              "flex flex-wrap items-center gap-x-1.5 text-[0.6875rem]",
              s.kind === "unknown" ? "text-warning" : "text-muted-foreground",
            )}
          >
            {status}
            {s.kind === "declared" && s.verified ? (
              <span className="inline-flex items-center gap-0.5 font-semibold text-success">
                <CheckIcon aria-hidden className="size-3" />
                {t("verified")}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
      {/* An isolated left-to-right price: in RTL text the bidi algorithm would move the currency sign ("$US 9.00"). */}
      {price ? (
        <bdi dir="ltr" className="font-bold whitespace-nowrap tabular-nums">
          {price}
        </bdi>
      ) : null}
    </li>
  );
}
