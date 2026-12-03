import { SELLER, sellerAddress } from "@/shared/config/seller";
import type { LegalDocument } from "../types";

/**
 * Terms of Service (Regulamin), written from the product's behaviour and checkout configuration (docs/legal/REVIEW.md
 * lists the evidence and what awaits owner or Polish legal review). The Polish text (../pl/terms.ts) follows the same
 * sections. Prices are never written here: Pricing and each checkout summary show them from the catalog.
 */
export const terms: LegalDocument = {
  id: "terms",
  lang: "en",
  title: "Terms of Service",
  updated: "2026-12-03",
  effective: null,
  intro: `These Terms of Service (in Polish: Regulamin) set out how you can use HeyQR at www.heyqr.me: designing, buying and downloading QR codes, Dynamic codes and hosted pages, plans, the trial, the Café Kit and the developer API. They are also the terms under which HeyQR is provided as an electronic service. HeyQR is run by ${SELLER.name}, the seller of everything you buy on HeyQR.`,
  sections: [
    {
      id: "seller",
      title: "Who runs HeyQR",
      blocks: [
        {
          list: [
            `${SELLER.name}, a sole trader registered in Poland’s Central Register and Information on Economic Activity (CEIDG), trading as ${SELLER.product}`,
            `Registered address: ${sellerAddress()}`,
            `NIP (tax ID): ${SELLER.nip} · REGON: ${SELLER.regon}`,
            "Email for support, complaints, withdrawals and privacy requests: {support}",
          ],
        },
        "In these terms, “we” and “HeyQR” mean the seller above, and “you” means the person or business using HeyQR. “Consumer” means a consumer, and also a sole trader buying for a purpose that isn’t professional for them, as Polish law treats them like a consumer for these rules.",
      ],
    },
    {
      id: "service",
      title: "What HeyQR offers and what you need",
      blocks: [
        "Designing, previewing and the scan check are free and need no account. Paid items are listed under “Buying” and “Plans” below and on Pricing.",
        "To use HeyQR you need an up-to-date web browser with JavaScript and cookies enabled and an internet connection. To download files, buy or manage codes you sign in with a Google account. Print files are PDFs, which need a PDF reader to open.",
        "Using any internet service has risks, such as malware, phishing or someone getting into your account. Keep your browser and your Google account secure.",
      ],
    },
    {
      id: "account",
      title: "Your account",
      blocks: [
        "You sign in with Google; HeyQR doesn’t offer password sign-in. Signing in for the first time creates your account and starts the contract for HeyQR’s free electronic services, which lasts until your account is deleted.",
        "You are responsible for what happens in your account and for keeping access to your Google account secure. Tell us at {support} if you think someone else has used it.",
        "You must be [[minimum age]] or older and able to agree to these terms.",
        "You can end this contract at any time by asking us at {support} to delete your account. Account deletion isn’t available in the app yet, so we handle it by email. Deleting your account doesn’t refund a plan or purchase; cancel a plan first (see “Plans”).",
      ],
    },
    {
      id: "content",
      title: "Your codes and content",
      blocks: [
        "You keep every right you have in what you add: addresses, text, contact details, logos, photos, PDFs, menus, captions and designs. You give HeyQR the permission it needs to store, render and serve that content to run the service, including showing your published hosted pages to anyone who scans the code.",
        "You confirm that you may use what you upload and that a code’s content and destination are lawful.",
        "A static code holds its content in the pattern itself. Once downloaded, it works without HeyQR, and HeyQR can’t change or switch it off.",
      ],
    },
    {
      id: "ordering",
      title: "Ordering and paying",
      blocks: [
        "Before you pay, the checkout summary shows what you are buying and its price in US dollars (USD) or Polish złoty (PLN). Tax, where it applies, is calculated on Stripe’s checkout page from the billing address you enter there, and shown before you confirm. You can enter a promotion code on that page.",
        "You pay on a checkout page hosted by Stripe. HeyQR is the seller: Stripe processes the payment for HeyQR as its payment service provider and isn’t a party to your contract with HeyQR. HeyQR never receives your card details.",
        "The contract for a paid item is concluded when you confirm the payment on Stripe’s page. What you bought is unlocked once Stripe confirms the payment to HeyQR, usually within seconds. Stripe’s page confirms the payment, and for a code purchase HeyQR also emails you a receipt. [[confirmation by email for plans and Static Packs]]",
        "When one checkout combines a plan with a one-time item, such as a Print Pack, the summary shows two amounts: the amount due today (the plan’s first month plus the one-time item) and the amount charged at each renewal (the plan alone). The one-time item is charged once.",
      ],
    },
    {
      id: "buying",
      title: "One-time purchases",
      blocks: [
        {
          list: [
            "Single QR: a one-time payment for one static code. It includes the PNG and SVG files of every layout of that code, design edits, and re-downloads for as long as your account exists. Nothing renews.",
            "Static Packs: credits for unlocking static codes; one credit unlocks one static code with everything a Single QR includes. Credits don’t expire.",
            "Print Pack: a one-time payment for one code’s print-ready files (print PDF, editable SVG and print specifications) for its layouts measured in millimetres. For a static code you can re-download them for as long as your account exists. For a Dynamic code they can be downloaded while the code is live under a plan, because the files carry its short link. Studio includes 5 Print Packs per billing month.",
            "Café Kit: a menu code with its three print pieces. It is charged as its parts, shown before you pay: the code (a Single QR for a static kit, a plan for a Dynamic kit) and the code’s Print Pack.",
          ],
        },
        "Downloads are ready as soon as the purchase is unlocked, from Export, the code’s page and, for print files, Print Preview.",
      ],
    },
    {
      id: "plans",
      title: "Plans, the trial and cancelling",
      blocks: [
        "Starter and Studio are monthly subscriptions, billed in advance each month from the day you subscribe. They renew automatically each month, at the price shown when you subscribed, until you cancel. Each billing month includes:",
        {
          list: [
            "Starter: up to 5 live Dynamic codes at a time and 10 static unlocks.",
            "Studio: up to 25 live Dynamic codes at a time, 40 static unlocks and 5 Print Packs.",
          ],
        },
        "Monthly unlocks and Print Packs reset at each renewal; unused ones don’t carry over. A static code unlocked with a plan stays unlocked after the plan ends. If we ever change a plan’s price, we will tell you by email at least [[notice period for price changes]] before it applies to your next renewal, and you can cancel before then.",
        "If a renewal payment fails, your plan keeps working while Stripe retries the payment. If the payment isn’t recovered, the plan ends.",
        "The trial lasts 7 days, needs no card and never charges you. It includes one test Dynamic code with a real short link. When the trial ends, that code stops redirecting unless you choose a plan.",
        "Cancel at any time in Plan & billing → Manage subscription. Cancelling stops future renewals: the plan, its codes and downloads keep working until the end of the month you have paid for, and before that date you can undo the cancellation. Cancelling doesn’t refund the current month; it is separate from your right of withdrawal below.",
      ],
    },
    {
      id: "plan-end",
      title: "When a plan ends",
      blocks: [
        "From the end of the paid period (or when an unpaid renewal isn’t recovered), the plan’s Dynamic codes and hosted pages, including hosted menus, stop working: scanners see a neutral “not active right now” page instead of your destination or page, and the code’s files, including its Print Pack files, can’t be downloaded.",
        "Nothing is deleted. Each code’s short link, destination, design, hosted page content and scan counts are kept. If you subscribe again, the same printed codes work again at the same short links. Codes you paused or deleted, and pages taken down after a report, stay that way.",
        "Static codes you unlocked keep working wherever they are printed, and you can still download their files.",
      ],
    },
    {
      id: "withdrawal",
      title: "Right of withdrawal (consumers)",
      blocks: [
        "As a consumer you can withdraw from a contract made on HeyQR within 14 days of the day it was concluded, without giving a reason. To withdraw, send us a clear statement, for example by email to {support} or by post to the address above. You may use the model form below, but you don’t have to. Sending your statement before the 14 days are over is enough.",
        "HeyQR doesn’t ask you at checkout to agree to immediate delivery and to give up the right of withdrawal, or to request that a plan starts during the withdrawal period. So this right applies to every purchase, including files you have already downloaded and a plan you have started using: if you withdraw in time, we refund the full amount you paid for that contract.",
        "We refund within 14 days of receiving your statement, to the payment method you used, through Stripe, at no cost to you. When a one-time payment is refunded, what it unlocked is removed from your account: the code’s paid files, or the pack’s unused credits (codes already unlocked with its credits stay unlocked). When you withdraw from a plan, we end the subscription as well as refunding it.",
        "Withdrawing ends the contract and refunds it; cancelling a plan (see “Plans”) only stops future renewals. You can do either.",
        "Model withdrawal form: “To: " +
          SELLER.name +
          ", " +
          sellerAddress() +
          ", {support}. I hereby give notice that I withdraw from my contract for the following item: … Ordered on: … Name: … Email address of my HeyQR account: … Date: …”",
      ],
    },
    {
      id: "complaints",
      title: "Complaints",
      blocks: [
        "HeyQR must provide files and services that match these terms and what was described before you paid. If something doesn’t work as described, for example a file doesn’t download or a Dynamic code doesn’t redirect while your plan is active, write to {support}. Tell us the email address of your HeyQR account, what is wrong and when you noticed it, and what you would like: a fix, a price reduction or ending the contract.",
        "We reply within 14 days of receiving your complaint. If you are a consumer, your statutory rights when digital content or a digital service doesn’t conform to the contract apply in full and aren’t limited by these terms.",
        "If we can’t agree, consumers in Poland can ask for free help from a municipal or district consumer ombudsman (rzecznik konsumentów) or use mediation or arbitration at a Provincial Inspectorate of Trade Inspection (WIIH). More information: uokik.gov.pl. Taking part is voluntary for both sides, and you can always go to court.",
      ],
    },
    {
      id: "dynamic",
      title: "Short links and hosted pages",
      blocks: [
        "A Dynamic code holds a permanent short link at www.heyqr.me/r/… that you can point somewhere else after printing. Hosted pages (menu, coupon, social links, business, apps, PDF and product) are pages HeyQR hosts behind a Dynamic code. Only what you publish is shown to people who scan; drafts stay private.",
        "We work to keep short links and hosted pages available at all times, but maintenance or faults may occasionally interrupt them. This doesn’t limit your rights under “Complaints”.",
      ],
    },
    {
      id: "acceptable-use",
      title: "Acceptable use",
      blocks: [
        "Don’t use HeyQR for anything unlawful or harmful. In particular, codes and hosted pages must not:",
        {
          list: [
            "lead to phishing, malware, scams or other deception;",
            "infringe someone else’s rights, including trademarks and copyright;",
            "contain illegal, hateful or sexually explicit content, or harass anyone;",
            "be used to send spam or to get around another service’s rules.",
          ],
        },
        "Don’t interfere with the service: no attempts to break its security, overload it or read other people’s data. The developer API has rate limits; use your API keys only on your own server and keep them secret.",
      ],
    },
    {
      id: "moderation",
      title: "Reports and moderation",
      blocks: [
        "Anyone can report a hosted page with “Report this page”, and illegal content can also be reported to {support}. We review reports and may take a page down when it is illegal or breaks these terms. A taken-down page is unavailable to everyone who scans it, and your account tells you it was taken down and why. Taking a page down doesn’t delete your code.",
        "We may suspend or close an account that seriously or repeatedly breaks these terms. You can ask us to review a take-down or suspension by writing to {support}. [[notice and appeal process: time limits and how a review is decided]]",
      ],
    },
    {
      id: "liability",
      title: "Liability",
      blocks: [
        "Check that a code scans and points where you mean before you print it: the scan check helps, but it isn’t a guarantee for every printer, material or phone.",
        "Nothing in these terms limits our liability towards consumers where the law doesn’t allow it. [[limitation of liability towards business customers, as approved by counsel]]",
      ],
    },
    {
      id: "privacy",
      title: "Personal data",
      blocks: [
        "We process personal data as the Privacy & Cookies Policy (www.heyqr.me/privacy) explains, including how to change your cookie choice. Marketing cookies are optional and need your separate consent.",
      ],
    },
    {
      id: "changes",
      title: "Changes, law and these terms",
      blocks: [
        "You can read, save and print these terms at any time at www.heyqr.me/terms, and a link to them is shown before every payment. The version you accept when you pay applies to that purchase.",
        "We may change these terms for important reasons, such as a change in the law, in how HeyQR works or in the services it offers. We will tell you by email and on HeyQR at least [[notice period for changes]] before a change takes effect. If you don’t agree, you can delete your account and cancel your plan before then. Changes don’t affect purchases already made.",
        "These terms are governed by Polish law. If you are a consumer, this doesn’t take away the protection of the mandatory laws of the country where you live. Disputes go to the courts that have jurisdiction under the law; for business customers, the court for the seller’s registered address. [[confirm governing law and jurisdiction clause]]",
        "These terms are available in English and Polish. [[which language version prevails, if they differ]]",
      ],
    },
  ],
};
