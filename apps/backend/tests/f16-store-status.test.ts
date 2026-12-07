/**
 * F16 · Estado de tienda: (1) «aprobación pendiente» = pending Y no vencida, en TODOS los contadores; (2) las filas de anulaciones
 * pedidas y de reclamaciones a aseguradoras son la MISMA lista de la que sale la cifra (`void_rows.length === voids`,
 * `insurance_rows.length === insurance_claims`). Sin base real: servicios simulados con la forma que usa lib/pos-data.ts.
 */
import { listApprovals, isLiveApproval, decideApproval, type ClaimRow, type SaleRow } from "../src/lib/pos-data";
import { insuranceRowsOf, storeStatus, voidRowsOf } from "../src/lib/store-status";
import type { EstablishmentRow } from "../src/lib/establishments";

const mockSummary = jest.fn();
jest.mock("../src/lib/sales-analytics", () => ({ ...jest.requireActual("../src/lib/sales-analytics"), salesSummary: (...a: unknown[]) => mockSummary(...a), salesBreakdown: async () => [] }));
jest.mock("../src/lib/cash", () => ({ ...jest.requireActual("../src/lib/cash"), listSessions: async () => [] }));
jest.mock("../src/lib/sellers", () => ({ ...jest.requireActual("../src/lib/sellers"), listSellers: async () => [{ id: "sel_1", code: "ANA", name: "Ana García", active: true, establishment_id: "est_1", terminal_id: null, user_id: null }, { id: "sel_2", code: "LUIS", name: "Luis", active: true, establishment_id: "est_2", terminal_id: null, user_id: null }] }));
jest.mock("../src/lib/ready-orders", () => ({ ...jest.requireActual("../src/lib/ready-orders"), readyToHand: async () => [] }));
jest.mock("../src/lib/audit", () => ({ recordAudit: jest.fn(async () => undefined) }));

const PAST = "2000-01-01T00:00:00.000Z";
const FUTURE = "2099-01-01T00:00:00.000Z";

const approvalRow = (over: Record<string, unknown> = {}) => ({
  id: "ap_live", establishment_id: "est_1", terminal_id: null, requested_by: "u_ana", discount_pct: 20, limit_pct: 10, below_minimum: false,
  list_cents: 20000, total_cents: 16000, lines: [], reason: null, status: "pending", decided_by: null, decided_at: null, decision_note: null,
  expires_at: FUTURE, sale_id: null, created_at: "2026-12-05T12:00:00.000Z", ...over,
});
const posSaleRow = (over: Record<string, unknown> = {}) => ({
  id: "s1", number: "Op1-000001", establishment_id: "est_1", terminal_id: null, seller_id: "u_ana", seller_code: "ANA", customer_id: null, order_id: "ord_1",
  list_cents: 10000, discount_cents: 0, discount_pct: 0, total_cents: 10000, paid_cents: 10000, insurance_cents: 0, balance_cents: 0, status: "completed",
  delivery: "pickup", created_at: "2026-12-05T12:00:00.000Z", previous_numbers: [], backdate: null, ...over,
});
const claimRow = (over: Record<string, unknown> = {}) => ({
  id: "ic_1", sale_id: "s1", establishment_id: "est_1", payer_name: "Aetna", member_id: "M-1", authorization_no: null, covered_cents: 12000, status: "pending", paid_cents: null, paid_at: null, created_at: "2026-12-05T12:00:00.000Z", ...over,
});

/** A knex stand-in that answers the two lookups of sale-refs (`pos_sale`, `order`). */
function fakePg(sales: Array<Record<string, unknown>>, orders: Array<Record<string, unknown>>) {
  return (table: string) => {
    const q = { _ids: [] as string[], whereIn(_c: string, ids: string[]) { this._ids = ids; return this; }, select() { const src = table === "pos_sale" ? sales : orders; return Promise.resolve(src.filter((r) => this._ids.includes(String(r.id)))); } };
    return q;
  };
}

function containerOf(over: { approvals?: Array<Record<string, unknown>>; sales?: Array<Record<string, unknown>>; claims?: Array<Record<string, unknown>>; pgSales?: Array<Record<string, unknown>>; orders?: Array<Record<string, unknown>> }) {
  const pos = {
    listDiscountApprovals: jest.fn(async (where: Record<string, unknown>) => (over.approvals ?? []).filter((r) => (where.status ? r.status === where.status : true))),
    listInsuranceClaims: jest.fn(async () => over.claims ?? []),
    listPosSales: jest.fn(async (where: Record<string, unknown>) => (over.sales ?? []).filter((r) => (where.status ? r.status === where.status : true))),
    listPosSalePayments: jest.fn(async () => []),
    listPosTerminals: jest.fn(async () => []),
  };
  const registry: Record<string, unknown> = { pos, __pg_connection__: fakePg(over.pgSales ?? [], over.orders ?? []) , logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } };
  return { pos, scope: { resolve: (k: string) => registry[k] } as never };
}

const STORE = { id: "est_1", code: "Op1", name: "Tienda Op1", is_active: true } as unknown as EstablishmentRow;

beforeEach(() => {
  jest.clearAllMocks();
  mockSummary.mockResolvedValue({ current: { total: 0, count: 0, units: 0, avg_ticket: 0, discount: 0, tax: 0 }, previous: { total: 0, count: 0, units: 0, avg_ticket: 0, discount: 0, tax: 0 }, balance_due: 0, insurance_due: 120 });
});

describe("F16 · una sola definición de aprobación pendiente", () => {
  it("isLiveApproval: pending y no vencida; vencida, decidida o sin fecha", () => {
    const now = new Date("2026-12-06T12:00:00Z");
    expect(isLiveApproval({ status: "pending", expires_at: FUTURE }, now)).toBe(true);
    expect(isLiveApproval({ status: "pending", expires_at: PAST }, now)).toBe(false);
    expect(isLiveApproval({ status: "pending", expires_at: "2026-12-06T12:00:00Z" }, now)).toBe(false); // exactly now: lapsed
    expect(isLiveApproval({ status: "approved", expires_at: FUTURE }, now)).toBe(false);
    expect(isLiveApproval({ status: "expired", expires_at: FUTURE }, now)).toBe(false);
    expect(isLiveApproval({ status: "pending", expires_at: null }, now)).toBe(true);
    expect(isLiveApproval({ status: "pending", expires_at: "not a date" }, now)).toBe(false);
  });

  it("store-status.pending.approvals cuenta solo la viva (una vencida y una viva → 1)", async () => {
    const c = containerOf({ approvals: [approvalRow(), approvalRow({ id: "ap_old", expires_at: PAST, created_at: "2026-11-01T12:00:00.000Z" })] });
    const st = await storeStatus(c.scope, STORE);
    expect(st.pending.approvals).toBe(1);
    expect(st.attention.find((a) => a.kind === "approvals_pending")?.n).toBe(1);
  });

  it("solo vencidas → 0 y sin aviso de atención", async () => {
    const c = containerOf({ approvals: [approvalRow({ id: "ap_old", expires_at: PAST })] });
    const st = await storeStatus(c.scope, STORE);
    expect(st.pending.approvals).toBe(0);
    expect(st.attention.some((a) => a.kind === "approvals_pending")).toBe(false);
  });

  it("GET discount-approvals?status=pending (listApprovals) deja fuera la vencida; sin filtro la devuelve con expired: true", async () => {
    const rows = [approvalRow(), approvalRow({ id: "ap_old", expires_at: PAST }), approvalRow({ id: "ap_done", status: "approved" })];
    const c = containerOf({ approvals: rows });
    const pending = await listApprovals(c.scope, { status: "pending", establishmentIds: ["est_1"] });
    expect(pending.map((a) => a.id)).toEqual(["ap_live"]);
    expect(pending[0]).toMatchObject({ status: "pending", expired: false });
    // not filtering by pending still returns the lapsed one, marked as expired (status shown as «expired»)
    const all = await listApprovals(c.scope, { establishmentIds: ["est_1"] });
    expect(all.map((a) => a.id).sort()).toEqual(["ap_done", "ap_live", "ap_old"]);
    expect(all.find((a) => a.id === "ap_old")).toMatchObject({ status: "expired", expired: true });
    expect(all.find((a) => a.id === "ap_live")?.expired).toBe(false);
    expect(all.find((a) => a.id === "ap_done")?.expired).toBe(false);
  });

  it("aprobar una solicitud vencida ya se rechaza (409 approval_expired): la sentencia lleva expires_at > now()", async () => {
    const raw = jest.fn(async () => ({ rows: [] }));
    const svc = { listDiscountApprovals: jest.fn(async () => [approvalRow({ expires_at: PAST })]) };
    const registry: Record<string, unknown> = { pos: svc, __pg_connection__: { raw }, logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } };
    const scope = { resolve: (k: string) => registry[k] } as never;
    await expect(decideApproval(scope, "ap_live", "approved", "u_owner", null)).rejects.toMatchObject({ reason: "approval_expired", status: 409 });
    expect((raw.mock.calls[0] as unknown as [string])[0]).toMatch(/expires_at > now\(\)/);
  });
});

describe("F16 · Estado de tienda: filas de anulaciones y de aseguradoras", () => {
  const sales = [
    posSaleRow({ id: "s1", number: "Op1-000001", order_id: "ord_1", void_requested_at: new Date("2026-12-05T15:00:00Z"), total_cents: 12500 }),
    posSaleRow({ id: "s2", number: "Op1-000002", order_id: "ord_2", seller_code: "ana", void_requested_at: new Date("2026-12-04T15:00:00Z"), total_cents: 8000 }),
    posSaleRow({ id: "s3", number: "Op1-000003", order_id: "ord_3", seller_code: null, void_requested_at: null }),
  ];

  it("void_rows son exactamente las ventas que cuenta voids, con seller_name y display_id", async () => {
    const c = containerOf({ sales, orders: [{ id: "ord_1", display_id: 1042 }, { id: "ord_2", display_id: 1043 }] , pgSales: [] });
    const st = await storeStatus(c.scope, STORE);
    expect(st.pending.voids).toBe(2);
    expect(st.pending.void_rows).toHaveLength(st.pending.voids);
    // oldest request first
    expect(st.pending.void_rows.map((r) => r.sale_id)).toEqual(["s2", "s1"]);
    expect(st.pending.void_rows[1]).toEqual({ sale_id: "s1", number: "Op1-000001", display_id: 1042, total: 125, requested_at: "2026-12-05T15:00:00.000Z", seller_name: "Ana García" });
    expect(st.pending.void_rows[0].seller_name).toBe("Ana García"); // seller code compared case-insensitively
    expect(st.attention.find((a) => a.kind === "voids_requested")?.n).toBe(2);
  });

  it("sin anulaciones pedidas: 0 y lista vacía; sin pedido legible el display_id es null", async () => {
    const none = await storeStatus(containerOf({ sales: [sales[2]] }).scope, STORE);
    expect(none.pending.voids).toBe(0);
    expect(none.pending.void_rows).toEqual([]);
    const unknown = await storeStatus(containerOf({ sales: [sales[0]] }).scope, STORE);
    expect(unknown.pending.void_rows[0].display_id).toBeNull();
  });

  it("insurance_rows son exactamente las reclamaciones que cuenta insurance_claims; insurance_amount = su suma", async () => {
    const claims = [
      claimRow({ id: "ic_1", sale_id: "s1", covered_cents: 12000, status: "pending" }),
      claimRow({ id: "ic_2", sale_id: "s2", payer_name: "Cigna", covered_cents: 3333, status: "submitted", created_at: "2026-12-04T12:00:00.000Z" }),
      claimRow({ id: "ic_3", sale_id: "s3", covered_cents: 9999, status: "paid" }),
      claimRow({ id: "ic_4", sale_id: "s3", covered_cents: 100, status: "rejected" }),
    ];
    const c = containerOf({ claims, pgSales: [{ id: "s1", number: "Op1-000001", order_id: "ord_1" }, { id: "s2", number: "Op1-000002", order_id: "ord_2" }], orders: [{ id: "ord_1", display_id: 1042 }, { id: "ord_2", display_id: 1043 }] });
    const st = await storeStatus(c.scope, STORE);
    expect(st.pending.insurance_claims).toBe(2);
    expect(st.pending.insurance_rows).toHaveLength(2);
    expect(st.pending.insurance_rows[0]).toEqual({ claim_id: "ic_1", sale_id: "s1", number: "Op1-000001", display_id: 1042, insurer: "Aetna", amount_due: 120, status: "pending", created_at: "2026-12-05T12:00:00.000Z" });
    expect(st.pending.insurance_amount).toBe(153.33);
    expect(st.pending.insurance_amount).toBeCloseTo(st.pending.insurance_rows.reduce((a, r) => a + r.amount_due, 0), 10);
    // the top-level figure is untouched: it still is what salesSummary says
    expect(st.insurance_due).toBe(120);
  });

  it("las filas nuevas no llevan datos de salud ni de receta (solo aseguradora, folio e importe)", () => {
    const rows = insuranceRowsOf([{ ...(claimRow() as unknown as ClaimRow), covered: 120, created_at: "2026-12-05T12:00:00.000Z", member_id: "M-1", authorization_no: "AUTH" }], new Map());
    expect(Object.keys(rows[0]).sort()).toEqual(["amount_due", "claim_id", "created_at", "display_id", "insurer", "number", "sale_id", "status"]);
    const v = voidRowsOf([{ ...(posSaleRow({ void_requested_at: "2026-12-05T15:00:00.000Z", total_cents: 100 }) as unknown as SaleRow), id: "s1", number: "N", total: 1, void_requested_at: "2026-12-05T15:00:00.000Z", order_id: null, seller_code: null } as SaleRow], () => null, new Map());
    expect(Object.keys(v[0]).sort()).toEqual(["display_id", "number", "requested_at", "sale_id", "seller_name", "total"]);
  });

  it("insuranceRowsOf descarta lo ya pagado o rechazado y no inventa folio si la venta no se lee", () => {
    const rows = insuranceRowsOf(
      [{ id: "a", sale_id: "x", status: "paid", covered: 5, payer_name: "P", created_at: "t" } as ClaimRow, { id: "b", sale_id: "y", status: "submitted", covered: 7.5, payer_name: "Q", created_at: "t" } as ClaimRow],
      new Map()
    );
    expect(rows.map((r) => r.claim_id)).toEqual(["b"]);
    expect(rows[0]).toMatchObject({ number: null, display_id: null, amount_due: 7.5 });
  });
});
