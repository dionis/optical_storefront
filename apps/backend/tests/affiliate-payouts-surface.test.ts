import { makeFakeContainer, makeFakeSellerService } from "./helpers/affiliate-fake";
import { makeFakeStripe } from "./helpers/payout-fakes";

jest.mock("../src/lib/audit", () => ({ recordAudit: jest.fn(async () => undefined) }));
jest.mock("../src/lib/staff-code", () => ({ takenCodes: jest.fn() }));
jest.mock("../src/lib/store-settings", () => ({ resolveStoreSettings: jest.fn(async () => ({ admin_notification_emails: [] })) }));
jest.mock("../src/lib/store-cost-toggle", () => ({ loadDefaultCommissionPct: jest.fn(async () => 7) }));

import { buildAffiliateStatement } from "../src/lib/affiliate-statement";
import { isAllowedForRestrictedRole } from "../src/lib/staff-roles";
import { parseSettingsPatch, payoutLimitsProblem } from "../src/lib/affiliates";
import { runPayouts } from "../src/lib/affiliate-payout-data";
import { classifyStripeError, StripeSignatureError } from "../src/lib/affiliate-stripe";

describe("F19 statement block", () => {
  const promoters = [{ id: "s1", name: "Ana", code: "ANA1", pct: 10 }, { id: "s2", name: "Beto", code: "BET2", pct: 10 }];
  const ledger = [
    { seller_id: null, seller_code: "ANA1", net_sales: 1000, pct: 10, commission: 100 },
    { seller_id: null, seller_code: "BET2", net_sales: 500, pct: 10, commission: 50.5 },
    { seller_id: "usr_1", seller_code: "ANA1", net_sales: 900, pct: 5, commission: 45 },
    { seller_id: null, seller_code: "ZZZZ", net_sales: 100, pct: 5, commission: 5 },
  ];
  const sales = [{ code: "ANA1", day: "2026-11-10", cents: 10000 }, { code: "BET2", day: "2026-11-12", cents: 5050 }, { code: "ANA1", day: "2026-10-01", cents: 2000 }];
  const payouts = [
    { seller_id: "s1", status: "paid", amount_cents: 2000, paid_day: "2026-11-05", failed_day: null },
    { seller_id: "s1", status: "paid", amount_cents: 3000, paid_day: "2026-12-02", failed_day: null },
    { seller_id: "s2", status: "failed", amount_cents: 4000, paid_day: null, failed_day: "2026-11-20" },
  ];
  it("sums per affiliate to the cent and keeps failed apart from paid", () => {
    const b = buildAffiliateStatement({ from: "2026-11", to: "2026-11", promoters, ledger, payouts, sales });
    expect(b.accrued_cents).toBe(15050);
    expect(b.rows.reduce((a, r) => a + r.accrued_cents, 0)).toBe(b.accrued_cents);
    expect(b.paid_cents).toBe(2000);
    expect(b.failed_cents).toBe(4000);
    expect(b.open_failed).toBe(1);
    expect(b.pending_cents).toBe(10000 + 2000 - 2000 + 5050);
    expect(b.check.ok).toBe(true);
    expect(b.accrued).toBe(150.5);
  });
  it("without the independent sales it says so and does not invent a pending amount", () => {
    const b = buildAffiliateStatement({ from: "2026-11", to: "2026-11", promoters, ledger, payouts, sales: null });
    expect(b.pending_cents).toBe(0);
    expect(b.notes).toContain("pending_unavailable");
    expect(b.check.independent_cents).toBeNull();
  });
  it("flags a difference between the ledger and the independent read", () => {
    const b = buildAffiliateStatement({ from: "2026-11", to: "2026-11", promoters, ledger, payouts, sales: [{ code: "ANA1", day: "2026-11-10", cents: 5000 }] });
    expect(b.check.ok).toBe(false);
  });
});

describe("F19 permissions", () => {
  it("payout routes need payments.manage, not referrals.manage", () => {
    for (const [m, p] of [["GET", "/admin/referrals/payouts"], ["POST", "/admin/referrals/payouts/run"], ["GET", "/admin/referrals/payouts/preview"], ["POST", "/admin/referrals/payouts/rpo_1/retry"], ["POST", "/admin/referrals/payouts/rpo_1/resolve"]] as const) {
      expect(isAllowedForRestrictedRole(m, p, ["referrals.manage"])).toBe(false);
      expect(isAllowedForRestrictedRole(m, p, ["payments.manage"])).toBe(true);
    }
  });
});

describe("F19 settings validation", () => {
  it("accepts the payout keys and rejects bad ones", () => {
    expect(parseSettingsPatch({ auto_payouts_enabled: true, payout_hold_days: 14, payout_min_cents: 3000, max_per_payout_cents: 40000, max_per_day_cents: 90000 })).toHaveProperty("patch");
    expect(parseSettingsPatch({ payout_hold_days: -1 })).toHaveProperty("reason");
    expect(parseSettingsPatch({ payout_min_cents: 12.5 })).toHaveProperty("reason");
    expect(parseSettingsPatch({ payout_notify_emails: ["nope"] })).toHaveProperty("reason");
  });
  it("ceilings must be consistent", () => {
    expect(payoutLimitsProblem({ payout_min_cents: 100, max_per_payout_cents: 50, max_per_day_cents: 500 })).toBe("limits_inconsistent");
    expect(payoutLimitsProblem({ payout_min_cents: 100, max_per_payout_cents: 500, max_per_day_cents: 400 })).toBe("limits_inconsistent");
    expect(payoutLimitsProblem({ payout_min_cents: 100, max_per_payout_cents: 500, max_per_day_cents: 500 })).toBeNull();
  });
});

describe("F19 runPayouts gates", () => {
  it("with auto payouts off the automatic run never calls Stripe", async () => {
    const svc = makeFakeSellerService();
    svc.settings.push({ id: "aff_1", auto_payouts_enabled: false });
    const { container } = makeFakeContainer(svc);
    const stripe = makeFakeStripe();
    const r = await runPayouts(container, { trigger: "auto", mode: "scheduled", actorId: null, retryFailed: true } as never, stripe);
    expect(r.status).toBe("disabled");
    expect(stripe.calls).toHaveLength(0);
  });
  it("a manual run with auto off needs the owner's confirmation", async () => {
    const svc = makeFakeSellerService();
    svc.settings.push({ id: "aff_1", auto_payouts_enabled: false });
    const { container } = makeFakeContainer(svc);
    const stripe = makeFakeStripe();
    const r = await runPayouts(container, { trigger: "manual", mode: "now", actorId: "u1" } as never, stripe);
    expect(r.status).toBe("needs_confirm");
    expect(stripe.calls).toHaveLength(0);
  });
  it("without Stripe configured nothing runs", async () => {
    const svc = makeFakeSellerService();
    const { container } = makeFakeContainer(svc);
    const r = await runPayouts(container, { trigger: "auto", mode: "scheduled", actorId: null } as never, null);
    expect(r.status).toBe("not_configured");
  });
});

describe("F19 webhook signature", () => {
  it("the fake verifier rejects a bad signature and the real classifier never reads messages", () => {
    const stripe = makeFakeStripe();
    expect(() => stripe.constructEvent("{}", "bad")).toThrow(StripeSignatureError);
    expect(classifyStripeError({ message: "acct_123 has insufficient funds" })).toBe("unknown");
  });
});
