// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";
import messages from "../../../../messages/en.json";
import { allergenSignature, type MenuContent, type MenuDish } from "@/entities/qr";
import { MenuGuest } from "./menu-guest";

/* HEY-216 guest menu: allergen filters (several at once, clear, no results, omitted dishes explained) and statuses. */
const dish = (id: string, name: string, allergens?: MenuDish["allergens"]): MenuDish => ({
  id,
  name,
  desc: "",
  price: "5.00",
  photo: null,
  allergens,
});
const content: MenuContent = {
  type: "menu",
  v: 1,
  name: "Little Fern",
  note: "",
  currency: "USD",
  lang: "en",
  sections: [
    {
      id: "s",
      name: "Breakfast",
      dishes: [
        dish("toast", "Fern toast", { contains: ["gluten"], complete: true }),
        dish("latte", "Oat latte", { contains: [], complete: true, verified: allergenSignature({ contains: [], complete: true }) }),
        dish("cake", "Carrot cake", { contains: ["eggs"], complete: false }),
        dish("soup", "Green soup"),
      ],
    },
  ],
};
const guest = {
  code: `t${Math.random().toString(36).slice(2, 8)}`,
  languages: [{ code: "en" as const, name: "English" }],
  lang: "en" as const,
  fallback: null,
};
const view = () =>
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <MenuGuest content={content} mode="public" guest={guest} venue="Little Fern" />
    </NextIntlClientProvider>,
  );
const names = () => [...document.querySelectorAll("li b")].map((b) => b.textContent);
afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe("guest allergen filter", () => {
  it("isolates each price left to right, so an RTL page keeps the currency sign in place (MO-Guest)", () => {
    view();
    const prices = [...document.querySelectorAll("bdi")];
    expect(prices.length).toBe(4);
    for (const p of prices) expect(p.getAttribute("dir")).toBe("ltr");
  });

  it("shows every dish with its declared status; verified only when confirmed", () => {
    view();
    expect(screen.getByText("Allergen info not provided")).toBeTruthy();
    expect(screen.getAllByText("Verified by the venue")).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/\bsafe\b|allergen-free/i);
  });

  it("hides dishes listing a selected allergen and explains dishes left out for missing information", () => {
    view();
    fireEvent.click(screen.getByRole("button", { name: /Allergens/ }));
    const group = screen.getByRole("group", { name: "Hide dishes that contain" });
    fireEvent.click(within(group).getByRole("button", { name: "Gluten" }));
    // toast lists gluten; soup has no info; cake's partial list can't answer about gluten.
    expect(names()).toEqual(["Oat latte"]);
    expect(screen.getByText(/2 dishes are hidden because Little Fern hasn’t listed enough/)).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: "Milk" }));
    expect(within(group).getByRole("button", { name: "Milk" }).getAttribute("aria-pressed")).toBe("true");
    expect(names()).toEqual(["Oat latte"]);
    fireEvent.click(within(group).getByRole("button", { name: "Clear filters" }));
    expect(names()).toEqual(["Fern toast", "Oat latte", "Carrot cake", "Green soup"]);
  });

  it("a partial list still excludes the allergens it names; no results offers to undo", () => {
    content.sections[0]?.dishes.splice(1, 1); // without the latte nothing is complete and gluten-free
    try {
      view();
      fireEvent.click(screen.getByRole("button", { name: /Allergens/ }));
      const group = screen.getByRole("group", { name: "Hide dishes that contain" });
      fireEvent.click(within(group).getByRole("button", { name: "Gluten" }));
      expect(screen.getByText("No dishes match all your filters")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Remove last filter" }));
      expect(names()).toEqual(["Fern toast", "Carrot cake", "Green soup"]);
    } finally {
      content.sections[0]?.dishes.splice(1, 0, dish("latte", "Oat latte", { contains: [], complete: true }));
    }
  });
});
