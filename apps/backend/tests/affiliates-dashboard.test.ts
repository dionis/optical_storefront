/**
 * F18 · GET /store/seller-dashboard for a promoter: by channel, links, discount, has_password, purchases WITHOUT any buyer data;
 * and nothing secret ever leaves (no hash, no token, no recovery data).
 */
import { makeFakeContainer, makeFakeSellerService } from "./helpers/affiliate-fake";

jest.mock("../src/lib/sales-analytics", () => ({ sellerFactOrders: jest.fn(), referralSourcesByOrder: jest.fn() }));
jest.mock("../src/lib/referral-visits", () => ({ ...jest.requireActual("../src/lib/referral-visits"), visitStatsBySeller: jest.fn() }));
jest.mock("../src/lib/referral-payouts", () => ({ ...jest.requireActual("../src/lib/referral-payouts"), listSellerPayouts: jest.fn() }));
jest.mock("../src/lib/order-board", () => ({ ...jest.requireActual("../src/lib/order-board"), fetchBoardOrdersByIds: jest.fn() }));

import { GET } from "../src/api/store/seller-dashboard/route";
import { fetchBoardOrdersByIds } from "../src/lib/order-board";
import { listSellerPayouts } from "../src/lib/referral-payouts";
import { visitStatsBySeller } from "../src/lib/referral-visits";
import { referralSourcesByOrder, sellerFactOrders } from "../src/lib/sales-analytics";
import { hashPassword } from "../src/lib/affiliate-core";
import { signSellerToken } from "../src/lib/sellers";

process.env.SELLER_LINK_SECRET = "test-secret";
process.env.STOREFRONT_URL = "https://rubilens.com";

const BUYER = { name: "María Pérez Gómez", email: "maria.perez@cliente.com", phone: "+1 305 555 9999", street: "Calle Ocho 1234" };

const fact = (id: string, lines: number[], tax: number, day: string) => ({
  order_id: id, channel: "web", seller_id: null, seller_code: "FLOR", sold_at: `${day}T15:00:00.000Z`, sold_date_local: day,
  total: (lines.reduce((a, b) => a + b, 0) + tax * 100) / 100, tax, units: lines.length, net_cents_lines: lines,
});

async function call(svcSetup: (svc: ReturnType<typeof makeFakeSellerService>) => Promise<Record<string, unknown>>, query: Record<string, string> = {}) {
  const svc = makeFakeSellerService();
  const seller = await svcSetup(svc);
  const { container } = makeFakeContainer(svc);
  const token = signSellerToken(String(seller["id"]), 1);
  (sellerFactOrders as jest.Mock).mockResolvedValue({
    orders: [fact("o1", [7133], 5.67, "2026-12-03"), fact("o2", [3333, 3334], 2.5, "2026-12-04"), fact("o3", [5000], 0, "2026-11-01")],
    truncated: false,
  });
  (referralSourcesByOrder as jest.Mock).mockResolvedValue(new Map([["o1", "tiktok"], ["o2", "facebook"]]));
  (visitStatsBySeller as jest.Mock).mockResolvedValue(new Map([[seller["id"], { visits: 9, unique_visitors: 7, visits_by_source: [{ source: "tiktok", visits: 6, unique_visitors: 5 }, { source: "youtube", visits: 3, unique_visitors: 2 }] }]]));
  (listSellerPayouts as jest.Mock).mockResolvedValue([]);
  (fetchBoardOrdersByIds as jest.Mock).mockImplementation(async (_c: unknown, ids: string[]) =>
    ids.map((id, i) => ({ id, display_id: 1040 + i, currency_code: "usd", stage: "paid", terminal: null, pos_sale_number: null, customer: BUYER, shipping_address: BUYER, email: BUYER.email, phone: BUYER.phone, prescription: { od_sph: -2.5 }, items: [{ title: "Gafas", rx: "secret" }] }))
  );
  let status = 200;
  let body: any;
  const res = { status: (s: number) => { status = s; return res; }, json: (b: unknown) => { body = b; return res; }, setHeader: () => res };
  await GET({ scope: container, query: { token, from: "2026-12-01", to: "2026-12-31", ...query } } as never, res as never);
  return { status, body, seller };
}

const promoter = (over: Record<string, unknown> = {}) => async (svc: ReturnType<typeof makeFakeSellerService>) =>
  (await svc.createSellers({ kind: "promoter", name: "Flor de Cuba", email: "flor@example.com", phone: "+1 305 555 0100", code: "FLOR", commission_pct: 8, customer_discount_pct: 10, password_hash: hashPassword("clave-larga-valida"), reset_token_hash: "a".repeat(64), login_failures: 2, ...over })) as Record<string, unknown>;

describe("promoter dashboard (F18)", () => {
  it("adds by_channel, link, links_by_channel, customer_discount_pct, has_password and the purchase list", async () => {
    const { status, body } = await call(promoter());
    expect(status).toBe(200);
    expect(body.link).toBe("https://rubilens.com/r/FLOR");
    expect(body.links_by_channel.tiktok).toBe("https://rubilens.com/r/FLOR/tiktok");
    // The link discount is switched off by default: the dashboard reports what the shopper gets (0), not the stored 10.
    expect(body.customer_discount_pct).toBe(0);
    expect(body.has_password).toBe(true);
    expect(body.seller).toMatchObject({ link: "https://rubilens.com/r/FLOR", has_password: true, customer_discount_pct: 0, status: "approved" });
    const by = Object.fromEntries(body.by_channel.map((c: any) => [c.channel, c]));
    expect(by.tiktok).toMatchObject({ orders: 1, revenue: 77, visits: 6, unique_visitors: 5 });
    expect(by.facebook).toMatchObject({ orders: 1, revenue: 69.17, commission: 5.34 });
    expect(by.youtube).toMatchObject({ orders: 0, visits: 3 });
    // period totals = Σ channels (period = December only: o3 is November)
    expect(body.totals.orders).toBe(2);
    expect(body.by_channel.reduce((s: number, c: any) => s + c.orders, 0)).toBe(body.totals.orders);
    expect(Math.round(body.by_channel.reduce((s: number, c: any) => s + c.commission * 100, 0))).toBe(Math.round(body.totals.commission * 100));
    expect(body.orders).toHaveLength(2);
    expect(body.orders[0]).toMatchObject({ display_id: expect.any(Number), total: expect.any(Number), commission: expect.any(Number), channel: expect.any(String), date: expect.any(String) });
  });

  it("the purchase list carries NOTHING about the buyer: no name, email, phone, address, prescription, not even initials", async () => {
    const { body } = await call(promoter());
    const json = JSON.stringify(body);
    for (const leak of ["María", "Pérez", "Gómez", "maria.perez", "cliente.com", "555 9999", "Calle Ocho", "od_sph", "secret"]) expect(json).not.toContain(leak);
    for (const row of body.orders) {
      expect(Object.keys(row).sort()).toEqual(["channel", "commission", "created_at", "currency_code", "date", "display_id", "items", "number", "source", "stage", "terminal", "total"]);
      expect(row).not.toHaveProperty("customer");
    }
  });

  it("never exposes the password hash, the recovery token, the failure counter or the lock", async () => {
    const { body } = await call(promoter({ locked_until: new Date("2030-01-01") }));
    const json = JSON.stringify(body);
    expect(json).not.toContain("scrypt$");
    expect(json).not.toContain("a".repeat(64));
    for (const key of ["password_hash", "reset_token_hash", "reset_expires_at", "login_failures", "locked_until", "password_set_at"]) expect(json).not.toContain(key);
  });

  it("a counter seller's dashboard is unchanged (initials stay, no promoter-only keys)", async () => {
    const { body } = await call(async (svc) => (await svc.createSellers({ kind: "counter", name: "Caja", code: "FLOR", commission_pct: 5 })) as Record<string, unknown>);
    expect(body).not.toHaveProperty("by_channel");
    expect(body.orders[0].customer).toBe("M. P. G.");
  });

  it("a revoked token (token_version moved) and a pending promoter are refused", async () => {
    const r1 = await call(promoter({ token_version: 2 }));
    expect(r1.status).toBe(401);
    const r2 = await call(promoter({ status: "pending", active: false }));
    expect(r2.status).toBe(401);
  });
});
