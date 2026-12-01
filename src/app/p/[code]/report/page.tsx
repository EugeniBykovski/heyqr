import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { applyGuestLocale } from "../../guest";
import { HostedShell } from "../shell";
import { ReportForm } from "./report-form";

export async function generateMetadata({ params }: PageProps<"/p/[code]/report">): Promise<Metadata> {
  await applyGuestLocale((await params).code);
  const t = await getTranslations("hosted.reportForm");
  return { title: t("title") };
}

/** "Report this page" (design 11.0 footer): a short form, stored for review. */
export default async function ReportPage({ params }: PageProps<"/p/[code]/report">) {
  const { code } = await params;
  await applyGuestLocale(code);
  return (
    <HostedShell>
      <ReportForm code={code} />
    </HostedShell>
  );
}
