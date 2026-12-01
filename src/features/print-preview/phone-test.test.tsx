// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "../../../messages/en.json";
import { DEFAULT_PRINT_SETTINGS } from "@/entities/qr";
import { PhoneTestCard } from "./phone-test-card";
import { PhoneTestPage } from "./phone-test-page";

/*
 * HEY-208 "Test on your phone": the Print Preview card follows its attempt (waiting → phone connected → result), stops
 * polling on a result, and shows a result as out of date once the preview's size changes. The phone page only reports
 * that it opened; the test is answered by its buttons alone.
 */
const specimen = {
  revision: "2026-12-01T10:00:00.000Z",
  finished: { width: 100, height: 140 },
  qrMm: 41,
  scale: 1,
  testModules: 29,
  printModules: 29,
  moduleMm: 1.11,
  destination: "https://littlefern.coffee/menu",
  destinationKind: "dynamic" as const,
};
const started = {
  id: "att1",
  key: "k".repeat(32),
  token: "tok123456789",
  testUrl: "https://hqr.to/t/tok123456789",
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  svg: '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="140mm" viewBox="0 0 100 140"></svg>',
  specimen,
};
const polled = (status: string, extra: Record<string, unknown> = {}) => ({
  status,
  device: "iPhone · Safari",
  problem: null,
  expiresAt: started.expiresAt,
  answeredAt: status === "passed" ? new Date().toISOString() : null,
  changed: { revision: false, destination: false },
  specimen,
  ...extra,
});

const wrap = (node: React.ReactNode) => (
  <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
    {node}
  </NextIntlClientProvider>
);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("PhoneTestCard (HEY-208)", () => {
  const card = (finished = { width: 100, height: 140 }) => (
    <PhoneTestCard
      offer={{ available: true, destination: specimen.destination, last: null }}
      sample={false}
      layoutId="l1"
      settings={DEFAULT_PRINT_SETTINGS}
      finished={finished}
      layoutName="Table tent"
    />
  );

  it("is offered before purchase, then waits with the test code, destination, size and a countdown; follows the phone to a pass", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const answers = [polled("waiting"), polled("scanned"), polled("passed")];
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (url === "/api/phone-test") return Response.json(started);
        return Response.json(answers.shift() ?? polled("passed"));
      }),
    );
    const { rerender } = render(wrap(card()));
    expect(screen.getByText("Free · available before you buy")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Test on your phone" })));
    expect(await screen.findByText("Scan this with your phone camera")).toBeTruthy();
    expect(screen.getByRole("timer").textContent).toMatch(/Expires in (9:59|10:00)/);
    expect(screen.getByRole("img", { name: "Test QR code" })).toBeTruthy();
    expect(document.body.textContent).toContain("littlefern.coffee/menu");
    expect(document.body.textContent).toContain("Table tent · 100 × 140 mm");
    // Focus stays in the card after its button is replaced.
    await act(async () => vi.advanceTimersByTimeAsync(50));
    expect(document.activeElement?.id).toBe("pt-title");

    await act(async () => vi.advanceTimersByTimeAsync(2100));
    await act(async () => vi.advanceTimersByTimeAsync(2100));
    expect(await screen.findByText("iPhone · Safari opened the test code. Confirm on the phone that the right page opened.")).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(2100));
    expect((await screen.findAllByText("Scan verified on a real phone")).length).toBeGreaterThan(0);
    const polls = calls.filter((c) => c.startsWith("GET /api/phone-test/att1")).length;
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    // No more polling after the result.
    expect(calls.filter((c) => c.startsWith("GET /api/phone-test/att1")).length).toBe(polls);
    expect(calls.some((c) => c.startsWith("POST /api/phone-test"))).toBe(true);

    // A size change makes the passed result out of date for this preview.
    rerender(wrap(card({ width: 150, height: 210 })));
    expect((await screen.findAllByText("The test is out of date")).length).toBeGreaterThan(0);
    expect(document.body.textContent).toContain("You changed the size to 150 × 210 mm since.");
    expect(screen.getByRole("button", { name: "Test this version" })).toBeTruthy();
  });

  it("shows an expired code and offers a new one; polling stops", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const soon = { ...started, expiresAt: new Date(Date.now() + 3_000).toISOString() };
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        if (url === "/api/phone-test") return Response.json(soon);
        return Response.json(polled("waiting", { expiresAt: soon.expiresAt }));
      }),
    );
    render(wrap(card()));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Test on your phone" })));
    await act(async () => vi.advanceTimersByTimeAsync(4_000));
    expect((await screen.findAllByText("The test code expired")).length).toBeGreaterThan(0);
    // One final poll at expiry (a late answer still counts), then none.
    await act(async () => vi.advanceTimersByTimeAsync(2_500));
    const n = calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(calls.length).toBe(n);
    expect(screen.getByRole("button", { name: "Get a new test code" })).toBeTruthy();
  });

  it("explains when a code holds no web page", () => {
    render(
      wrap(
        <PhoneTestCard
          offer={{ available: false, reason: "not_web" }}
          sample={false}
          layoutId="l1"
          settings={DEFAULT_PRINT_SETTINGS}
          finished={{ width: 50, height: 62 }}
          layoutName="Sticker"
        />,
      ),
    );
    expect(document.body.textContent).toContain("Phone tests check codes that open a web page.");
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("PhoneTestPage (HEY-208)", () => {
  const view = {
    status: "waiting" as const,
    destination: "https://littlefern.coffee/menu",
    destinationKind: "dynamic",
    layoutName: "Table tent",
    finished: { width: 100, height: 140 },
    sample: false,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  };

  it("reports that it opened, links the destination in a new tab, and answers only on a button", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { action: string };
        bodies.push(body);
        return Response.json({ status: body.action === "seen" ? "scanned" : "passed" });
      }),
    );
    render(wrap(<PhoneTestPage token="tok123456789" view={view} />));
    await act(async () => {});
    expect(bodies).toEqual([{ action: "seen" }]);
    const open = screen.getByRole("link", { name: /Open the page/ });
    expect(open.getAttribute("href")).toBe("https://littlefern.coffee/menu");
    expect(open.getAttribute("target")).toBe("_blank");
    fireEvent.click(open);
    // Opening the page isn't an answer.
    expect(bodies).toHaveLength(1);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes, the right page opened" })));
    expect(bodies[1]).toEqual({ action: "answer", result: "passed" });
    expect(await screen.findByRole("heading", { name: "Good scan!" })).toBeTruthy();
  });

  it("an unknown or expired link says so and sends nothing", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(wrap(<PhoneTestPage token="nope" view={{ ...view, status: "expired" }} />));
    expect(screen.getByRole("heading", { name: "This test code has expired" })).toBeTruthy();
    cleanup();
    render(wrap(<PhoneTestPage token="nope" view={null} />));
    expect(screen.getByRole("heading", { name: "This test link doesn't work" })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
