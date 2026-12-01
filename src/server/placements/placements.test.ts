import { describe, expect, it } from "vitest";
import { checkNames, MAX_NAME } from "./placements";

describe("placement names (HEY-210)", () => {
  it("trims and collapses spaces; flags empty, duplicate (any case), too long and existing names by row", () => {
    const { names, problems } = checkNames(["  Table  01 ", "", "table 01", "x".repeat(MAX_NAME + 1), "Window", "Bar"], ["bar"]);
    expect(names[0]).toBe("Table 01");
    expect(problems).toEqual([
      { index: 1, problem: "empty" },
      { index: 2, problem: "duplicate" },
      { index: 3, problem: "too_long" },
      { index: 5, problem: "exists" },
    ]);
  });

  it("counts characters, not bytes, for the length limit", () => {
    expect(checkNames(["Терраса ".repeat(5).trim()]).problems).toEqual([]);
    expect(checkNames(["ü".repeat(MAX_NAME)]).problems).toEqual([]);
  });
});
