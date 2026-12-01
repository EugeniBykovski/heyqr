import { and, eq, isNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { menuDishes, type MenuContent } from "../../entities/qr/model/hosted";
import * as schema from "../db/schema";
import { latestHostedVersion, type ScheduleAccess } from "./hosted";

/*
 * HEY-215 one-tap "Sold out" / "Return to menu" for a Hosted Menu (plain module: the PostgreSQL tests run it).
 *
 * - The owner sends the dish's desired state (sold out or available), never a toggle, so a repeated or retried request
 *   leaves the same result. Each dish is its own row (code + dish id), so two people changing different dishes at once
 *   never overwrite each other.
 * - Only dishes of the published menu (the one guests see, with a schedule's menus) can be marked, by the code's owner,
 *   on a Dynamic hosted menu. On a live code the owner's plan must cover it (the short link's own rule).
 * - The change is live on the next request: the public page reads the rows with the published version. Nothing is
 *   published, so draft edits stay private, and a later publish keeps the state of every dish whose id it keeps.
 */
type Db = NodePgDatabase<typeof schema>;

export type AvailabilityDish = {
  id: string;
  name: string;
  price: string;
  section: string;
  menu: string;
  menuName: string;
  soldOut: boolean;
};

/** The sold-out dish ids of a code (an empty set for menus nobody has marked). */
export async function soldOutIds(db: Db, qrCodeId: string): Promise<Set<string>> {
  const rows = await db
    .select({ dishId: schema.menuDishAvailability.dishId })
    .from(schema.menuDishAvailability)
    .where(and(eq(schema.menuDishAvailability.qrCodeId, qrCodeId), eq(schema.menuDishAvailability.soldOut, true)));
  return new Set(rows.map((r) => r.dishId));
}

async function ownedMenu(db: Db, userId: string, qrCodeId: string) {
  const qr = await db.query.qrCode.findFirst({
    where: and(eq(schema.qrCode.id, qrCodeId), eq(schema.qrCode.userId, userId), isNull(schema.qrCode.deletedAt)),
  });
  if (!qr || qr.model !== "dynamic" || (qr.content as { type?: string }).type !== "menu") return null;
  const published = await latestHostedVersion(db, qr.id);
  return { qr, published: published?.content.type === "menu" ? (published.content as MenuContent) : null };
}

/** The published menu's dishes with their saved state, for the owner's availability screen. */
export async function availabilityOf(db: Db, userId: string, qrCodeId: string) {
  const found = await ownedMenu(db, userId, qrCodeId);
  if (!found) return null;
  const sold = await soldOutIds(db, qrCodeId);
  // One entry per dish id: a dish that appears in several of a schedule's menus is one dish (one state), listed with
  // every menu it's in.
  const byId = new Map<string, AvailabilityDish>();
  for (const d of found.published ? menuDishes(found.published) : []) {
    const seen = byId.get(d.dish.id);
    if (seen) {
      if (!seen.menuName.split(" · ").includes(d.menuName)) seen.menuName = `${seen.menuName} · ${d.menuName}`;
      continue;
    }
    byId.set(d.dish.id, {
      id: d.dish.id,
      name: d.dish.name,
      price: d.dish.price,
      section: d.section,
      menu: d.menu,
      menuName: d.menuName,
      soldOut: sold.has(d.dish.id),
    });
  }
  const dishes = [...byId.values()];
  return { qr: found.qr, published: found.published, dishes };
}

export type SetAvailabilityResult =
  { ok: true; dishId: string; soldOut: boolean; updatedAt: Date } | { ok: false; error: "not_found" | "not_published" | "plan_required" };

/** Saves a dish's desired state. Idempotent: the same request again changes nothing but the timestamp. */
export async function setDishAvailability(
  db: Db,
  userId: string,
  qrCodeId: string,
  dishId: string,
  soldOut: boolean,
  access: ScheduleAccess,
): Promise<SetAvailabilityResult> {
  const found = await ownedMenu(db, userId, qrCodeId);
  if (!found) return { ok: false, error: "not_found" };
  if (!found.published) return { ok: false, error: "not_published" };
  if (!menuDishes(found.published).some((d) => d.dish.id === dishId)) return { ok: false, error: "not_found" };
  if (found.qr.status === "active" && !(await access(found.qr))) return { ok: false, error: "plan_required" };
  const [row] = await db
    .insert(schema.menuDishAvailability)
    .values({ qrCodeId, dishId, soldOut })
    .onConflictDoUpdate({
      target: [schema.menuDishAvailability.qrCodeId, schema.menuDishAvailability.dishId],
      set: { soldOut, updatedAt: sql`now()` },
    })
    .returning();
  return { ok: true, dishId, soldOut, updatedAt: row?.updatedAt ?? new Date() };
}
