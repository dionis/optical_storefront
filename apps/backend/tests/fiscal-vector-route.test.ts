/**
 * F22 · GET /admin/finance/fiscal-vector: validación del período y de la tienda, permisos de costos (`costScope`), y la lectura
 * (UN solo `loadLedger` para todo el intervalo; el desglose, el estado y los cobros salen de ese libro). Servicios simulados.
 */
import { GET } from "../src/api/admin/finance/fiscal-vector/route";
import { loadLedger } from "../src/lib/financial-statement";
import { listEstablishments } from "../src/lib/establishments";
import { loadAging } from "../src/lib/receivables-aging-data";
import { saleCashQuery } from "../src/lib/sales-insights";
import { costScope } from "../src/lib/store-costs-route";
import { PosError } from "../src/lib/pos-data";
import { receivablesAgingOf } from "../src/lib/receivables-aging";
import { A, B, MONTH, STORES, TZ, W, ledgerFor, CASES } from "./f21-fixture";

jest.mock("../src/lib/store-costs-route", () => ({ costScope: jest.fn() }));
jest.mock("../src/lib/establishments", () => ({ ...jest.requireActual("../src/lib/establishments"), listEstablishments: jest.fn() }));
jest.mock("../src/lib/receivables-aging-data", () => ({ loadAging: jest.fn() }));
jest.mock("../src/lib/sales-insights", () => ({ ...jest.requireActual("../src/lib/sales-insights"), saleCashQuery: jest.fn() }));
jest.mock("../src/lib/financial-statement", () => ({ ...jest.requireActual("../src/lib/financial-statement"), loadLedger: jest.fn() }));
jest.mock("../src/lib/pnl-breakdown", () => {
  const actual = jest.requireActual("../src/lib/pnl-breakdown");
  // the real pnlBreakdown adds database reads (payment methods, ticket numbers); the pure assembly over the loaded ledger is what matters here
  return {
    ...actual,
    pnlBreakdown: jest.fn(async (_c: unknown, args: { months: string[]; storeId: string | null; loaded: { ledger: never; shownStores: never; items: never; rules: never; toggles: never } }) =>
      actual.assembleBreakdown({ month: args.months[args.months.length - 1], months: args.months, ledger: args.loaded.ledger, shownStores: args.loaded.shownStores, storeId: args.storeId, methods: [], tillFees: 0, costRows: args.loaded.items, rules: args.loaded.rules, toggles: args.loaded.toggles, tz: "America/Chicago", now: new Date("2026-11-20T15:00:00Z") })
    ),
  };
});
jest.mock("../src/lib/tenant", () => { const actual = jest.requireActual("../src/lib/tenant"); return { ...actual, tenant: () => ({ ...actual.tenant(), name: "Negocio de prueba", legalName: "Negocio de prueba LLC", timezone: "America/Chicago", currency: "usd" }) }; });

const container = { resolve: jest.fn(() => ({})) };
const STORE_ROWS = STORES.map((s) => ({ ...s, is_active: true }));

function loadedFor(ids: string[] | null) {
  const { ledger, rules, items, toggles } = ledgerFor(CASES[0]);
  const shownStores = STORE_ROWS.filter((s) => ids === null || ids.includes(s.id));
  return { ledger, stores: STORE_ROWS, shownStores, rules, onlineStoreId: W, items, activeStoreIds: STORE_ROWS.map((s) => s.id), toggles };
}
const agingDoc = (ids: string[] | null, sales: number[]) =>
  receivablesAgingOf({ asof: "2026-11-20", store: "all", stores: STORE_ROWS, sales: sales.map((c, i) => ({ id: `s${i}`, number: `T${i}`, establishment_id: ids?.[0] ?? A, customer_id: "c1", sold_on: "2026-11-05", balance_cents: c })), claims: null, contactOf: () => ({ name: "Paciente Uno", phone: "555" }) });

function call(query: Record<string, string>, scope: { storeIds: string[] | null; admin?: boolean } = { storeIds: null, admin: true }) {
  (costScope as jest.Mock).mockResolvedValue({ scope: { is_admin: scope.admin !== false, role: "owner", privileges: [] }, storeIds: scope.storeIds });
  const r: { status: jest.Mock; json: jest.Mock; setHeader: jest.Mock; code?: number; body?: any } = { status: jest.fn(), json: jest.fn(), setHeader: jest.fn() };
  r.status.mockImplementation((n: number) => { r.code = n; return r; });
  r.json.mockImplementation((b: unknown) => { r.body = b; });
  return GET({ scope: container, query, auth_context: { actor_id: "u1" } } as never, r as never).then(() => r);
}

beforeEach(() => {
  jest.clearAllMocks();
  (listEstablishments as jest.Mock).mockResolvedValue(STORE_ROWS);
  (loadLedger as jest.Mock).mockImplementation(async (_c: unknown, _m: string[], ids: string[] | null) => loadedFor(ids));
  (loadAging as jest.Mock).mockImplementation(async (_c: unknown, a: { ids: string[] | null; from: string | null }) => {
    const doc = agingDoc(a.ids, a.from ? [7000, 3333] : [7000, 3333, 2500]);
    return { doc, check: { on_street_cents: doc.patients.total_cents, on_street_ok: true, executive_cents: a.from ? doc.patients.total_cents : null, executive_ok: a.from ? true : null } };
  });
  (saleCashQuery as jest.Mock).mockResolvedValue([{ id: "s0", paid_cents: 1000, balance_cents: 7000 }, { id: "s1", paid_cents: 0, balance_cents: 3333 }]);
});

describe("F22 · ruta · período y tienda", () => {
  it("mes mal formado → 400 bad_month; intervalo al revés o de más de 24 meses → 400 bad_range", async () => {
    expect((await call({ month: "2026-13" })).code).toBe(400);
    expect((await call({ month: "2026-13" })).body.reason).toBe("bad_month");
    expect((await call({ from: "2026-12", to: "2026-10" })).body.reason).toBe("bad_range");
    expect((await call({ from: "2024-01", to: "2026-12" })).body.reason).toBe("bad_range");
    expect(loadLedger).not.toHaveBeenCalled();
  });

  it("una tienda ajena → 403 forbidden_store; sin tiendas → 403; una tienda que no existe → 404 store_not_found", async () => {
    const r = await call({ month: MONTH, store: B }, { storeIds: [A], admin: false });
    expect(r.code).toBe(403);
    expect(r.body.reason).toBe("forbidden_store");
    expect((await call({ month: MONTH }, { storeIds: [], admin: false })).body.reason).toBe("forbidden_store");
    const none = await call({ month: MONTH, store: "est_x" });
    expect(none.code).toBe(404);
    expect(none.body.reason).toBe("store_not_found");
    expect(loadLedger).not.toHaveBeenCalled();
  });

  it("sin permiso de costos (costScope lanza forbidden_role) no hay cifras", async () => {
    (costScope as jest.Mock).mockRejectedValue(new PosError("forbidden_role", 403));
    const r: any = { status: jest.fn(() => r), json: jest.fn((b) => { r.body = b; }), setHeader: jest.fn() };
    await GET({ scope: container, query: { month: MONTH } } as never, r as never);
    expect(r.status).toHaveBeenCalledWith(403);
    expect(r.body.reason).toBe("forbidden_role");
    expect(loadLedger).not.toHaveBeenCalled();
  });
});

describe("F22 · ruta · lectura", () => {
  it("un solo libro para todo el intervalo, con las ventas una a una; el documento sale sin caché y cuadra", async () => {
    const r = await call({ from: "2026-10", to: "2026-11", store: "all" });
    expect(r.code).toBeUndefined();
    expect(loadLedger).toHaveBeenCalledTimes(1);
    expect((loadLedger as jest.Mock).mock.calls[0][1]).toEqual(["2026-10", "2026-11"]);
    expect((loadLedger as jest.Mock).mock.calls[0][2]).toBeNull();
    expect((loadLedger as jest.Mock).mock.calls[0][3]).toMatchObject({ collectOrders: true });
    expect(r.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    const v = r.body;
    expect(v.period).toMatchObject({ from: "2026-10", to: "2026-11" });
    expect(v.timezone).toBe(TZ);
    expect(v.currency).toBe("USD");
    expect(v.explain.checks.filter((x: any) => x.kind === "identity").every((x: any) => x.ok)).toBe(true);
    expect(v.scope.includes_web).toBe(true);
    // receivables: the period's report (with names) and the street (without), same scope
    expect(loadAging).toHaveBeenCalledTimes(2);
    const [p, s] = (loadAging as jest.Mock).mock.calls.map((c) => c[1]);
    expect(p).toMatchObject({ from: "2026-10-01", to: "2026-11-30", contacts: true, ids: null, store: "all", asof: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(s).toMatchObject({ from: null, to: null, contacts: false, ids: null });
    expect(v.receivables.available).toBe(true);
    expect(v.receivables.period.total_cents).toBe(10333);
    expect(v.receivables.street.total_cents).toBe(12833);
    expect(v.receivables.collected.pos_cents).toBe(1000);
  });

  it("una tienda: la lee sola (libro y cobros con esa tienda), sin `by_store`; quien tiene el privilegio ve solo las suyas", async () => {
    const r = await call({ month: MONTH, store: A }, { storeIds: [A, B], admin: false });
    expect((loadLedger as jest.Mock).mock.calls[0][2]).toEqual([A]);
    expect((loadAging as jest.Mock).mock.calls[0][1]).toMatchObject({ ids: [A], store: A, scope: { is_admin: false } });
    expect(r.body.by_store).toBeNull();
    expect(r.body.scope.store).toMatchObject({ id: A });
    const mine = await call({ month: MONTH }, { storeIds: [A, B], admin: false });
    expect((loadLedger as jest.Mock).mock.calls[1][2]).toEqual([A, B]);
    expect(mine.body.by_store.map((s: any) => s.id).sort()).toEqual([A, B]);
    expect(mine.body.scope.stores.map((s: any) => s.id).sort()).toEqual([A, B]);
    // the web is not in the view of someone who works in other stores
    expect(mine.body.scope.includes_web).toBe(false);
  });

  it("si lo de cobros falla, el resto del documento sale y ese bloque dice por qué; la consulta de lo cobrado fallida no tira nada", async () => {
    (loadAging as jest.Mock).mockRejectedValue(new PosError("report_too_large", 413));
    const r = await call({ month: MONTH });
    expect(r.code).toBeUndefined();
    expect(r.body.receivables).toEqual({ available: false, reason: "report_too_large" });
    expect(r.body.balance.amount_cents).toBeDefined();
    expect(r.body.explain.checks.some((x: any) => x.id.startsWith("receivables"))).toBe(false);
    (loadAging as jest.Mock).mockImplementation(async () => { throw new Error("db down"); });
    expect((await call({ month: MONTH })).body.receivables).toEqual({ available: false, reason: "read_failed" });
    // cash read fails: collected says why
    (loadAging as jest.Mock).mockImplementation(async (_c: unknown, a: { ids: string[] | null; from: string | null }) => {
      const doc = agingDoc(a.ids, [7000]);
      return { doc, check: { on_street_cents: 7000, on_street_ok: true, executive_cents: null, executive_ok: null } };
    });
    (saleCashQuery as jest.Mock).mockRejectedValue(new Error("no sale_fact"));
    const c = await call({ month: MONTH });
    expect(c.body.receivables.collected).toMatchObject({ available: false, reason: "cash_not_read" });
    expect(c.body.receivables.period.total_cents).toBe(7000);
  });

  it("sin nombres de pacientes fuera de `receivables.people`", async () => {
    const r = await call({ month: MONTH });
    expect(r.body.receivables.people.rows.map((x: any) => x.name)).toEqual(["Paciente Uno"]);
    const text = JSON.stringify({ ...r.body, receivables: { ...r.body.receivables, people: null } });
    expect(text).not.toContain("Paciente Uno");
  });

  it("el mes en curso sin pedir nada: month por defecto (el actual)", async () => {
    const r = await call({});
    expect(r.body.period.months).toHaveLength(1);
    expect(r.body.period.months[0]).toMatch(/^\d{4}-\d{2}$/);
  });
});
