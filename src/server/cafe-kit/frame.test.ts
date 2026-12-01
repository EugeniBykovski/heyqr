import { describe, expect, it } from "vitest";
import { frameAllowed } from "./frame";

const app = "https://www.heyqr.me";
const page = new URL("https://littlefern.coffee/menu");

describe("menu link preview framing (HEY-211)", () => {
  it("allows a page without frame rules", () => expect(frameAllowed({}, page, app)).toBe(true));
  it("refuses X-Frame-Options DENY and SAMEORIGIN", () => {
    expect(frameAllowed({ "x-frame-options": "DENY" }, page, app)).toBe(false);
    expect(frameAllowed({ "x-frame-options": "sameorigin" }, page, app)).toBe(false);
  });
  it("reads CSP frame-ancestors: none, self and other sites refuse; * and this app allow", () => {
    expect(frameAllowed({ "content-security-policy": "default-src 'self'; frame-ancestors 'none'" }, page, app)).toBe(false);
    expect(frameAllowed({ "content-security-policy": "frame-ancestors 'self'" }, page, app)).toBe(false);
    expect(frameAllowed({ "content-security-policy": "frame-ancestors https://partner.example" }, page, app)).toBe(false);
    expect(frameAllowed({ "content-security-policy": "frame-ancestors *" }, page, app)).toBe(true);
    expect(frameAllowed({ "content-security-policy": "frame-ancestors https://*.heyqr.me" }, page, app)).toBe(true);
  });
  it("refuses a plain-http page inside the https app (mixed content)", () =>
    expect(frameAllowed({}, new URL("http://littlefern.coffee/menu"), app)).toBe(false));
});
