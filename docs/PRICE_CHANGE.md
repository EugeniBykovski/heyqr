# Changing prices: rollout of the 2026-12-10 price list

| Offer          | USD         | PLN          | Was USD / PLN |
| -------------- | ----------- | ------------ | ------------- |
| Single QR      | 199         | 799          | 499 / 1999    |
| Static Pack 3  | 399         | 1599         | 1199 / 4799   |
| Static Pack 10 | 799         | 3299         | 2499 / 9999   |
| Print Pack     | 50          | 209          | 299 / 1199    |
| Starter        | 499 a month | 1999 a month | 900 / 3500    |
| Studio         | 999 a month | 3999 a month | 2400 / 9500   |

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
Print Pack ($2.49), Starter + Print Pack ($5.49) and 2,09 zł (BLIK's minimum is also 2.00 zł). A promotion code on a
Print Pack alone can drop either currency below the minimum.

Options: add a USD payout bank account in Stripe (the USD minimum, $0.50, then applies), raise the USD price, or accept that
it can be declined when the rate is below 4.00. The release keeps $0.50 until the owner decides.

## Rollout

1. **Check the live account** (Dashboard, or the dry run below): settlement currency, payout bank accounts, enabled payment
   methods. Settle the decision above.
2. **Create the live Prices.** With the live `STRIPE_SECRET_KEY` and the live `STRIPE_PRICES` in the shell:
   `node --import tsx scripts/stripe/create-prices.ts --live` (dry run), then add `--apply`. It creates Prices on the
   existing Products and changes nothing else. Customers see no difference yet.
3. **Customer Portal, only if live has plan switching on** (it is off in test mode): add the new Studio Prices to its
   configuration. Keep the old ones.
4. **Freeze deployments**, then set in Vercel → Production what the script printed. Running deployments keep their old
   values, so nothing changes yet:
   - `STRIPE_PRICES`
   - `STRIPE_PRICES_RETIRED`
   - `STRIPE_PRICE_STATIC` and `STRIPE_PRICE_DYNAMIC_MONTHLY` (USD Single QR and Starter)
   - `STRIPE_PRICE_PRINT_PACK`, only if it is set today
5. **Merge and deploy.** The catalog and the variables go live in the same deployment, so pages and Checkout change
   together. The old code with the new variables, or the reverse, refuses checkout rather than charging another amount.
6. **Expire Checkout Sessions still open at the old Prices** (they stay payable for up to 24 hours). Leave completed ones.
7. **Check production:** Pricing in both currencies; open (without paying) a Checkout for each offer; Plan & billing of an
   existing subscriber shows the old amount; one real Print Pack payment at $0.50 and one at 2,09 zł, then refund both.
8. **Keep the old Prices active** while a rollback is possible. Archiving them later doesn't affect subscriptions. Never
   remove an ID from `STRIPE_PRICES_RETIRED` while a subscription uses it.

**Rollback:** Vercel Instant Rollback restores the previous code with its previous variables. Reset the variables before the
next deployment.

The hosted dev environment (Vercel → Preview) needs the same variables with the test-mode IDs.

## Test-mode results (2026-12-10)

`scripts/qa/catalog-checkout.ts`, HeyQR's own checkout and webhook code against Stripe test mode: 50 of 50 checks.

| Checked                                                                 | USD          | PLN          |
| ----------------------------------------------------------------------- | ------------ | ------------ |
| Line items of all six offers                                            | as listed    | as listed    |
| Single QR + Print Pack, paid                                            | 249          | 1008         |
| Starter + Print Pack, paid; next invoice                                | 549; 499     | 2208; 1999   |
| Print Pack alone, paid                                                  | 50           | 209          |
| Print Pack already owned: code checkout                                 | adds nothing | adds nothing |
| Existing Starter / Studio at the old Price: plan, renewal, next invoice | 900 / 2400   | 3500 / 9500  |

| Offer          | New USD Price (test)             | New PLN Price (test)             |
| -------------- | -------------------------------- | -------------------------------- |
| Single QR      | `price_1Ul40EF0rhTjr7bD57BNPC78` | `price_1Ul40HF0rhTjr7bDJUx2CZnG` |
| Static Pack 3  | `price_1Ul40FF0rhTjr7bDKniLcf9K` | `price_1Ul40IF0rhTjr7bDUtzHgiRc` |
| Static Pack 10 | `price_1Ul40FF0rhTjr7bDbFtlzjJy` | `price_1Ul40IF0rhTjr7bDwoV2156S` |
| Print Pack     | `price_1Ul40HF0rhTjr7bDHvEApYwJ` | `price_1Ul40KF0rhTjr7bDYEQUSMOa` |
| Starter        | `price_1Ul40GF0rhTjr7bDzlyUFh6L` | `price_1Ul40JF0rhTjr7bDUVNjHWxp` |
| Studio         | `price_1Ul40GF0rhTjr7bDjveWXYtC` | `price_1Ul40JF0rhTjr7bDZZclxc8l` |
