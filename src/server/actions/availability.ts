"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "../auth";
import { scheduleAccessFor } from "../billing/entitlements";
import { db } from "../db";
import { availabilityOf, setDishAvailability } from "../qr/menu-availability";
import { guard, type ActionResult } from "./result";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/**
 * HEY-215 "Sold out" / "Return to menu": saves the dish's desired state (not a toggle) for the owner's Hosted Menu. Live
 * on the next public request; nothing is published.
 */
export async function setDishAvailabilityAction(
  qrCodeId: string,
  dishId: string,
  soldOut: boolean,
): Promise<ActionResult<{ dishId: string; soldOut: boolean; updatedAt: string }>> {
  return guard(async () => {
    const user = await requireUser();
    const input = z.object({ qrCodeId: id, dishId: id, soldOut: z.boolean() }).safeParse({ qrCodeId, dishId, soldOut });
    if (!input.success) return { ok: false, error: "invalid" };
    const r = await setDishAvailability(
      db,
      user.id,
      input.data.qrCodeId,
      input.data.dishId,
      input.data.soldOut,
      scheduleAccessFor(user.id),
    );
    if (!r.ok) return { ok: false, error: r.error === "plan_required" ? "plan_required" : "not_found" };
    revalidatePath(`/[locale]/dashboard/qr/${input.data.qrCodeId}/availability`, "page");
    return { ok: true, data: { dishId: r.dishId, soldOut: r.soldOut, updatedAt: r.updatedAt.toISOString() } };
  });
}

/** The saved state of every dish (the screen reconciles with it after a failed or lost save). */
export async function dishAvailabilityAction(qrCodeId: string): Promise<ActionResult<{ soldOut: string[] }>> {
  return guard(async () => {
    const user = await requireUser();
    const parsed = id.safeParse(qrCodeId);
    if (!parsed.success) return { ok: false, error: "invalid" };
    const found = await availabilityOf(db, user.id, parsed.data);
    if (!found) return { ok: false, error: "not_found" };
    return { ok: true, data: { soldOut: found.dishes.filter((d) => d.soldOut).map((d) => d.id) } };
  });
}
