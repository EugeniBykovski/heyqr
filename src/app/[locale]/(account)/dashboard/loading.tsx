import { getTranslations } from "next-intl/server";
import { Skeleton, SkeletonText, skeletonReveal } from "@/shared/ui/skeleton";
import { LibraryHeader, QrLibrarySkeleton } from "@/widgets/qr-library";

/** Network wait for the library: same header and row boxes as the loaded page, plus one polite status message. */
export default async function DashboardLoading() {
  const t = await getTranslations("dashboard");
  return (
    <div className={skeletonReveal}>
      <LibraryHeader
        title={t("title")}
        createLabel={t("new")}
        sub={<SkeletonText barClassName="w-48" />}
        actions={<Skeleton className="h-10 w-24 rounded-full" />}
      />
      <p role="status" className="sr-only">
        {t("loading")}
      </p>
      {/* Design 5.4: the usage tiles' row (plan accounts), so the list doesn't jump when the page arrives. */}
      <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:max-w-240 lg:grid-cols-4">
        {[0, 1].map((i) => (
          <div key={i} className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface p-3.5">
            <Skeleton className="h-4 w-24 rounded-full" />
            <Skeleton className="h-7 w-20 rounded-md" />
            <Skeleton className="h-3 w-32 rounded-full" />
          </div>
        ))}
      </div>
      <Skeleton className="mb-3.5 h-11 w-full max-w-[23.75rem] rounded-full" />
      <QrLibrarySkeleton label={t("loading")} />
    </div>
  );
}
