import {
  conversionRatePct,
  hashVisitor,
  sanitizeLandingPath,
  sanitizeReferrerHost,
  sanitizeSessionKey,
} from "../src/lib/referral-visits";
import { parseAttributionDays } from "../src/lib/sellers";

describe("referral-visits pure helpers", () => {
  it("hashes visitor deterministically per day without leaking IP", () => {
    const h1 = hashVisitor("203.0.113.10", "Mozilla/5.0", "2026-11-30", "sec");
    const h2 = hashVisitor("203.0.113.10", "Mozilla/5.0", "2026-11-30", "sec");
    const hNextDay = hashVisitor("203.0.113.10", "Mozilla/5.0", "2026-12-01", "sec");
    expect(h1).toHaveLength(32);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(hNextDay);
    expect(h1).not.toContain("203.0.113");
  });

  it("sanitizes session keys, landing paths, and referrer hosts", () => {
    expect(sanitizeSessionKey("abc12345-xyz")).toBe("abc12345-xyz");
    expect(sanitizeSessionKey("short")).toBeNull();
    expect(sanitizeSessionKey("bad key!")).toBeNull();

    expect(sanitizeLandingPath("/catalogo?ref=ANA#top")).toBe("/catalogo");
    expect(sanitizeLandingPath("producto/rx1?src=tiktok")).toBe("/producto/rx1");
    expect(sanitizeLandingPath("")).toBeNull();

    expect(sanitizeReferrerHost("https://l.instagram.com/something?x=1")).toBe("l.instagram.com");
    expect(sanitizeReferrerHost("www.tiktok.com")).toBe("www.tiktok.com");
    expect(sanitizeReferrerHost("")).toBeNull();
  });

  it("computes conversion rate percentage cleanly", () => {
    expect(conversionRatePct(3, 100)).toBe(3);
    expect(conversionRatePct(1, 3)).toBe(33.3);
    expect(conversionRatePct(5, 0)).toBe(0);
  });

  it("parses attribution_days (default 30, indefinite null, bounded 1..3650)", () => {
    expect(parseAttributionDays(undefined)).toBe(30);
    expect(parseAttributionDays(30)).toBe(30);
    expect(parseAttributionDays("60")).toBe(60);
    expect(parseAttributionDays(null)).toBeNull();
    expect(parseAttributionDays("")).toBeNull();
    expect(parseAttributionDays("indefinite")).toBeNull();
    expect(parseAttributionDays(0)).toBe("invalid");
    expect(parseAttributionDays(-5)).toBe("invalid");
    expect(parseAttributionDays(3651)).toBe("invalid");
    expect(parseAttributionDays("12.5")).toBe("invalid");
  });
});
