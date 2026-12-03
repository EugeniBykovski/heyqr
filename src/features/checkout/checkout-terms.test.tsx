// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import pl from "../../../messages/pl.json";
import { CheckoutTerms } from "./checkout-terms";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...rest} />,
}));
afterEach(cleanup);

describe("CheckoutTerms", () => {
  it("links the Terms and the Privacy & Cookies Policy before payment, in a new tab", () => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <CheckoutTerms />
      </NextIntlClientProvider>,
    );
    const terms = screen.getByRole("link", { name: "Terms of Service" });
    const privacy = screen.getByRole("link", { name: "Privacy & Cookies Policy" });
    expect(terms.getAttribute("href")).toBe("/terms");
    expect(privacy.getAttribute("href")).toBe("/privacy");
    for (const link of [terms, privacy]) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
    }
    expect(screen.getByText(/By continuing to payment, you accept the/)).toBeTruthy();
  });

  it("says the same in Polish (Regulamin)", () => {
    render(
      <NextIntlClientProvider locale="pl" messages={pl}>
        <CheckoutTerms />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("link", { name: "Regulamin" }).getAttribute("href")).toBe("/terms");
    expect(screen.getByRole("link", { name: "Polityka prywatności i plików cookie" }).getAttribute("href")).toBe("/privacy");
  });
});
