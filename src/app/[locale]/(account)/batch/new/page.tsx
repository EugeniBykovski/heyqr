import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { readLayoutRecord } from "@/entities/qr/model/design-schema";
import { resolveLocale } from "@/i18n/server";
import { listTemplates } from "@/server/batch/jobs";
import { db } from "@/server/db";
import { BatchWizard, labelSize } from "@/widgets/batch-studio";
import { requireAccount } from "../../require-account";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("batch.wizard");
  return { title: t("pageTitle"), robots: { index: false } };
}

/** HEY-213 /batch/new (?template=): a new batch from one of the owner's templates (its latest revision). */
export default async function NewBatchPage({ params, searchParams }: PageProps<"/[locale]/batch/new">) {
  const locale = await resolveLocale(params);
  const query = await searchParams;
  const user = await requireAccount(locale, "/batch/new", query);
  const [templates, format] = await Promise.all([listTemplates(db, user.id), getFormatter()]);
  const list = templates.flatMap((t) => {
    const read = readLayoutRecord(t.design);
    if (!read.ok) return [];
    return [
      {
        id: t.id,
        name: t.name,
        revision: t.revision,
        layout: read.value.layout,
        patterns: t.patterns,
        size: labelSize(read.value.layout),
        updated: format.dateTime(t.updatedAt, { dateStyle: "medium" }),
        runs: t.runs,
      },
    ];
  });
  return <BatchWizard templates={list} initialTemplate={typeof query.template === "string" ? query.template : undefined} />;
}
