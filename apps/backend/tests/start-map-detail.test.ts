import { knex, type Knex } from "@mikro-orm/knex";
import type { MedusaContainer } from "@medusajs/framework/types";
import type { EstablishmentRow } from "../src/lib/establishments";
import { PosError } from "../src/lib/pos-data";
import { isAllowedForRestrictedRole } from "../src/lib/staff-roles";
import type { StaffScope } from "../src/lib/staff-scope";
import {
  NOW_KINDS,
  nowFigureOf,
  nowPage,
  nowSetsOf,
  pendingOf,
  pendingOfSets,
  periodRanges,
  periodSales,
  stageSince,
  startDetail,
  startMap,
  storePendingOf,
  webPendingOf,
  type NowKind,
  type OpenSaleRow,
  type OpenWebOrder,
} from "../src/lib/start-map";
import type { InsightLine } from "../src/lib/sales-insights";
import { localParts } from "../src/lib/alerts";

/**
 * F14 · «Ahora mismo»: la lista de cada casilla y su cifra salen de UNA sola función (`nowSetsOf` / `nowFigureOf`).
 * Aquí se prueba, con la misma base simulada para la franja (`startMap`) y para el detalle (`startDetail`), que para CADA casilla
 * `count` y `amount_cents` del detalle son iguales a la cifra de la franja, y que la suma de las filas es esa cifra. Casos: frontera de
 * medianoche de Texas (invierno y verano), ventas anuladas, saldo cero, tienda sin datos, encargado limitado a su tienda y vendedor.
 */

jest.mock("../src/lib/costing", () => ({
  ...jest.requireActual("../src/lib/costing"),
  loadCostingContext: async () => ({ rules: [], toggles: [], sellerByCode: new Map() }),
}));
jest.mock("../src/lib/finance-waterfall-data", () => ({ ...jest.requireActual("../src/lib/finance-waterfall-data"), loadPerSaleItems: async () => [] }));
jest.mock("../src/lib/store-cost-toggle", () => ({ ...jest.requireActual("../src/lib/store-cost-toggle"), loadDefaultCommissionPct: async () => 0 }));
jest.mock("../src/lib/staff-profile-data", () => ({ ...jest.requireActual("../src/lib/staff-profile-data"), profilesByUser: async () => new Map() }));
jest.mock("../src/lib/online-store", () => ({ ...jest.requireActual("../src/lib/online-store"), onlineStoreId: async () => null }));
const mockBoard = jest.fn();
jest.mock("../src/lib/order-board", () => ({ ...jest.requireActual("../src/lib/order-board"), fetchBoardOrdersByIds: (...a: unknown[]) => mockBoard(...a) }));

// ── The simulated database ───────────────────────────────────────────────────

type Row = Record<string, unknown>;
interface Data {
  pos_sale: Row[];
  sale_fact: Row[];
  discount_approval: Row[];
  cash_session: Row[];
  cash_movement: Row[];
  customer: Row[];
  order: Row[];
  /** The graph of Medusa orders (stage lookups). */
  graph: Row[];
}

/** Date strings among the bindings of a query. */
const dayBindings = (b: unknown[]) => b.filter((x): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x));

/**
 * A knex whose connection is a function: it answers each query from `data` applying the filters the loaders put in their SQL
 * (store list, seller, status, day range, expiry, open registers). If a loader dropped one of those predicates the answer would
 * change and the test would notice. Every query is recorded in `log`.
 */
function fakeDb(data: Data, log: Array<{ sql: string; bindings: unknown[] }>): Knex {
  type Q = { sql: string; bindings: unknown[]; response?: unknown };
  const db = knex({ client: "pg" }) as unknown as Knex & { client: { acquireConnection: () => Promise<unknown>; releaseConnection: () => Promise<void>; _query: (c: unknown, o: Q) => Promise<unknown> } };
  db.client.acquireConnection = async () => ({});
  db.client.releaseConnection = async () => undefined;
  db.client._query = async (_c: unknown, obj: Q) => {
    const sql = obj.sql;
    const b = (obj.bindings ?? []) as unknown[];
    log.push({ sql, bindings: b });
    const inStores = (r: Row) => (sql.includes('"establishment_id" in') ? b.includes(r.establishment_id) : true);
    let rows: Row[] = [];
    if (sql.includes('from "pos_sale" where "deleted_at" is null and "status"') && sql.includes('"balance_cents" >')) {
      const hasStores = sql.includes('"establishment_id" in');
      const hasSeller = sql.includes('"seller_id" =');
      rows = data.pos_sale.filter((r) => r.status === "completed" && (r.delivered_at == null || Number(r.balance_cents) > 0) && (!hasStores && !hasSeller ? true : (hasStores && b.includes(r.establishment_id)) || (hasSeller && b.includes(r.seller_id))));
    } else if (sql.includes('from "pos_sale" where "id" in')) rows = data.pos_sale.filter((r) => b.includes(r.id));
    else if (sql.includes('from "sale_fact" where') && sql.includes("EXTRACT(HOUR")) {
      const [from, to] = dayBindings(b);
      rows = data.sale_fact.filter(
        (r) => b.includes("active") === (r.status === "active") && String(r.sold_date_local) >= from && String(r.sold_date_local) <= to && inStoresLines(sql, b, r)
      );
    } else if (sql.includes('from "discount_approval"')) {
      const now = b.find((x) => x instanceof Date) as Date;
      rows = data.discount_approval.filter(
        (r) => r.status === "pending" && new Date(r.expires_at as string) > now && (sql.includes('"requested_by" =') ? b.includes(r.requested_by) : inStores(r))
      );
    } else if (sql.includes('from "cash_session"')) rows = data.cash_session.filter((r) => r.closed_at == null && inStores(r));
    else if (sql.includes('from "cash_movement"')) rows = data.cash_movement.filter((r) => b.includes(r.session_id));
    else if (sql.includes('from "customer"')) rows = data.customer.filter((r) => b.includes(r.id));
    else if (sql.includes('from "order"')) rows = data.order.filter((r) => b.includes(r.id));
    obj.response = { rows, rowCount: rows.length, command: "SELECT" };
    return obj;
  };
  return db;
}

function inStoresLines(sql: string, b: unknown[], r: Row): boolean {
  let ok = true;
  if (sql.includes('"sale_fact"."establishment_id" in')) ok = b.includes(r.establishment_id) || (sql.includes('"sale_fact"."channel" =') && r.channel === "web" && b.includes("web"));
  if (ok && sql.includes('"sale_fact"."seller_id" in')) ok = b.includes(r.seller_id);
  return ok;
}

const container = (db: Knex, data: Data): MedusaContainer =>
  ({
    resolve: (key: string) => {
      if (key === "__pg_connection__") return db;
      if (key === "query") return { graph: async ({ filters }: { filters: { id: string[] } }) => ({ data: data.graph.filter((o) => filters.id.includes(String(o.id))) }) };
      if (key === "logger") return { warn: () => undefined, error: () => undefined, info: () => undefined };
      throw new Error(`unexpected resolve(${key})`);
    },
  }) as unknown as MedusaContainer;

const store = (id: string, code: string, extra: Partial<EstablishmentRow> = {}): EstablishmentRow => ({ id, code, name: `Tienda ${code}`, address: null, phone: null, sales_channel_id: null, color: "#000", kind: "own", receipt_note: null, hours: null, settlement_pct: null, is_active: true, created_at: "2026-01-01T00:00:00Z", ...extra });
const STORES = [store("est_1", "Op1"), store("est_2", "Op2"), store("est_3", "Op3")];

const owner = { user_id: "boss", is_owner: true, is_admin: true, role: "owner", establishment_ids: null, privileges: [], seller_code: null, seller: null, disabled_at: null, sessions_revoked_at: null, discount_limit_pct: null, can_void: true, legacy: false } as unknown as StaffScope;
const manager = { ...owner, user_id: "mgr", is_owner: false, is_admin: false, role: "manager", establishment_ids: ["est_1"] } as unknown as StaffScope;
const sellerAna = { ...owner, user_id: "ana", is_owner: false, is_admin: false, role: "seller", establishment_ids: ["est_1"], seller_code: "ANA", seller: { id: "sel_ana", code: "ANA", active: true, establishment_id: "est_1", terminal_id: null } } as unknown as StaffScope;

// ── The data: a Sunday noon in Texas (2026-12-06 18:00 UTC) ──────────────────

const NOW = new Date("2026-12-06T18:00:00Z");
const sale = (o: Row): Row => ({ id: "s", number: "Op1-000001", establishment_id: "est_1", seller_id: "ana", order_id: null, customer_id: null, status: "completed", total_cents: 20000, balance_cents: 0, promised_on: null, delivered_at: null, created_at: "2026-12-01T16:00:00Z", ...o });
const paid = { payment_status: "captured", fulfillment_status: "not_fulfilled", status: "pending", created_at: "2026-12-01T16:00:00Z", metadata: {} };
const line = (o: Row): Row => ({ order_id: "o", sale_id: null, channel: "pos", establishment_id: "est_1", terminal_id: "t1", seller_id: "ana", seller_code: "ANA", product_id: null, sku: "FX1", title: "Flex", brand: "Flexure", category: "frame", lens_design: null, lens_material: null, lens_photo: null, lens_ar: null, lens_finish: null, payment_methods: ["cash"], qty: 1, total_cents: 10000, tax_cents: 800, sold_date_local: "2026-12-06", lab_surcharge_cents: 0, hour: 10, store_frame_cost_cents: null, status: "active", ...o });

function baseData(): Data {
  return {
    pos_sale: [
      sale({ id: "s1", number: "Op1-000101", order_id: "o1", customer_id: "c1", total_cents: 30000, balance_cents: 5000, promised_on: "2026-11-10", created_at: "2026-11-20T15:00:00Z" }), // in the lab, overdue
      sale({ id: "s2", number: "Op1-000102", order_id: "o2", total_cents: 18000, created_at: "2026-11-28T15:00:00Z" }), // glasses back: to deliver, nothing owed
      sale({ id: "s3", number: "Op2-000031", establishment_id: "est_2", seller_id: "luis", order_id: "o3", customer_id: "c2", total_cents: 25000, balance_cents: 3000, promised_on: "2026-12-20", created_at: "2026-12-02T15:00:00Z" }), // lab, owes, not late
      sale({ id: "s4", number: "Op1-000090", order_id: "o4", delivered_at: "2026-10-05T10:00:00Z", total_cents: 12000, balance_cents: 1500, promised_on: "2026-10-01", created_at: "2026-09-28T15:00:00Z" }), // delivered but owes, late
      sale({ id: "s5", number: "Op1-000103", order_id: "o5", status: "voided", total_cents: 9900, balance_cents: 9900, created_at: "2026-12-03T15:00:00Z" }), // voided: nowhere
      sale({ id: "s6", number: "Op1-000104", order_id: "o6", total_cents: 14000, created_at: "2026-12-03T16:00:00Z" }), // order canceled: nowhere
      sale({ id: "s7", number: "Op1-000105", order_id: "o7", total_cents: 16000, balance_cents: 0, created_at: "2026-12-04T16:00:00Z" }), // lab, balance zero
    ],
    graph: [
      { id: "o1", ...paid, metadata: { stage_history: [{ stage: "in_lab", at: "2026-11-25T12:00:00Z" }] } },
      { id: "o2", ...paid, fulfillment_status: "fulfilled" },
      { id: "o3", ...paid },
      { id: "o6", ...paid, payment_status: "canceled" },
      { id: "o7", ...paid },
    ],
    sale_fact: [
      line({ order_id: "oa", sale_id: "s10", sold_date_local: "2026-12-06", total_cents: 10000, hour: 9 }),
      line({ order_id: "oa", sale_id: "s10", sold_date_local: "2026-12-06", total_cents: 5000, qty: 2, sku: "L1", hour: 9 }),
      line({ order_id: "ob", sale_id: "s11", establishment_id: "est_2", seller_id: "luis", seller_code: "LUIS", sold_date_local: "2026-12-06", total_cents: 7000, hour: 11 }),
      line({ order_id: "oc", sale_id: "s12", sold_date_local: "2026-12-05", total_cents: 8000, hour: 15 }),
      line({ order_id: "od", sale_id: "s13", sold_date_local: "2026-12-05", total_cents: 6000, hour: 10, status: "voided" }), // voided: not a sale
      line({ order_id: "oe", sale_id: null, channel: "web", establishment_id: null, seller_id: null, seller_code: null, sold_date_local: "2026-12-05", total_cents: 4000, hour: 20 }),
      line({ order_id: "of", sale_id: "s14", sold_date_local: "2026-11-30", total_cents: 9000 }),
    ],
    discount_approval: [
      { id: "ap1", establishment_id: "est_1", requested_by: "ana", below_minimum: false, discount_pct: 30, list_cents: 30000, total_cents: 21000, created_at: "2026-12-06T15:00:00Z", expires_at: "2026-12-07T15:00:00Z", status: "pending" },
      { id: "ap2", establishment_id: "est_2", requested_by: "luis", below_minimum: true, discount_pct: 50, list_cents: 20000, total_cents: 10000, created_at: "2026-12-06T16:00:00Z", expires_at: "2026-12-07T16:00:00Z", status: "pending" },
      { id: "ap3", establishment_id: "est_1", requested_by: "ana", below_minimum: false, discount_pct: 25, list_cents: 10000, total_cents: 7500, created_at: "2026-12-01T15:00:00Z", expires_at: "2026-12-02T15:00:00Z", status: "pending" }, // expired
      { id: "ap4", establishment_id: "est_1", requested_by: "ana", below_minimum: false, discount_pct: 25, list_cents: 10000, total_cents: 7500, created_at: "2026-12-05T15:00:00Z", expires_at: "2026-12-09T15:00:00Z", status: "approved" }, // decided
    ],
    cash_session: [
      { id: "cs1", establishment_id: "est_1", opened_by: "ana", opened_at: "2026-12-06T14:00:00Z", opening_cents: 10000, closed_at: null },
      { id: "cs2", establishment_id: "est_2", opened_by: "luis", opened_at: "2026-12-06T14:30:00Z", opening_cents: 5000, closed_at: null },
      { id: "cs3", establishment_id: "est_1", opened_by: "ana", opened_at: "2026-12-05T14:00:00Z", opening_cents: 8000, closed_at: "2026-12-05T23:00:00Z" }, // closed
    ],
    cash_movement: [
      { session_id: "cs1", kind: "in", amount_cents: 10000, category: "opening_float" },
      { session_id: "cs1", kind: "in", amount_cents: 4500, category: "sale_payment" },
      { session_id: "cs1", kind: "out", amount_cents: 1000, category: "expense" },
      { session_id: "cs2", kind: "in", amount_cents: 2000, category: "sale_payment" },
    ],
    customer: [
      { id: "c1", first_name: "María", last_name: "Pérez", email: "m@example.com" },
      { id: "c2", first_name: null, last_name: null, email: "luis.c@example.com" },
    ],
    order: [],
  };
}

const webOrder = (o: Partial<OpenWebOrder> = {}): OpenWebOrder => ({ id: "ow1", total_cents: 12000, stage: "in_lab", terminal: null, display_id: 1042, created_at: "2026-12-02T10:00:00Z", customer_name: "Ana Web", stage_history: [{ stage: "in_lab", at: "2026-12-03T10:00:00Z" }], ...o });
const boardOf = (list: OpenWebOrder[]) => list.map((o) => ({ id: o.id, total: o.total_cents / 100, stage: o.stage, terminal: o.terminal, display_id: o.display_id, created_at: o.created_at, customer: { name: o.customer_name }, stage_history: o.stage_history }));

/** The strip's figure of a box, read the way the panel reads it (BacklogStrip nowCells) out of the real `startMap` answer. */
function stripFigure(map: Awaited<ReturnType<typeof startMap>>, kind: NowKind): { count: number; amount_cents: number; balance_cents?: number } {
  const p = map.pending;
  switch (kind) {
    case "lab": return { count: p.in_lab.count, amount_cents: p.in_lab.cents, balance_cents: p.in_lab.balance_cents };
    case "to_deliver": return { count: p.to_deliver.count, amount_cents: p.to_deliver.cents, balance_cents: p.to_deliver.balance_cents };
    case "overdue": return { count: p.overdue_balances.count, amount_cents: p.overdue_balances.cents };
    case "street": return { count: p.on_street.count, amount_cents: p.on_street.cents };
    case "approvals": return { count: p.approvals, amount_cents: -1 };
    case "open_tills": return { count: p.open_tills, amount_cents: -1 };
    case "yesterday": return { count: map.periods.yesterday.count, amount_cents: map.periods.yesterday.sales_cents };
    case "today": return { count: map.periods.today.count, amount_cents: map.periods.today.sales_cents };
  }
}

/** What the rows of a box add up to, by the rule of that box. */
function rowSum(kind: NowKind, rows: Array<Record<string, unknown>>): number {
  const n = (k: string) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  if (kind === "overdue" || kind === "street") return n("balance_cents");
  if (kind === "approvals") return n("amount_cents");
  if (kind === "open_tills") return n("expected_cents");
  return n("total_cents");
}

async function run(scope: StaffScope, storeParam: string, data: Data, now: Date = NOW) {
  jest.useFakeTimers({ now, doNotFake: ["nextTick", "setImmediate", "clearImmediate", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "hrtime", "performance", "queueMicrotask"] });
  const log: Array<{ sql: string; bindings: unknown[] }> = [];
  const db = fakeDb(data, log);
  const c = container(db, data);
  try {
    const map = await startMap(c, scope, STORES, storeParam);
    const details = {} as Record<NowKind, Awaited<ReturnType<typeof startDetail>>>;
    for (const k of NOW_KINDS) details[k] = await startDetail(c, scope, STORES, k, storeParam, { limit: 200 });
    return { map, details, log, c };
  } finally {
    jest.useRealTimers();
  }
}

beforeEach(() => mockBoard.mockReset().mockImplementation(async () => []));

describe("F14 · cada casilla: count y amount_cents del detalle = la cifra de la franja", () => {
  const scenarios: Array<[string, StaffScope, string]> = [
    ["dueño, todas las tiendas", owner, "all"],
    ["dueño, una tienda", owner, "est_2"],
    ["encargado de Op1 (limitado a su tienda)", manager, "all"],
    ["tienda sin datos", owner, "est_3"],
    ["vendedor (solo lo suyo y los saldos de su tienda)", sellerAna, "all"],
  ];
  for (const [name, scope, storeParam] of scenarios) {
    it(`${name}: las ocho casillas`, async () => {
      mockBoard.mockImplementation(async () => boardOf([webOrder(), webOrder({ id: "ow2", stage: "shipped", total_cents: 9000, display_id: 1043 }), webOrder({ id: "ow3", stage: "delivered" })]));
      const data = baseData();
      const { map, details } = await run(scope, storeParam, data);
      for (const k of NOW_KINDS) {
        const strip = stripFigure(map, k);
        const d = details[k];
        expect(d.count).toBe(strip.count);
        if (strip.amount_cents >= 0) expect(d.amount_cents).toBe(strip.amount_cents);
        if (strip.balance_cents !== undefined) expect(d.balance_cents).toBe(strip.balance_cents);
        // the rows (the whole set fits in one page here) add up to the figure, to the cent
        expect(d.rows).toHaveLength(d.count);
        expect(rowSum(k, d.rows as unknown as Array<Record<string, unknown>>)).toBe(d.amount_cents);
      }
    });
  }

  it("dueño, todas las tiendas: las cifras concretas de cada casilla (lo que el dueño ve en la franja)", async () => {
    mockBoard.mockImplementation(async () => boardOf([webOrder(), webOrder({ id: "ow2", stage: "shipped", total_cents: 9000, display_id: 1043 }), webOrder({ id: "ow3", stage: "delivered" })]));
    const { details } = await run(owner, "all", baseData());
    // lab: s1 (30000) + s3 (25000) + s7 (16000) + web ow1 (12000); the voided and the canceled sales are nowhere
    expect(details.lab).toMatchObject({ count: 4, amount_cents: 83000, balance_cents: 8000 });
    // to deliver: s2 + the packed web order; the delivered web order is nowhere
    expect(details.to_deliver).toMatchObject({ count: 2, amount_cents: 27000, balance_cents: 0 });
    // street: s1 5000 + s3 3000 + s4 1500 (delivered, still owes); overdue: s1 and s4 (s3 is promised for the 20th)
    expect(details.street).toMatchObject({ count: 3, amount_cents: 9500 });
    expect(details.overdue).toMatchObject({ count: 2, amount_cents: 6500 });
    expect(details.approvals).toMatchObject({ count: 2, amount_cents: 9000 + 10000 });
    expect(details.open_tills).toMatchObject({ count: 2, amount_cents: 13500 + 7000 });
    // today (Sun 6 Dec): oa 15000 + ob 7000; yesterday: oc 8000 + the web order oe 4000 (the voided line od does not count)
    expect(details.today).toMatchObject({ count: 2, amount_cents: 22000 });
    expect(details.yesterday).toMatchObject({ count: 2, amount_cents: 12000 });
  });

  it("el encargado de Op1 no ve nada de Op2 ni de la web; las consultas llevan su tienda", async () => {
    mockBoard.mockImplementation(async () => boardOf([webOrder()]));
    const { details, log } = await run(manager, "all", baseData());
    const stores = new Set([...details.lab.rows, ...details.street.rows, ...details.today.rows, ...details.approvals.rows, ...details.open_tills.rows].map((r) => (r as { store_id: string | null }).store_id));
    expect([...stores]).toEqual(["est_1"]);
    expect(details.lab.rows.some((r) => (r as { kind: string }).kind === "web_order")).toBe(false);
    const opens = log.filter((q) => q.sql.includes('"balance_cents" >'));
    expect(opens.length).toBeGreaterThan(0);
    for (const q of opens) expect(q.bindings).toContain("est_1");
    for (const q of opens) expect(q.bindings).not.toContain("est_2");
    await expect(startDetail(container(fakeDb(baseData(), []), baseData()), manager, STORES, "lab", "est_2")).rejects.toMatchObject({ reason: "forbidden_store", status: 403 });
    await expect(startDetail(container(fakeDb(baseData(), []), baseData()), manager, STORES, "lab", "web")).rejects.toMatchObject({ reason: "forbidden_store" });
  });

  it("el vendedor: sus aprobaciones, su laboratorio y los saldos de su tienda", async () => {
    const { details } = await run(sellerAna, "all", baseData());
    expect(details.approvals.rows.map((r) => (r as { id: string }).id)).toEqual(["ap1"]);
    expect(details.lab.rows.every((r) => (r as { kind: string }).kind === "sale")).toBe(true);
    expect(details.street.rows.map((r) => (r as { sale_id: string }).sale_id).sort()).toEqual(["s1", "s4"]);
  });

  it("tienda sin datos: todo en cero y sin filas", async () => {
    const { details } = await run(owner, "est_3", baseData());
    for (const k of NOW_KINDS) expect(details[k]).toMatchObject({ count: 0, amount_cents: 0, rows: [] });
  });

  it("una clave desconocida es un error 400", async () => {
    await expect(startDetail(container(fakeDb(baseData(), []), baseData()), owner, STORES, "nope", "all")).rejects.toMatchObject({ reason: "bad_kind", status: 400 });
    await expect(startDetail(container(fakeDb(baseData(), []), baseData()), owner, STORES, "nope", "all")).rejects.toBeInstanceOf(PosError);
  });

  it("paginación: la página no cambia count ni amount_cents y el orden es estable", async () => {
    const data = baseData();
    jest.useFakeTimers({ now: NOW, doNotFake: ["nextTick", "setImmediate", "clearImmediate", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "hrtime", "performance", "queueMicrotask"] });
    const c = container(fakeDb(data, []), data);
    try {
      const all = await startDetail(c, owner, STORES, "street", "all", { limit: 200 });
      const p1 = await startDetail(c, owner, STORES, "street", "all", { limit: 2, offset: 0 });
      const p2 = await startDetail(c, owner, STORES, "street", "all", { limit: 2, offset: 2 });
      expect([p1.count, p1.amount_cents]).toEqual([all.count, all.amount_cents]);
      expect([p2.count, p2.amount_cents]).toEqual([all.count, all.amount_cents]);
      expect([...p1.rows, ...p2.rows]).toEqual(all.rows);
      expect(p1).toMatchObject({ limit: 2, offset: 0 });
      expect(p2.rows).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("las filas: tienda, paciente, etapa, días en la etapa y días de atraso", async () => {
    mockBoard.mockImplementation(async () => boardOf([webOrder()]));
    const { details } = await run(owner, "all", baseData());
    const s1 = details.lab.rows.find((r) => (r as { sale_id: string }).sale_id === "s1") as unknown as Record<string, unknown>;
    expect(s1).toMatchObject({ kind: "sale", number: "Op1-000101", store_code: "Op1", store_name: "Tienda Op1", channel: "pos", stage: "in_lab", patient_name: "María Pérez", total_cents: 30000, balance_cents: 5000, promised_on: "2026-11-10", days_overdue: 26, sold_date_local: "2026-11-20" });
    // the lab stage began 25 Nov 12:00 UTC (history) → 11 days before Sunday 6 Dec (store calendar)
    expect(s1.stage_since).toBe("2026-11-25T12:00:00Z");
    expect(s1.days_in_stage).toBe(11);
    // a customer with no name falls back to the email
    const s3 = details.lab.rows.find((r) => (r as { sale_id: string }).sale_id === "s3") as unknown as Record<string, unknown>;
    expect(s3).toMatchObject({ patient_name: "luis.c@example.com", days_overdue: null });
    const web = details.lab.rows.find((r) => (r as { kind: string }).kind === "web_order") as unknown as Record<string, unknown>;
    expect(web).toMatchObject({ sale_id: null, order_id: "ow1", display_id: 1042, channel: "web", patient_name: "Ana Web", stage: "in_lab", balance_cents: 0, days_in_stage: 3 });
    const till = details.open_tills.rows[0] as unknown as Record<string, unknown>;
    expect(till).toMatchObject({ id: "cs1", store_code: "Op1", opening_cents: 10000, expected_cents: 13500 });
    const ap = details.approvals.rows.find((r) => (r as { id: string }).id === "ap2") as unknown as Record<string, unknown>;
    expect(ap).toMatchObject({ type: "below_minimum", amount_cents: 10000, store_code: "Op2" });
  });
});

describe("F14 · frontera de medianoche de Texas (America/Chicago)", () => {
  // Order A was sold at 23:30 of Sunday 6 Dec (Chicago, CST = UTC−6) and order B at 00:30 of Monday 7 Dec: the projection
  // (`sale_fact.sold_date_local`) gives them those two days. «Hoy» changes at 00:00 Texas time, not at 00:00 UTC.
  const at = (day: string, orderA: string, orderB: string) => {
    const d = baseData();
    d.sale_fact = [line({ order_id: orderA, sale_id: "sa", sold_date_local: day, total_cents: 11111 }), line({ order_id: orderB, sale_id: "sb", sold_date_local: nextDay(day), total_cents: 22222 })];
    return d;
  };
  const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

  const cases: Array<[string, string, string, number, number, number, number]> = [
    // [name, now (UTC), day of order A, today.count, today.amount, yesterday.count, yesterday.amount]
    ["invierno, 23:59:59 del domingo (05:59:59Z del lunes): hoy sigue siendo el domingo", "2026-12-07T05:59:59Z", "2026-12-06", 1, 11111, 0, 0],
    ["invierno, 00:00:00 del lunes (06:00:00Z): hoy es el lunes y ayer el domingo", "2026-12-07T06:00:00Z", "2026-12-06", 1, 22222, 1, 11111],
    ["verano, 23:59:59 (04:59:59Z, CDT = UTC−5)", "2026-07-07T04:59:59Z", "2026-07-06", 1, 11111, 0, 0],
    ["verano, 00:00:00 (05:00:00Z)", "2026-07-07T05:00:00Z", "2026-07-06", 1, 22222, 1, 11111],
  ];
  for (const [name, now, day, tc, ta, yc, ya] of cases) {
    it(name, async () => {
      const { map, details } = await run(owner, "all", at(day, "oA", "oB"), new Date(now));
      expect(localParts(new Date(now), "America/Chicago").date).toBe(map.today);
      expect(details.today).toMatchObject({ count: tc, amount_cents: ta });
      expect(details.yesterday).toMatchObject({ count: yc, amount_cents: ya });
      expect([map.periods.today.count, map.periods.today.sales_cents]).toEqual([tc, ta]);
      expect([map.periods.yesterday.count, map.periods.yesterday.sales_cents]).toEqual([yc, ya]);
    });
  }
});

describe("F14 · funciones puras", () => {
  const sale1 = (o: Partial<OpenSaleRow> = {}): OpenSaleRow => ({ id: "s", establishment_id: "est_1", seller_id: "u1", order_id: "o", status: "completed", total_cents: 20000, balance_cents: 0, promised_on: null, delivered_at: null, ...o });

  it("pendingOf (la API de siempre, la que usa receivables-aging) = la lectura de los mismos conjuntos", () => {
    const sales = [sale1({ id: "a", order_id: "o1", balance_cents: 500, promised_on: "2026-11-01" }), sale1({ id: "b", order_id: "o2" }), sale1({ id: "c", order_id: "o3", establishment_id: "est_2", balance_cents: 900, delivered_at: "2026-11-01T00:00:00Z" })];
    const stageOf = (id: string | null) => (id === "o2" ? ("shipped" as const) : id ? ("in_lab" as const) : undefined);
    const opts = { today: "2026-12-06", ownSellerId: null, collectStores: null };
    const sets = nowSetsOf({ open: sales, stageOf, ...opts });
    expect(pendingOf(sales, stageOf, opts).pending).toEqual({ in_lab: pendingOfSets(sets).in_lab, to_deliver: pendingOfSets(sets).to_deliver, on_street: pendingOfSets(sets).on_street, overdue_balances: pendingOfSets(sets).overdue_balances });
    expect(pendingOf(sales, stageOf, opts).byStore).toEqual(storePendingOf(sets));
    expect(pendingOfSets(sets)).toMatchObject({ in_lab: { count: 1, cents: 20000, balance_cents: 500 }, to_deliver: { count: 1 }, on_street: { count: 2, cents: 1400 }, overdue_balances: { count: 1, cents: 500 } });
  });

  it("webPendingOf es la lectura de webPendingLists (etapas y terminales)", () => {
    const w = webPendingOf([webOrder(), webOrder({ id: "x", stage: "shipped", total_cents: 500 }), webOrder({ id: "y", stage: "delivered" }), webOrder({ id: "z", terminal: "canceled" })]);
    expect(w).toEqual({ in_lab: { count: 1, cents: 12000, balance_cents: 0 }, to_deliver: { count: 1, cents: 500, balance_cents: 0 } });
  });

  it("periodSales: la cifra de ayer/hoy es la suma de las filas que lista", () => {
    const l = (o: Partial<InsightLine>): InsightLine => ({ order_id: "o", sale_id: "s", channel: "pos", establishment_id: "est_1", terminal_id: null, seller_id: null, seller_code: null, product_id: null, sku: null, title: null, brand: null, brand_slug: null, category: "frame", lens_design: null, lens_material: null, lens_photo: null, lens_ar: null, payment_methods: null, qty: 1, total_cents: 100, tax_cents: 0, sold_date_local: "2026-12-06", hour: 9, ...o });
    const lines = [l({ order_id: "a", total_cents: 100 }), l({ order_id: "a", total_cents: 250, qty: 2 }), l({ order_id: "b", total_cents: 300 }), l({ order_id: "c", sold_date_local: "2026-12-05", total_cents: 999 })];
    const pr = periodRanges("2026-12-06", 0);
    const t = periodSales(lines, pr.ranges.today);
    expect(t).toMatchObject({ count: 2, sales_cents: 650 });
    expect(t.rows.map((r) => [r.order_id, r.total_cents, r.units])).toEqual([["a", 350, 3], ["b", 300, 1]]);
    expect(nowFigureOf(nowSetsOf({ lines, days: { yesterday: pr.ranges.yesterday, today: pr.ranges.today }, today: "2026-12-06", ownSellerId: null, collectStores: null }), "yesterday")).toMatchObject({ count: 1, amount_cents: 999 });
  });

  it("nowPage: 1…200, por defecto 50; offset ≥ 0", () => {
    expect(nowPage(undefined, undefined)).toEqual({ limit: 50, offset: 0 });
    expect(nowPage("10", "20")).toEqual({ limit: 10, offset: 20 });
    expect(nowPage("9999", "-3")).toEqual({ limit: 200, offset: 0 });
    expect(nowPage("0", "x")).toEqual({ limit: 50, offset: 0 });
  });

  it("stageSince: la última vez que la etapa aparece en el historial", () => {
    const h = [{ stage: "in_lab", at: "2026-11-01T00:00:00Z" }, { stage: "shipped", at: "2026-11-05T00:00:00Z" }, { stage: "in_lab", at: "2026-11-09T00:00:00Z" }];
    expect(stageSince(h, "in_lab")).toBe("2026-11-09T00:00:00Z");
    expect(stageSince(h, "delivered")).toBeNull();
    expect(stageSince(undefined, "in_lab")).toBeNull();
  });

  it("la ruta nueva la pueden leer todos los roles (la limita su alcance), pero solo por GET", () => {
    expect(isAllowedForRestrictedRole("GET", "/admin/pos/start-map/detail?kind=lab&store=all")).toBe(true);
    expect(isAllowedForRestrictedRole("POST", "/admin/pos/start-map/detail")).toBe(false);
    expect(isAllowedForRestrictedRole("GET", "/admin/pos/start-map/other")).toBe(false);
  });
});

// ── F16 · una sola definición de aprobación pendiente ────────────────────────

describe("F16 · aprobaciones: la franja, el detalle y Estado de tienda cuentan lo mismo (pendiente Y no vencida)", () => {
  it("con una vencida y una viva en la misma tienda: pending.approvals === 1 y /detail?kind=approvals devuelve 1 fila", async () => {
    const { map, details } = await run(owner, "est_1", baseData());
    // est_1 holds ap1 (live), ap3 (pending but expired) and ap4 (already approved)
    expect(map.pending.approvals).toBe(1);
    expect(details.approvals.count).toBe(1);
    expect(details.approvals.rows).toHaveLength(1);
    expect((details.approvals.rows[0] as { id: string }).id).toBe("ap1");
  });

  it("listApprovals(status=pending) y la franja dan el mismo número para los mismos datos", async () => {
    const data = baseData();
    const { map } = await run(owner, "est_1", data);
    const svc = { listDiscountApprovals: jest.fn(async (where: Record<string, unknown>) => data.discount_approval.filter((r) => r.establishment_id === where.establishment_id?.[0 as never] && r.status === where.status).map((r) => ({ ...r, terminal_id: null, limit_pct: null, below_minimum: false, discount_pct: 10, lines: [], reason: null, decided_by: null, decided_at: null, decision_note: null, sale_id: null }))) };
    const { listApprovals } = await import("../src/lib/pos-data");
    jest.useFakeTimers({ now: NOW, doNotFake: ["nextTick", "setImmediate", "clearImmediate", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "hrtime", "performance", "queueMicrotask"] });
    try {
      const rows = await listApprovals({ resolve: (k: string) => (k === "pos" ? svc : undefined) } as never, { status: "pending", establishmentIds: ["est_1"] });
      expect(rows).toHaveLength(map.pending.approvals);
      expect(rows.map((r) => r.id)).toEqual(["ap1"]);
    } finally {
      jest.useRealTimers();
    }
  });
});
