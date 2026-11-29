"use client";

import { CheckIcon } from "lucide-react";
import { Tabs as TabsPrimitive } from "radix-ui";
import { Fragment } from "react";
import { cn } from "@/shared/lib/utils";

/*
 * Design "steps": numbered pills joined by hairlines. Current = filled violet number on a subtle pill;
 * done = violet-500 number with a check. Phones show only the current label.
 * They are tabs (role=tab, aria-selected), so arrow keys move between steps.
 */
export function EditorSteps<T extends string>({
  label,
  steps,
  current,
}: {
  label: string;
  steps: { value: T; label: string }[];
  current: T;
}) {
  const index = steps.findIndex((s) => s.value === current);
  return (
    <TabsPrimitive.List aria-label={label} className="flex min-w-0 items-center gap-0.5">
      {steps.map((s, i) => {
        const done = i < index;
        const active = i === index;
        return (
          <Fragment key={s.value}>
            {i > 0 ? <span aria-hidden className="h-px w-3 shrink-0 bg-border-hover sm:w-7" /> : null}
            <TabsPrimitive.Trigger
              value={s.value}
              className={cn(
                // Phones show only the current step's name: the others are a number in a circle with a tight end padding, and
                // the current name can truncate as a last resort, so the steps fit beside Back at 320 px in every locale.
                "group inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full py-1 ps-1 pe-3 text-label text-muted-foreground max-sm:not-data-[state=active]:pe-1",
                "data-[state=active]:min-w-0 data-[state=active]:shrink",
                "transition-colors duration-(--motion-fast) hover:bg-subtle",
                "data-[state=active]:bg-subtle data-[state=active]:text-foreground",
                done && "text-foreground",
              )}
            >
              <span
                className={cn(
                  "grid size-6.5 shrink-0 place-items-center rounded-full border-[1.5px] border-current text-[0.75rem] transition-colors duration-(--motion-base)",
                  active && "border-transparent bg-primary text-primary-foreground",
                  done && "border-transparent bg-selected-mark text-inverse-foreground",
                )}
              >
                {done ? <CheckIcon aria-hidden strokeWidth={3} className="size-3.5" /> : i + 1}
              </span>
              <span className={cn("min-w-0 truncate", !active && "max-sm:sr-only")}>{s.label}</span>
            </TabsPrimitive.Trigger>
          </Fragment>
        );
      })}
    </TabsPrimitive.List>
  );
}
