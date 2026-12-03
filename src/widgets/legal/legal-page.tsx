import { getFormatter, getTranslations } from "next-intl/server";
import { legalRuns, type LegalBlock, type LegalDocument } from "@/shared/content/legal";
import { PrintButton } from "./print-button";

/**
 * `[[…]]` placeholders render as a visible mark, so an unconfirmed fact can never read like a decision. `{support}` is
 * the configured support contact as an email link; without one it is a placeholder too.
 */
async function Text({ text, support }: { text: string; support: string | null }) {
  const t = await getTranslations("legal");
  const mark = (key: number, label: string) => (
    <mark key={key} className="rounded-sm bg-warning-soft px-1 text-warning">
      <span className="sr-only">{t("placeholder")}: </span>
      {label}
    </mark>
  );
  return (
    <>
      {legalRuns(text).map((run, i) => {
        if ("support" in run)
          return support ? (
            <a key={i} href={`mailto:${support}`} className="font-semibold text-accent-text underline underline-offset-2">
              {support}
            </a>
          ) : (
            mark(i, t("supportPending"))
          );
        return run.placeholder ? mark(i, run.text) : <span key={i}>{run.text}</span>;
      })}
    </>
  );
}

async function Block({ block, support }: { block: LegalBlock; support: string | null }) {
  if (typeof block === "string")
    return (
      <p className="text-body text-secondary-foreground">
        <Text text={block} support={support} />
      </p>
    );
  return (
    <ul className="flex list-disc flex-col gap-2 ps-5 text-body text-secondary-foreground marker:text-muted-foreground">
      {block.list.map((item) => (
        <li key={item}>
          <Text text={item} support={support} />
        </li>
      ))}
    </ul>
  );
}

/**
 * HEY-193 Terms / Privacy: a readable single column with the effective and last-updated dates, "On this page" section
 * links, anchorable sections, and "Print or save as PDF". English and Polish have their own text; other languages say
 * the document is available in English and Polish and mark the English text (lang="en") so screen readers read it
 * correctly.
 */
export async function LegalPage({ doc, locale, support }: { doc: LegalDocument; locale: string; support: string | null }) {
  const t = await getTranslations("legal");
  const format = await getFormatter();
  const translated = locale === doc.lang;
  const date = (iso: string) => format.dateTime(new Date(`${iso}T12:00:00Z`), { dateStyle: "long", timeZone: "UTC" });
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:py-14 print:max-w-none print:p-0">
      <div className="flex flex-col gap-8 lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start lg:gap-12 print:block">
        <header className="flex flex-col gap-4 lg:col-span-2 print:mb-6">
          <h1 className="text-h1 text-balance">{t(`${doc.id}.title`)}</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <p className="text-caption text-muted-foreground">
              {doc.effective ? t("effective", { date: date(doc.effective) }) : t("effectivePending")} ·{" "}
              {t("updated", { date: date(doc.updated) })}
            </p>
            <PrintButton label={t("print")} />
          </div>
          {translated ? null : <p className="rounded-lg bg-subtle px-4 py-3 text-caption text-secondary-foreground">{t("englishOnly")}</p>}
        </header>
        <nav aria-label={t("onThisPage")} className="lg:sticky lg:top-[calc(var(--spacing-header)+1.5rem)] print:hidden">
          <h2 className="pb-2 text-micro text-muted-foreground uppercase">{t("onThisPage")}</h2>
          <ol lang={doc.lang} className="flex flex-col gap-1 border-s border-border ps-4 text-[0.875rem]">
            {doc.sections.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="inline-flex min-h-8 items-center text-secondary-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <article lang={doc.lang} className="flex max-w-[68ch] min-w-0 flex-col gap-8 print:max-w-none">
          <p className="text-body-lg text-secondary-foreground">
            <Text text={doc.intro} support={support} />
          </p>
          {doc.sections.map((s) => (
            <section key={s.id} aria-labelledby={`${s.id}-title`} className="flex flex-col gap-3 print:break-inside-avoid-page">
              <h2 id={`${s.id}-title`} className="scroll-mt-[calc(var(--spacing-header)+1.5rem)] text-h2">
                <a id={s.id} href={`#${s.id}`} className="scroll-mt-[calc(var(--spacing-header)+1.5rem)] no-underline hover:underline">
                  {s.title}
                </a>
              </h2>
              {s.blocks.map((b, i) => (
                <Block key={i} block={b} support={support} />
              ))}
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}
