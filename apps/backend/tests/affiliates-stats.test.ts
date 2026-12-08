/**
 * F18 · stats by channel: Σ channels = the promoter's totals to the cent, per promoter and over everyone.
 */
import { makeFakeContainer, makeFakeSellerService } from "./helpers/affiliate-fake";

jest.mock("../src/lib/sales-analytics", () => ({ sellerFactOrders: jest.fn(), referralSourcesByOrder: jest.fn() }));
jest.mock("../src/lib/referral-visits", () => ({ ...jest.requireActual("../src/lib/referral-visits"), visitStatsBySeller: jest.fn() }));
jest.mock("../src/lib/referral-payouts", () => ({ ...jest.requireActual("../src/lib/referral-payouts"), listPayoutsBySellers: jest.fn() }));

import { sellerFactOrders, referralSourcesByOrder } from "../src/lib/sales-analytics";
import { visitStatsBySeller } from "../src/lib/referral-visits";
import { listPayoutsBySellers } from "../src/lib/referral-payouts";
import { channelBreakdown, mergeChannelRows, promoterStats, type StatOrder } from "../src/lib/sellers";

process.env.SELLER_LINK_SECRET = "test-secret";

const order = (id: string, code: string, lines: number[], tax: number, source: string | null, at = "2026-12-03T15:00:00Z"): { fact: Record<string, unknown>; src: string | null } => {
  const net = lines.reduce((s, v) => s + v, 0);
  return {
    fact: { order_id: id, channel: "web", seller_id: null, seller_code: code, sold_at: at, sold_date_local: at.slice(0, 10), total: (net + tax * 100) / 100, tax, units: lines.length, net_cents_lines: lines },
    src: source,
  };
};

describe("channelBreakdown", () => {
  const so = (total: number, lines: number[], seller_source: string | null, tax = 0): StatOrder => ({ id: "x", total, tax_total: tax, net_cents_lines: lines, seller_source, terminal: null, channel: "web", created_at: "2026-12-03T15:00:00Z" });

  it("groups by canonical channel and sums money in cents (per-line rounding)", () => {
    // two nets of $71.33 at 8 % = 5.71 + 5.71 = 11.42 (not 11.41): the same arithmetic as the promoter's total
    const rows = channelBreakdown([so(71.33, [7133], "fb"), so(71.33, [7133], "facebook"), so(33.33, [3333, 3334], "tt")], 8, [
      { source: "facebook", visits: 10, unique_visitors: 8 },
      { source: "instagram", visits: 4, unique_visitors: 4 },
    ]);
    const by = Object.fromEntries(rows.map((r) => [r.channel, r]));
    expect(by.facebook).toMatchObject({ orders: 2, revenue: 142.66, commission: 11.42, visits: 10, unique_visitors: 8, conversion_pct: 25 });
    expect(by.tiktok).toMatchObject({ orders: 1, revenue: 33.33, visits: 0, conversion_pct: 0 });
    expect(by.instagram).toMatchObject({ orders: 0, revenue: 0, commission: 0, visits: 4 });
    expect(rows.map((r) => r.channel)).toEqual(["facebook", "tiktok", "instagram"]); // revenue desc, then visits
  });

  it("orders without a channel are `link`; unknown ones `other`; terminal orders count for nobody", () => {
    const rows = channelBreakdown([so(10, [1000], null), so(20, [2000], "snapchat"), { ...so(99, [9900], "tiktok"), terminal: "canceled" }], 10);
    expect(rows.map((r) => [r.channel, r.orders])).toEqual([["other", 1], ["link", 1]]);
  });

  it("mergeChannelRows adds rows of several promoters", () => {
    const a = channelBreakdown([so(10.1, [1010], "tiktok")], 10, [{ source: "tiktok", visits: 3, unique_visitors: 2 }]);
    const b = channelBreakdown([so(5.05, [505], "tiktok"), so(1, [100], "x")], 10, [{ source: "tiktok", visits: 1, unique_visitors: 1 }]);
    const all = mergeChannelRows([a, b]);
    expect(all.find((r) => r.channel === "tiktok")).toMatchObject({ orders: 2, revenue: 15.15, visits: 4, unique_visitors: 3, conversion_pct: 66.7 });
    expect(all.find((r) => r.channel === "x")).toMatchObject({ orders: 1, revenue: 1 });
  });
});

describe("promoterStats by channel", () => {
  it("Σ by_channel = the promoter's totals to the cent; global `channels` = Σ over promoters = totals", async () => {
    const svc = makeFakeSellerService();
    await svc.createSellers({ kind: "promoter", name: "Flor", code: "FLOR", commission_pct: 8, email: "f@x.com" });
    await svc.createSellers({ kind: "promoter", name: "Rosa", code: "ROSA", commission_pct: 12.5, email: "r@x.com" });
    const { container } = makeFakeContainer(svc);
    const orders = [
      order("o1", "FLOR", [7133], 5.67, "fb"),
      order("o2", "FLOR", [7133], 5.67, "facebook"),
      order("o3", "FLOR", [3333, 3334], 2.5, "tt"),
      order("o4", "FLOR", [1999], 1.4, null),
      order("o5", "ROSA", [4501, 999], 3.1, "youtube"),
      order("o6", "ROSA", [4501], 3.1, "yt"),
      order("o7", "ROSA", [12345], 8.1, "snapchat"),
      order("o8", "NONE", [5000], 0, "tiktok"), // not a promoter: unattributed
    ];
    (sellerFactOrders as jest.Mock).mockResolvedValue({ orders: orders.map((o) => o.fact), truncated: false });
    (referralSourcesByOrder as jest.Mock).mockResolvedValue(new Map(orders.filter((o) => o.src).map((o) => [o.fact["order_id"], o.src])));
    const flor = svc.rows.find((r) => r["code"] === "FLOR")!;
    const rosa = svc.rows.find((r) => r["code"] === "ROSA")!;
    (visitStatsBySeller as jest.Mock).mockResolvedValue(
      new Map([
        [flor["id"], { visits: 14, unique_visitors: 12, visits_by_source: [{ source: "facebook", visits: 9, unique_visitors: 8 }, { source: "tiktok", visits: 5, unique_visitors: 4 }] }],
        [rosa["id"], { visits: 3, unique_visitors: 3, visits_by_source: [{ source: "youtube", visits: 3, unique_visitors: 3 }] }],
      ])
    );
    (listPayoutsBySellers as jest.Mock).mockResolvedValue(new Map());

    const stats = await promoterStats(container, { from: "2026-12-01", to: "2026-12-07" });
    const cents = (n: number) => Math.round(n * 100);
    let totOrders = 0;
    let totRev = 0;
    let totCom = 0;
    for (const p of stats.promoters) {
      expect(p.by_channel.length).toBeGreaterThan(0);
      expect(p.by_channel.reduce((s, c) => s + c.orders, 0)).toBe(p.orders);
      expect(p.by_channel.reduce((s, c) => s + cents(c.revenue), 0)).toBe(cents(p.revenue));
      expect(p.by_channel.reduce((s, c) => s + cents(c.commission), 0)).toBe(cents(p.commission));
      expect(p.by_channel.reduce((s, c) => s + c.visits, 0)).toBe(p.visits);
      totOrders += p.orders;
      totRev += cents(p.revenue);
      totCom += cents(p.commission);
    }
    const flr = stats.promoters.find((p) => p.code === "FLOR")!;
    expect(flr.orders).toBe(4);
    expect(cents(flr.commission)).toBe(1142 + 534 + 160); // facebook 2 x 5.71, tiktok 2.67 + 2.67, link 1.60
    expect(flr.by_channel.map((c) => c.channel).sort()).toEqual(["facebook", "link", "tiktok"]);
    expect(stats.promoters.find((p) => p.code === "ROSA")!.by_channel.map((c) => c.channel).sort()).toEqual(["other", "youtube"]);

    expect(stats.channels.reduce((s, c) => s + c.orders, 0)).toBe(totOrders);
    expect(stats.channels.reduce((s, c) => s + cents(c.revenue), 0)).toBe(totRev);
    expect(stats.channels.reduce((s, c) => s + cents(c.commission), 0)).toBe(totCom);
    expect(stats.channels.reduce((s, c) => s + c.orders, 0)).toBe(stats.totals.orders);
    expect(totRev).toBe(cents(stats.totals.revenue));
    expect(totCom).toBe(cents(stats.totals.commission));
    expect(stats.channels.reduce((s, c) => s + c.visits, 0)).toBe(stats.totals.visits);
    expect(stats.unattributed.orders).toBe(1);
    // what was there before is still there
    expect(stats.sources).toBeDefined();
    expect(stats.promoters[0]).toHaveProperty("visits_by_source");
  });
});
