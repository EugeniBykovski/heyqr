import { getTranslations } from "next-intl/server";
import { visitorLocale } from "../locale";
import { HostedPageSkeleton } from "@/entities/hosted-page";
import { HostedShell } from "./shell";

/** Design 11.0 "Loading": neutral shapes in the page's layout, no owner content and no branding. */
export default async function Loading() {
  // No code here (a loading state has no params): the guest's browser language, without changing the page's.
  const t = await getTranslations({ locale: await visitorLocale(), namespace: "hosted" });
  return (
    <HostedShell>
      <div aria-busy>
        <HostedPageSkeleton />
        <p role="status" className="sr-only">
          {t("loading")}
        </p>
      </div>
    </HostedShell>
  );
}
