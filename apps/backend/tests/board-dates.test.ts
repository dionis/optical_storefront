/**
 * T11 · a date range of a finance screen is made of the STORE's calendar days,
 * both ends inclusive (the server runs in UTC, the store in America/Chicago).
 * Real case of 4-dec-2026: 8 sales made between 16:59Z and 23:34Z that day (the
 * afternoon in Texas) were missing from `GET /admin/pos/sales?to=2026-12-04`,
 * which meant «up to 00:00 UTC of the 4th», while the cost summary had them.
 */
import { parseBoardDate } from "../src/lib/board-dates";
import { GET as listRoute } from "../src/api/admin/pos/sales/route";
import { listSales } from "../src/lib/pos-data";
import { getStaffScope } from "../src/lib/staff-scope";

jest.mock("../src/lib/pos-data", () => ({
  PosError: class PosError extends Error {
    constructor(public reason: string, public status = 422, public extra: Record<string, unknown> = {}) {
      super(reason);
    }
  },
  listSales: jest.fn(async () => []),
  listClaims: jest.fn(async () => []),
  listPaymentMethods: jest.fn(async () => []),
  listTerminals: jest.fn(async () => []),
}));
jest.mock("../src/lib/establishments", () => ({ listEstablishments: jest.fn(async () => [{ id: "est_1", code: "A", name: "Store A", is_active: true }]) }));
jest.mock("../src/lib/staff-scope", () => ({ getStaffScope: jest.fn() }));
jest.mock("../src/lib/staff-profile", () => ({ hasPrivilege: jest.fn(() => false) }));
jest.mock("../src/lib/pos-after-sale", () => ({ runAfterSale: jest.fn() }));
jest.mock("../src/lib/pos-settings", () => ({ discountLimitFor: jest.fn(), getPosSettings: jest.fn() }));

const TZ = "America/Chicago";
const inRange = (iso: string, from: string, to: string) => iso >= from && iso <= to;

describe("parseBoardDate: the store's whole day", () => {
  it("a bare day starts at the store's midnight and ends 1 ms before the next one (CST = UTC−6)", () => {
    expect(parseBoardDate("2026-12-04", "start", TZ)).toBe("2026-12-04T06:00:00.000Z");
    expect(parseBoardDate("2026-12-04", "end", TZ)).toBe("2026-12-05T05:59:59.999Z");
  });

  it("every instant of the 4th in Texas is inside [from=4th, to=4th], and the neighbours are outside", () => {
    const from = parseBoardDate("2026-12-04", "start", TZ) as string;
    const to = parseBoardDate("2026-12-04", "end", TZ) as string;
    // The eight sales of the report: 16:59Z → 23:34Z, and a night one (9 pm Texas = 03:00Z of the 5th).
    for (const iso of ["2026-12-04T16:59:00.000Z", "2026-12-04T23:34:00.000Z", "2026-12-05T03:00:00.000Z", "2026-12-05T05:59:59.999Z", "2026-12-04T06:00:00.000Z"]) {
      expect(inRange(iso, from, to)).toBe(true);
    }
    // 11:59 pm of the 3rd and 12:00 am of the 5th (Texas) belong to the neighbours.
    for (const iso of ["2026-12-04T05:59:59.999Z", "2026-12-05T06:00:00.000Z"]) expect(inRange(iso, from, to)).toBe(false);
  });

  it("follows daylight saving: a 23-hour and a 25-hour day are still whole days", () => {
    // 8-mar-2026: spring forward (CST → CDT), the day has 23 hours.
    expect(parseBoardDate("2026-03-08", "start", TZ)).toBe("2026-03-08T06:00:00.000Z");
    expect(parseBoardDate("2026-03-08", "end", TZ)).toBe("2026-03-09T04:59:59.999Z");
    // 1-nov-2026: fall back, the day has 25 hours.
    expect(parseBoardDate("2026-11-01", "start", TZ)).toBe("2026-11-01T05:00:00.000Z");
    expect(parseBoardDate("2026-11-01", "end", TZ)).toBe("2026-11-02T05:59:59.999Z");
  });

  it("two consecutive days do not overlap and leave no gap", () => {
    const endOf4 = Date.parse(parseBoardDate("2026-12-04", "end", TZ) as string);
    const startOf5 = Date.parse(parseBoardDate("2026-12-05", "start", TZ) as string);
    expect(startOf5 - endOf4).toBe(1);
  });

  it("absent → null; garbage or an impossible day → false; an instant with a time is taken as written", () => {
    expect(parseBoardDate(undefined, "start", TZ)).toBeNull();
    expect(parseBoardDate("", "end", TZ)).toBeNull();
    expect(parseBoardDate("not-a-date", "start", TZ)).toBe(false);
    expect(parseBoardDate("2026-02-30", "end", TZ)).toBe(false);
    expect(parseBoardDate("2026-12-04T10:00:00Z", "end", TZ)).toBe("2026-12-04T10:00:00.000Z");
  });

  it("uses the tenant's zone by default (America/Chicago)", () => {
    expect(parseBoardDate("2026-12-04", "start")).toBe("2026-12-04T06:00:00.000Z");
  });
});

describe("GET /admin/pos/sales: from / to are the store's days, both inclusive", () => {
  const ADMIN = { user_id: "u_adm", is_admin: true, is_owner: true, role: "owner", establishment_ids: null, privileges: [], seller_code: null, can_void: true, discount_limit_pct: null, legacy: false };
  const container = { resolve: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }) };
  const call = async (query: Record<string, string>) => {
    const r: { status: jest.Mock; json: jest.Mock; code?: number; body?: unknown } = { status: jest.fn(), json: jest.fn() };
    r.status.mockImplementation((c: number) => { r.code = c; return r; });
    r.json.mockImplementation((b: unknown) => { r.body = b; return r; });
    await listRoute({ auth_context: { actor_id: "u_adm" }, scope: container, query, params: {}, body: {}, method: "GET", url: "/admin/pos/sales" } as never, r as never);
    return r;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (getStaffScope as jest.Mock).mockResolvedValue(ADMIN);
  });

  it("to=2026-12-04 reaches the end of the 4th in Texas, not 00:00 UTC", async () => {
    await call({ from: "2026-01-01", to: "2026-12-04" });
    const filter = (listSales as jest.Mock).mock.calls[0][1];
    expect(filter.from).toBe("2026-01-01T06:00:00.000Z");
    expect(filter.to).toBe("2026-12-05T05:59:59.999Z");
    // The report's sale of 23:34Z on the 4th is in.
    expect(new Date("2026-12-04T23:34:00Z").getTime() <= new Date(filter.to).getTime()).toBe(true);
  });

  it("no dates = no filter; a bad date is refused instead of silently widening the range", async () => {
    await call({});
    const filter = (listSales as jest.Mock).mock.calls[0][1];
    expect(filter.from).toBeUndefined();
    expect(filter.to).toBeUndefined();
    (listSales as jest.Mock).mockClear();
    const bad = await call({ to: "2026-13-45" });
    expect(listSales).not.toHaveBeenCalled();
    expect(bad.code).toBe(422);
    expect(bad.body).toMatchObject({ reason: "bad_range" });
  });
});
