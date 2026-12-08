/**
 * F18 · S5: the customer discount. The percentage is decided on the server; the cart only says which promoter it came through.
 * Medusa's workflows are mocked: this tests OUR decisions, not Medusa's promotion engine (see the report: not run end to end).
 */
import { makeFakeContainer, makeFakeSellerService } from "./helpers/affiliate-fake";

const runCreate = jest.fn(async (_a: unknown) => ({ result: [] }));
const runUpdate = jest.fn(async (_a: unknown) => ({ result: [] }));
const runCart = jest.fn(async (_a: unknown) => ({ result: {} }));
jest.mock("@medusajs/medusa/core-flows", () => ({
  createPromotionsWorkflow: () => ({ run: runCreate }),
  updatePromotionsWorkflow: () => ({ run: runUpdate }),
  updateCartPromotionsWorkflow: () => ({ run: runCart }),
}));
jest.mock("../src/lib/audit", () => ({ recordAudit: jest.fn() }));
jest.mock("../src/lib/staff-code", () => ({ takenCodes: jest.fn(async () => new Set()) }));
jest.mock("../src/lib/store-settings", () => ({ resolveStoreSettings: jest.fn(async () => ({ admin_notification_emails: [] })) }));

import { affiliatePromoCode, applyCartDiscount, effectiveDiscountPct, saveAffiliateSettings, syncAffiliatePromotion } from "../src/lib/affiliates";

process.env.SELLER_LINK_SECRET = "test-secret";
const CART = "cart_01ABCDEFGHJKMNPQRST";

describe("effectiveDiscountPct", () => {
  it("0 unless the feature is on, the promoter approved and active, and a discount set; capped at 50", () => {
    const on = { discount_enabled: true };
    expect(effectiveDiscountPct({ status: "approved", active: true, customer_discount_pct: 10 }, on)).toBe(10);
    expect(effectiveDiscountPct({ status: "approved", active: true, customer_discount_pct: 10 }, { discount_enabled: false })).toBe(0);
    expect(effectiveDiscountPct({ status: "pending", active: false, customer_discount_pct: 10 }, on)).toBe(0);
    expect(effectiveDiscountPct({ status: "approved", active: false, customer_discount_pct: 10 }, on)).toBe(0);
    expect(effectiveDiscountPct({ status: "rejected", active: true, customer_discount_pct: 10 }, on)).toBe(0);
    expect(effectiveDiscountPct({ status: "approved", active: true, customer_discount_pct: 0 }, on)).toBe(0);
    expect(effectiveDiscountPct({ status: "approved", active: true, customer_discount_pct: 90 }, on)).toBe(50);
    expect(effectiveDiscountPct({ status: "approved", active: true, customer_discount_pct: "x" }, on)).toBe(0);
  });
  it("internal promotion code", () => expect(affiliatePromoCode("flor")).toBe("AF-FLOR"));
});

describe("applyCartDiscount", () => {
  let svc: ReturnType<typeof makeFakeSellerService>;
  let carts: Record<string, unknown>[];
  let promos: Array<{ id: string; code: string }>;
  let container: never;

  beforeEach(async () => {
    jest.clearAllMocks();
    svc = makeFakeSellerService();
    carts = [{ id: CART, metadata: { seller_code: "FLOR" }, promotions: [] }];
    promos = [];
    await svc.createSellers({ kind: "promoter", name: "Flor", code: "FLOR", commission_pct: 8, customer_discount_pct: 10 });
    container = makeFakeContainer(svc, {
      query: { graph: async ({ filters }: { filters: { id: string } }) => ({ data: carts.filter((c) => c["id"] === filters.id) }) },
      promotion: { listPromotions: async (f: { code: string }) => promos.filter((p) => p.code === f.code) },
    }).container;
  });

  it("is OFF by default: touches nothing", async () => {
    expect(await applyCartDiscount(container, CART)).toEqual({ applied: false, discount_pct: 0, reason: "disabled" });
    expect(runCart).not.toHaveBeenCalled();
    expect(runCreate).not.toHaveBeenCalled();
  });

  describe("switched on", () => {
    beforeEach(() => saveAffiliateSettings(container, { discount_enabled: true }, "u1"));

    it("creates the AF-FLOR promotion (percentage on items, active) and adds it to the cart with the official workflow", async () => {
      const out = await applyCartDiscount(container, CART);
      expect(out).toEqual({ applied: true, discount_pct: 10, promo_code: "AF-FLOR" });
      const created = (runCreate.mock.calls[0][0] as { input: { promotionsData: any[] } }).input.promotionsData[0];
      expect(created).toMatchObject({ code: "AF-FLOR", type: "standard", status: "active", is_automatic: false, application_method: { type: "percentage", target_type: "items", value: 10 } });
      expect(runCart).toHaveBeenCalledWith({ input: expect.objectContaining({ cart_id: CART, promo_codes: ["AF-FLOR"], action: "add" }) });
    });

    it("the percentage comes from the seller row, never from the request or the cart", async () => {
      carts[0]["metadata"] = { seller_code: "FLOR", discount_pct: 50, customer_discount_pct: 50 };
      const out = await applyCartDiscount(container, CART);
      expect(out).toMatchObject({ applied: true, discount_pct: 10 });
    });

    it("already applied: no second add; existing promotion is updated, not duplicated", async () => {
      promos.push({ id: "promo_1", code: "AF-FLOR" });
      carts[0]["promotions"] = [{ code: "AF-FLOR" }];
      expect(await applyCartDiscount(container, CART)).toMatchObject({ applied: true });
      expect(runCreate).not.toHaveBeenCalled();
      expect(runUpdate).toHaveBeenCalledTimes(1);
      expect(runCart).not.toHaveBeenCalled();
    });

    it("never stacks: a cart with another promotion is left alone", async () => {
      carts[0]["promotions"] = [{ code: "VERANO10" }];
      expect(await applyCartDiscount(container, CART)).toEqual({ applied: false, discount_pct: 0, reason: "other_promotion" });
      expect(runCart).not.toHaveBeenCalled();
    });

    it("promoter without discount, inactive, or unknown: nothing applied; a leftover AF- promotion is removed when the discount went to 0", async () => {
      svc.rows[0]["customer_discount_pct"] = 0;
      carts[0]["promotions"] = [{ code: "AF-FLOR" }];
      expect(await applyCartDiscount(container, CART)).toMatchObject({ applied: false, reason: "no_discount" });
      expect(runCart).toHaveBeenCalledWith({ input: expect.objectContaining({ promo_codes: ["AF-FLOR"], action: "remove" }) });
      carts[0]["promotions"] = [];
      svc.rows[0]["customer_discount_pct"] = 10;
      svc.rows[0]["active"] = false;
      expect(await applyCartDiscount(container, CART)).toMatchObject({ applied: false, reason: "no_discount" });
      carts[0]["metadata"] = { seller_code: "NOPE" };
      expect(await applyCartDiscount(container, CART)).toMatchObject({ applied: false, reason: "unknown_code" });
      carts[0]["metadata"] = {};
      expect(await applyCartDiscount(container, CART)).toMatchObject({ applied: false, reason: "no_code" });
    });

    it("bad or unknown cart ids", async () => {
      expect(await applyCartDiscount(container, "nope")).toMatchObject({ reason: "no_cart" });
      expect(await applyCartDiscount(container, undefined)).toMatchObject({ reason: "no_cart" });
      expect(await applyCartDiscount(container, "cart_01ZZZZZZZZZZZZZZZZ")).toMatchObject({ reason: "no_cart" });
    });

    it("a failing workflow never breaks the purchase: applied false / failed", async () => {
      runCreate.mockRejectedValueOnce(new Error("boom"));
      expect(await applyCartDiscount(container, CART)).toEqual({ applied: false, discount_pct: 0, reason: "failed" });
    });

    it("sync: draft when the discount is 0, nothing created for a 0 discount", async () => {
      promos.push({ id: "promo_1", code: "AF-FLOR" });
      await syncAffiliatePromotion(container, { ...svc.rows[0], customer_discount_pct: 0 });
      expect(runUpdate).toHaveBeenCalledWith({ input: { promotionsData: [{ id: "promo_1", status: "draft" }] } });
      promos.length = 0;
      runCreate.mockClear();
      await syncAffiliatePromotion(container, { ...svc.rows[0], customer_discount_pct: 0 });
      expect(runCreate).not.toHaveBeenCalled();
    });
  });
});
