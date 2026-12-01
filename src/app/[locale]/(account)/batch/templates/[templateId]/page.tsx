import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { designFromSaved } from "@/entities/qr";
import { readLayoutRecord } from "@/entities/qr/model/design-schema";
import { TemplateEditor } from "@/features/qr-editor";
import { resolveLocale } from "@/i18n/server";
import { templateRevision } from "@/server/batch/jobs";
import { db } from "@/server/db";
import { resolveLogos } from "@/server/qr/logo-assets";
import { logoStore } from "@/server/storage/s3";
import { requireAccount } from "../../../require-account";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("batch.template");
  return { title: t("editTitle"), robots: { index: false } };
}

/** HEY-213 /batch/templates/[templateId]: the owner's template (latest revision) in the editor; others get a 404. */
export default async function EditTemplatePage({ params, searchParams }: PageProps<"/[locale]/batch/templates/[templateId]">) {
  const locale = await resolveLocale(params);
  const { templateId } = await params;
  const user = await requireAccount(locale, `/batch/templates/${templateId}`, await searchParams);
  const found = await templateRevision(db, user.id, templateId);
  if (!found) notFound();
  const store = logoStore();
  const [record] = store ? await resolveLogos(db, store, user.id, [found.revision.design]) : [found.revision.design];
  const read = readLayoutRecord(record);
  if (!read.ok) notFound();
  const { kind, content, filename } = found.revision.patterns;
  return (
    <TemplateEditor
      template={{
        id: found.template.id,
        name: found.template.name,
        revision: found.template.revision,
        patterns: { kind, content, filename },
      }}
      initialDesign={designFromSaved({ name: found.template.name, model: "static", content: { type: "text", text: content } }, read.value)}
    />
  );
}
