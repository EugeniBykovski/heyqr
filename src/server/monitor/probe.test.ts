import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { classifyError, classifyStatus, isBlockedAddress, probeUrl, refuseUrl } from "./probe";

/*
 * HEY-209: the destination check's HTTP client. SSRF rules with stubbed name resolution; behaviour against a local
 * server (allowLoopback is the development-only switch that lets a check reach 127.0.0.1).
 */
describe("blocked addresses", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.10",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "240.0.0.1",
    "198.18.0.1",
    "192.0.2.5",
    "::1",
    "::",
    "fd00::1",
    "fe80::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:10.0.0.1",
    "64:ff9b::10.0.0.1",
    "2001:db8::1",
    "not-an-ip",
  ])("refuses %s", (ip) => expect(isBlockedAddress(ip)).toBe(true));

  it.each(["93.184.216.34", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111", "::ffff:93.184.216.34"])("allows public %s", (ip) =>
    expect(isBlockedAddress(ip)).toBe(false),
  );
});

describe("refused before any request", () => {
  const inconclusive = (url: string, reason: string) => expect(refuseUrl(new URL(url))).toEqual({ outcome: "inconclusive", reason });
  it("only http(s), standard ports, no credentials, no literal private addresses, no local names", () => {
    inconclusive("ftp://example.com/menu", "unsupported_scheme");
    inconclusive("https://user:pw@example.com/", "credentials");
    inconclusive("https://example.com:8443/", "unsupported_port");
    inconclusive("http://127.0.0.1/", "blocked_address");
    inconclusive("http://[::1]/", "blocked_address");
    inconclusive("http://169.254.169.254/latest/meta-data", "blocked_address");
    inconclusive("http://localhost/", "blocked_address");
    inconclusive("http://printer.local/", "blocked_address");
    expect(refuseUrl(new URL("https://example.com/menu"))).toBeNull();
    expect(refuseUrl(new URL("http://example.com:80/"))).toBeNull();
  });

  it("never requests HeyQR's counted scan links", () => {
    const isCountedScanUrl = (u: URL) => u.origin === "https://www.heyqr.me" && /^\/r\/[^/]+$/.test(u.pathname);
    expect(refuseUrl(new URL("https://www.heyqr.me/r/aB3dE5g"), { isCountedScanUrl })).toEqual({
      outcome: "inconclusive",
      reason: "heyqr_short_link",
    });
    expect(refuseUrl(new URL("https://www.heyqr.me/p/aB3dE5g"), { isCountedScanUrl })).toBeNull();
  });

  it("a public name that resolves to a private address is refused, whatever else it resolves to", async () => {
    const lookup = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ];
    expect(await probeUrl("https://rebind.example/", { lookup })).toMatchObject({ outcome: "inconclusive", reason: "blocked_address" });
  });

  it("an unknown name is a failure (the guest's phone can't find it either); a temporary resolver error isn't", async () => {
    const missing = async () => {
      throw Object.assign(new Error("nx"), { code: "ENOTFOUND" });
    };
    const flaky = async () => {
      throw Object.assign(new Error("again"), { code: "EAI_AGAIN" });
    };
    expect(await probeUrl("https://gone.example/", { lookup: missing })).toMatchObject({ outcome: "fail", reason: "dns" });
    expect(await probeUrl("https://flaky.example/", { lookup: flaky })).toMatchObject({ outcome: "inconclusive", reason: "dns_temporary" });
  });
});

describe("classification", () => {
  it("reads statuses: 2xx ok; 404/410/5xx fail; blocked, rate-limited and other 4xx inconclusive", () => {
    expect(classifyStatus(200, {}).outcome).toBe("ok");
    expect(classifyStatus(204, {}).outcome).toBe("ok");
    expect(classifyStatus(404, {})).toEqual({ outcome: "fail", reason: "http_404" });
    expect(classifyStatus(410, {}).outcome).toBe("fail");
    expect(classifyStatus(500, {}).outcome).toBe("fail");
    expect(classifyStatus(502, {}).outcome).toBe("fail");
    expect(classifyStatus(503, {}).outcome).toBe("fail");
    expect(classifyStatus(503, { "retry-after": "120" })).toEqual({ outcome: "inconclusive", reason: "rate_limited" });
    expect(classifyStatus(429, {})).toEqual({ outcome: "inconclusive", reason: "rate_limited" });
    expect(classifyStatus(403, {})).toEqual({ outcome: "inconclusive", reason: "blocked" });
    expect(classifyStatus(401, {}).outcome).toBe("inconclusive");
    expect(classifyStatus(503, { "cf-mitigated": "challenge" }).outcome).toBe("inconclusive");
    expect(classifyStatus(405, {}).outcome).toBe("inconclusive");
  });

  it("reads errors: refused, reset, timeout, TLS fail; our own network inconclusive", () => {
    const e = (code: string) => Object.assign(new Error(code), { code });
    expect(classifyError(e("ECONNREFUSED")).outcome).toBe("fail");
    expect(classifyError(e("CERT_HAS_EXPIRED"))).toEqual({ outcome: "fail", reason: "tls" });
    expect(classifyError(e("ERR_TLS_CERT_ALTNAME_INVALID")).reason).toBe("tls");
    expect(classifyError(e("ENETUNREACH"))).toEqual({ outcome: "inconclusive", reason: "network" });
    expect(classifyError(new Error("??")).outcome).toBe("inconclusive");
  });
});

describe("against a local server (development switch)", () => {
  let server: http.Server;
  let base = "";
  const hits: string[] = [];
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      hits.push(req.url ?? "");
      const u = req.url ?? "/";
      if (u === "/ok") return res.writeHead(200, { "content-type": "text/html" }).end("<h1>menu</h1>");
      if (u === "/gone") return res.writeHead(404).end("missing");
      if (u === "/boom") return res.writeHead(500).end();
      if (u === "/busy") return res.writeHead(429).end();
      if (u.startsWith("/hop/")) {
        const n = Number(u.split("/")[2]);
        return res.writeHead(302, { location: n > 0 ? `/hop/${n - 1}` : "/ok" }).end();
      }
      if (u === "/loop") return res.writeHead(301, { location: "/loop" }).end();
      if (u === "/to-private") return res.writeHead(302, { location: "http://10.0.0.1/admin" }).end();
      if (u === "/to-metadata") return res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" }).end();
      if (u === "/to-heyqr") return res.writeHead(302, { location: "https://www.heyqr.me/r/aB3dE5g" }).end();
      if (u === "/to-ftp") return res.writeHead(302, { location: "ftp://example.com/" }).end();
      if (u === "/slow") return setTimeout(() => res.writeHead(200).end("late"), 1500);
      if (u === "/huge") {
        res.writeHead(200, { "content-type": "text/plain" });
        const chunk = Buffer.alloc(16 * 1024, 120);
        const write = () => {
          if (res.write(chunk)) setImmediate(write);
        };
        write();
        return;
      }
      res.writeHead(400).end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const dev = { allowLoopback: true, isCountedScanUrl: (u: URL) => u.hostname === "www.heyqr.me" && u.pathname.startsWith("/r/") };

  it("without the development switch, the local server is never reached", async () => {
    const before = hits.length;
    expect(await probeUrl(`${base}/ok`)).toMatchObject({ outcome: "inconclusive" });
    expect(hits.length).toBe(before);
  });

  it("ok, missing, server error and rate-limited answers", async () => {
    expect(await probeUrl(`${base}/ok`, dev)).toMatchObject({ outcome: "ok", httpStatus: 200 });
    expect(await probeUrl(`${base}/gone`, dev)).toMatchObject({ outcome: "fail", reason: "http_404", httpStatus: 404 });
    expect(await probeUrl(`${base}/boom`, dev)).toMatchObject({ outcome: "fail", httpStatus: 500 });
    expect(await probeUrl(`${base}/busy`, dev)).toMatchObject({ outcome: "inconclusive", reason: "rate_limited" });
  });

  it("follows up to 5 redirects to a 2xx; more, or a loop, is a failure", async () => {
    expect(await probeUrl(`${base}/hop/4`, dev)).toMatchObject({ outcome: "ok" });
    expect(await probeUrl(`${base}/hop/5`, dev)).toMatchObject({ outcome: "fail", reason: "too_many_redirects" });
    expect(await probeUrl(`${base}/loop`, dev)).toMatchObject({ outcome: "fail", reason: "too_many_redirects" });
  });

  it("checks every redirect target: private networks, cloud metadata, other schemes and HeyQR scan links are never requested", async () => {
    expect(await probeUrl(`${base}/to-private`, dev)).toMatchObject({ outcome: "inconclusive", reason: "blocked_address" });
    expect(await probeUrl(`${base}/to-metadata`, dev)).toMatchObject({ outcome: "inconclusive", reason: "blocked_address" });
    expect(await probeUrl(`${base}/to-ftp`, dev)).toMatchObject({ outcome: "inconclusive", reason: "unsupported_scheme" });
    expect(await probeUrl(`${base}/to-heyqr`, dev)).toMatchObject({ outcome: "inconclusive", reason: "heyqr_short_link" });
  });

  it("bounds time and bytes", async () => {
    const slow = await probeUrl(`${base}/slow`, { ...dev, timeoutMs: 300 });
    expect(slow).toMatchObject({ outcome: "fail", reason: "timeout" });
    expect(slow.durationMs).toBeLessThan(1000);
    const huge = await probeUrl(`${base}/huge`, { ...dev, maxBytes: 32 * 1024 });
    expect(huge).toMatchObject({ outcome: "ok", httpStatus: 200 });
  });

  it("a closed port is a failure the guest would see too", async () => {
    const closed = http.createServer();
    await new Promise<void>((r) => closed.listen(0, "127.0.0.1", r));
    const port = (closed.address() as AddressInfo).port;
    await new Promise<void>((r) => closed.close(() => r()));
    expect(await probeUrl(`http://127.0.0.1:${port}/`, dev)).toMatchObject({ outcome: "fail", reason: "refused" });
  });
});
