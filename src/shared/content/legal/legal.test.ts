import { describe, expect, it } from "vitest";
import { SELLER } from "@/shared/config/seller";
import { privacy as enPrivacy } from "./en/privacy";
import { terms as enTerms } from "./en/terms";
import { legalDocument } from "./index";
import { privacy as plPrivacy } from "./pl/privacy";
import { terms as plTerms } from "./pl/terms";
import { legalRuns, placeholders, type LegalDocument } from "./types";

const DOCS: LegalDocument[] = [enTerms, enPrivacy, plTerms, plPrivacy];
const text = (doc: LegalDocument) => JSON.stringify(doc);

/* HEY-193: the legal texts: anchorable sections, the seller's details, the configured contact, and unconfirmed facts
   always marked as placeholders. */
describe("legal texts", () => {
  it("splits [[placeholders]] from plain text", () => {
    expect(placeholders("Write to [[support email]] today.")).toEqual([
      { text: "Write to ", placeholder: false },
      { text: "support email", placeholder: true },
      { text: " today.", placeholder: false },
    ]);
  });

  it("turns {support} into its own run, wherever it appears", () => {
    expect(legalRuns("Email {support} or [[post]]; {support}")).toEqual([
      { text: "Email ", placeholder: false },
      { support: true },
      { text: " or ", placeholder: false },
      { text: "post", placeholder: true },
      { text: "; ", placeholder: false },
      { support: true },
    ]);
  });

  it("serves Polish on /pl and English everywhere else", () => {
    expect(legalDocument("terms", "pl")).toBe(plTerms);
    expect(legalDocument("privacy", "pl")).toBe(plPrivacy);
    for (const locale of ["en", "de", "uk", "ar"]) {
      expect(legalDocument("terms", locale)).toBe(enTerms);
      expect(legalDocument("privacy", locale)).toBe(enPrivacy);
    }
  });

  it("English and Polish have the same sections in the same order", () => {
    expect(plTerms.sections.map((s) => s.id)).toEqual(enTerms.sections.map((s) => s.id));
    expect(plPrivacy.sections.map((s) => s.id)).toEqual(enPrivacy.sections.map((s) => s.id));
    expect([enTerms.lang, enPrivacy.lang, plTerms.lang, plPrivacy.lang]).toEqual(["en", "en", "pl", "pl"]);
  });

  for (const doc of DOCS)
    it(`${doc.lang} ${doc.id}: anchors, dates, seller, contact and placeholders`, () => {
      const ids = doc.sections.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) expect(id).toMatch(/^[a-z][a-z-]*$/);
      expect(doc.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      // The effective date is the publication date, set at release once the text is approved.
      expect(doc.effective).toBeNull();

      const all = text(doc);
      // The seller and controller, identified with the CEIDG details.
      for (const fact of [SELLER.name, SELLER.nip, SELLER.regon, SELLER.address.street, SELLER.address.postcode])
        expect(all).toContain(fact);
      // The contact is the configured SUPPORT_EMAIL, filled in at render time: no address is ever written here.
      expect(all).toContain("{support}");
      expect(all).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
      // No payout bank details in a public document.
      expect(all).not.toMatch(/\bIBAN\b|\bPL\s?\d{2}(\s?\d{4}){6}\b|\b\d{26}\b/i);
      // Unbalanced markers would print raw brackets; a placeholder never wraps the contact token.
      expect((all.match(/\[\[/g) ?? []).length).toBe((all.match(/\]\]/g) ?? []).length);
      expect(all).not.toMatch(/\[\[[^\]]*\{support\}[^\]]*\]\]/);
      // Prices come from the catalog on Pricing and in each checkout, never from the legal text.
      expect(all).not.toMatch(/\$\s?\d|\d+[,.]\d{2}\s?(zł|PLN|USD)/);
    });

  it("the Terms name HeyQR as the seller and Stripe as the payment provider, and separate cancelling from withdrawal", () => {
    const en = text(enTerms);
    expect(en).toContain("HeyQR is the seller");
    expect(en).toContain("isn’t a party to your contract");
    expect(en).toMatch(/Cancelling stops future renewals/);
    expect(en).toMatch(/within 14 days/);
    const pl = text(plTerms);
    expect(pl).toContain("Sprzedawcą jest HeyQR");
    expect(pl).toContain("Wzór formularza odstąpienia od umowy");
  });

  it("the Privacy policy describes the Meta Pixel as consent-only, on public pages, with a way to withdraw", () => {
    for (const doc of [enPrivacy, plPrivacy]) {
      const marketing = doc.sections.find((s) => s.id === "marketing");
      expect(marketing).toBeDefined();
      expect(text(doc)).toContain("_fbp, _fbc");
    }
    expect(text(enPrivacy)).toMatch(/Until you allow marketing cookies, the pixel isn’t loaded/);
    expect(text(enPrivacy)).toMatch(/“Necessary only” stops the pixel/);
  });
});
