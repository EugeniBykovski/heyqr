"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "../auth";
import { db } from "../db";
import { checkMenuLink, type MenuLinkCheck } from "../cafe-kit/destination";
import { kitOf, reachStep, setKitLink, setKitModel } from "../cafe-kit/kit";
import { KIT_SEASONS } from "@/entities/cafe-kit";
import { applySeasonFor } from "../cafe-kit/seasonal";
import { checkoutKit, loadKit, publishMenu, saveBrand, startLink, startMenu, type PublishMenuResult } from "../cafe-kit/service";
import { getCurrency } from "../currency";
import { guard, type ActionResult } from "./result";

/*
 * HEY-211 Café Kit actions. Each one is the signed-in owner's only (requireUser, kits looked up by owner), and each is
 * safe to repeat: starts carry the client's key, the menu and brand saves update the kit's one code, and checkout
 * decides again from the server's state on every call.
 */

const key = z.string().min(8).max(64);
const locale = z.string().min(2).max(10);
const kitId = z.string().min(1).max(64);

const refresh = () => {
  revalidatePath("/[locale]/dashboard", "layout");
  revalidatePath("/[locale]/cafe-kit", "layout");
};

/** "Check the link": does it answer, and can its page be shown in the preview. */
export async function checkKitLink(url: string): Promise<ActionResult<MenuLinkCheck>> {
  return guard(async () => {
    await requireUser();
    if (typeof url !== "string" || url.length > 2048) return { ok: false, error: "invalid" };
    return { ok: true, data: await checkMenuLink(url) };
  });
}

export async function startLinkKitAction(input: {
  url: string;
  venue: string;
  startKey: string;
  locale: string;
}): Promise<ActionResult<{ kitId: string }>> {
  return guard(async () => {
    const user = await requireUser();
    const parsed = z.object({ url: z.string().max(2048), venue: z.string().trim().min(1).max(60), startKey: key, locale }).safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" };
    const r = await startLink(user, parsed.data, parsed.data.locale);
    if (!r.ok) return r.error === "invalid_url" ? { ok: false, error: "invalid", field: "destination" } : { ok: false, error: r.error };
    refresh();
    return { ok: true, data: { kitId: r.kitId } };
  });
}

/** Back on "Menu link" with a kit: update that kit (never a second one). */
export async function updateKitLinkAction(input: { kitId: string; url: string; venue: string }): Promise<ActionResult> {
  return guard(async () => {
    const user = await requireUser();
    const parsed = z.object({ kitId, url: z.string().max(2048), venue: z.string().trim().min(1).max(60) }).safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" };
    const kit = await kitOf(db, user.id, parsed.data.kitId);
    if (!kit) return { ok: false, error: "not_found" };
    const r = await setKitLink(db, user.id, kit, parsed.data);
    if (!r.ok) return r.error === "invalid_url" ? { ok: false, error: "invalid", field: "destination" } : { ok: false, error: "invalid" };
    refresh();
    return { ok: true, data: undefined };
  });
}

export async function startMenuKitAction(input: { startKey: string }): Promise<ActionResult<{ kitId: string; qrCodeId: string | null }>> {
  return guard(async () => {
    const user = await requireUser();
    const parsed = z.object({ startKey: key }).safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" };
    return { ok: true, data: await startMenu(user, parsed.data.startKey) };
  });
}

export async function publishKitMenuAction(input: {
  kitId: string;
  name: string;
  content: unknown;
  locale: string;
}): Promise<ActionResult<Extract<PublishMenuResult, { ok: true }>>> {
  return guard(async () => {
    const user = await requireUser();
    const parsed = z.object({ kitId, name: z.string().max(200), content: z.unknown(), locale }).safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" };
    const r = await publishMenu(user, parsed.data.kitId, parsed.data, parsed.data.locale);
    if (!r.ok) return { ok: false, error: r.error === "not_found" ? "not_found" : r.error === "draft_limit" ? "draft_limit" : "invalid" };
    refresh();
    return { ok: true, data: r };
  });
}

export async function saveKitBrandAction(input: {
  kitId: string;
  ink: string;
  paper: string;
  logo: unknown;
  locale: string;
}): Promise<ActionResult<{ revisions: string[] }>> {
  return guard(async () => {
    const user = await requireUser();
    const parsed = z.object({ kitId, ink: z.string(), paper: z.string(), logo: z.unknown(), locale }).safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" };
    const kit = await kitOf(db, user.id, parsed.data.kitId);
    if (!kit) return { ok: false, error: "not_found" };
    const r = await saveBrand(user, kit, parsed.data, parsed.data.locale);
    if (!r.ok) return { ok: false, error: r.error === "contrast" ? "invalid" : r.error };
    refresh();
    return { ok: true, data: { revisions: r.revisions } };
  });
}

export async function setKitModelAction(input: { kitId: string; model: "static" | "dynamic" }): Promise<ActionResult> {
  return guard(async () => {
    const user = await requireUser();
    const parsed = z.object({ kitId, model: z.enum(["static", "dynamic"]) }).safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" };
    const kit = await kitOf(db, user.id, parsed.data.kitId);
    if (!kit) return { ok: false, error: "not_found" };
    const r = await setKitModel(db, user.id, kit, parsed.data.model);
    if (!r.ok) return { ok: false, error: "invalid" };
    refresh();
    return { ok: true, data: undefined };
  });
}

export async function reachKitStepAction(input: { kitId: string; step: "preview" | "review" }): Promise<ActionResult> {
  return guard(async () => {
    const user = await requireUser();
    const parsed = z.object({ kitId, step: z.enum(["preview", "review"]) }).safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" };
    return (await reachStep(db, user.id, parsed.data.kitId, parsed.data.step))
      ? { ok: true, data: undefined }
      : { ok: false, error: "not_found" };
  });
}

export async function checkoutKitAction(input: {
  kitId: string;
  option: "plan" | "trial";
  locale: string;
  /** HEY-218: a seasonal reprint's checkout comes back to the seasonal page. */
  then?: "seasonal";
}): Promise<ActionResult<{ next: "done" } | { next: "stripe"; url: string }>> {
  return guard(async () => {
    const user = await requireUser();
    const parsed = z.object({ kitId, option: z.enum(["plan", "trial"]), locale, then: z.literal("seasonal").optional() }).safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" };
    const r = await checkoutKit(user, parsed.data.kitId, parsed.data.option, await getCurrency(), parsed.data.locale, parsed.data.then);
    refresh();
    if (!r.ok) return { ok: false, error: r.error === "has_plan" ? "invalid" : r.error };
    return { ok: true, data: r.next === "stripe" ? { next: "stripe", url: r.url } : { next: "done" } };
  }, "checkout.create");
}

/**
 * HEY-218 "Apply Winter 2026": saves the season as a new revision of the kit's three pieces (applySeasonFor: the checks
 * first, the request key makes a repeat return the same revision). Nothing is charged here; export follows the kit's
 * checkout plan.
 */
export async function applySeasonAction(input: {
  kitId: string;
  season: string;
  requestKey: string;
  locale: string;
}): Promise<ActionResult<{ number: number; created: boolean }>> {
  return guard(async () => {
    const user = await requireUser();
    const parsed = z.object({ kitId, season: z.enum(KIT_SEASONS), requestKey: key, locale }).safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" };
    const loaded = await loadKit(user.id, parsed.data.kitId);
    if (!loaded?.qr) return { ok: false, error: "not_found" };
    const r = await applySeasonFor(user, loaded, parsed.data.season, parsed.data.requestKey, parsed.data.locale);
    if (!r.ok)
      return { ok: false, error: r.error === "not_found" || r.error === "scan_check" || r.error === "too_long" ? r.error : "invalid" };
    refresh();
    return { ok: true, data: { number: r.number, created: r.created } };
  });
}
