import { META_PIXEL_COOKIES } from "@/shared/lib/consent";
import { SELLER, sellerAddress } from "@/shared/config/seller";
import type { LegalDocument } from "../types";

/**
 * Privacy & Cookies Policy, written from a code and configuration audit (docs/legal/REVIEW.md lists the evidence for
 * each statement and the open items). The Polish text (../pl/privacy.ts) follows the same sections.
 */
export const privacy: LegalDocument = {
  id: "privacy",
  lang: "en",
  title: "Privacy & Cookies Policy",
  updated: "2026-12-03",
  effective: null,
  intro:
    "This policy explains what personal data HeyQR handles, why, who else receives it, how long it is kept and what you can do about it, and which cookies HeyQR uses. It covers www.heyqr.me, its short links and hosted pages, and the developer API.",
  sections: [
    {
      id: "controller",
      title: "Who is responsible",
      blocks: [
        `The controller of your personal data is ${SELLER.name}, a sole trader registered in Poland’s CEIDG and trading as ${SELLER.product}, ${sellerAddress()}, NIP ${SELLER.nip}, REGON ${SELLER.regon}.`,
        "For anything about your data, write to {support}. [[data protection officer, if one is required]]",
      ],
    },
    {
      id: "collect",
      title: "What we collect",
      blocks: [
        {
          list: [
            "Account (Google sign-in): your name, email address and profile picture from Google, Google’s account ID for you, the sign-in tokens Google returns, and your language preference.",
            "Sign-in sessions: each session’s IP address and browser user agent, as recorded at sign-in, and when it expires.",
            "Your codes and pages: content (addresses, text, Wi-Fi details, contact cards, events and so on), destinations and their earlier versions, designs, layouts, names, hosted pages and menus (including dish availability), Café Kits, placements, Batch Studio spreadsheets, and the files you upload (logos, photos, PDFs).",
            "Destination monitoring: the results of our automatic checks of your codes’ destinations (status, reason, time) and the alert emails we send you about them.",
            "Purchases and plans: what you bought, amounts, currency, status, the Stripe IDs of your customer, payments and subscription, credits, allowance use, refunds, and trial dates. See “Payments and Stripe”.",
            "Scans: for each Dynamic code, a count of scans per day. Nothing about the person scanning is stored: no IP address, device, location, cookie or referrer.",
            "Phone print tests: which layout and print settings were tested. For the public sample, a one-way hash of the visitor’s IP address, only to limit repeated attempts.",
            "Developer API: API keys (only a lookup ID and a one-way hash of the secret), when each was last used, per-minute request counts and recent request results for safe retries.",
            "Reports about a hosted page: the reason, any details and email address you give, and a one-way hash of your IP address, only to limit repeated reports.",
            "Release updates and docs feedback: the email address you give for release news, and anonymous yes/no answers to “Was this page helpful?”.",
            "Support: what you write to us and our replies.",
          ],
        },
        "You don’t have to give us personal data, but without a Google sign-in you can’t download, buy or save codes, and without payment details you can’t buy.",
      ],
    },
    {
      id: "payments",
      title: "Payments and Stripe",
      blocks: [
        "Payments are taken on Stripe’s checkout page; subscriptions are managed on Stripe’s customer portal. HeyQR sends Stripe your account’s email address, HeyQR’s account ID for you, and what you are buying. On its pages Stripe collects your payment details and billing address (used to calculate tax) directly from you. HeyQR never receives your card details or billing address.",
        "Stripe tells HeyQR the IDs of your customer, checkout, payment and subscription, the amounts and currency, the status of payments, subscriptions and refunds, and the dates of each billing period and any cancellation. HeyQR stores these to unlock what you bought, run your plan and keep its billing records.",
        "Stripe also processes payment data for its own purposes, such as fraud prevention and its legal obligations, as a separate controller under its own privacy policy (stripe.com/privacy).",
      ],
    },
    {
      id: "use",
      title: "Why we use it and on what legal basis",
      blocks: [
        {
          list: [
            "Signing you in, storing, rendering and serving your codes, files and hosted pages, redirecting Dynamic codes, showing your scan counts, monitoring destinations, and support: to provide the service you asked for (GDPR Art. 6(1)(b)).",
            "Taking payments, unlocking purchases, running plans and trials, refunds and receipts: to perform the contract (Art. 6(1)(b)).",
            "Keeping billing and tax records: to meet our legal obligations under Polish tax and accounting law (Art. 6(1)(c)).",
            "Keeping the service secure, limiting abuse, reviewing reports, finding and fixing errors, and establishing or defending legal claims: our legitimate interests (Art. 6(1)(f)).",
            "Release-update emails and the Meta Pixel: your consent (Art. 6(1)(a)), which you can withdraw at any time without affecting what happened before.",
          ],
        },
        "HeyQR doesn’t sell personal data, show ads, or make decisions about you by automated means, including profiling, that have legal or similarly significant effects.",
      ],
    },
    {
      id: "public",
      title: "What other people can see",
      blocks: [
        "A static code carries its content in the pattern, so anyone who scans it can read it. A Dynamic code’s short link leads anyone who scans it to its destination. A published hosted page, with its photos and files, is public to anyone who has the link. Drafts, unpublished changes, your account details and your scan counts are private.",
      ],
    },
    {
      id: "cookies",
      title: "Cookies and browser storage",
      blocks: [
        "Necessary cookies and storage, always on because the site needs them:",
        {
          list: [
            "Sign-in cookies (Better Auth): keep you signed in; set only when you sign in, and expire 7 days after you last use HeyQR or when you sign out.",
            "NEXT_LOCALE: remembers the language you chose.",
            "heyqr_currency: remembers the currency you chose for prices (1 year).",
            "hq_consent: remembers your cookie choice (180 days).",
            "Browser storage (localStorage): keeps a guest’s design in this browser until you sign in, unsaved layout edits for recovery, and editor view preferences. It stays on your device.",
          ],
        },
        `Marketing cookies, only if you choose “Allow marketing cookies”: the Meta Pixel and its cookies (${META_PIXEL_COOKIES.join(", ")}). See “Marketing measurement”.`,
        "HeyQR uses no other advertising or analytics cookies.",
      ],
    },
    {
      id: "marketing",
      title: "Marketing measurement (Meta Pixel)",
      blocks: [
        "Only with your consent, HeyQR uses the Meta Pixel to measure its own advertising. Until you allow marketing cookies, the pixel isn’t loaded and nothing is sent to Meta.",
        "With your consent, Meta receives one page view each time this browser opens one of HeyQR’s public pages: home, Pricing, Café Kit, Privacy, Terms and the API documentation. Meta receives the page address (with campaign tags only, never other parameters), the address of the page you came from as your browser reports it, your browser’s IP address and user agent, and its cookies. Account details, QR content, menus, hosted pages, short links, sign-in, checkout and account pages are never sent. Automatic event collection and advanced matching are turned off.",
        "For collecting and sending this data, HeyQR and Meta Platforms Ireland Limited are joint controllers; Meta processes it further under its own privacy policy (facebook.com/privacy/policy), and may transfer it to the United States. [[joint-controller arrangement with Meta]]",
        "Your choice: “Cookie settings” at the bottom of every page reopens the choice. “Necessary only” stops the pixel at once, tells Meta that consent was withdrawn and deletes its cookies from this browser. Choosing differently in another browser or device is separate.",
      ],
    },
    {
      id: "providers",
      title: "Who else receives data",
      blocks: [
        "These providers receive only what their job needs. Those that work for us (processors) act on our instructions under data processing terms:",
        {
          list: [
            "Google: Google sign-in (Google acts as a separate controller for your Google account). [[provider of the support mailbox]]",
            "Stripe: payments, subscriptions and tax calculation (see “Payments and Stripe”).",
            "Vercel: hosts the website and the API (processor).",
            "Neon: hosts the database, in AWS us-east-2 (Ohio, United States) (processor).",
            "[[storage provider for uploaded and paid files: Cloudflare R2 or another]] (processor).",
            "Resend: sends purchase receipts and destination alert emails: your name, email address and the email’s content (processor).",
            "Sentry: error reports, set up to send no user details, cookies, request headers, bodies or query strings; IDs and secrets are removed before an error is sent (processor).",
            "Meta: the Meta Pixel, only with your consent (see “Marketing measurement”).",
          ],
        },
        "We also disclose data when the law requires it, for example to tax authorities or courts.",
      ],
    },
    {
      id: "transfers",
      title: "Transfers outside the EEA",
      blocks: [
        "Some providers process data in the United States. Where a provider is certified under the EU–US Data Privacy Framework, the transfer relies on the European Commission’s adequacy decision; otherwise it relies on the Commission’s standard contractual clauses. [[confirm the safeguard used by each provider]] Write to {support} for a copy of the safeguards.",
      ],
    },
    {
      id: "retention",
      title: "How long we keep it",
      blocks: [
        {
          list: [
            "Account data, codes, pages and files: while your account exists. [[how long after account deletion data is removed, including backups]]",
            "Deleted codes: kept so you can undo the deletion. [[how long deleted codes are kept before permanent removal]]",
            "Uploaded logos that no saved design uses: removed automatically after 24 hours.",
            "Billing records: for as long as Polish tax and accounting law requires, generally 5 years from the end of the year in which the tax payment deadline fell. [[confirm]]",
            "Sign-in sessions: until they expire. [[retention of expired session records]]",
            "Destination checks: only the most recent checks of each code are kept.",
            "Reports, support emails and release-update addresses: [[retention periods]]",
            "Cookies: as listed under “Cookies and browser storage”.",
          ],
        },
      ],
    },
    {
      id: "rights",
      title: "Your rights",
      blocks: [
        "You have the right to access your data and get a copy, to correct it, to have it deleted, to restrict how it is used, to receive it in a portable format, and to object to uses based on our legitimate interests. Where we rely on your consent, you can withdraw it at any time.",
        "To use these rights, write to {support}, preferably from your account’s email address so we can confirm it is you. We reply within one month; if a request is complex we may extend this by up to two more months and will tell you why. Account deletion and data export aren’t available in the app yet, so these requests are handled by email.",
        "In the app you can also change or delete your codes in My QR codes, cancel a plan in Plan & billing, revoke API keys, change your cookie choice under Cookie settings, and clear this browser’s storage.",
        "You can complain to the President of the Personal Data Protection Office (Prezes Urzędu Ochrony Danych Osobowych, ul. Stawki 2, 00-193 Warszawa, uodo.gov.pl) or to the data protection authority where you live or work.",
      ],
    },
    {
      id: "contact",
      title: "Changes and contact",
      blocks: [
        "If this policy changes in a way that matters to you, we will tell you before the change takes effect. The current version is always at www.heyqr.me/privacy.",
        "Privacy questions: {support}.",
      ],
    },
  ],
};
