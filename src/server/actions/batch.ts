"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "../auth";
import { saveTemplate } from "../batch/service";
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
