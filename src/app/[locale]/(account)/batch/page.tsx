import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { resolveLocale } from "@/i18n/server";
import { listJobs, listTemplates, rowCounts } from "@/server/batch/jobs";
import { db } from "@/server/db";
import { BatchDashboard } from "@/widgets/batch-studio";
import { requireAccount } from "../require-account";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("batch");
  return { title: t("title"), robots: { index: false } };
}

/** HEY-213 /batch: Batch Studio for the signed-in owner (their templates and batches only). */
export default async function BatchPage({ params, searchParams }: PageProps<"/[locale]/batch">) {
  const locale = await resolveLocale(params);
  const user = await requireAccount(locale, "/batch", await searchParams);
  const [templates, jobs] = await Promise.all([listTemplates(db, user.id), listJobs(db, user.id)]);
  // Running batches show live progress.
  const live = await Promise.all(jobs.map((j) => (j.job.status === "running" ? rowCounts(db, j.job.id) : null)));
  return (
    <BatchDashboard
      templates={templates}
      jobs={jobs.map(({ job, templateName, revision }, i) => {
        const c = live[i];
        return {
          id: job.id,
          number: job.number,
          templateName,
          revision,
          createdAt: job.createdAt,
          status: job.status,
          total: job.total,
          verified: c ? c.verified : job.verified,
          failed: c ? c.failed : job.failed,
          processed: c ? c.verified + c.failed : job.total,
          zipReady: Boolean(job.zipKey) && job.status !== "running",
        };
      })}
    />
  );
}
