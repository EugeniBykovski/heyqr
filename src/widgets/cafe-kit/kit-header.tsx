import type { ReactNode } from "react";
import type { KitPath, KitStep } from "@/entities/cafe-kit";
import { KitSteps } from "@/features/cafe-kit";

/** A kit step's top: the stepper (Back, the four steps) and the step's kicker, title and lead. */
export function KitHeader({
  path,
  step,
  reached,
  kitId,
  backHref,
  kicker,
  title,
  lead,
  children,
}: {
  path: KitPath;
  step: KitStep;
  reached: KitStep;
  kitId: string | null;
  backHref: string;
  kicker: string;
  title: string;
  lead: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5">
      <KitSteps path={path} current={step} reached={reached} kitId={kitId} backHref={backHref} />
      <header className="flex max-w-measure flex-col gap-2">
        <span className="text-kicker text-accent-text">{kicker}</span>
        <h1 className="text-h1 [overflow-wrap:anywhere]">{title}</h1>
        <div className="text-secondary-foreground">{lead}</div>
      </header>
      {children}
    </div>
  );
}
