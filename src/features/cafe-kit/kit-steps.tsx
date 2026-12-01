import { ArrowLeftIcon, CheckIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { kitStepsFor, type KitPath, type KitStep } from "@/entities/cafe-kit";
import { Link } from "@/i18n/navigation";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";

/** Where each step of a kit lives. Step 1 of the menu path is the handoff page; of the link path, its kit's link. */
export function kitStepHref(kitId: string, step: KitStep, path: KitPath) {
  if (step === "link" || step === "menu") return `/cafe-kit/${path}?kit=${kitId}`;
  return `/cafe-kit/${kitId}/${step}`;
}

/**
 * Design KitStepper (HEY-211 · 3–13): the four setup steps. Steps up to the furthest one reached are links (finished
 * ones are marked "Done"); later ones are shown but can't be opened yet.
 */
export function KitSteps({
  path,
  current,
  reached,
  kitId,
  backHref,
}: {
  path: KitPath;
  current: KitStep;
  reached: KitStep;
  kitId: string | null;
  backHref: string;
}) {
  const t = useTranslations("cafeKit.steps");
  const order: KitStep[] = kitStepsFor(path).filter((s) => s !== "done");
  const reachedAt = Math.max(order.indexOf(reached === "done" ? "review" : reached), order.indexOf(current));
  const cur = order.indexOf(current);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Button asChild variant="ghost" size="sm">
        <Link href={backHref}>
          <ArrowLeftIcon aria-hidden className="rtl:-scale-x-100" />
          {cur <= 0 ? t("home") : t("back")}
        </Link>
      </Button>
      <nav aria-label={t("label")} className="min-w-0">
        <ol className="flex flex-wrap items-center gap-1.5">
          {order.map((s, i) => {
            const done = i < cur || (i <= reachedAt && i !== cur && i < reachedAt);
            const open = kitId !== null && i <= reachedAt && i !== cur;
            const body = (
              <>
                <span
                  aria-hidden
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-full border text-micro font-semibold",
                    i === cur
                      ? "border-primary bg-primary text-primary-foreground"
                      : done
                        ? "border-success bg-success-soft text-success"
                        : "border-border",
                  )}
                >
                  {done ? <CheckIcon className="size-3.5" /> : i + 1}
                </span>
                {done ? <span className="sr-only">{t("doneMark")}</span> : null}
                <span>{t(s)}</span>
              </>
            );
            const cls = "flex min-h-9 items-center gap-1.5 rounded-full px-2.5 text-[0.8125rem] font-semibold";
            return (
              <li key={s}>
                {open && kitId ? (
                  <Link href={kitStepHref(kitId, s, path)} className={cn(cls, "text-secondary-foreground hover:bg-subtle")}>
                    {body}
                  </Link>
                ) : (
                  <span
                    aria-current={i === cur ? "step" : undefined}
                    className={cn(cls, i === cur ? "text-foreground" : "text-muted-foreground")}
                  >
                    {body}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
    </div>
  );
}
