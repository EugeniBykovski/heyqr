"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "../auth";
import { db } from "../db";
import { removeJob, removeTemplate } from "../batch/jobs";
import { saveTemplate } from "../batch/service";
import { batchStore } from "../batch/store";
import { guard, type ActionResult } from "./result";

/**
 * HEY-213 "Save as batch template": the editor's design (layout record) with the QR content and filename patterns.
 * With `templateId`, a new revision of the owner's template; batches launched earlier keep the revision they used.
 */
export async function saveBatchTemplate(input: {
  templateId?: string;
  name: string;
  layout: unknown;
  editor?: unknown;
  patterns: { kind: "url" | "text"; content: string; filename: string };
}): Promise<ActionResult<{ templateId: string; revision: number; problems?: string[] }>> {
  return guard(async () => {
    const user = await requireUser();
    const result = await saveTemplate(user.id, input);
    if (!result.ok) return { ok: false, error: result.error };
    revalidatePath("/[locale]/batch", "page");
    return { ok: true, data: { templateId: result.templateId, revision: result.revision } };
  });
}

/** Deletes the removed batch's stored files and ZIPs, a few at a time; a file that's already gone is fine. */
async function removeFiles(keys: string[]) {
  const store = batchStore();
  if (!store) return;
  for (let i = 0; i < keys.length; i += 16) await Promise.all(keys.slice(i, i + 16).map((k) => store.remove(k).catch(() => undefined)));
}

/** Batch Studio: removes one of the owner's finished batches, its rows, files and ZIP. */
export async function removeBatchJob(jobId: string): Promise<ActionResult<{ removed: true }>> {
  return guard(async () => {
    const user = await requireUser();
    if (typeof jobId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(jobId)) return { ok: false, error: "invalid" };
    const r = await removeJob(db, user.id, jobId);
    if (!r.ok) return { ok: false, error: r.error === "running" ? "processing" : "not_found" };
    await removeFiles(r.keys);
    revalidatePath("/[locale]/batch", "page");
    return { ok: true, data: { removed: true } };
  });
}

/** Batch Studio: removes one of the owner's templates, its revisions and every batch made from it. */
export async function removeBatchTemplate(templateId: string): Promise<ActionResult<{ removed: true }>> {
  return guard(async () => {
    const user = await requireUser();
    if (typeof templateId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(templateId)) return { ok: false, error: "invalid" };
    const r = await removeTemplate(db, user.id, templateId);
    if (!r.ok) return { ok: false, error: r.error === "running" ? "processing" : "not_found" };
    await removeFiles(r.keys);
    revalidatePath("/[locale]/batch", "page");
    return { ok: true, data: { removed: true } };
  });
}
