/**
 * HEY-193: the Terms of Service and the Privacy & Cookies Policy as structured source, kept out of messages/*.json so
 * they are never machine-translated. English and Polish are written and reviewed by hand; every other language shows
 * the English text. Every statement describes what the product does today (docs/legal/REVIEW.md lists the evidence and
 * the open items).
 *
 * - `[[…]]` marks a fact or decision the owner or counsel still has to supply: it renders as a visible placeholder,
 *   never as text that reads like a decision.
 * - `{support}` is the configured support and privacy contact (SUPPORT_EMAIL), filled in when the page renders, so the
 *   address lives in one place and never in the repository; without one it renders as a placeholder.
 */
export type LegalBlock = string | { list: readonly string[] };

export type LegalSection = { id: string; title: string; blocks: readonly LegalBlock[] };

export type LegalLanguage = "en" | "pl";

export type LegalDocument = {
  id: "terms" | "privacy";
  /** The language the text is written in (the page marks it with lang="…"). */
  lang: LegalLanguage;
  title: string;
  /** The date the text was last changed (ISO). */
  updated: string;
  /**
   * The date the document takes effect (ISO): the actual publication date, set at release once the text is approved.
   * null while this version is a draft that hasn't been published.
   */
  effective: string | null;
  intro: string;
  sections: readonly LegalSection[];
};

/** The support contact token, replaced at render time. */
export const SUPPORT_TOKEN = "{support}";

export type LegalRun = { text: string; placeholder: boolean } | { support: true };

/** Splits text into plain runs, `[[placeholder]]` runs and the support contact, in order. */
export function placeholders(text: string): { text: string; placeholder: boolean }[] {
  return text
    .split(/(\[\[[^\]]+\]\])/g)
    .filter(Boolean)
    .map((part) => (part.startsWith("[[") ? { text: part.slice(2, -2), placeholder: true } : { text: part, placeholder: false }));
}

/** placeholders(), with every `{support}` as its own run. */
export function legalRuns(text: string): LegalRun[] {
  return text
    .split(SUPPORT_TOKEN)
    .flatMap((chunk, i): LegalRun[] => [...(i > 0 ? [{ support: true as const }] : []), ...placeholders(chunk)]);
}
