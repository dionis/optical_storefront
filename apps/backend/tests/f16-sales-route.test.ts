/**
 * F16 · GET /admin/sales-analytics/sales: la respuesta lleva `totals` del filtro entero, que un vendedor recibe SOLO sobre sus
 * ventas (el filtro de analyticsFilter ya es suyo) y sin margen ni costos; los totales se piden con `totals=1`. Rutas con servicios simulados.
 */
import { GET } from "../src/api/admin/sales-analytics/sales/route";
import { analyticsFilter } from "../src/lib/analytics-route";
import { salesList, salesListCount } from "../src/lib/sales-analytics";
import { orderEconomics, salesListTotals } from "../src/lib/sales-insights";

jest.mock("../src/lib/analytics-route", () => ({ analyticsFilter: jest.fn() }));
jest.mock("../src/lib/pos-route", () => ({ posHandler: async (_req: unknown, _res: unknown, fn: () => Promise<void>) => fn() }));
jest.mock("../src/lib/sales-analytics", () => ({ ...jest.requireActual("../src/lib/sales-analytics"), salesList: jest.fn(), salesListCount: jest.fn() }));
jest.mock("../src/lib/sales-insights", () => ({ ...jest.requireActual("../src/lib/sales-insights"), orderEconomics: jest.fn(), salesListTotals: jest.fn() }));

const row = (id: string) => ({ order_id: id, sale_id: `s_${id}`, number: id, channel: "pos", establishment_id: "est_1", seller_code: "ANA", customer: null, sold_at: "2026-12-05T12:00:00.000Z", total: 100, discount: 5, tax: 8, units: 1, status: "active", items: "x", paid: 100, balance: 0 });
const wf = (e: Record<string, number>) => ({ net: 9200, cost: 3000, fee: 100, commission: 920, profit: 5180, missing_cost: false, wf: { gross: 10000, tax: 800, cogs: 3000, seller_commission: 920, payment_fee: 100, percent_rules: [], manual: 0, fixed: null, per_sale: 0, exempt_own_frame: 0, exempt_no_frame: 0, frame_skipped: 0, frame_skipped_sales: 0 }, ...e });

function call(role: string, query: Record<string, string> = {}, privileges: string[] = []) {
  (analyticsFilter as jest.Mock).mockResolvedValue({ filter: { from: "2026-12-01", to: "2026-12-06", stores: null, sellers: role === "seller" ? ["u_ana"] : null }, scope: { is_admin: role === "owner", role, privileges } });
  const r: { json: jest.Mock; body?: any } = { json: jest.fn() };
  r.json.mockImplementation((b: unknown) => { r.body = b; });
  return GET({ scope: {}, query } as never, r as never).then(() => r.body);
}

beforeEach(() => {
  jest.clearAllMocks();
  (salesList as jest.Mock).mockResolvedValue([row("o1")]);
  (salesListCount as jest.Mock).mockResolvedValue(1);
  (orderEconomics as jest.Mock).mockResolvedValue(new Map([["o1", wf({})]]));
  (salesListTotals as jest.Mock).mockImplementation(async () => ({ count: 1, gross: 100, tax: 8, net: 92, discount: 5, commission: 9.2, contribution: 51.8, waterfall: null, truncated: false }));
});

describe("F16 · /sales: totals y filas por rol", () => {
  it("el dueño recibe tax, discount, contribution por fila y totals del filtro", async () => {
    const body = await call("owner", { totals: "1" });
    expect(body.sales[0]).toMatchObject({ tax: 8, discount: 5, total: 100, contribution: 51.8 });
    expect(body.totals).toMatchObject({ count: 1, gross: 100, tax: 8, net: 92, discount: 5, contribution: 51.8 });
    expect(salesListTotals).toHaveBeenCalledTimes(1);
    // the totals are computed over the SAME filter and access as the rows
    const [, filter, access] = (salesListTotals as jest.Mock).mock.calls[0];
    expect(filter).toMatchObject({ from: "2026-12-01", to: "2026-12-06" });
    expect(access).toMatchObject({ profit: true, commission: true });
  });

  it("un vendedor: su filtro es el suyo; la fila no lleva contribution, costo ni ganancia; los totales se piden sin ganancia", async () => {
    const body = await call("seller", { totals: "1" });
    expect(body.sales[0].contribution).toBeNull();
    expect(body.sales[0]).toMatchObject({ cost: null, fee: null, profit: null, margin_pct: null });
    expect(body.sales[0].waterfall.contribution).toBe(0);
    const [, filter, access] = (salesListTotals as jest.Mock).mock.calls[0];
    expect(filter.sellers).toEqual(["u_ana"]);
    expect(access).toMatchObject({ profit: false, commission: true });
  });

  it("sin totals=1 (o true) no hay totales: null, y no se paga el costeo de todo el filtro", async () => {
    for (const v of [undefined, "0", "false"]) {
      const body = await call("owner", v === undefined ? {} : { totals: v });
      expect(body.totals).toBeNull();
    }
    expect(salesListTotals).not.toHaveBeenCalled();
    expect((await call("owner", { totals: "1" })).totals).not.toBeNull();
  });

  it("los campos que ya existían no cambian de nombre ni de valor", async () => {
    const body = await call("owner");
    expect(Object.keys(body).sort()).toEqual(["access", "has_more", "limit", "page", "sales", "total", "totals"]);
    expect(body.sales[0]).toMatchObject({ net: 92, cost: 30, fee: 1, commission: 9.2, profit: 51.8, margin_pct: 56.3, missing_cost: false, paid: 100, balance: 0 });
  });
});
