# Changing prices: rollout of the 2026-12-10 price list

| Offer          | USD         | PLN          | Was USD / PLN |
| -------------- | ----------- | ------------ | ------------- |
| Single QR      | 199         | 799          | 499 / 1999    |
| Static Pack 3  | 399         | 1599         | 1199 / 4799   |
| Static Pack 10 | 799         | 3299         | 2499 / 9999   |
| Print Pack     | 50          | 200          | 299 / 1199    |
| Starter        | 499 a month | 1999 a month | 900 / 3500    |
| Studio         | 999 a month | 3999 a month | 2400 / 9500   |

Print Pack in PLN was first released as 209 and corrected to 200, the amount of its live Price.

Amounts are in minor units, before tax, in `src/shared/config/catalog.ts`. The app finds Stripe Prices by ID in
environment variables; it doesn't use lookup keys.

## How old and new prices coexist

- **New checkouts** use `STRIPE_PRICES`. Checkout reads the Stripe Price first and refuses it (nothing is charged) if
  its amount, currency or interval differs from the catalog.
- **Existing subscriptions** stay on their Stripe Price. `STRIPE_PRICES_RETIRED` tells webhooks which plan an old Price
  is. Without it, a subscriber upgraded to Studio in the Customer Portal would fall back to the plan in the
  subscription's metadata (Starter) at the next webhook. Plan & billing shows the subscription's own renewal amount.
- **Orders** are verified against the lines stored when they were created, so one opened at the old price still completes.

## Open decision: Print Pack alone at $0.50

Stripe's minimum is the settlement currency's, after conversion
([docs](https://docs.stripe.com/currencies#minimum-and-maximum-charge-amounts)): 2.00 PLN for an account that settles in
PLN. $0.50 is worth that only while USD/PLN is at least 4.00.

- In test mode it settled as 2.05 zł (rate 4.103), with a Stripe fee of about 1.1 zł.
- NBP's mid rate was 4.0958 on 2026-12-09, and at or above 4.00 on 18 of 239 publication days in 2026 (low: 3.5045).
- Test mode doesn't enforce this: it also accepted $0.49. A passing test is not proof that live will charge it.

**Affected:** every USD checkout with the Print Pack alone: Print Preview, QR details, Export when the code is already
covered (unlock, credit, plan slot), and the Café Kit and seasonal reprint in the same cases. **Not affected:** Single QR +
Print Pack ($2.49), Starter + Print Pack ($5.49) and 2,00 zł, which is exactly the minimum for PLN and for BLIK. A promotion code on a
Print Pack alone can drop either currency below the minimum.

Options: add a USD payout bank account in Stripe (the USD minimum, $0.50, then applies), raise the USD price, or accept that
it can be declined when the rate is below 4.00. The release keeps $0.50 until the owner decides.

## Live configuration

The live Price IDs given for the release. **They haven't been read in live Stripe yet**; the amounts are what each must be.
IDs of the live account contain `FD5eKV26pf`, those of the test account `F0rhTjr7bD`.

| Offer          | USD | Live Price (USD)                 | PLN  | Live Price (PLN)                 |
| -------------- | --- | -------------------------------- | ---- | -------------------------------- |
| Single QR      | 199 | `price_1Ug0c5FD5eKV26pfiPvw3zVp` | 799  | `price_1Ug0c5FD5eKV26pfaySfSDk1` |
| Static Pack 3  | 399 | `price_1Ug0cUFD5eKV26pfPnjvkcIE` | 1599 | `price_1Ug0cUFD5eKV26pfaxjnfdYL` |
| Static Pack 10 | 799 | `price_1Ug0cWFD5eKV26pfR5woMQoc` | 3299 | `price_1Ug0cWFD5eKV26pfAQUSCleh` |
| Print Pack     | 50  | `price_1Ul43JFD5eKV26pfnsXSc0fd` | 200  | `price_1Ug0cZFD5eKV26pfCagvpJYE` |
| Starter        | 499 | `price_1Ul44aFD5eKV26pfEr2F4Btg` | 1999 | `price_1Ug0caFD5eKV26pf3pltcz9Y` |
| Studio         | 999 | `price_1Ug0dkFD5eKV26pfEy7xau3k` | 3999 | `price_1Ug0dkFD5eKV26pfGMiljLvs` |

Check before release:

- **Amounts.** By the timestamp in their IDs, all but USD Starter and USD Print Pack were created on 2026-11-26, before this
  price list. A Price's amount can't be edited, so one made for an earlier amount makes that checkout refuse to open.
- **`STRIPE_PRICES_RETIRED`.** The value printed by a test-mode run names test-account Prices and covers no live subscriber.
  Production needs the live Starter and Studio Prices that still have subscriptions, such as the USD Starter Price
  replaced on 2026-12-10.

Both are covered by one read-only command, with the values from Vercel and a restricted key that can read Prices and
Subscriptions (and Accounts, for the settlement currency):

```sh
STRIPE_SECRET_KEY=rk_live_… STRIPE_PRICES='…' STRIPE_PRICES_RETIRED='…' \
  node --import tsx scripts/stripe/check-prices.ts --live
```

It checks the amount, currency, type and interval of all 12 Prices, that the retired ones exist, and that every running
subscription is at a Price the webhook knows. It changes nothing and prints no customer data.

## Release

1. **Run the check above.** Fix Vercel → Production until it reports "Everything matches". Variables take effect in the next
   deployment: `STRIPE_PRICES`, `STRIPE_PRICES_RETIRED`, `STRIPE_PRICE_STATIC`, `STRIPE_PRICE_DYNAMIC_MONTHLY`, and
   `STRIPE_PRICE_PRINT_PACK` if it is set. A missing Price can be made with `scripts/stripe/create-prices.ts --live` (a dry
   run until `--apply`).
2. **Customer Portal, only if live has plan switching on:** offer the new Studio Prices there, and keep the old ones.
3. **Merge and deploy.** The catalog must have PLN Print Pack at 200 in the same deployment as its live Price. While the two
   differ, every PLN checkout with a Print Pack is refused ("The price changed since this page loaded"); nothing is charged.
4. **Expire Checkout Sessions still open at replaced Prices** (payable for up to 24 hours). Leave completed ones.
5. **Check production:** Pricing in both currencies; open a Checkout for each offer without paying; Plan & billing of an
   existing subscriber shows the old amount.
6. **Pay for a Print Pack alone in live: $0.50 and 2,00 zł**, read the settlement currency and amount on each balance
   transaction, then refund both. Until this is done, $0.50 alone is not confirmed to work in live.
7. **Keep replaced Prices active** while a rollback is possible. Never remove an ID from `STRIPE_PRICES_RETIRED` while a
   subscription uses it.

Existing subscriptions stay on their Price and renewal amount; nothing here migrates them.

**Rollback:** Vercel Instant Rollback restores the previous code with its previous variables. Reset the variables before the
next deployment. The hosted dev environment (Vercel → Preview) needs the test-mode IDs below with its test-mode key.

## Test-mode results (2026-12-10)

`scripts/qa/catalog-checkout.ts`, HeyQR's own checkout and webhook code against Stripe test mode: 50 of 50 checks.
A paid test Checkout confirms the test scenario, not that live will accept the payment.

| Checked                                                                 | USD          | PLN          |
| ----------------------------------------------------------------------- | ------------ | ------------ |
| Line items of all six offers                                            | as listed    | as listed    |
| Single QR + Print Pack, paid                                            | 249          | 999          |
| Starter + Print Pack, paid; next invoice                                | 549; 499     | 2199; 1999   |
| Print Pack alone, paid                                                  | 50           | 200          |
| Print Pack already owned: code checkout                                 | adds nothing | adds nothing |
| Existing Starter / Studio at the old Price: plan, renewal, next invoice | 900 / 2400   | 3500 / 9500  |

In the browser, in both currencies, the amount HeyQR shows before the click equals the Checkout Session and Stripe's page:
Export (static, Dynamic, and a credit with the Print Pack alone), Print Preview, QR details, Café Kit (Dynamic, static, code
already bought) and seasonal reprint. With Studio, the included Print Pack costs 0 on Export, Print Preview, QR details,
Café Kit and seasonal reprint: one allowance use, no order, no Checkout.

| Offer          | New USD Price (test)             | New PLN Price (test)             |
| -------------- | -------------------------------- | -------------------------------- |
| Single QR      | `price_1Ul40EF0rhTjr7bD57BNPC78` | `price_1Ul40HF0rhTjr7bDJUx2CZnG` |
| Static Pack 3  | `price_1Ul40FF0rhTjr7bDKniLcf9K` | `price_1Ul40IF0rhTjr7bDUtzHgiRc` |
| Static Pack 10 | `price_1Ul40FF0rhTjr7bDbFtlzjJy` | `price_1Ul40IF0rhTjr7bDwoV2156S` |
| Print Pack     | `price_1Ul40HF0rhTjr7bDHvEApYwJ` | `price_1Ul4RgF0rhTjr7bDMKm1TTxL` |
| Starter        | `price_1Ul40GF0rhTjr7bDzlyUFh6L` | `price_1Ul40JF0rhTjr7bDUVNjHWxp` |
| Studio         | `price_1Ul40GF0rhTjr7bDjveWXYtC` | `price_1Ul40JF0rhTjr7bDZZclxc8l` |
