import { describe, expect, it } from "vitest";
import { isPixelRoute } from "./pixel-routes";

describe("Meta Pixel routes", () => {
  it.each(["/", "/pricing", "/cafe-kit", "/privacy", "/terms", "/developers", "/developers/quickstart", "/pricing/"])(
    "counts the public page %s",
    (p) => expect(isPixelRoute(p)).toBe(true),
  );
  it.each([
    "/dashboard",
    "/dashboard/qr/Q8d3",
    "/cafe-kit/kit123/seasonal",
    "/cafe-kit/link",
    "/p/AbCdEf2",
    "/r/AbCdEf2",
    "/sign-in",
    "/print",
    "/edit/abc",
    "/create",
    "/batch",
    "/api/export/x",
  ])("never counts %s", (p) => expect(isPixelRoute(p)).toBe(false));
  it("allows campaign tags only: no checkout state, tokens or search", () => {
    expect(isPixelRoute("/pricing", "?utm_source=meta&utm_campaign=cafe&fbclid=x")).toBe(true);
    expect(isPixelRoute("/pricing", "?checkout=success")).toBe(false);
    expect(isPixelRoute("/", "?token=abc")).toBe(false);
  });
});
