/**
 * F18 · the pure part of the affiliate program: channels, code from a name, passwords, recovery token, lockout.
 */
import {
  AFFILIATE_CHANNELS,
  affiliateLinks,
  channelFromOrderMeta,
  deriveAffiliateCode,
  hashPassword,
  hashResetToken,
  isLocked,
  newResetToken,
  nextFailureState,
  normalizeChannel,
  parseCustomerDiscountPct,
  passwordProblem,
  resetTokenValid,
  verifyPassword,
} from "../src/lib/affiliate-core";

describe("normalizeChannel", () => {
  it("keeps the canonical channels", () => {
    for (const c of AFFILIATE_CHANNELS) expect(normalizeChannel(c)).toBe(c);
    expect(normalizeChannel("TikTok")).toBe("tiktok");
  });

  it("maps the aliases", () => {
    expect(normalizeChannel("fb")).toBe("facebook");
    expect(normalizeChannel("ig")).toBe("instagram");
    expect(normalizeChannel("tt")).toBe("tiktok");
    expect(normalizeChannel("yt")).toBe("youtube");
    expect(normalizeChannel("wa")).toBe("whatsapp");
    expect(normalizeChannel("tw")).toBe("x");
    expect(normalizeChannel("tg")).toBe("telegram");
    expect(normalizeChannel("mail")).toBe("email");
  });

  it("an unknown token is `other`; nothing is `link`", () => {
    expect(normalizeChannel("snapchat")).toBe("other");
    expect(normalizeChannel("")).toBe("link");
    expect(normalizeChannel(undefined)).toBe("link");
    expect(normalizeChannel(null, null)).toBe("link");
    expect(normalizeChannel("link")).toBe("link");
  });

  it("junk is cleaned (no injection into the stored value)", () => {
    expect(normalizeChannel("tik<script>tok")).toBe("other");
    expect(normalizeChannel("  YOUTUBE!! ")).toBe("youtube");
  });

  it("infers the network from the referrer host when no channel is given", () => {
    const cases: Array<[string, string]> = [
      ["facebook.com", "facebook"],
      ["l.facebook.com", "facebook"],
      ["instagram.com", "instagram"],
      ["l.instagram.com", "instagram"],
      ["tiktok.com", "tiktok"],
      ["youtube.com", "youtube"],
      ["youtu.be", "youtube"],
      ["t.co", "x"],
      ["x.com", "x"],
      ["twitter.com", "x"],
      ["wa.me", "whatsapp"],
      ["web.whatsapp.com", "whatsapp"],
      ["t.me", "telegram"],
    ];
    for (const [host, ch] of cases) expect(normalizeChannel(undefined, host)).toBe(ch);
    expect(normalizeChannel("link", "l.facebook.com")).toBe("facebook"); // the storefront sends src=link by default
    expect(normalizeChannel("", "https://www.youtube.com/watch")).toBe("youtube");
    expect(normalizeChannel(undefined, "WWW.TikTok.com")).toBe("tiktok");
    expect(normalizeChannel(undefined, "google.com")).toBe("link");
  });

  it("an explicit channel wins over the referrer", () => {
    expect(normalizeChannel("tiktok", "l.facebook.com")).toBe("tiktok");
    expect(normalizeChannel("snapchat", "l.facebook.com")).toBe("other");
  });

  it("channelFromOrderMeta: referral_source first, then seller_source, null when neither", () => {
    expect(channelFromOrderMeta("tt", "instagram")).toBe("tiktok");
    expect(channelFromOrderMeta(undefined, "ig")).toBe("instagram");
    expect(channelFromOrderMeta("", " ")).toBeNull();
    expect(channelFromOrderMeta(null, undefined)).toBeNull();
    expect(channelFromOrderMeta(undefined, "link")).toBe("link");
  });
});

describe("affiliateLinks", () => {
  it("one short link and one per channel", () => {
    const l = affiliateLinks("https://rubilens.com/", "FLOR");
    expect(l.link).toBe("https://rubilens.com/r/FLOR");
    expect(Object.keys(l.links_by_channel)).toEqual([...AFFILIATE_CHANNELS]);
    expect(l.links_by_channel.tiktok).toBe("https://rubilens.com/r/FLOR/tiktok");
    expect(l.links_by_channel.facebook).toBe("https://rubilens.com/r/FLOR/facebook");
  });
});

describe("deriveAffiliateCode", () => {
  it("FLOR DE CUBA → FLOR; taken → FLORC; then FLOR2, FLOR3", () => {
    expect(deriveAffiliateCode("FLOR DE CUBA")).toBe("FLOR");
    expect(deriveAffiliateCode("FLOR DE CUBA", new Set(["FLOR"]))).toBe("FLORC");
    expect(deriveAffiliateCode("FLOR DE CUBA", new Set(["FLOR", "FLORC"]))).toBe("FLOR2");
    expect(deriveAffiliateCode("FLOR DE CUBA", new Set(["FLOR", "FLORC", "FLOR2"]))).toBe("FLOR3");
  });

  it("folds accents, pads short names, bounds the length, falls back on empty", () => {
    expect(deriveAffiliateCode("María González")).toBe("MARIA");
    expect(deriveAffiliateCode("Jo")).toBe("JOX");
    expect(deriveAffiliateCode("Extraordinariamente largo")).toBe("EXTRAORDINAR");
    expect(deriveAffiliateCode("Extraordinariamente largo").length).toBeLessThanOrEqual(12);
    expect(deriveAffiliateCode("   ")).toBe("AFIL");
    expect(deriveAffiliateCode("María González", new Set(["MARIA"]))).toBe("MARIAG");
  });

  it("always 3–12 chars of A-Z0-9", () => {
    const taken = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const c = deriveAffiliateCode("Ana", taken);
      expect(c).toMatch(/^[A-Z0-9]{3,12}$/);
      expect(taken.has(c)).toBe(false);
      taken.add(c);
    }
  });
});

describe("parseCustomerDiscountPct", () => {
  it("0–50, two decimals; empty = 0; out of range = null", () => {
    expect(parseCustomerDiscountPct(undefined)).toBe(0);
    expect(parseCustomerDiscountPct("")).toBe(0);
    expect(parseCustomerDiscountPct("10%")).toBe(10);
    expect(parseCustomerDiscountPct(12.345)).toBe(12.35);
    expect(parseCustomerDiscountPct(50)).toBe(50);
    expect(parseCustomerDiscountPct(50.01)).toBeNull();
    expect(parseCustomerDiscountPct(-1)).toBeNull();
    expect(parseCustomerDiscountPct("abc")).toBeNull();
  });
});

describe("passwords (scrypt)", () => {
  it("hashes with a per-user salt and parameters inside the hash; verifies; never contains the password", () => {
    const pw = "correct horse battery";
    const a = hashPassword(pw);
    const b = hashPassword(pw);
    expect(a).not.toBe(b);
    expect(a.startsWith("scrypt$32768$8$1$")).toBe(true);
    expect(a.split("$")).toHaveLength(6);
    expect(a).not.toContain(pw);
    expect(verifyPassword(pw, a)).toBe(true);
    expect(verifyPassword(pw, b)).toBe(true);
    expect(verifyPassword("correct horse batterY", a)).toBe(false);
    expect(verifyPassword("", a)).toBe(false);
  });

  it("a malformed or foreign hash never verifies and never throws", () => {
    for (const bad of [null, undefined, "", "plain", "scrypt$x$y$z$a$b", "bcrypt$1$2$3$4$5", "scrypt$32768$8$1$$", "scrypt$99999999999$8$1$QUJD$QUJD"]) {
      expect(verifyPassword("whatever-long-pass", bad)).toBe(false);
    }
  });

  it("unicode is compared normalized", () => {
    const h = hashPassword("contraseña-ñandú-2026");
    expect(verifyPassword("contraseña-ñandú-2026".normalize("NFD"), h)).toBe(true);
  });

  it("passwordProblem: 10–128, not the email, not the name", () => {
    expect(passwordProblem("short")).toBe("password_too_short");
    expect(passwordProblem("a".repeat(129))).toBe("password_too_long");
    expect(passwordProblem("a".repeat(128))).toBeNull();
    expect(passwordProblem("a".repeat(10))).toBeNull();
    expect(passwordProblem("Ana@Example.com", { email: "ana@example.com" })).toBe("password_same_as_email");
    expect(passwordProblem("flor de cuba", { name: "Flor De Cuba" })).toBe("password_same_as_name");
    expect(passwordProblem(12345678901 as unknown as string)).toBe("password_invalid");
  });
});

describe("recovery token", () => {
  it("32 random bytes; only the SHA-256 is kept; valid for the hour, once expired never", () => {
    const { token, hash } = newResetToken();
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(hash).toBe(hashResetToken(token));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token);
    const now = new Date("2026-12-07T12:00:00Z");
    const exp = new Date(now.getTime() + 3600_000);
    expect(resetTokenValid(token, hash, exp, now)).toBe(true);
    expect(resetTokenValid(token, hash, exp, new Date(exp.getTime() - 1))).toBe(true);
    expect(resetTokenValid(token, hash, exp, exp)).toBe(false);
    expect(resetTokenValid(token + "x", hash, exp, now)).toBe(false);
    expect(resetTokenValid(token, null, exp, now)).toBe(false);
    expect(resetTokenValid(token, hash, null, now)).toBe(false);
    expect(newResetToken().token).not.toBe(token);
  });
});

describe("lockout", () => {
  it("the 5th consecutive failure locks for 15 minutes", () => {
    const now = new Date("2026-12-07T12:00:00Z");
    let f = 0;
    for (let i = 1; i <= 4; i++) {
      const s = nextFailureState(f, now);
      expect(s.locked_until).toBeNull();
      f = s.login_failures;
      expect(f).toBe(i);
    }
    const fifth = nextFailureState(f, now);
    expect(fifth.locked_until?.getTime()).toBe(now.getTime() + 15 * 60_000);
    expect(isLocked(fifth.locked_until, now)).toBe(true);
    expect(isLocked(fifth.locked_until, new Date(now.getTime() + 15 * 60_000))).toBe(false);
    expect(isLocked(null)).toBe(false);
  });
});
