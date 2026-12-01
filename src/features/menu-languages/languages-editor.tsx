"use client";

import { CheckIcon, ChevronDownIcon, CircleAlertIcon, LoaderCircleIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import {
  allergenSignature,
  allergenStatus,
  MENU_ALLERGENS,
  MENU_LANGUAGES,
  menuDishes,
  translatableFields,
  translatedField,
  translationCoverage,
  withTranslatedField,
  type DishAllergens,
  type MenuAllergen,
  type MenuContent,
  type MenuLanguage,
  type MenuTranslation,
} from "@/entities/qr";
import { saveMenuLanguagesAction } from "@/server/actions/menu-languages";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";

export type LanguageInfo = { code: MenuLanguage; native: string; english: string; flag: string; dir: "ltr" | "rtl" };

type Save = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "error" };

/**
 * HEY-216 (design "Languages & allergens", HEY-216 · 1–3): the menu's default language, every HeyQR language with its
 * translation coverage and status, an editor per language (by the menu's stable ids; empty fields fall back to the
 * default text for guests), and each dish's allergen information. Everything saves to the draft; guests see it once
 * the owner publishes.
 */
export function LanguagesEditor({
  qrCodeId,
  initial,
  languages,
  publishedLive,
}: {
  qrCodeId: string;
  initial: MenuContent;
  languages: LanguageInfo[];
  /** Languages guests can open now (the published version's default and live translations). */
  publishedLive: MenuLanguage[];
}) {
  const t = useTranslations("qr.menuLanguages");
  const [content, setContent] = useState(initial);
  const [open, setOpen] = useState<MenuLanguage | null>(null);
  const [langSave, setLangSave] = useState<Save>({ kind: "idle" });
  const info = (code: MenuLanguage) => languages.find((l) => l.code === code);

  const save = async (change: unknown, set: (s: Save) => void) => {
    set({ kind: "saving" });
    const r = await saveMenuLanguagesAction(qrCodeId, change).catch(() => null);
    if (r?.ok) {
      setContent(r.data.content);
      set({ kind: "saved" });
      return true;
    }
    set({ kind: "error" });
    return false;
  };

  const status = (l: MenuLanguage) => {
    if (publishedLive.includes(l)) return "published" as const;
    const c = translationCoverage(content, l);
    return c.done > 0 || content.translations?.[l]?.live ? ("draft" as const) : ("notStarted" as const);
  };
  const others = MENU_LANGUAGES.filter((l) => l !== content.lang);
  const publishedCount = publishedLive.length;

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="ml-default" className="flex flex-col gap-2">
        <h2 id="ml-default" className="text-h3">
          {t("defaultTitle")}
        </h2>
        <p className="text-secondary-foreground">{t("defaultLead")}</p>
        <div className="flex flex-wrap items-center gap-2">
          {/* appearance-none: WebKit draws native selects at a fixed height and ignores min-height (44 px target). */}
          <span className="relative inline-flex max-w-full">
            <select
              aria-labelledby="ml-default"
              className="h-11 max-w-full appearance-none rounded-md border border-input bg-surface ps-3 pe-9 text-[1rem]"
              value={content.lang ?? ""}
              onChange={(e) => void save({ kind: "lang", lang: e.target.value }, setLangSave)}
            >
              {content.lang ? null : <option value="">{t("chooseDefault")}</option>}
              {MENU_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {info(l)?.native} · {info(l)?.english}
                </option>
              ))}
            </select>
            <ChevronDownIcon
              aria-hidden
              className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
          </span>
          <SaveNote state={langSave} />
        </div>
      </section>

      <section aria-labelledby="ml-languages" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="ml-languages" className="text-h3">
            {t("languagesTitle")}
          </h2>
          <span className="text-caption text-muted-foreground">
            {t("languagesCount", {
              published: publishedCount,
              total: MENU_LANGUAGES.length,
              lang: content.lang ? (info(content.lang)?.english ?? "") : "—",
            })}
          </span>
        </div>
        <p className="text-secondary-foreground">{t("languagesLead")}</p>
        {content.lang ? (
          <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {others.map((l) => {
              const meta = info(l);
              const c = translationCoverage(content, l);
              const s = status(l);
              const panel = `ml-edit-${l}`;
              return (
                <li key={l} data-lang={l}>
                  <button
                    type="button"
                    className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-start hover:bg-subtle"
                    aria-expanded={open === l}
                    aria-controls={panel}
                    onClick={() => setOpen(open === l ? null : l)}
                  >
                    <span
                      aria-hidden
                      className={cn("h-3.75 w-5.5 shrink-0 rounded-xs bg-cover shadow-[inset_0_0_0_1px_rgb(13_13_18/0.12)]", meta?.flag)}
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <b lang={l} className="truncate">
                        {meta?.native}
                      </b>
                      <span className="text-caption text-muted-foreground">{meta?.english}</span>
                    </span>
                    <span className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-skeleton sm:block" aria-hidden>
                      <span className="block h-full rounded-full bg-action-primary" style={{ width: `${c.percent}%` }} />
                    </span>
                    <span className="w-10 text-end text-caption tabular-nums">{c.percent}%</span>
                    <Badge variant={s === "published" ? "success" : s === "draft" ? "warning" : "neutral"}>{t(`status.${s}`)}</Badge>
                    <ChevronDownIcon aria-hidden className={cn("size-4 shrink-0 transition-transform", open === l && "rotate-180")} />
                  </button>
                  {open === l && meta ? (
                    <div id={panel} className="border-t border-border bg-page p-3 sm:p-4">
                      <TranslationForm
                        key={`${l}-${content.lang}`}
                        content={content}
                        lang={meta}
                        defaultLang={content.lang ?? "en"}
                        onSave={(translation, set) => save({ kind: "translation", lang: l, translation }, set)}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-xl bg-subtle p-3 text-secondary-foreground">{t("needDefault")}</p>
        )}
      </section>

      <AllergenList content={content} onSave={(dishId, allergens, set) => save({ kind: "allergens", dishId, allergens }, set)} />
    </div>
  );
}

function SaveNote({ state }: { state: Save }) {
  const t = useTranslations("qr.menuLanguages");
  if (state.kind === "saving")
    return (
      <span role="status" className="flex items-center gap-1 text-caption text-muted-foreground">
        <LoaderCircleIcon aria-hidden className="size-3.5 animate-spin" />
        {t("saving")}
      </span>
    );
  if (state.kind === "saved")
    return (
      <span role="status" className="flex items-center gap-1 text-caption text-success">
        <CheckIcon aria-hidden className="size-3.5" />
        {t("saved")}
      </span>
    );
  if (state.kind === "error")
    return (
      <span role="alert" className="flex items-center gap-1 text-caption text-danger">
        <CircleAlertIcon aria-hidden className="size-3.5" />
        {t("error")}
      </span>
    );
  return null;
}

function TranslationForm({
  content,
  lang,
  defaultLang,
  onSave,
}: {
  content: MenuContent;
  lang: LanguageInfo;
  defaultLang: MenuLanguage;
  onSave: (t: MenuTranslation, set: (s: Save) => void) => Promise<boolean>;
}) {
  const t = useTranslations("qr.menuLanguages");
  const [draft, setDraft] = useState<MenuTranslation>(content.translations?.[lang.code] ?? { live: false });
  const [state, setState] = useState<Save>({ kind: "idle" });
  const formId = useId();
  const fields = translatableFields(content);
  const FIELD = { name: "name", note: "note", mainName: "mainName", menu: "menu", section: "section" } as const;
  const label = (key: string) => {
    const kind = key.split(":")[0] ?? "name";
    if (kind === "dish") return t(key.endsWith(":desc") ? "field.dishDesc" : "field.dishName");
    return t(`field.${FIELD[kind as keyof typeof FIELD] ?? "name"}`);
  };
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(draft, setState);
      }}
    >
      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          className="size-5 accent-(--color-accent-bg)"
          checked={draft.live}
          onChange={(e) => setDraft({ ...draft, live: e.target.checked })}
        />
        <span>{t("offer", { language: lang.native })}</span>
      </label>
      <p className="text-caption text-muted-foreground">{t("fallbackNote")}</p>
      <ul className="flex flex-col gap-3">
        {fields.map((f) => {
          const inputId = `${formId}-${f.key}`;
          return (
            <li key={f.key} className="flex flex-col gap-1">
              <label htmlFor={inputId} className="flex flex-col gap-0.5">
                <span className="text-micro font-semibold tracking-wide text-muted-foreground uppercase">{label(f.key)}</span>
                <span lang={defaultLang} className="text-caption [overflow-wrap:anywhere] text-secondary-foreground">
                  {f.source}
                </span>
              </label>
              <Input
                id={inputId}
                lang={lang.code}
                dir={lang.dir}
                value={translatedField(draft, f.key)}
                maxLength={f.key.endsWith(":desc") || f.key === "note" ? 200 : 80}
                placeholder={t("placeholder")}
                onChange={(e) => setDraft(withTranslatedField(draft, f.key, e.target.value))}
              />
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={state.kind === "saving"}>
          {t("saveLanguage", { language: lang.native })}
        </Button>
        <SaveNote state={state} />
      </div>
    </form>
  );
}

function AllergenList({
  content,
  onSave,
}: {
  content: MenuContent;
  onSave: (dishId: string, a: DishAllergens | null, set: (s: Save) => void) => Promise<boolean>;
}) {
  const t = useTranslations("qr.menuLanguages");
  const ta = useTranslations("hosted.menu.allergens");
  const [open, setOpen] = useState<string | null>(null);
  // One entry per dish id (a dish in several scheduled menus is one dish).
  const dishes = [...new Map(menuDishes(content).map((d) => [d.dish.id, d.dish])).values()];
  const withInfo = dishes.filter((d) => allergenStatus(d).kind === "declared").length;
  return (
    <section aria-labelledby="ml-allergens" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="ml-allergens" className="text-h3">
          {t("allergensTitle")}
        </h2>
        <span className="text-caption text-muted-foreground">{t("allergensCount", { done: withInfo, total: dishes.length })}</span>
      </div>
      <p className="text-secondary-foreground">{t("allergensLead")}</p>
      <ul className="flex flex-col gap-2">
        {dishes.map((d) => {
          const s = allergenStatus(d);
          const list = s.kind === "declared" ? s.contains.map((a) => ta(a)).join(", ") : "";
          const text =
            s.kind === "unknown"
              ? t("allergenUnknown")
              : s.contains.length === 0
                ? t("allergenNone")
                : s.complete
                  ? t("allergenContains", { list })
                  : t("allergenPartial", { list });
          return (
            <li key={d.id} data-dish={d.id} className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3">
              <div className="flex items-center gap-3">
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <b className="[overflow-wrap:anywhere]">{d.name || t("unnamed")}</b>
                  <span
                    className={cn(
                      "self-start rounded-md px-2 py-0.5 text-caption",
                      s.kind === "unknown" ? "bg-warning-soft text-warning" : "bg-subtle text-secondary-foreground",
                    )}
                  >
                    {text}
                    {s.kind === "declared" && s.verified ? ` · ${t("verifiedShort")}` : ""}
                  </span>
                </span>
                <Button
                  variant="secondary"
                  size="md"
                  className="shrink-0"
                  aria-expanded={open === d.id}
                  aria-label={t(s.kind === "unknown" ? "addInfoLabel" : "editInfoLabel", { dish: d.name })}
                  onClick={() => setOpen(open === d.id ? null : d.id)}
                >
                  {t(s.kind === "unknown" ? "addInfo" : "editInfo")}
                </Button>
              </div>
              {open === d.id ? <AllergenForm key={d.id} allergens={d.allergens} onSave={(a, set) => onSave(d.id, a, set)} /> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type Kind = "none" | "complete" | "partial";

function AllergenForm({
  allergens,
  onSave,
}: {
  allergens: DishAllergens | undefined;
  onSave: (a: DishAllergens | null, set: (s: Save) => void) => Promise<boolean>;
}) {
  const t = useTranslations("qr.menuLanguages");
  const ta = useTranslations("hosted.menu.allergens");
  const s = allergenStatus({ allergens });
  const [kind, setKind] = useState<Kind>(s.kind === "unknown" ? "none" : s.complete ? "complete" : "partial");
  const [contains, setContains] = useState<MenuAllergen[]>(allergens?.contains ?? []);
  const [verified, setVerified] = useState(s.kind === "declared" && s.verified);
  const [state, setState] = useState<Save>({ kind: "idle" });
  const name = useId();
  // Any change to the information needs a new confirmation.
  const change = (f: () => void) => {
    f();
    setVerified(false);
  };
  const result = (): DishAllergens | null => {
    if (kind === "none") return null;
    const info = { contains, complete: kind === "complete" };
    return verified ? { ...info, verified: allergenSignature(info) } : info;
  };
  return (
    <form
      className="flex flex-col gap-3 border-t border-border pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(result(), setState);
      }}
    >
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-label">{t("infoKind")}</legend>
        {(["none", "complete", "partial"] as const).map((k) => (
          <label key={k} className="flex min-h-11 items-center gap-2">
            <input type="radio" name={name} className="size-5" checked={kind === k} onChange={() => change(() => setKind(k))} />
            <span>{t(`kind.${k}`)}</span>
          </label>
        ))}
      </fieldset>
      {kind !== "none" ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-label">{t("contains")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {MENU_ALLERGENS.map((a) => (
              <button
                key={a}
                type="button"
                aria-pressed={contains.includes(a)}
                className={cn(
                  "min-h-11 rounded-full border px-3.5 text-[0.875rem] font-medium",
                  contains.includes(a) ? "border-inverse bg-inverse text-inverse-foreground" : "border-border bg-surface",
                )}
                onClick={() => change(() => setContains(contains.includes(a) ? contains.filter((x) => x !== a) : [...contains, a]))}
              >
                {ta(a)}
              </button>
            ))}
          </div>
          {kind === "complete" && contains.length === 0 ? (
            <p className="text-caption text-muted-foreground">{t("noneListedHint")}</p>
          ) : null}
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="size-5" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
            <span>{t("verify")}</span>
          </label>
        </fieldset>
      ) : (
        <p className="text-caption text-muted-foreground">{t("unknownHint")}</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="md" loading={state.kind === "saving"}>
          {t("saveAllergens")}
        </Button>
        <SaveNote state={state} />
      </div>
    </form>
  );
}
