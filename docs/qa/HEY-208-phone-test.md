# HEY-208 · Test on your phone

Branch `HEY-208-phone-test`, base `f505634` (main), accepted code `faffc16`. Run on 2026-12-01 against a local dev server
and a local QA database. Jira HEY-208 couldn't be read (the Atlassian connector has no access to that site), so the
acceptance follows the request text and the design frames HEY-208 · 1–7, the phone screens, the Café Kit handoff, PR-01
and PR-09 (all read from the design canvas).

**Verdict: PASS in browser emulation. Physical devices and a printed proof are still pending.**

## Changes

| Area          | Change                                                                                                                                                                                                                                         |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Print Preview | "Test on your phone" at the top of the side panel, free and before purchase, at `/print` (owner) and `/print/sample` (signed out); waiting, phone connected, passed, problem, expired, superseded and out-of-date states; printable test proof |
| Phone         | `/r/t/<token>`: no sign-in, the phone's browser language, the destination opened in a new tab, explicit confirmation or a problem report                                                                                                       |
| Server        | `phone_test` table (migration `0022_phone_test`); `POST /api/phone-test`, `GET /api/phone-test/<id>`, `POST /api/phone-test/<id>/proof`, `POST /api/test-scan/<token>`                                                                         |
| Renderer      | `qr-core` `minVersion` and `layoutSymbol`: the test code is drawn at the printed code's QR version                                                                                                                                             |
| Pricing       | Free: "Print Preview and Test on your phone, before you buy"; comparison row "Print Preview with Test on your phone · Free" on every plan. Prices unchanged                                                                                    |
| Locales       | All new copy in 21 locales, plus the changed Print Preview lead. Print Preview's page and the test artwork render left to right in Arabic (the brand card's name had overlapped its logo there: an older bug, fixed here)                      |

## Density

The test link is `<short-link base>/t/<token>`. The token (8–16 characters) is sized to fit the printed code's QR
version, and the test code is drawn at that version, so modules per side and module size match the print. When even 8
characters don't fit, the token is 12 characters and the test code is one version denser. The card then says "a little
denser than your print", which makes a pass the stricter result. Seen locally: the Dynamic table tent had 29 = 29
modules of 1.62 mm; the public sample had 29 against 25, because the local short-link base is long. The result is scoped
to the tested specimen: revision, finished size, QR size and modules, on screen or as an sRGB proof.

## Acceptance

| Check                                                                                                                                                               | Result     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Lint (0 errors), format, typecheck, `pnpm test` (1,276), `pnpm test:db` (256), build                                                                                | PASS       |
| `qr-core` minVersion: same symbol, decodes (ZXing)                                                                                                                  | PASS 3/3   |
| Attempt lifecycle on PostgreSQL: hashes only, 10-minute expiry, owner-only polling, idempotent and concurrent answers, expiry, superseding, guest cap, scan counter | PASS 8/8   |
| Card and phone page components: states, polling stops (one final poll at expiry), focus, answers only on buttons                                                    | PASS 6/6   |
| Two-session end to end (desktop Chromium 1440, signed in; phone WebKit with an iPhone 15 profile, signed out, opening the link decoded from the desktop screen)     | PASS 35/35 |
| Card and phone page at 390 / 834 / 1440 in en, ru, de, ar: no overflow, actions fit, phone page in the phone's language and direction                               | PASS 48/48 |
| Pricing in en, de, ar at 390 / 1440: Free line and comparison row, no overflow                                                                                      | PASS 6/6   |

The end-to-end run covers:

- the QR decoded from the desktop screen;
- a link preview and a prefetch leaving the state unchanged;
- "scanned" with the device;
- the destination opened directly, not counted;
- confirmation;
- duplicate and conflicting answers;
- polling stopping after the result;
- scan count unchanged, while a production `/r/<code>` scan still counts;
- size, layout and destination changes making the result out of date;
- retry, and a late confirmation of the earlier attempt refused;
- expiry on both sides;
- the proof PDF: its TrimBox equals the tested finished size, and at 300 dpi it decodes to the attempt's link;
- an unpaid code staying locked after a pass (print file request answered 402 `print_pack_locked`);
- the Wi-Fi code's unavailable state;
- the hosted menu opening its published `/p` page;
- leaving the page stopping polling;
- the signed-out sample with a problem report;
- no console errors.

## Pending

1. Physical devices: Safari on an iPhone and Chrome on an Android phone, scanning the code on a screen and on a printed
   proof. Only browser emulation (WebKit with an iPhone profile) and ZXing decoding of screenshots and the rasterized
   proof were run.
2. A printed test proof measured on paper (the PDF's boxes are verified; the printer's output isn't).
3. Production: deploy, apply migration `0022_phone_test`, then repeat the two-session check on the production short-link
   base, whose length decides the test token and density.
4. Native-speaker review of the new strings (machine-assisted). Spanish uses "prueba" both for this test and for the free trial.
   Thai and Chinese already use two names for Print Preview in older strings; the new strings follow `print.title`.
