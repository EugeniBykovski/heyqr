"use client";

import { PlusIcon, Trash2Icon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useMemo, useRef, useState } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";

export type Slots = { used: number; limit: number; available: number };
type Problem = "empty" | "duplicate" | "too_long" | "exists";

const MAX = 10;
const MAX_NAME = 40;

/** The same rules as the server (server/placements checkNames), for row errors as the owner types. */
function problemsOf(names: string[], existing: string[]): Map<number, Problem> {
  const out = new Map<number, Problem>();
  const taken = new Set(existing.map((n) => n.toLocaleLowerCase()));
  const seen = new Set<string>();
  names.forEach((raw, i) => {
    const name = raw.replace(/\s+/g, " ").trim();
    const key = name.toLocaleLowerCase();
    if (!name) out.set(i, "empty");
    else if ([...name].length > MAX_NAME) out.set(i, "too_long");
    else if (taken.has(key)) out.set(i, "exists");
    else if (seen.has(key)) out.set(i, "duplicate");
    if (name) seen.add(key);
  });
  return out;
}

/*
 * HEY-210 design 1–3 "Placements": name each place this design is printed; the slots this batch needs against the
 * plan's Dynamic slots (in use, available, required); create them all at once. The server checks again and creates
 * all or none; a changed count comes back and the meter shows it. One submission has one idempotency key, so a
 * double click or a retry after a lost answer returns the same group.
 */
export function PlacementWizard({
  sourceQrCodeId,
  existing,
  slots: initialSlots,
  plan,
  studioLimit,
  quick,
}: {
  sourceQrCodeId: string;
  existing: string[];
  slots: Slots;
  plan: "starter" | "studio";
  studioLimit: number;
  quick: string[];
}) {
  const t = useTranslations("placements.wizard");
  const router = useRouter();
  const [names, setNames] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const [slots, setSlots] = useState(initialSlots);
  const [serverProblems, setServerProblems] = useState<Map<number, Problem>>(new Map());
  const [error, setError] = useState<"failed" | "changed" | "no_plan" | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef<string | null>(null);
  const base = useId();
  const listRef = useRef<HTMLDivElement>(null);

  const filled = names.filter((n) => n.trim()).length;
  const problems = useMemo(() => {
    const local = problemsOf(names, existing);
    for (const [i, p] of serverProblems) if (!local.has(i)) local.set(i, p);
    return local;
  }, [names, existing, serverProblems]);
  const over = filled > slots.available;
  const canUpgrade = over && plan === "starter" && slots.used + filled <= studioLimit;
  const shown = (i: number) => (tried || (names[i] ?? "").trim() ? problems.get(i) : undefined);

  const edit = (next: string[]) => {
    setNames(next);
    setServerProblems(new Map());
    setError(null);
    // A different list is a different submission.
    key.current = null;
  };
  const add = (name = "") => {
    if (names.length >= MAX) return;
    edit([...names, name]);
    if (!name)
      requestAnimationFrame(() => listRef.current?.querySelector<HTMLInputElement>(`#${CSS.escape(`${base}-${names.length}`)}`)?.focus());
  };

  const create = async () => {
    setTried(true);
    if (problems.size || filled === 0 || over || busy) return;
    setBusy(true);
    setError(null);
    key.current ??= crypto.randomUUID();
    try {
      const res = await fetch(`/api/placements/${sourceQrCodeId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: names.filter((n) => n.trim()), idempotencyKey: key.current }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        slots?: Slots;
        problems?: { index: number; problem: Problem }[];
      };
      if (data.ok) {
        router.refresh();
        setNames([]);
        setTried(false);
        key.current = null;
        return;
      }
      if (data.error === "limit" && data.slots) {
        setSlots(data.slots);
        setError("changed");
      } else if (data.error === "invalid" && data.problems) {
        const kept = names.map((n, i) => ({ n, i })).filter((x) => x.n.trim());
        setServerProblems(new Map(data.problems.map((p) => [kept[p.index]?.i ?? p.index, p.problem])));
      } else if (data.error === "no_plan") setError("no_plan");
      else setError("failed");
      key.current = null;
    } catch {
      // The answer was lost: the same key again returns the group if it was created.
      setError("failed");
    } finally {
      setBusy(false);
    }
  };

  const used = Math.min(100, (slots.used / Math.max(1, slots.limit)) * 100);
  const add2 = Math.max(0, Math.min(100 - used, (filled / Math.max(1, slots.limit)) * 100));

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start">
      <section aria-labelledby={`${base}-title`} className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id={`${base}-title`} className="text-h3">
            {t("title")}
          </h2>
          <span className="text-caption text-muted-foreground tabular-nums">{t("count", { count: filled })}</span>
        </div>
        {names.length === 0 ? (
          <div className="flex flex-col gap-1 rounded-lg border border-dashed border-border p-4">
            <b className="text-[0.875rem]">{t("emptyTitle")}</b>
            <span className="text-caption text-secondary-foreground">{t("emptyText")}</span>
          </div>
        ) : null}
        <div ref={listRef} className="flex flex-col gap-2">
          {names.map((name, i) => {
            const p = shown(i);
            const id = `${base}-${i}`;
            return (
              <div key={i} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2">
                <span aria-hidden className="text-center text-caption text-muted-foreground tabular-nums">
                  {i + 1}
                </span>
                <input
                  id={id}
                  value={name}
                  maxLength={60}
                  disabled={busy}
                  aria-label={t("rowLabel", { n: i + 1 })}
                  aria-invalid={p ? true : undefined}
                  aria-describedby={p ? `${id}-error` : undefined}
                  onChange={(e) => edit(names.map((n, j) => (j === i ? e.target.value : n)))}
                  className={cn("min-h-11 min-w-0 rounded-md border border-input bg-surface px-3", p && "border-danger")}
                />
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost-danger"
                  disabled={busy}
                  aria-label={t("remove", { name: name.trim() || t("rowLabel", { n: i + 1 }) })}
                  onClick={() => edit(names.filter((_, j) => j !== i))}
                >
                  <Trash2Icon aria-hidden />
                </Button>
                {p ? (
                  <p id={`${id}-error`} role="alert" className="col-start-2 col-end-4 text-caption font-medium text-danger">
                    {t(`problem.${p}`, { max: MAX_NAME })}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-caption text-muted-foreground">{t("quickAdd")}</span>
          {quick
            .filter(
              (q) =>
                !names.some((n) => n.trim().toLocaleLowerCase() === q.toLocaleLowerCase()) &&
                !existing.some((n) => n.toLocaleLowerCase() === q.toLocaleLowerCase()),
            )
            .slice(0, 4)
            .map((q) => (
              <Button key={q} type="button" size="sm" variant="secondary" disabled={busy || names.length >= MAX} onClick={() => add(q)}>
                {q}
              </Button>
            ))}
          <Button type="button" size="sm" variant="ghost" disabled={busy || names.length >= MAX} onClick={() => add()}>
            <PlusIcon aria-hidden />
            {t("add")}
          </Button>
        </div>
        <p className="text-caption text-muted-foreground">{t("rules", { max: MAX, chars: MAX_NAME })}</p>
      </section>

      <aside className="flex flex-col gap-4">
        <section
          aria-labelledby={`${base}-slots`}
          className={cn("flex flex-col gap-3 rounded-2xl border bg-surface p-5", over ? "border-warning/50" : "border-border")}
        >
          <h2 id={`${base}-slots`} className="text-label">
            {t("slots.title", { plan: t(`plan.${plan}`) })}
          </h2>
          <div aria-hidden className="flex h-2 overflow-hidden rounded-full bg-subtle">
            <span className="h-full bg-inverse" style={{ width: `${used}%` }} />
            <span className={cn("h-full", over ? "bg-warning" : "bg-primary")} style={{ width: `${add2}%` }} />
          </div>
          <dl className="grid grid-cols-3 gap-2 text-center">
            {(
              [
                ["inUse", slots.used],
                ["available", slots.available],
                ["required", filled],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex flex-col rounded-lg bg-subtle px-2 py-2">
                <dd className="order-first text-h3 tabular-nums">{v}</dd>
                <dt className="text-caption text-muted-foreground">{t(`slots.${k}`)}</dt>
              </div>
            ))}
          </dl>
          <p role="status" className="text-caption text-secondary-foreground">
            {over
              ? t("slots.over", { required: filled, available: slots.available, plan: t(`plan.${plan}`) })
              : t("slots.ok", { left: Math.max(0, slots.available - filled) })}
          </p>
          {over ? (
            <div className="flex flex-col gap-2">
              {slots.available > 0 ? (
                <Button type="button" size="sm" onClick={() => edit(names.filter((n) => n.trim()).slice(0, slots.available))}>
                  {t("slots.fewer", { count: slots.available })}
                </Button>
              ) : null}
              <Button asChild size="sm" variant="ghost">
                <Link href="/dashboard">{t("slots.free")}</Link>
              </Button>
              {canUpgrade ? (
                <Button asChild size="sm" variant="primary">
                  <Link href="/dashboard/billing">{t("slots.upgrade", { limit: studioLimit })}</Link>
                </Button>
              ) : plan === "studio" ? (
                <span className="text-caption text-muted-foreground">{t("slots.largest")}</span>
              ) : null}
            </div>
          ) : null}
        </section>
        <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5">
          <h2 className="text-label">{t("gets.title")}</h2>
          <ul className="flex list-disc flex-col gap-1 ps-5 text-caption text-secondary-foreground">
            <li>{t("gets.design")}</li>
            <li>{t("gets.destination")}</li>
            <li>{t("gets.link")}</li>
            <li>{t("gets.files")}</li>
          </ul>
        </section>
        {error ? (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-caption text-danger">
            {t(`errors.${error}`)}
          </p>
        ) : null}
        <Button type="button" variant="primary" size="lg" loading={busy} disabled={filled === 0 || over} onClick={() => void create()}>
          {t("create", { count: filled })}
        </Button>
        {/* Design CK-210-04: what is being created. The batch is all-or-nothing, so every code shares one state. */}
        <div role="status" aria-live="polite" className="text-caption text-secondary-foreground">
          {busy ? (
            <>
              <b>{t("creating", { count: filled })}</b>
              <ul className="mt-1 flex flex-col gap-0.5">
                {names
                  .filter((n) => n.trim())
                  .map((n, i) => (
                    <li key={`${n}-${i}`} className="flex justify-between gap-2 [overflow-wrap:anywhere]">
                      <span>{n.trim()}</span>
                      <span className="text-muted-foreground">{t("creatingOne")}</span>
                    </li>
                  ))}
              </ul>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
