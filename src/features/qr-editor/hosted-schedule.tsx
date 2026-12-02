"use client";

import { CalendarClockIcon, InfoIcon, PlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState, useSyncExternalStore } from "react";
import { HostedPage } from "@/entities/hosted-page";
import {
  formatMinutes,
  isTime,
  isTimeZone,
  itemId,
  localParts,
  MAIN_MENU,
  menuName,
  nextChange,
  nextLocalInstant,
  resolveAt,
  ruleWindow,
  SCHEDULE_DAYS,
  SCHEDULE_LIMITS,
  scheduledMenuAt,
  scheduleOverlaps,
  weekSegments,
  type MenuContent,
  type MenuRule,
  type MenuSchedule,
  type ScheduleDay,
} from "@/entities/qr";
import { stableJson } from "@/shared/lib/stable-json";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { PhoneFrame } from "@/shared/ui/phone-frame";

/*
 * HEY-214 (design MO214-02 … -04): the weekly schedule of a Hosted Menu, inside the menu's Content form. The owner picks
 * the café's time zone, the default menu and rules (weekdays, from–until, which menu), in priority order; overlaps
 * show with their winner, the week shows as a timeline, and a Draft preview shows the menu at any day and time with
 * the shared resolver (entities/qr menu-schedule), exactly what guests would get once it's published.
 */

/** The browser's own time zone, as a starting point the owner changes to the café's. */
const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

export function newSchedule(mainName: string): MenuSchedule {
  return { timeZone: browserZone(), mainName, defaultMenu: MAIN_MENU, variants: [], rules: [] };
}

const ZONES: string[] = (() => {
  try {
    return typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  } catch {
    return [];
  }
})();

// Menu colours of the theme's palette (timeline, chips); the menu name always travels with the colour.
// The browser's zone list and clock exist only after hydration: the server renders without them (no mismatch).
const noop = () => () => undefined;
const useClient = () =>
  useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );

const colors = [
  "bg-(--color-green-700)",
  "bg-(--color-amber-700)",
  "bg-(--color-violet-600)",
  "bg-(--color-red-700)",
  "bg-(--color-blue-700)",
  "bg-(--color-violet-300)",
  "bg-(--color-ink-500)",
];

/** "today 11:00", "Fri 19:00": a switch time on the café's clock. */
function useWhen() {
  const tDays = useTranslations("hosted.business.days");
  const t = useTranslations("editor.hosted.schedule");
  return (at: Date, reference: Date, tz: string) => {
    const p = localParts(at, tz);
    const time = formatMinutes(p.minute);
    if (p.date === localParts(reference, tz).date) return t("today", { time });
    return t("dayTime", { day: tDays(SCHEDULE_DAYS[p.weekday] ?? "mon"), time });
  };
}

/** The menu tabs (main + scheduled menus) that choose which menu the sections editor below changes. */
export function ScheduleMenus({
  content,
  onChange,
  selected,
  onSelect,
  err,
}: {
  content: MenuContent & { schedule: MenuSchedule };
  onChange: (content: MenuContent) => void;
  selected: string;
  onSelect: (id: string) => void;
  err: (path: string) => string | undefined;
}) {
  const t = useTranslations("editor.hosted.schedule");
  const s = content.schedule;
  const setSchedule = (patch: Partial<MenuSchedule>) => onChange({ ...content, schedule: { ...s, ...patch } });
  const menus = [{ id: MAIN_MENU, name: s.mainName }, ...s.variants.map((v) => ({ id: v.id, name: v.name }))];
  const vIndex = s.variants.findIndex((v) => v.id === selected);
  const nameErr = selected === MAIN_MENU ? err("schedule.mainName") : err(`schedule.variants.${vIndex}.name`);
  const current = menus.find((m) => m.id === selected) ?? menus[0];
  const addMenu = () => {
    const id = itemId();
    setSchedule({
      variants: [
        ...s.variants,
        {
          id,
          name: t("newMenu", { n: s.variants.length + 2 }),
          sections: [{ id: itemId(), name: "", dishes: [{ id: itemId(), name: "", desc: "", price: "", photo: null }] }],
        },
      ],
    });
    onSelect(id);
  };
  const removeMenu = () => {
    if (selected === MAIN_MENU) return;
    // Rules that showed it fall back to the default; a default that was it becomes the main menu.
    onChange({
      ...content,
      schedule: {
        ...s,
        variants: s.variants.filter((v) => v.id !== selected),
        rules: s.rules.filter((r) => r.menu !== selected),
        defaultMenu: s.defaultMenu === selected ? MAIN_MENU : s.defaultMenu,
      },
    });
    onSelect(MAIN_MENU);
  };
  return (
    <div className="flex flex-col gap-3">
      <span className="text-label">{t("menus")}</span>
      <div role="group" aria-label={t("menus")} className="flex flex-wrap gap-1.5">
        {menus.map((m, i) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={m.id === selected}
            onClick={() => onSelect(m.id)}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-label aria-pressed:border-accent-strong aria-pressed:bg-accent"
          >
            <span aria-hidden className={cn("size-2.5 rounded-full", colors[i % colors.length])} />
            {m.name.trim() || t("untitled")}
            {m.id === s.defaultMenu ? <span className="text-micro text-muted-foreground">· {t("defaultShort")}</span> : null}
          </button>
        ))}
        <Button type="button" variant="ghost" size="sm" disabled={s.variants.length >= SCHEDULE_LIMITS.variants} onClick={addMenu}>
          <PlusIcon aria-hidden />
          {t("addMenu")}
        </Button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <Label htmlFor="schedule-menu-name">{t("menuName")}</Label>
          <Input
            id="schedule-menu-name"
            value={current?.name ?? ""}
            maxLength={80}
            aria-invalid={nameErr ? true : undefined}
            onChange={(e) =>
              selected === MAIN_MENU
                ? setSchedule({ mainName: e.target.value })
                : setSchedule({ variants: s.variants.map((v) => (v.id === selected ? { ...v, name: e.target.value } : v)) })
            }
          />
          {nameErr ? (
            <p role="alert" className="text-caption font-medium text-danger">
              {nameErr}
            </p>
          ) : null}
        </div>
        {selected !== MAIN_MENU ? (
          <Button type="button" variant="ghost" size="sm" onClick={removeMenu}>
            {t("removeMenu")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** Time zone, default menu, rules, overlaps, the week and the Draft preview. */
export function SchedulePanel({
  content,
  onChange,
  err,
  live,
  onTurnOff,
}: {
  content: MenuContent & { schedule: MenuSchedule };
  onChange: (content: MenuContent) => void;
  err: (path: string) => string | undefined;
  /** What guests get now from the published version (QR details → Edit page), or null when nothing is published. */
  live?: { name: string; next: { name: string; at: string } | null; timeZone: string; published?: string } | null;
  onTurnOff: () => void;
}) {
  const t = useTranslations("editor.hosted.schedule");
  const tDays = useTranslations("hosted.business.days");
  const when = useWhen();
  const s = content.schedule;
  const setSchedule = (patch: Partial<MenuSchedule>) => onChange({ ...content, schedule: { ...s, ...patch } });
  const setRule = (i: number, patch: Partial<MenuRule>) =>
    setSchedule({ rules: s.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const menus = [{ id: MAIN_MENU, name: s.mainName }, ...s.variants.map((v) => ({ id: v.id, name: v.name }))];
  const colorOf = (id: string) =>
    colors[
      Math.max(
        0,
        menus.findIndex((m) => m.id === id),
      ) % colors.length
    ];
  const name = (id: string) => menuName(s, id).trim() || t("untitled");
  const zoneOk = isTimeZone(s.timeZone);
  const client = useClient();
  const overlaps = useMemo(() => (zoneOk ? scheduleOverlaps(s) : []), [s, zoneOk]);
  const week = useMemo(() => weekSegments(s), [s]);
  const ruleLabel = (id: string) => {
    const i = s.rules.findIndex((r) => r.id === id);
    const r = s.rules[i];
    return r ? t("ruleLabel", { n: i + 1, menu: name(r.menu) }) : "";
  };

  // Draft preview: a day and time on the café's clock, resolved for the next real instant it happens.
  const [day, setDay] = useState(4);
  const [time, setTime] = useState("17:30");
  const preview = useMemo(() => {
    if (!client || !zoneOk || !isTime(time)) return null;
    const [h, m] = time.split(":").map(Number);
    const at = nextLocalInstant(s.timeZone, day, (h ?? 0) * 60 + (m ?? 0), new Date());
    const resolved = scheduledMenuAt(content, at);
    return { at, menu: resolveAt(s, at).menu, next: nextChange(s, at), page: resolved.content };
  }, [client, content, s, day, time, zoneOk]);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= s.rules.length) return;
    const next = [...s.rules];
    const [r] = next.splice(from, 1);
    if (r) next.splice(to, 0, r);
    setSchedule({ rules: next });
  };
  const addRule = () =>
    setSchedule({
      rules: [
        ...s.rules,
        { id: itemId(), enabled: true, days: [...SCHEDULE_DAYS], from: "07:00", to: "11:00", menu: s.variants[0]?.id ?? MAIN_MENU },
      ],
    });

  return (
    <section aria-labelledby="schedule-title" className="flex flex-col gap-5 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h3 id="schedule-title" className="flex items-center gap-1.5 text-h3">
            <CalendarClockIcon aria-hidden className="size-5" />
            {t("title")}
          </h3>
          <p className="text-caption text-secondary-foreground">{t("lead")}</p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onTurnOff}>
          {t("off")}
        </Button>
      </div>

      {live !== undefined ? (
        <p role="status" className="flex flex-wrap items-center gap-2 text-caption">
          {live ? (
            <>
              <Badge variant="success">{t("liveNow", { menu: live.name })}</Badge>
              {/* Design MO214-03: the draft schedule differs from the one guests get until it's published. */}
              {live.published !== undefined && live.published !== stableJson(s) ? (
                <Badge variant="warning">{t("unpublished")}</Badge>
              ) : null}
              {live.next && client ? (
                <span className="text-secondary-foreground">
                  {t("liveNext", { menu: live.next.name, when: when(new Date(live.next.at), new Date(), live.timeZone) })}
                </span>
              ) : null}
            </>
          ) : (
            <Badge>{t("liveNone")}</Badge>
          )}
        </p>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="schedule-zone">{t("zone")}</Label>
        <Input
          id="schedule-zone"
          list="schedule-zones"
          value={s.timeZone}
          spellCheck={false}
          dir="ltr"
          aria-invalid={err("schedule.timeZone") || !zoneOk ? true : undefined}
          aria-describedby="schedule-zone-hint"
          onChange={(e) => setSchedule({ timeZone: e.target.value.trim() })}
        />
        <datalist id="schedule-zones">
          {(client ? ZONES : []).map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
        <p id="schedule-zone-hint" className={cn("text-caption", zoneOk ? "text-muted-foreground" : "font-medium text-danger")}>
          {zoneOk ? t("zoneHint") : t("zoneInvalid")}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <span id="schedule-default" className="text-label">
          {t("default")}
        </span>
        <div role="group" aria-labelledby="schedule-default" className="flex flex-wrap gap-1.5">
          {menus.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={s.defaultMenu === m.id}
              onClick={() => setSchedule({ defaultMenu: m.id })}
              className="inline-flex min-h-9 cursor-pointer items-center rounded-full border border-border px-3 text-label aria-pressed:border-accent-strong aria-pressed:bg-accent"
            >
              {m.name.trim() || t("untitled")}
            </button>
          ))}
        </div>
        <p className="text-caption text-muted-foreground">{t("defaultHint")}</p>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-label">{t("rules")}</span>
        <p className="text-caption text-muted-foreground">{t("rulesHint")}</p>
        <ol className="flex flex-col gap-2">
          {s.rules.map((r, i) => {
            const w = ruleWindow(r);
            const overnight = Boolean(w && w.end > 1440);
            const timeErr = err(`schedule.rules.${i}.time`);
            const dayErr = err(`schedule.rules.${i}.days`);
            return (
              <li key={r.id} className={cn("flex flex-col gap-3 rounded-lg border border-border p-3", !r.enabled && "opacity-70")}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="neutral">{t("priority", { n: i + 1 })}</Badge>
                  <label className="flex items-center gap-1.5 text-label">
                    <input
                      type="checkbox"
                      checked={r.enabled}
                      onChange={(e) => setRule(i, { enabled: e.target.checked })}
                      className="size-4 accent-(--color-violet-600)"
                    />
                    {t("enabled")}
                  </label>
                  <span className="ms-auto flex gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("moveUp", { n: i + 1 })}
                      disabled={i === 0}
                      onClick={() => move(i, i - 1)}
                    >
                      ↑
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("moveDown", { n: i + 1 })}
                      disabled={i === s.rules.length - 1}
                      onClick={() => move(i, i + 1)}
                    >
                      ↓
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setSchedule({ rules: s.rules.filter((_, j) => j !== i) })}
                    >
                      {t("removeRule")}
                    </Button>
                  </span>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="flex flex-col gap-1.5">
                    <span id={`rule-${r.id}-menu`} className="text-caption font-semibold">
                      {t("ruleMenu")}
                    </span>
                    <div role="group" aria-labelledby={`rule-${r.id}-menu`} className="flex flex-wrap gap-1">
                      {menus.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          aria-pressed={r.menu === m.id}
                          onClick={() => setRule(i, { menu: m.id })}
                          className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border px-2.5 text-caption font-semibold aria-pressed:border-accent-strong aria-pressed:bg-accent"
                        >
                          <span aria-hidden className={cn("size-2 rounded-full", colorOf(m.id))} />
                          {m.name.trim() || t("untitled")}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`rule-${r.id}-from`} className="text-caption">
                        {t("from")}
                      </Label>
                      <Input
                        id={`rule-${r.id}-from`}
                        type="time"
                        step={60}
                        value={r.from}
                        aria-invalid={timeErr ? true : undefined}
                        onChange={(e) => setRule(i, { from: e.target.value })}
                        className="w-32"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`rule-${r.id}-to`} className="text-caption">
                        {t("to")}
                      </Label>
                      <Input
                        id={`rule-${r.id}-to`}
                        type="time"
                        step={60}
                        value={r.to}
                        aria-invalid={timeErr ? true : undefined}
                        onChange={(e) => setRule(i, { to: e.target.value })}
                        className="w-32"
                      />
                    </div>
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span id={`rule-${r.id}-days`} className="text-caption font-semibold">
                    {t("days")}
                  </span>
                  <div role="group" aria-labelledby={`rule-${r.id}-days`} className="flex flex-wrap gap-1">
                    {SCHEDULE_DAYS.map((d) => {
                      const on = r.days.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={on}
                          onClick={() =>
                            setRule(i, {
                              days: on
                                ? r.days.filter((x) => x !== d)
                                : SCHEDULE_DAYS.filter((x): x is ScheduleDay => x === d || r.days.includes(x)),
                            })
                          }
                          className="inline-flex min-h-8 min-w-11 cursor-pointer items-center justify-center rounded-md border border-border px-2 text-caption font-semibold aria-pressed:border-accent-strong aria-pressed:bg-accent"
                        >
                          {tDays(d)}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {overnight ? <p className="text-caption text-muted-foreground">{t("overnight")}</p> : null}
                {timeErr || dayErr || err(`schedule.rules.${i}.menu`) ? (
                  <p role="alert" className="text-caption font-medium text-danger">
                    {timeErr ?? dayErr ?? err(`schedule.rules.${i}.menu`)}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="self-start"
          disabled={s.rules.length >= SCHEDULE_LIMITS.rules}
          onClick={addRule}
        >
          <PlusIcon aria-hidden />
          {t("addRule")}
        </Button>
      </div>

      {overlaps.length ? (
        <ul className="flex flex-col gap-1.5">
          {overlaps.map((o) => (
            <li
              key={`${o.day}-${o.from}-${o.winner}`}
              className="flex items-start gap-2 rounded-lg bg-info-soft p-3 text-caption text-info"
            >
              <InfoIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                <b>
                  {t("overlap", {
                    day: tDays(SCHEDULE_DAYS[o.day] ?? "mon"),
                    from: formatMinutes(o.from),
                    to: formatMinutes(o.to),
                    rules: [o.winner, ...o.others].map(ruleLabel).join(", "),
                  })}
                </b>{" "}
                {t("overlapWinner", { rule: ruleLabel(o.winner) })}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-col gap-2">
        <span className="text-label">{t("week")}</span>
        <div className="flex flex-col gap-1" aria-hidden>
          {week.map((segs, wd) => (
            <div key={wd} className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-2">
              <span className="text-micro font-semibold text-secondary-foreground">{tDays(SCHEDULE_DAYS[wd] ?? "mon")}</span>
              <span className="flex h-5 overflow-hidden rounded-sm">
                {segs.map((g) => (
                  <span
                    key={`${g.from}-${g.menu}`}
                    title={`${name(g.menu)} ${formatMinutes(g.from)}–${formatMinutes(g.to)}`}
                    className={cn("h-full", colorOf(g.menu))}
                    style={{ width: `${((g.to - g.from) / 1440) * 100}%` }}
                  />
                ))}
              </span>
            </div>
          ))}
        </div>
        <ul className="flex flex-wrap gap-3 text-micro text-secondary-foreground">
          {menus.map((m) => (
            <li key={m.id} className="flex items-center gap-1.5">
              <span aria-hidden className={cn("size-2.5 rounded-full", colorOf(m.id))} />
              {m.name.trim() || t("untitled")}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-col gap-3 rounded-lg bg-subtle p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-label">{t("previewTitle")}</span>
          <Badge variant="warning">{t("draft")}</Badge>
        </div>
        <div role="group" aria-label={t("previewDay")} className="flex flex-wrap gap-1">
          {SCHEDULE_DAYS.map((d, i) => (
            <button
              key={d}
              type="button"
              aria-pressed={day === i}
              onClick={() => setDay(i)}
              className="inline-flex min-h-8 min-w-11 cursor-pointer items-center justify-center rounded-md border border-border bg-surface px-2 text-caption font-semibold aria-pressed:border-accent-strong aria-pressed:bg-accent"
            >
              {tDays(d)}
            </button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="schedule-preview-time" className="text-caption">
              {t("previewTime")}
            </Label>
            <Input
              id="schedule-preview-time"
              type="time"
              step={60}
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="w-32"
            />
          </div>
        </div>
        {preview ? (
          <>
            <p aria-live="polite" className="flex flex-wrap items-center gap-2 text-caption">
              <Badge variant="info">{t("previewNow", { day: tDays(SCHEDULE_DAYS[day] ?? "mon"), time, menu: name(preview.menu) })}</Badge>
              <span className="text-secondary-foreground">
                {preview.next
                  ? t("previewNext", { menu: name(preview.next.menu), when: when(preview.next.at, preview.at, s.timeZone) })
                  : t("noNext")}
              </span>
            </p>
            <PhoneFrame className="mx-auto max-w-[18rem]">
              <div className="min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto">
                <HostedPage
                  content={preview.page}
                  mode="preview"
                  menuNow={{
                    name: name(preview.menu),
                    until: preview.next ? formatMinutes(localParts(preview.next.at, s.timeZone).minute) : null,
                    draft: true,
                  }}
                />
              </div>
            </PhoneFrame>
          </>
        ) : null}
      </div>
      <p className="text-caption text-muted-foreground">{t("publishNote")}</p>
    </section>
  );
}
