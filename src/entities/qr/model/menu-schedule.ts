/*
 * HEY-214 weekly menu scheduling for a Hosted Menu on one Dynamic QR. One module, used by the editor's preview, the
 * server's publishing checks and the public menu page, so what the owner previews is exactly what guests get.
 *
 * Model. The menu's own sections are the "main" menu; a schedule adds named variants (each a list of sections, the
 * same model) and weekly rules: weekdays, a start and an end time in the venue's IANA time zone, and the menu to show.
 * The default menu (main or a variant) shows whenever no enabled rule applies.
 *
 * Priority. Rules are an ordered list: when two enabled rules apply at the same moment, the one higher in the list
 * wins. The order is the owner's and is shown as Priority 1, 2, …; the server applies the same order.
 *
 * Time. Starts are inclusive, ends exclusive (breakfast 07:00–11:00 ends at 11:00, when lunch 11:00–21:00 begins).
 * An end of 00:00 means midnight at the end of the day; 00:00–00:00 is the whole day. A rule whose end is earlier than
 * its start runs overnight: it starts on each selected day and runs into the next morning (Fri 22:00–02:00 covers
 * Friday 22:00 to Saturday 02:00).
 *
 * Daylight saving. Rules follow the venue's wall clock, evaluated for the real current instant in its time zone:
 * - when the clock jumps forward, a window that starts in the skipped hour starts when the clock resumes (a 02:30
 *   start begins at 03:00), and one that ends in it ends then too;
 * - when the clock falls back, the repeated hour is local time twice, and a rule covering it applies both times.
 * The next-change time and the preview use the same evaluation, so they agree with what guests see.
 *
 * The guest's device clock and time zone play no part: the server resolves the menu from its own clock.
 */
import type { MenuSection } from "./hosted";

export const SCHEDULE_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type ScheduleDay = (typeof SCHEDULE_DAYS)[number];

export const MAIN_MENU = "main";
export const SCHEDULE_LIMITS = { variants: 6, rules: 20 } as const;

export type MenuVariant = { id: string; name: string; sections: MenuSection[] };
export type MenuRule = { id: string; enabled: boolean; days: ScheduleDay[]; from: string; to: string; menu: string };
export type MenuSchedule = {
  timeZone: string;
  /** The name guests and the owner see for the menu's own sections (e.g. "Lunch"). */
  mainName: string;
  /** Shown when no rule applies: "main" or a variant id. */
  defaultMenu: string;
  variants: MenuVariant[];
  /** In priority order: the first enabled rule that applies wins. */
  rules: MenuRule[];
};

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const isTime = (s: string) => TIME.test(s);
const minutesOf = (s: string) => {
  const m = TIME.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};
export const formatMinutes = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Whether `tz` is an IANA time zone this runtime knows. */
export function isTimeZone(tz: string): boolean {
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** A rule's window in minutes from its start day's midnight: [start, end), end up to 1440 + 1440 for overnight. */
export function ruleWindow(rule: Pick<MenuRule, "from" | "to">): { start: number; end: number } | null {
  const start = minutesOf(rule.from);
  let end = minutesOf(rule.to);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  if (end === 0) end = 1440; // "00:00" as an end is midnight at the end of the day
  if (end === start) return null;
  if (end < start) end += 1440; // overnight
  return { start, end };
}

const dayIndex = (d: ScheduleDay) => SCHEDULE_DAYS.indexOf(d);

/** Whether an enabled rule applies at local weekday `wd` (0 = Monday) and minute `min` of that day. */
export function ruleApplies(rule: MenuRule, wd: number, min: number): boolean {
  if (!rule.enabled) return false;
  const w = ruleWindow(rule);
  if (!w) return false;
  const days = rule.days.map(dayIndex);
  // On a selected day, from its start; and the overnight tail on the day after a selected day.
  if (days.includes(wd) && min >= w.start && min < Math.min(w.end, 1440)) return true;
  return w.end > 1440 && days.includes((wd + 6) % 7) && min < w.end - 1440;
}

export type Resolution = { menu: string; ruleId: string | null };

/** The menu for a local weekday and minute: the first applying rule (priority order), else the default. */
export function resolveLocal(schedule: MenuSchedule, wd: number, min: number): Resolution {
  const rule = schedule.rules.find((r) => ruleApplies(r, wd, min) && menuExists(schedule, r.menu));
  return rule ? { menu: rule.menu, ruleId: rule.id } : { menu: schedule.defaultMenu, ruleId: null };
}

export const menuExists = (schedule: MenuSchedule, id: string) => id === MAIN_MENU || schedule.variants.some((v) => v.id === id);

export const menuName = (schedule: MenuSchedule, id: string) =>
  id === MAIN_MENU ? schedule.mainName : (schedule.variants.find((v) => v.id === id)?.name ?? schedule.mainName);

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    formatters.set(tz, f);
  }
  return f;
}

const WEEKDAY_SHORT: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

/** The wall-clock reading of an instant in a time zone: weekday (0 = Monday), minute of the day and the date. */
export function localParts(instant: Date, tz: string) {
  const parts = Object.fromEntries(
    formatter(tz)
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
  const hour = Number(parts.hour) % 24;
  return {
    weekday: WEEKDAY_SHORT[parts.weekday ?? "Mon"] ?? 0,
    minute: hour * 60 + Number(parts.minute),
    date: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

/** The menu at an instant, read on the venue's wall clock. */
export function resolveAt(schedule: MenuSchedule, instant: Date): Resolution {
  const p = localParts(instant, schedule.timeZone);
  return resolveLocal(schedule, p.weekday, p.minute);
}

/**
 * The next instant the shown menu actually changes after `instant` (rule boundaries where the same menu keeps
 * showing are skipped), within `days` days; null when it never changes. Minute steps on real instants, so daylight
 * saving moves the switch exactly as it moves the wall clock.
 */
export function nextChange(schedule: MenuSchedule, instant: Date, days = 8): { at: Date; menu: string } | null {
  const current = resolveAt(schedule, instant).menu;
  const start = Math.floor(instant.getTime() / 60_000) * 60_000 + 60_000;
  for (let t = start, end = start + days * 1440 * 60_000; t <= end; t += 60_000) {
    const at = new Date(t);
    const menu = resolveAt(schedule, at).menu;
    if (menu !== current) return { at, menu };
  }
  return null;
}

/**
 * The instant at which the venue's clock next reads weekday `wd` (0 = Monday) and minute `min`, from `from`. A time
 * the clock skips (spring forward) gives the first instant after the gap, the same as the resolver's policy.
 */
export function nextLocalInstant(tz: string, wd: number, min: number, from: Date): Date {
  // The first minute on weekday `wd` whose clock reading reaches `min` coming from before it: the exact time, the
  // first minute after a skipped hour, or the first of a repeated one. At most a week and a day ahead.
  const base = Math.floor(from.getTime() / 60_000) * 60_000;
  let prev = localParts(new Date(base - 60_000), tz);
  for (let t = base, end = base + 8 * 1440 * 60_000; t <= end; t += 60_000) {
    const p = localParts(new Date(t), tz);
    if (p.weekday === wd && p.minute >= min && (prev.weekday !== wd || prev.minute < min)) return new Date(t);
    prev = p;
  }
  return from;
}

export type DaySegment = { from: number; to: number; menu: string; ruleId: string | null };

/** The week as segments per weekday (0 = Monday), on the wall clock without daylight-saving jumps, for the timeline. */
export function weekSegments(schedule: MenuSchedule): DaySegment[][] {
  return SCHEDULE_DAYS.map((_, wd) => {
    const out: DaySegment[] = [];
    for (let m = 0; m < 1440; m++) {
      const r = resolveLocal(schedule, wd, m);
      const last = out.at(-1);
      if (last && last.menu === r.menu && last.ruleId === r.ruleId) last.to = m + 1;
      else out.push({ from: m, to: m + 1, menu: r.menu, ruleId: r.ruleId });
    }
    return out;
  });
}

export type Overlap = { day: number; from: number; to: number; winner: string; others: string[] };

/** Where two or more enabled rules apply at once, with the rule that wins by priority (for the owner, before publishing). */
export function scheduleOverlaps(schedule: MenuSchedule): Overlap[] {
  const out: Overlap[] = [];
  for (let wd = 0; wd < 7; wd++) {
    let cur: Overlap | null = null;
    for (let m = 0; m <= 1440; m++) {
      const hits = m < 1440 ? schedule.rules.filter((r) => ruleApplies(r, wd, m) && menuExists(schedule, r.menu)).map((r) => r.id) : [];
      const key = hits.length > 1 ? hits.join(",") : "";
      if (cur && key !== [cur.winner, ...cur.others].join(",")) {
        out.push(cur);
        cur = null;
      }
      if (key && !cur) cur = { day: wd, from: m, to: m + 1, winner: hits[0] ?? "", others: hits.slice(1) };
      else if (cur) cur.to = m + 1;
    }
  }
  return out;
}

export type ScheduleErrors = Record<string, string>;

/** Publishing rules for a schedule (paths under `schedule.`; message keys under editor.hosted.errors). */
export function scheduleErrors(schedule: MenuSchedule): ScheduleErrors {
  const e: ScheduleErrors = {};
  if (!isTimeZone(schedule.timeZone)) e["schedule.timeZone"] = "scheduleTimeZone";
  if (!schedule.mainName.trim()) e["schedule.mainName"] = "scheduleMenuName";
  if (!menuExists(schedule, schedule.defaultMenu)) e["schedule.defaultMenu"] = "scheduleDefault";
  schedule.variants.forEach((v, i) => {
    if (!v.name.trim()) e[`schedule.variants.${i}.name`] = "scheduleMenuName";
  });
  schedule.rules.forEach((r, i) => {
    if (!r.days.length) e[`schedule.rules.${i}.days`] = "ruleDays";
    if (!isTime(r.from) || !isTime(r.to) || !ruleWindow(r)) e[`schedule.rules.${i}.time`] = "ruleTime";
    if (!menuExists(schedule, r.menu)) e[`schedule.rules.${i}.menu`] = "ruleMenu";
  });
  return e;
}
