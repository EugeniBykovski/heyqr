import { privacy as enPrivacy } from "./en/privacy";
import { terms as enTerms } from "./en/terms";
import { privacy as plPrivacy } from "./pl/privacy";
import { terms as plTerms } from "./pl/terms";
import type { LegalDocument } from "./types";

export type { LegalBlock, LegalDocument, LegalLanguage, LegalRun, LegalSection } from "./types";
export { legalRuns, placeholders, SUPPORT_TOKEN } from "./types";

const DOCS = { en: { terms: enTerms, privacy: enPrivacy }, pl: { terms: plTerms, privacy: plPrivacy } } as const;

/** The document in the page's language: Polish for /pl, English everywhere else (no other translation is approved). */
export function legalDocument(id: LegalDocument["id"], locale: string): LegalDocument {
  return (locale === "pl" ? DOCS.pl : DOCS.en)[id];
}
