import { describe, expect, it } from "vitest";
import type { MonitorView } from "@/server/monitor/monitor";
import { coverageOf, monitorDisplay, reasonKey, resultKey } from "./display";

const qr = {
  model: "dynamic",
  status: "active",
  isTrial: false,
  takenDownAt: null,
  destination: "https://example.com",
  shortCode: "aB3dE5g",
};
const view = (over: Partial<MonitorView> = {}): MonitorView => ({
  status: "ok",
  failures: 0,
  lastCheckedAt: "2026-12-01T10:00:00Z",
  lastOutcome: "ok",
  nextCheckAt: "2026-12-01T10:10:00Z",
  incident: null,
  checks: [],
  ...over,
});
const closed = (closeReason: string) => ({
  open: false,
  reason: "http_404",
  httpStatus: 404,
  failingSince: "2026-12-01T08:50:00Z",
  openedAt: "2026-12-01T09:00:00Z",
  closedAt: "2026-12-01T09:40:00Z",
  closeReason,
  emailed: true,
});

describe("link monitor display (HEY-209)", () => {
  it("monitors active Dynamic website codes on a plan only", () => {
    expect(coverageOf(qr, false, true)).toBe("monitored");
    expect(coverageOf(qr, false, false)).toBe("no_plan");
    expect(coverageOf({ ...qr, status: "paused" }, false, true)).toBe("paused");
    expect(coverageOf({ ...qr, status: "draft" }, false, true)).toBe("inactive");
    expect(coverageOf({ ...qr, shortCode: null }, false, true)).toBe("inactive");
    expect(coverageOf(qr, true, true)).toBe("not_applicable");
    expect(coverageOf({ ...qr, model: "static" }, false, true)).toBe("not_applicable");
  });

  it("maps the monitor to not checked, OK, not responding, down, back up and fixed", () => {
    expect(monitorDisplay("monitored", null)?.state).toBe("pending");
    expect(monitorDisplay("monitored", view())).toMatchObject({ state: "ok", tone: "ok" });
    expect(monitorDisplay("monitored", view({ status: "failing", failures: 1 }))).toMatchObject({ state: "failing", tone: "warn" });
    expect(monitorDisplay("monitored", view({ status: "down" }))).toMatchObject({ state: "down", tone: "bad" });
    expect(monitorDisplay("monitored", view({ incident: closed("recovered") }))?.state).toBe("recovered");
    expect(monitorDisplay("monitored", view({ incident: closed("fixed") }))?.state).toBe("fixed");
    expect(monitorDisplay("monitored", view({ lastOutcome: "inconclusive" }))?.inconclusive).toBe(true);
    expect(monitorDisplay("paused", view({ status: "down" }))?.state).toBe("off_paused");
    expect(monitorDisplay("not_applicable", view())).toBeNull();
  });

  it("names results and reasons", () => {
    expect(resultKey({ outcome: "fail", httpStatus: 404, reason: "http_404" })).toEqual({ key: "http", status: 404 });
    expect(resultKey({ outcome: "inconclusive", httpStatus: 403, reason: "blocked" })).toEqual({ key: "blocked" });
    expect(resultKey({ outcome: "fail", httpStatus: null, reason: "timeout" })).toEqual({ key: "timeout" });
    expect(reasonKey("http_410")).toBe("notFound");
    expect(reasonKey("http_502")).toBe("serverError");
    expect(reasonKey("weird")).toBe("other");
  });
});
