import { describe, expect, it } from "vitest";
import { hostedErrors, scheduledMenuAt, type MenuContent } from "./hosted";
import {
  localParts,
  nextChange,
  nextLocalInstant,
  resolveAt,
  resolveLocal,
  scheduleErrors,
  scheduleOverlaps,
  weekSegments,
  type MenuRule,
  type MenuSchedule,
} from "./menu-schedule";

const dish = (id: string, name: string) => ({ id, name, desc: "", price: "9.00", photo: null });
const section = (id: string, name: string) => ({ id, name, dishes: [dish(`${id}d`, `${name} dish`)] });
const EVERY = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as MenuRule["days"];
const rule = (id: string, menu: string, from: string, to: string, days: MenuRule["days"] = EVERY, enabled = true): MenuRule => ({
  id,
  enabled,
  days,
  from,
  to,
  menu,
});
const LA = "America/Los_Angeles";
const schedule = (rules: MenuRule[], tz = LA, defaultMenu = "main"): MenuSchedule => ({
  timeZone: tz,
  mainName: "Lunch",
  defaultMenu,
  variants: [
    { id: "breakfast", name: "Breakfast", sections: [section("b", "Breakfast")] },
    { id: "happy", name: "Happy Hour", sections: [section("h", "Happy Hour")] },
  ],
  rules,
});
// Little Fern Café: breakfast 07–11, lunch 11–21, Friday happy hour 16–19 above lunch.
const fern = schedule([
  rule("hh", "happy", "16:00", "19:00", ["fri"]),
  rule("bf", "breakfast", "07:00", "11:00"),
  rule("ln", "main", "11:00", "21:00"),
]);
// 2026-12-04 is a Friday; Los Angeles is UTC−8 in December.
const la = (hhmm: string, day = "2026-12-04") => new Date(`${day}T${hhmm}:00-08:00`);

describe("Menu schedule resolver (HEY-214)", () => {
  it("starts are inclusive, ends exclusive: 10:59 breakfast, 11:00 lunch", () => {
    expect(resolveAt(fern, la("10:59")).menu).toBe("breakfast");
    expect(resolveAt(fern, la("11:00")).menu).toBe("main");
    expect(resolveAt(fern, la("07:00")).menu).toBe("breakfast");
    expect(resolveAt(fern, la("20:59")).menu).toBe("main");
  });

  it("an overlap goes to the rule higher in the list, and the order is editable", () => {
    expect(resolveAt(fern, la("17:30")).menu).toBe("happy");
    expect(resolveAt(fern, la("17:30", "2026-12-03")).menu).toBe("main"); // Thursday: no happy hour
    const lunchFirst = { ...fern, rules: [fern.rules[2], fern.rules[0], fern.rules[1]].filter((r): r is MenuRule => Boolean(r)) };
    expect(resolveAt(lunchFirst, la("17:30")).menu).toBe("main");
    const over = scheduleOverlaps(fern).find((o) => o.day === 4);
    expect(over).toMatchObject({ day: 4, from: 16 * 60, to: 19 * 60, winner: "hh", others: ["ln"] });
  });

  it("no matching rule shows the default menu; a disabled rule is ignored", () => {
    expect(resolveAt(fern, la("06:30")).menu).toBe("main");
    expect(resolveAt({ ...fern, defaultMenu: "breakfast" }, la("22:00")).menu).toBe("breakfast");
    const off = schedule([rule("hh", "happy", "16:00", "19:00", ["fri"], false)]);
    expect(resolveAt(off, la("17:00")).menu).toBe("main");
  });

  it("runs overnight rules into the next morning, starting on the selected day only", () => {
    const late = schedule([rule("late", "happy", "22:00", "02:00", ["fri"])]);
    expect(resolveAt(late, la("23:30")).menu).toBe("happy"); // Fri 23:30
    expect(resolveAt(late, la("01:59", "2026-12-05")).menu).toBe("happy"); // Sat 01:59
    expect(resolveAt(late, la("02:00", "2026-12-05")).menu).toBe("main"); // ends at 02:00
    expect(resolveAt(late, la("01:00")).menu).toBe("main"); // Fri 01:00: Thursday isn't selected
    // An end of 00:00 is midnight; 00:00–00:00 is the whole day.
    expect(resolveLocal(schedule([rule("e", "happy", "18:00", "00:00")]), 0, 23 * 60 + 59).menu).toBe("happy");
    expect(resolveLocal(schedule([rule("a", "happy", "00:00", "00:00", ["mon"])]), 0, 0).menu).toBe("happy");
  });

  it("reads the venue's clock, not the guest's: the same instant in two time zones", () => {
    const instant = new Date("2026-12-04T17:30:00Z"); // 09:30 in Los Angeles, 18:30 in Warsaw
    expect(resolveAt(fern, instant).menu).toBe("breakfast");
    expect(resolveAt({ ...fern, timeZone: "Europe/Warsaw" }, instant).menu).toBe("happy");
  });

  it("follows the wall clock across daylight saving: a skipped start begins when the clock resumes", () => {
    // 2026-03-08: Los Angeles jumps from 02:00 to 03:00 (UTC−8 → UTC−7).
    const s = schedule([rule("early", "breakfast", "02:30", "04:00", ["sun"])]);
    expect(resolveAt(s, new Date("2026-03-08T09:59:00Z")).menu).toBe("main"); // 01:59 local
    expect(resolveAt(s, new Date("2026-03-08T10:00:00Z")).menu).toBe("breakfast"); // 03:00 local
    expect(nextChange(s, new Date("2026-03-08T09:30:00Z"))?.at.toISOString()).toBe("2026-03-08T10:00:00.000Z");
    expect(nextLocalInstant(LA, 6, 150, new Date("2026-03-07T12:00:00Z")).toISOString()).toBe("2026-03-08T10:00:00.000Z");
  });

  it("applies a rule both times when the clock repeats an hour (fall back)", () => {
    // 2026-11-01: Los Angeles goes from 02:00 back to 01:00 (UTC−7 → UTC−8); 01:15 happens twice.
    const s = schedule([rule("r", "breakfast", "01:00", "01:30", ["sun"])]);
    expect(resolveAt(s, new Date("2026-11-01T08:15:00Z")).menu).toBe("breakfast"); // first 01:15
    expect(resolveAt(s, new Date("2026-11-01T08:45:00Z")).menu).toBe("main"); // first 01:45
    expect(resolveAt(s, new Date("2026-11-01T09:15:00Z")).menu).toBe("breakfast"); // second 01:15
    expect(nextChange(s, new Date("2026-11-01T08:40:00Z"))?.at.toISOString()).toBe("2026-11-01T09:00:00.000Z");
  });

  it("“next change” skips boundaries where the same menu keeps showing", () => {
    const sameMenu = schedule([rule("a", "main", "07:00", "11:00"), rule("b", "main", "11:00", "15:00")], LA, "breakfast");
    // At 10:00 (rule a: main) the next change is 15:00 (to the default), not 11:00 (rule b: still main).
    expect(nextChange(sameMenu, la("10:00"))?.at.toISOString()).toBe(la("15:00").toISOString());
    expect(nextChange(fern, la("17:30"))).toMatchObject({ menu: "main", at: la("19:00") });
    expect(nextChange(schedule([]), la("12:00"))).toBeNull();
  });

  it("reads local parts and draws the week timeline", () => {
    expect(localParts(la("17:30"), LA)).toMatchObject({ weekday: 4, minute: 17 * 60 + 30, date: "2026-12-04" });
    const fri = weekSegments(fern)[4] ?? [];
    expect(fri.map((x) => [x.from, x.to, x.menu])).toEqual([
      [0, 420, "main"],
      [420, 660, "breakfast"],
      [660, 960, "main"],
      [960, 1140, "happy"],
      [1140, 1260, "main"],
      [1260, 1440, "main"],
    ]);
  });

  it("checks the schedule before publishing", () => {
    expect(scheduleErrors(fern)).toEqual({});
    const bad = { ...fern, timeZone: "Mars/Olympus", rules: [rule("x", "nope", "11:00", "11:00", [])] };
    expect(scheduleErrors(bad)).toEqual({
      "schedule.timeZone": "scheduleTimeZone",
      "schedule.rules.0.days": "ruleDays",
      "schedule.rules.0.time": "ruleTime",
      "schedule.rules.0.menu": "ruleMenu",
    });
  });
});

describe("Scheduled menu content (HEY-214)", () => {
  const menu: MenuContent = {
    type: "menu",
    v: 1,
    name: "Little Fern Café",
    note: "",
    currency: "USD",
    sections: [section("l", "Lunch")],
    schedule: fern,
  };

  it("gives guests only the menu that applies now, with its next change, and keeps the schedule private", () => {
    const at = scheduledMenuAt(menu, la("17:30"));
    expect(at.content.sections.map((s) => s.name)).toEqual(["Happy Hour"]);
    expect("schedule" in at.content).toBe(false);
    expect(at.current).toMatchObject({ menu: "happy", name: "Happy Hour", until: la("19:00"), timeZone: LA });
    expect(scheduledMenuAt({ ...menu, schedule: undefined }, la("17:30")).current).toBeNull();
  });

  it("applies the menu publishing rules to every scheduled menu", () => {
    expect(hostedErrors(menu)).toEqual({});
    const empty = { ...menu, schedule: { ...fern, variants: [{ id: "breakfast", name: "", sections: [] }, ...fern.variants.slice(1)] } };
    expect(hostedErrors(empty)).toMatchObject({
      "schedule.variants.0.name": "scheduleMenuName",
      "schedule.variants.0.sections": "menuSections",
    });
  });
});

describe("Sold-out dishes (HEY-215)", () => {
  const twin = { id: "twin2", name: "Main dish", desc: "same name", price: "9.00", photo: null };
  const menu: MenuContent = {
    type: "menu",
    v: 1,
    name: "Little Fern Café",
    note: "",
    currency: "USD",
    sections: [{ id: "l", name: "Lunch", dishes: [dish("ld", "Main dish"), twin] }, section("x", "Extra")],
    schedule: fern,
  };

  it("hides dishes by id, keeps a same-named dish, drops a section left empty, and applies to scheduled menus", async () => {
    const { withoutSoldOut, menuDishes } = await import("./hosted");
    const out = withoutSoldOut(menu, new Set(["ld", "xd", "bd"]));
    expect(out.sections.map((s) => [s.name, s.dishes.map((d) => d.id)])).toEqual([["Lunch", ["twin2"]]]);
    expect(out.schedule?.variants.find((v) => v.id === "breakfast")?.sections).toEqual([]);
    expect(out.sections[0]?.dishes[0]).toEqual(twin); // the remaining dish is untouched
    expect(scheduledMenuAt(out, la("09:00")).content.sections).toEqual([]); // breakfast's only dish is sold out
    expect(withoutSoldOut(menu, new Set())).toBe(menu);
    expect(menuDishes(menu).map((d) => [d.menu, d.dish.id])).toEqual([
      ["main", "ld"],
      ["main", "twin2"],
      ["main", "xd"],
      ["breakfast", "bd"],
      ["happy", "hd"],
    ]);
  });
});
