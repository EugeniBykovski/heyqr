import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({ env: { NEXT_PUBLIC_SHORT_LINK_BASE: "https://www.heyqr.me/r", NEXT_PUBLIC_APP_URL: "https://www.heyqr.me" } }));
vi.mock("../db", () => ({ db: {} }));
const { countedScanMatcher } = await import("./run");

describe("counted scan links (HEY-209)", () => {
  it("matches the short-link base and everything under it, nothing else", () => {
    const counted = countedScanMatcher("https://www.heyqr.me/r");
    expect(counted(new URL("https://www.heyqr.me/r/aB3dE5g"))).toBe(true);
    expect(counted(new URL("https://www.heyqr.me/r/t/token123"))).toBe(true);
    expect(counted(new URL("https://www.heyqr.me/r"))).toBe(true);
    expect(counted(new URL("https://www.heyqr.me/p/aB3dE5g"))).toBe(false);
    expect(counted(new URL("https://www.heyqr.me/rest"))).toBe(false);
    expect(counted(new URL("https://example.com/r/aB3dE5g"))).toBe(false);
  });
});
