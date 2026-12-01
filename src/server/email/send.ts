import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ReactElement } from "react";
import { render } from "@react-email/components";
import { Resend } from "resend";
import { env } from "@/env";
import { appEnv, emailConfig, isConfigured } from "@/server/config";
import { PurchaseReceiptEmail } from "./templates/purchase-receipt";

let client: Resend | null = null;
const resend = () => (client ??= new Resend(emailConfig().RESEND_API_KEY));

/**
 * HEY-74: what happened to a transactional email. "failed" covers both a Resend rejection (its error object) and a
 * request that threw (network, configuration); the reason is the error name and HTTP status only.
 */
export type EmailResult = { status: "sent"; id: string } | { status: "skipped" } | { status: "failed"; reason: string };

/**
 * Sends one email and never throws: a receipt must not fail the Stripe webhook that already recorded the payment
 * (a thrown error would make Stripe retry it). Logs carry the email kind and the failure reason, never the API key,
 * the recipient, the contents or links, or Resend's message text (it can include account addresses).
 */
type Message = { to: string; subject: string; react: ReactElement };

/**
 * HEY-209: local development only (env-rules.ts refuses EMAIL_SINK_DIR on any deployment). The email is written to the
 * folder as JSON (recipient, subject, rendered HTML, idempotency key) instead of being sent; a second message with the
 * same idempotency key isn't written again, as Resend wouldn't deliver it twice.
 */
async function sink(dir: string, kind: string, message: Message, idempotencyKey?: string): Promise<EmailResult> {
  await mkdir(dir, { recursive: true });
  const id = idempotencyKey ? idempotencyKey.replace(/[^\w.-]/g, "_") : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const file = path.join(dir, `${id}.json`);
  const html = await render(message.react);
  const text = await render(message.react, { plainText: true });
  try {
    await writeFile(
      file,
      JSON.stringify({ kind, to: message.to, subject: message.subject, idempotencyKey, html, text, at: new Date().toISOString() }),
      {
        flag: "wx",
      },
    );
  } catch (e) {
    if (!(e instanceof Error && "code" in e && e.code === "EEXIST")) throw e;
  }
  return { status: "sent", id: `sink:${id}` };
}

async function send(kind: string, message: Message, options: { idempotencyKey?: string } = {}): Promise<EmailResult> {
  if (env.EMAIL_SINK_DIR) {
    try {
      return await sink(env.EMAIL_SINK_DIR, kind, message, options.idempotencyKey);
    } catch (e) {
      return { status: "failed", reason: e instanceof Error ? e.name : "sink_error" };
    }
  }
  // Email is optional in dev: without Resend credentials it is skipped, not failed.
  if (!isConfigured("email") && appEnv === "dev") {
    console.info(`[email] ${kind}: Resend is not configured for dev; skipped.`);
    return { status: "skipped" };
  }
  try {
    // The sender comes from EMAIL_FROM (dev: "HeyQR <onboarding@resend.dev>" until a domain is verified).
    // HEY-209: with an idempotency key, Resend sends a repeated request (a retry after an unknown outcome) only once.
    // HEY-217: an explicit plain-text part (the same render as the sink), so clients without HTML get every line.
    const text = await render(message.react, { plainText: true });
    const { data, error } = await resend().emails.send(
      { from: emailConfig().EMAIL_FROM, ...message, text },
      options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : undefined,
    );
    if (error || !data) {
      const reason = error ? `${error.name}${"statusCode" in error && error.statusCode ? ` (${error.statusCode})` : ""}` : "no_response";
      console.error(`[email] ${kind} failed: ${reason}`);
      return { status: "failed", reason };
    }
    return { status: "sent", id: data.id };
  } catch (e) {
    const reason = e instanceof Error ? e.name : "unknown_error";
    console.error(`[email] ${kind} failed: ${reason}`);
    return { status: "failed", reason };
  }
}

export async function sendPurchaseReceipt(input: {
  to: string;
  name: string;
  qrCodeId: string;
  amountTotal: number;
  currency: string;
}): Promise<EmailResult> {
  const amount = new Intl.NumberFormat("en", { style: "currency", currency: input.currency.toUpperCase() }).format(input.amountTotal / 100);
  const url = `${env.NEXT_PUBLIC_APP_URL}/dashboard/qr/${input.qrCodeId}`;
  return send("purchase receipt", {
    to: input.to,
    subject: "Your Hey QR code is ready to download",
    react: PurchaseReceiptEmail({ name: input.name, amount, url }),
  });
}

/**
 * HEY-209: a destination-monitoring alert ("down" or "recovered"), already translated for the owner. The idempotency
 * key is the alert's own (server/monitor/monitor.ts), the same on every retry.
 */
export async function sendLinkAlert(input: { to: string; subject: string; react: ReactElement; idempotencyKey: string; kind: string }) {
  return send(
    `link alert ${input.kind}`,
    { to: input.to, subject: input.subject, react: input.react },
    { idempotencyKey: input.idempotencyKey },
  );
}
