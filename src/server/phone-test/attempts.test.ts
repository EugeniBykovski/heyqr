import { describe, expect, it } from "vitest";
import { deviceLabel, newSecret, sizeTestToken, statusOf, TOKEN_LENGTH } from "./attempts";

describe("phone test attempts (HEY-208)", () => {
  it("sizes the test token to the printed code's capacity, within its bounds", () => {
    expect(sizeTestToken(25, 42)).toBe(16);
    expect(sizeTestToken(25, 34)).toBe(9);
    expect(sizeTestToken(25, 33)).toBe(TOKEN_LENGTH.min);
    // Even the shortest token doesn't fit: the fallback length, and the test symbol is one version denser.
    expect(sizeTestToken(25, 32)).toBe(TOKEN_LENGTH.fallback);
  });

  it("makes url-safe random secrets of the asked length", () => {
    const a = newSecret(12);
    expect(a).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(newSecret(12)).not.toBe(a);
  });

  it("names the phone and browser from the user agent", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("iPhone · Safari");
    expect(
      deviceLabel(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("iPhone · Chrome");
    expect(
      deviceLabel("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"),
    ).toBe("Android · Chrome");
    expect(
      deviceLabel(
        "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36",
      ),
    ).toBe("Android · Samsung Internet");
    expect(deviceLabel("curl/8.7.1")).toBeNull();
    expect(deviceLabel(null)).toBeNull();
  });

  it("reads a waiting or scanned attempt past its time as expired; answers stay", () => {
    const at = new Date("2026-12-01T12:00:00Z");
    const later = new Date("2026-12-01T12:10:01Z");
    expect(statusOf({ status: "waiting", expiresAt: new Date("2026-12-01T12:10:00Z") }, at)).toBe("waiting");
    expect(statusOf({ status: "scanned", expiresAt: new Date("2026-12-01T12:10:00Z") }, later)).toBe("expired");
    expect(statusOf({ status: "passed", expiresAt: new Date("2026-12-01T12:10:00Z") }, later)).toBe("passed");
  });
});
