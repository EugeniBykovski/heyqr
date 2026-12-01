import type { Layout } from "@heyqr/qr-core";
import { CircleAlertIcon, CircleCheckIcon, CircleDashedIcon, RotateCcwIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { QrPreview } from "@/entities/qr";
import type { KitTest } from "@/server/cafe-kit/service";
import { cn } from "@/shared/lib/utils";

/** The phone test's state as a chip: always words and an icon, never colour alone (design StatusChip). */
export async function TestChip({ test }: { test: KitTest }) {
  const t = await getTranslations("cafeKit.test");
  const [cls, Icon, label] =
    test.state === "passed" && !test.outdated
      ? (["bg-success-soft text-success", CircleCheckIcon, t("passed")] as const)
      : test.state === "problem" && !test.outdated
        ? (["bg-danger-soft text-danger", CircleAlertIcon, t("problem")] as const)
        : test.state === "passed" || test.state === "problem"
          ? (["bg-warning-soft text-warning", RotateCcwIcon, t("outdated")] as const)
          : test.state === "unavailable"
            ? (["bg-subtle text-secondary-foreground", CircleDashedIcon, t("unavailable")] as const)
            : (["bg-subtle text-secondary-foreground", CircleDashedIcon, t("none")] as const);
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-caption font-semibold", cls)}>
      <Icon aria-hidden className="size-3.5 shrink-0" />
      <span className="[overflow-wrap:anywhere]">{label}</span>
    </span>
  );
}

/** Design PieceCard (HEY-211 · 10): the piece as it prints, its finished size and its own phone test. */
export async function KitPieceCard({
  name,
  dims,
  layout,
  value,
  test,
  children,
}: {
  name: string;
  dims: string;
  layout: Layout;
  value: string;
  test: KitTest;
  children?: ReactNode;
}) {
  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4 shadow-1">
      <div className="grid aspect-square place-items-center rounded-xl bg-stage p-4">
        <QrPreview layout={layout} value={value} label={name} className="size-full" />
      </div>
      <div className="flex flex-col gap-1">
        <h2 className="text-h3 [overflow-wrap:anywhere]">{name}</h2>
        <span className="text-caption text-secondary-foreground">{dims}</span>
      </div>
      <TestChip test={test} />
      {children ? <div className="mt-auto flex flex-wrap gap-2">{children}</div> : null}
    </article>
  );
}
