/*
 * Pays one Stripe test Checkout with 4242 in a browser (used by catalog-checkout.ts):
 *   PLAYWRIGHT_CORE=… [CHROMIUM=…] [SHOTS=dir] node scripts/qa/pay-checkout.mjs <checkout url> <US|PL> <name>
 */
const { chromium } = await import(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
const [url, country, name] = process.argv.slice(2);
if (!url?.startsWith("https://checkout.stripe.com/") || !url.includes("cs_test_")) throw new Error("Not a Stripe test Checkout URL");
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const page = await browser.newPage({ locale: "en-US", viewport: { width: 1280, height: 1100 } });
const shot = async (step) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${step}.png`, fullPage: true });
};
try {
  await page.goto(url);
  const form = page.frameLocator('iframe[src*="elements-inner"]').first();
  const number = form.locator("#payment-numberInput");
  const card = form.getByText("Card", { exact: true }).first();
  // With several methods (PLN: BLIK, card, Klarna) the card fields open once Card is chosen.
  await number.or(card).first().waitFor({ timeout: 45_000 });
  if (!(await number.isVisible())) await card.click();
  await number.fill("4242424242424242");
  await form.locator("#payment-expiryInput").fill("12 / 34");
  await form.locator("#payment-cvcInput").fill("123");
  await form.locator("#payment-nameInput").fill("QA HEY-60");
  await form.locator("#payment-countryInput").selectOption(country);
  const line1 = form.getByRole("combobox", { name: "Address line 1" });
  await page.waitForTimeout(1000);
  if (await line1.count()) {
    await line1.fill("21 Pier St");
    // Address suggestions open a moment later, over the fields below.
    await page.waitForTimeout(2000);
    await line1.press("Escape");
    await page.waitForTimeout(500);
    await form.getByRole("textbox", { name: "City" }).fill(country === "US" ? "San Francisco" : "Warszawa");
    const state = form.getByRole("combobox", { name: "State" });
    if (await state.count()) await state.selectOption("CA");
  }
  const zip = form.getByRole("textbox", { name: /^(ZIP|Postal)/ });
  if (await zip.count()) await zip.fill(country === "US" ? "94110" : "00-001");
  const link = form.locator("#payment-linkOptInInput");
  if ((await link.count()) && (await link.isChecked())) await link.uncheck({ force: true });
  await page.waitForTimeout(2500); // Stripe Tax recalculates for the address.
  await shot("filled");
  const pay = page.getByRole("button", { name: /^(Pay|Subscribe)/ }).last();
  if (await pay.count()) await pay.click();
  else
    await form
      .getByRole("button", { name: /^(Pay|Subscribe)/ })
      .last()
      .click();
  await page.waitForURL((u) => !u.host.includes("stripe.com"), { timeout: 45_000, waitUntil: "commit" });
} catch (error) {
  await shot("FAIL");
  throw error;
} finally {
  await browser.close();
}
