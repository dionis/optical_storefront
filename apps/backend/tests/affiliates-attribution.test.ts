/**
 * F18 · the channel of a purchase: written once on the order, from the cart, else from the converted visit, else `link`.
 */
import { makeFakeContainer, makeFakeSellerService } from "./helpers/affiliate-fake";

jest.mock("../src/lib/referral-visits", () => ({ ...jest.requireActual("../src/lib/referral-visits"), visitSourceOfSession: jest.fn(), markVisitConverted: jest.fn(async () => undefined) }));

import { recordReferralAttribution, resolveOrderChannel } from "../src/lib/referral-attribution";
import { markVisitConverted, visitSourceOfSession } from "../src/lib/referral-visits";

process.env.SELLER_LINK_SECRET = "test-secret";

describe("resolveOrderChannel", () => {
  it("cart referral_source > cart seller_source > visit > link", () => {
    expect(resolveOrderChannel({ referral_source: "tt", seller_source: "instagram" }, "youtube")).toBe("tiktok");
    expect(resolveOrderChannel({ seller_source: "ig" }, "youtube")).toBe("instagram");
    expect(resolveOrderChannel({}, "youtube")).toBe("youtube");
    expect(resolveOrderChannel({}, null)).toBe("link");
    expect(resolveOrderChannel({ referral_source: "" }, "weird")).toBe("other");
  });
});

describe("recordReferralAttribution", () => {
  const setup = async (over: Record<string, unknown> = {}) => {
    const svc = makeFakeSellerService();
    await svc.createSellers({ kind: "promoter", name: "Flor", code: "FLOR", commission_pct: 8, ...over });
    const updates: Array<{ id: string; metadata: Record<string, unknown> }> = [];
    const { container } = makeFakeContainer(svc, { order: { updateOrders: async (rows: typeof updates) => void updates.push(...rows) } });
    return { container, updates };
  };

  beforeEach(() => jest.clearAllMocks());

  it("writes the cart's channel and the commission snapshot on the order and marks the visit converted", async () => {
    const { container, updates } = await setup();
    const out = await recordReferralAttribution(container, { id: "order_1", metadata: { seller_code: "FLOR", referral_source: "tt", referral_session_key: "sess-12345678" } });
    expect(out).toEqual({ channel: "tiktok", wrote: true });
    expect(updates[0].metadata).toMatchObject({ seller_code: "FLOR", seller_source: "tiktok", seller_commission_pct_snapshot: 8, referral_source: "tt" });
    expect(visitSourceOfSession).not.toHaveBeenCalled(); // the cart already said
    expect(markVisitConverted).toHaveBeenCalledWith(container, "sess-12345678", "FLOR", "order_1");
  });

  it("without a channel on the cart it uses the one of the visit that converted, else link", async () => {
    (visitSourceOfSession as jest.Mock).mockResolvedValueOnce("facebook");
    const a = await setup();
    expect(await recordReferralAttribution(a.container, { id: "o2", metadata: { seller_code: "FLOR", referral_session_key: "sess-12345678" } })).toEqual({ channel: "facebook", wrote: true });
    expect(a.updates[0].metadata["seller_source"]).toBe("facebook");
    (visitSourceOfSession as jest.Mock).mockResolvedValueOnce(null);
    const b = await setup();
    expect(await recordReferralAttribution(b.container, { id: "o3", metadata: { seller_code: "FLOR", referral_session_key: "sess-12345678" } })).toEqual({ channel: "link", wrote: true });
    expect(b.updates[0].metadata["seller_source"]).toBe("link");
  });

  it("is idempotent: a second run with everything already written changes nothing", async () => {
    const { container, updates } = await setup();
    const out = await recordReferralAttribution(container, { id: "o4", metadata: { seller_code: "FLOR", seller_source: "tiktok", seller_commission_pct_snapshot: 8 } });
    expect(out).toEqual({ channel: "tiktok", wrote: false });
    expect(updates).toHaveLength(0);
  });

  it("ignores orders without a code and till sales", async () => {
    const { container, updates } = await setup();
    expect(await recordReferralAttribution(container, { id: "o5", metadata: {} })).toBeNull();
    expect(await recordReferralAttribution(container, { id: "o6", metadata: { seller_code: "FLOR", pos_sale_id: "ps_1" } })).toBeNull();
    expect(updates).toHaveLength(0);
  });

  it("an unknown code writes nothing", async () => {
    const { container, updates } = await setup();
    const out = await recordReferralAttribution(container, { id: "o7", metadata: { seller_code: "NOPE", referral_source: "tt" } });
    expect(out?.wrote).toBe(false);
    expect(updates).toHaveLength(0);
  });
});
