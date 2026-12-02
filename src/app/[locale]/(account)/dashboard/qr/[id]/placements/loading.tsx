import { getTranslations } from "next-intl/server";
import { PlacementsSkeleton } from "@/widgets/page-skeletons";

/** Design CK-210-05: the placements page's own skeleton (not the QR details one) while codes and the report load. */
export default async function Loading() {
  const t = await getTranslations("loading");
  return <PlacementsSkeleton label={t("placements")} />;
}
