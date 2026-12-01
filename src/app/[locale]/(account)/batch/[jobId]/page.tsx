import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { resolveLocale } from "@/i18n/server";
import { jobStatus } from "@/server/batch/status";
import { BatchRun } from "@/widgets/batch-studio";
import { requireAccount } from "../../require-account";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("batch.run");
  return { title: t("pageTitle"), robots: { index: false } };
}

/** HEY-213 /batch/[jobId]: one of the owner's batches; another account's batch is a 404. */
export default async function BatchJobPage({ params, searchParams }: PageProps<"/[locale]/batch/[jobId]">) {
  const locale = await resolveLocale(params);
  const { jobId } = await params;
  const user = await requireAccount(locale, `/batch/${jobId}`, await searchParams);
  const status = await jobStatus(user.id, jobId);
  if (!status) notFound();
  return <BatchRun initial={status} />;
}
