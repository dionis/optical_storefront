/**
 * F27 · correcting the articles of a recorded sale, end to end through the routes over an in-memory database: prices only what
 * changed, moves the totals by the difference, writes everything or nothing, and the books (the real `ledgerOf` and books
 * audit) read the new figures to the cent.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { POST as apply } from "../src/api/admin/pos/sales/[id]/lines/route";
import { POST as preview } from "../src/api/admin/pos/sales/[id]/lines/preview/route";
import { recordAudit } from "../src/lib/audit";
import { booksAuditOf } from "../src/lib/books-audit";
import { ledgerOf, type LedgerFact } from "../src/lib/financial-statement";
import { syncOrderToSheet } from "../src/lib/gsheet-sync";
import { computeLensBreakdown } from "../src/lib/lens-quote";
import { fetchBoardOrder } from "../src/lib/order-board";
import { posScope, saleInScope } from "../src/lib/pos-route";
import { correctionMark, saleCorrections } from "../src/lib/sale-corrections";
import { isAllowedForRestrictedRole } from "../src/lib/staff-roles";
import { setSaleStoreFrameCost } from "../src/lib/store-frame-cost";
import { listWarranties } from "../src/lib/warranty-data";
import { PRESCRIPTION_MODULE } from "../src/modules/prescription";
import { FRAME, AR, MAKER } from "./warranty-fixture";
import { RULES, TZ, rule } from "./f21-fixture";

jest.mock("../src/lib/lens-quote", () => ({ ...jest.requireActual("../src/lib/lens-quote"), computeLensBreakdown: jest.fn() }));
jest.mock("../src/lib/store-pricing-data", () => ({ openRules: jest.fn(async () => []), productPrices: jest.fn(async () => []) }));
jest.mock("../src/lib/store-settings", () => ({ resolveStoreSettings: jest.fn(async () => ({ frame_tax_rate: 0.0825 })) }));
jest.mock("../src/lib/warranty-data", () => ({ listWarranties: jest.fn() }));
jest.mock("../src/lib/frame-specs", () => ({ loadProductMetadata: jest.fn(async () => new Map()), frameBrand: jest.fn(() => null), posFrameSpecs: jest.fn(() => ({})) }));
jest.mock("../src/lib/store-assortment-data", () => ({ listAssortmentRules: jest.fn(async () => []), effectiveAssortmentRules: jest.fn(async () => []) }));
jest.mock("../src/lib/establishments", () => ({ ...jest.requireActual("../src/lib/establishments"), listEstablishments: jest.fn(async () => [{ id: "est_1", code: "Op1", is_active: true }]) }));
jest.mock("../src/lib/pos-settings", () => ({ ...jest.requireActual("../src/lib/pos-settings"), getPosSettings: jest.fn(async () => ({ discount_limits: {}, rx_use: {} })) }));
jest.mock("../src/lib/audit", () => ({ recordAudit: jest.fn(), listAudit: jest.fn(async () => []) }));
jest.mock("../src/lib/gsheet-sync", () => ({ syncOrderToSheet: jest.fn(async () => undefined) }));
jest.mock("../src/lib/order-board", () => ({ ...jest.requireActual("../src/lib/order-board"), fetchBoardOrder: jest.fn() }));
jest.mock("../src/lib/sale-facts", () => ({ ...jest.requireActual("../src/lib/sale-facts"), projectOrder: jest.fn(async () => undefined) }));
jest.mock("../src/lib/pos-sale-route", () => ({ creatorRoleOf: jest.fn(async () => null) }));
jest.mock("../src/lib/pos-route", () => ({ ...jest.requireActual("../src/lib/pos-route"), posScope: jest.fn(), saleInScope: jest.fn() }));
jest.mock("../src/lib/late-entries", () => ({ staffNames: jest.fn(async () => new Map([["u_owner", "Dueño"]])) }));
// The books' own engine over the in-memory rows (loadLedger's reads are the database's business).
jest.mock("../src/lib/financial-statement", () => {
  const actual = jest.requireActual("../src/lib/financial-statement");
  return { ...actual, loadLedger: jest.fn(async (_c: unknown, _m: unknown, _s: unknown, opts: { factsOverride?: { orderId: string; facts: unknown[] } }) => books(opts.factsOverride).loaded) };
});

type Row = Record<string, any>;
let db: Record<string, Row[]>;
let failInsert: boolean;
let beforeTransaction: (() => void) | null;
const JSON_COLUMNS = new Set(["metadata", "totals", "before", "after", "changes", "own_frame_photo_keys", "payment_methods"]);
const stored = (patch: Row) => Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, JSON_COLUMNS.has(k) && typeof v === "string" ? JSON.parse(v) : v]));

function fakePg() {
  const pg = ((table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    const rows = () => (db[table] ??= []).filter((r) => filters.every((f) => f(r)));
    let order: [string, string] | null = null;
    const sorted = () => (order ? [...rows()].sort((a, b) => (a[order![0]] < b[order![0]] ? -1 : 1) * (order![1] === "desc" ? -1 : 1)) : rows());
    const q: any = {
      where: (w: Row) => (filters.push((r) => Object.entries(w).every(([k, v]) => r[k] === v)), q),
      whereNull: (c: string) => (filters.push((r) => r[c] == null), q),
      whereIn: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), q),
      whereNotNull: () => q,
      forUpdate: () => q,
      orderBy: (c: string, dir = "asc") => ((order = [c, dir]), q),
      select: () => q,
      first: async () => structuredClone(sorted()[0]),
      update: async (patch: Row) => (rows().forEach((r) => Object.assign(r, stored(patch))), rows().length),
      insert: async (row: Row) => {
        if (failInsert) throw new Error("disk full");
        (db[table] ??= []).push(stored(row));
      },
      then: (ok: (v: Row[]) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(structuredClone(sorted())).then(ok, ko),
    };
    return q;
  }) as any;
  pg.transaction = async (run: (trx: unknown) => Promise<void>) => {
    beforeTransaction?.();
    const copy = structuredClone(db);
    try {
      await run(pg);
    } catch (e) {
      db = copy;
      throw e;
    }
  };
  pg.raw = async () => ({ rows: [] });
  return pg;
}

const orderUpdates = jest.fn(async (_id: string, _data: Row) => undefined);
const warned = jest.fn();
function container() {
  const pg = fakePg();
  const registry: Record<string, unknown> = {
    [ContainerRegistrationKeys.PG_CONNECTION]: pg,
    [ContainerRegistrationKeys.LOGGER]: { info: jest.fn(), warn: warned, error: warned },
    [ContainerRegistrationKeys.QUERY]: {
      graph: jest.fn(async ({ entity, filters }: { entity: string; filters: { id: unknown } }) => {
        if (entity !== "order") return { data: [] };
        const items = db.order_item.map((oi) => ({ ...db.order_line_item.find((l) => l.id === oi.item_id)!, unit_price: oi.unit_price, metadata: oi.metadata, quantity: oi.quantity }));
        return { data: [{ id: filters.id, created_at: "2026-11-05T16:00:00Z", metadata: { source: "pos", pos_sale_id: "poss_1", establishment_id: "est_1" }, items: structuredClone(items) }] };
      }),
    },
    [Modules.ORDER]: { retrieveOrder: jest.fn(async () => ({ metadata: {} })), updateOrders: orderUpdates },
    pos: { listPosSales: jest.fn(async () => structuredClone(db.pos_sale)), listPosSalePayments: jest.fn(async () => []), listPosTrays: jest.fn(async () => []), createPosTrays: jest.fn(), updatePosTrays: jest.fn() },
    [PRESCRIPTION_MODULE]: { validate: jest.fn(() => null) },
  };
  return { resolve: (key: string) => registry[key] ?? registry.pos } as never;
}

/** The books of November for the one store, from the rows of the database (facts + the line's frame cost). */
const RULES_F27 = [...RULES, rule("frame_brand", "flexure", 20)];
function books(override?: { orderId: string; facts: unknown[] }) {
  let facts = db.sale_fact.map((f) => {
    const md = db.order_line_item.find((l) => l.id === f.line_item_id)!.metadata;
    return { ...f, store_frame_cost_cents: md.kind === "store-frame" ? md.store_frame.cost_cents ?? null : null } as unknown as LedgerFact;
  });
  if (override) facts = [...facts.filter((f) => f.order_id !== override.orderId), ...(override.facts as LedgerFact[])];
  const shownStores = [{ id: "est_1", code: "Op1", name: "Norte", kind: "own", settlement_pct: null }];
  const ledger = ledgerOf({ months: ["2026-10", "2026-11"], facts, pays: [], rules: RULES_F27, toggles: [], items: [], brandOf: () => "flexure", pctOf: () => 4, storeIds: ["est_1"], activeStoreIds: ["est_1"], tz: TZ, web: false, onlineStoreId: null, feeBySale: new Map(), shippingByOrder: new Map(), overrides: new Map(), collectOrders: true } as never);
  return { loaded: { ledger, shownStores, rules: RULES_F27, items: [], toggles: [], activeStoreIds: ["est_1"] } as never };
}
const account = () => (books().loaded as any).ledger[1].entities.get("est_1").orders.order_1;
const auditFailures = () => booksAuditOf(books().loaded, ["2026-11"]).summary.failed;

const breakdown = computeLensBreakdown as jest.MockedFunction<typeof computeLensBreakdown>;
const prices: Record<string, number> = { sv: 6000, pal: 15000, "frame-only": 0 };

const sale = () => ({ ...db.pos_sale[0], edited_at: db.pos_sale[0].edited_at ? new Date(db.pos_sale[0].edited_at).toISOString() : null }) as never;
const owner = { is_admin: true, role: "owner", user_id: "u_owner", establishment_ids: null, privileges: [] as string[] };
const clerk = (privileges: string[] = []) => ({ is_admin: false, role: "manager", user_id: "u_mgr", establishment_ids: ["est_1"], privileges });

/** A store Ray-Ban ($80, cost $30) with SV lenses ($60): total $140, $100 paid. */
function seed() {
  const metadata = {
    kind: "store-frame", channel: "pos", lens_config: { design_code: "sv", material_code: "cr39", photo_code: null, ar_code: null, finish: null },
    prescription_id: "rx_1", list_price: 140, discount_pct: 0, approved_by: null, frame_price: 80, lens_addon: 60, tax_amount: 0, tax_rate: 0, price_pretax: 140, frame_source: "store_frame", promo: null,
    frame_handling: "frame_supplied", own_frame: null, store_frame: { description: "Ray-Ban — RB", photo_url: null, price: 80, cost_cents: 3000, brand: "Ray-Ban" },
  };
  db = {
    order_line_item: [{ id: "li_1", title: "Ray-Ban — RB", variant_id: null, product_id: null, unit_price: 140, metadata }],
    order_item: [{ item_id: "li_1", order_id: "order_1", quantity: 1, unit_price: 140, metadata: structuredClone(metadata) }],
    order_summary: [{ id: "os_1", order_id: "order_1", version: 1, totals: { current_order_total: 140, original_order_total: 140, pending_difference: 40, raw_current_order_total: { value: "140", precision: 20 } } }],
    pos_sale: [{ id: "poss_1", number: "Op1-000001", order_id: "order_1", establishment_id: "est_1", seller_id: "u_s", status: "completed", created_at: "2026-11-05T16:00:00Z", list_cents: 14000, discount_cents: 0, total_cents: 14000, warranty_cents: 0, paid_cents: 10000, insurance_cents: 0, balance_cents: 4000, discount_pct: 0, promotion: null, rx_use: "full", rx_pending: false, tray: 3, delivered_at: null, edited_at: null }],
    sale_fact: [{ order_id: "order_1", line_item_id: "li_1", sale_id: "poss_1", channel: "pos", establishment_id: "est_1", seller_id: "u_s", seller_code: "ANA", product_id: null, sku: null, qty: 1, total_cents: 14000, tax_cents: 0, lens_design: "sv", lens_material: "cr39", lens_photo: null, lens_ar: null, lens_finish: null, sold_date_local: "2026-11-05", category: "store_frame", warranty_cents: 0, warranty_tax_cents: 0 }],
    prescription: [], lens_design: [{ code: "sv", category: "sv", requires_add: false }, { code: "pal", category: "progressive", requires_add: true }], pos_sale_correction: [],
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  failInsert = false;
  beforeTransaction = null;
  seed();
  (listWarranties as jest.Mock).mockResolvedValue([FRAME, AR, MAKER]);
  breakdown.mockImplementation(async (_pg, selection: any) => ({ lens_base_cents: prices[selection.design_code], photo_cents: 0, ar_cents: selection.ar_code ? 4000 : 0, total_cents: 0, category: selection.design_code === "pal" ? "progressive" : "sv", requires_add: selection.design_code === "pal", finish: null, cost_cents: null }) as never);
  (fetchBoardOrder as jest.Mock).mockResolvedValue({ stage: "confirmed" });
  (posScope as jest.Mock).mockResolvedValue(owner);
  (saleInScope as jest.Mock).mockImplementation(async () => sale());
});

async function call(handler: (req: never, res: never) => Promise<void>, body: Record<string, unknown>) {
  const out = { status: 200, body: undefined as never as Record<string, any> };
  const res = { status: (s: number) => ((out.status = s), res), json: (b: Record<string, any>) => (out.body = b) };
  await handler({ scope: container(), body, params: { id: "poss_1" }, auth_context: { actor_id: "u" } } as never, res as never);
  return out;
}
const line = (over: Record<string, unknown> = {}) => ({ line_item_id: "li_1", ...over });
const AR_SEL = { design_code: "sv", material_code: "cr39", ar_code: "ar-blue" };
const body = (l: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ lines: [line(l)], reason: "customer_changed_mind", ...over });
/** preview, then apply what it showed. */
async function correct(l: Record<string, unknown>, over: Record<string, unknown> = {}) {
  const p = await call(preview, body(l, over));
  if (p.status !== 200) return p;
  return call(apply, body(l, { expected_total_cents: p.body.expected_total_cents, ...over }));
}


it("the starting books: cost = the frame's $30 + rules; audit clean", () => {
  expect(account()).toMatchObject({ net: 14000, cogs: 4300 });
  expect(auditFailures()).toBe(0);
});

describe("C1 · preview and quote_changed", () => {
  it("saves nothing and shows before, after, the difference and the figures", async () => {
    const copy = structuredClone(db);
    const out = await call(preview, body({ selection: AR_SEL }));
    expect(db).toEqual(copy);
    expect(out.body).toMatchObject({ expected_total_cents: 18000, diff: { total: 40, balance: 40 }, needs_approval: false, requires_ack: false, notices: ["balance_due"] });
    expect(out.body.before.totals).toMatchObject({ total: 140, paid: 100, balance: 40 });
    expect(out.body.after.totals).toMatchObject({ total: 180, balance: 80 });
    expect(out.body.cost.before).toMatchObject({ cogs_cents: 4300, gross_profit_cents: 9700 });
    expect(out.body.cost.after.net_cents).toBe(18000);
  });

  it("another total than the one shown: 409 quote_changed, nothing written", async () => {
    const copy = structuredClone(db);
    for (const expected_total_cents of [17999, undefined]) {
      expect(await call(apply, body({ selection: AR_SEL }, { expected_total_cents }))).toMatchObject({ status: 409, body: { reason: "quote_changed" } });
    }
    expect(db).toEqual(copy);
  });

  it("the line sent back as it was: nothing_to_change", async () => {
    const whole = { kind: "store_frame", selection: { design_code: "sv", material_code: "cr39" }, description: "Ray-Ban — RB", store_frame: { brand: "Ray-Ban" }, frame_price_cents: 8000, frame_cost_cents: 3000 };
    for (const l of [{}, whole]) {
      expect(await call(apply, body(l, { expected_total_cents: 14000 }))).toMatchObject({ status: 422, body: { reason: "nothing_to_change" } });
    }
  });

  it("reasons: one of the list; «other» with a note; «cost_fix» only for the cost", async () => {
    expect((await call(apply, body({}, { reason: "x" }))).body.reason).toBe("bad_correction_reason");
    expect((await call(apply, body({}, { reason: "other", note: "abc" }))).body.reason).toBe("correction_note_required");
    expect((await call(apply, body({ selection: AR_SEL }, { reason: "cost_fix", expected_total_cents: 18000 }))).body.reason).toBe("bad_correction_reason");
  });
});

describe("C2 · money", () => {
  it("up (anti-reflective and its warranty): both line rows, order, sale, fact, history, audit, sheet; payments untouched", async () => {
    const out = await correct({ selection: AR_SEL, warranty_ids: ["poswar_ar"] });
    expect(out.status).toBe(200);
    expect(out.body.totals).toMatchObject({ total: 200, paid: 100, balance: 100 });
    for (const row of [db.order_line_item[0], db.order_item[0]]) {
      expect(row.unit_price).toBe(200);
      expect(row.metadata).toMatchObject({ list_price: 200, prescription_id: "rx_1", lens_config: { ar_code: "ar-blue" }, warranties: [{ id: "poswar_ar", price_cents: 2000 }] });
    }
    expect(db.order_summary[0].totals).toMatchObject({ current_order_total: 200, original_order_total: 140, pending_difference: 100, raw_current_order_total: { value: "200" } });
    expect(db.pos_sale[0]).toMatchObject({ number: "Op1-000001", created_at: "2026-11-05T16:00:00Z", list_cents: 20000, total_cents: 20000, warranty_cents: 2000, paid_cents: 10000, balance_cents: 10000, edited_by: "u_owner", warranty_offered: true });
    expect(db.sale_fact[0]).toMatchObject({ total_cents: 20000, warranty_cents: 2000, lens_ar: "ar-blue", sold_date_local: "2026-11-05" });
    expect(db.pos_sale_correction).toHaveLength(1);
    expect(db.pos_sale_correction[0]).toMatchObject({ actor_id: "u_owner", reason: "customer_changed_mind", before_total_cents: 14000, after_total_cents: 20000 });
    expect(db.pos_sale_correction[0].before.lines[0].unit_price).toBe(140);
    expect(db.pos_sale_correction[0].after.lines[0].unit_price).toBe(200);
    expect(recordAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "sale.lines_corrected", entityId: "poss_1" }));
    expect(syncOrderToSheet).toHaveBeenCalled();
    expect(account().net).toBe(20000);
    expect(auditFailures()).toBe(0);
  });

  it("down: what was paid above the new total is the customer's credit; nothing is refunded", async () => {
    db.pos_sale[0].paid_cents = 14000;
    db.pos_sale[0].balance_cents = 0;
    const out = await correct({ frame_price_cents: 5000 });
    expect(out.body).toMatchObject({ totals: { total: 110, paid: 140, balance: -30 }, notices: expect.arrayContaining(["customer_credit"]) });
    expect(db.pos_sale[0]).toMatchObject({ total_cents: 11000, paid_cents: 14000, balance_cents: -3000 });
    expect(orderUpdates).toHaveBeenCalledWith("order_1", { metadata: expect.objectContaining({ balance_due_cents: 0, credit_cents: 3000 }) });
    expect(auditFailures()).toBe(0);
  });

  it("lenses → frame only: the frame is taxed, the prescription is kept for later; and back", async () => {
    const out = await correct({ selection: { design_code: "frame-only" } });
    expect(out.body.totals).toMatchObject({ total: 86.6, tax: 6.6 });
    expect(db.order_item[0].metadata).toMatchObject({ lens_config: { design_code: "frame-only" }, prescription_id: null, prescription_id_kept: "rx_1", tax_amount: 6.6 });
    expect(db.sale_fact[0]).toMatchObject({ total_cents: 8660, tax_cents: 660, lens_design: null });
    expect(account()).toMatchObject({ net: 8000 });
    expect(auditFailures()).toBe(0);
    await correct({ selection: { design_code: "sv", material_code: "cr39" } });
    expect(db.order_item[0].metadata.prescription_id).toBe("rx_1");
    expect(db.pos_sale[0]).toMatchObject({ total_cents: 14000, discount_cents: 0 });
    expect(db.pos_sale_correction).toHaveLength(2);
  });

  it("the sale's discount is kept and applied to today's list; the frame's typed price is found again", async () => {
    const md = { ...db.order_item[0].metadata, discount_pct: 10, frame_price: 72, lens_addon: 54 };
    db.order_item[0].metadata = md;
    db.order_item[0].unit_price = db.order_line_item[0].unit_price = 126;
    Object.assign(db.pos_sale[0], { discount_pct: 10, discount_cents: 1400, total_cents: 12600, balance_cents: 2600 });
    const out = await correct({ selection: AR_SEL });
    expect(out.body.totals).toMatchObject({ list: 180, discount: 18, total: 162 });
  });

  it("a progressive needs the ADD: the sale's validation runs again", async () => {
    db.prescription = [{ id: "rx_1", od_sph: -1, os_sph: -1, pd: 62, created_at: "2026-11-05T16:00:00Z" }];
    const out = await call(preview, body({ selection: { design_code: "pal", material_code: "cr39" } }));
    expect(out.status).toBe(422);
    expect(String(out.body.reason)).toMatch(/add/i);
  });
});

describe("C2 · all or nothing, one at a time", () => {
  it("a failure in the last write leaves everything as it was", async () => {
    const copy = structuredClone(db);
    failInsert = true;
    expect(await correct({ selection: AR_SEL })).toMatchObject({ status: 500 });
    expect(db).toEqual(copy);
  });

  it("a payment or another correction between the quote and the write: 409, nothing written", async () => {
    beforeTransaction = () => Object.assign(db.pos_sale[0], { paid_cents: 12000 });
    expect(await correct({ selection: AR_SEL })).toMatchObject({ status: 409, body: { reason: "quote_changed" } });
    expect(db.pos_sale[0].total_cents).toBe(14000);
    expect(db.order_item[0].unit_price).toBe(140);
    expect(db.pos_sale_correction).toHaveLength(0);
  });

  it("two in a row: the second one holding the first screen's total is refused", async () => {
    await correct({ selection: AR_SEL });
    expect(await call(apply, body({ selection: { design_code: "frame-only" } }, { expected_total_cents: 14000 }))).toMatchObject({ status: 409 });
    expect(db.pos_sale[0].total_cents).toBe(18000);
  });
});

describe("C3 · who and when", () => {
  it("articles: owner and superadmin, as «Corregir los pagos»; the guard lets «Gestionar costos» through for the cost", () => {
    for (const url of ["/admin/pos/sales/s/lines", "/admin/pos/sales/s/lines/preview"]) {
      expect(isAllowedForRestrictedRole("POST", url, ["costs.manage"])).toBe(true);
      expect(isAllowedForRestrictedRole("POST", url, ["payments.manage"])).toBe(false);
    }
    expect(isAllowedForRestrictedRole("POST", "/admin/pos/sales/s/payments/correct", ["payments.manage", "costs.manage"])).toBe(false);
  });

  it("a restricted role: never the articles; the cost with «Gestionar costos», even on a delivered sale", async () => {
    (posScope as jest.Mock).mockResolvedValue(clerk(["costs.manage"]));
    expect(await call(preview, body({ selection: AR_SEL }))).toMatchObject({ status: 403 });
    db.pos_sale[0].delivered_at = "2026-11-10T00:00:00Z";
    expect((await correct({ frame_cost_cents: 3500 }, { reason: "cost_fix" })).status).toBe(200);
    (posScope as jest.Mock).mockResolvedValue(clerk());
    expect(await correct({ frame_cost_cents: 3600 }, { reason: "cost_fix" })).toMatchObject({ status: 403 });
  });

  it("voided and deleted: 409; in the lab: only with ack_in_lab", async () => {
    (fetchBoardOrder as jest.Mock).mockResolvedValue({ stage: "in_lab" });
    expect(await correct({ selection: AR_SEL })).toMatchObject({ status: 409, body: { reason: "in_lab_ack_required" } });
    expect((await call(preview, body({ selection: AR_SEL }))).body).toMatchObject({ requires_ack: true, notices: expect.arrayContaining(["reprint_lab"]) });
    expect((await correct({ selection: AR_SEL }, { ack_in_lab: true })).status).toBe(200);
    db.pos_sale[0].status = "voided";
    expect(await call(preview, body({}))).toMatchObject({ status: 409, body: { reason: "sale_voided" } });
    Object.assign(db.pos_sale[0], { status: "completed", deleted_at: "2026-11-12T00:00:00Z" });
    expect(await call(preview, body({}))).toMatchObject({ status: 409, body: { reason: "sale_deleted" } });
  });
});

describe("«Costo y precio» of a store frame: every derived figure follows", () => {
  it("cost only: no money moves, no quote; cost of goods, gross profit and margin follow to the cent", async () => {
    const before = account();
    const summary = structuredClone(db.order_summary);
    const out = await correct({ frame_cost_cents: 4550 }, { reason: "cost_fix" });
    expect(out.status).toBe(200);
    expect(breakdown).not.toHaveBeenCalled();
    expect(db.order_item[0].metadata.store_frame.cost_cents).toBe(4550);
    expect(db.order_line_item[0].metadata.store_frame.cost_cents).toBe(4550);
    expect(db.pos_sale[0]).toMatchObject({ total_cents: 14000, balance_cents: 4000 });
    expect(db.order_summary).toEqual(summary);
    expect(account().cogs).toBe(before.cogs + 1550);
    expect(out.body.figures).toMatchObject({ cogs_cents: 5850, gross_profit_cents: 14000 - 5850, margin_pct: 58.21 });
    expect(syncOrderToSheet).toHaveBeenCalled();
    expect(auditFailures()).toBe(0);
    // Not on paper: no «Corregido» mark, and the history hides it from who does not see costs.
    expect(await correctionMark(container(), "poss_1")).toBeNull();
    expect((await saleCorrections(container(), "poss_1", false))[0].changes).toEqual([]);
    expect((await saleCorrections(container(), "poss_1", true))[0]).toMatchObject({ by: "Dueño", before_total: 140, after_total: 140, changes: [{ es: "Costo de la montura: $30.00 → $45.50" }] });
  });

  it("price and cost: net, cost of goods, gross profit, commission, percent rule and the store's result change by exactly that", async () => {
    const figures = () => {
      const e = (books().loaded as any).ledger[1].entities.get("est_1");
      return { ...account(), store_net: e.net_sales, store_cogs: e.cogs.total, store_commissions: e.commissions };
    };
    const a = figures();
    expect(a).toMatchObject({ net: 14000, cogs: 4300, seller_commission: 560, store_commissions: 560 });
    expect(a.percent_rules).toEqual([expect.objectContaining({ cents: 420 })]);
    const out = await correct({ frame_price_cents: 9500, frame_cost_cents: 4000 });
    expect(out.status).toBe(200);
    const b = figures();
    expect(b).toMatchObject({ net: 15500, gross: 15500, cogs: 5300, seller_commission: 620, store_net: 15500, store_cogs: 5300, store_commissions: 620 });
    expect(b.percent_rules).toEqual([expect.objectContaining({ cents: 465 })]);
    expect(out.body.figures).toMatchObject({ net_cents: 15500, cogs_cents: 5300, gross_profit_cents: 10200, seller_commission_cents: 620, percent_rules_cents: 465 });
    expect(db.order_item[0].metadata.store_frame).toMatchObject({ price: 95, cost_cents: 4000 });
    expect(await correctionMark(container(), "poss_1")).toMatchObject({ count: 1 });
    expect(auditFailures()).toBe(0);
  });

  it("warnings, not blocks: below cost, 0; never negative", async () => {
    expect((await call(preview, body({ frame_cost_cents: 9000 }))).body.notices).toContain("below_cost");
    expect((await call(preview, body({ frame_price_cents: 0, frame_cost_cents: 0 }))).body.notices).toEqual(expect.arrayContaining(["zero_price", "zero_cost"]));
    expect((await call(preview, body({ frame_price_cents: -1 }))).body.reason).toBe("bad_store_frame_price");
    expect((await call(preview, body({ frame_cost_cents: -1 }))).body.reason).toBe("bad_store_frame_cost");
  });

  it("the older «store-frame-cost» writes the line through the same place", async () => {
    const pg = (container() as any).resolve(ContainerRegistrationKeys.PG_CONNECTION);
    const find = () => ({ join: () => ({ where: () => ({ whereNull: () => ({ whereRaw: () => ({ first: async () => ({ id: "li_1", metadata: db.order_line_item[0].metadata }) }) }) }) }) });
    const wrapped = Object.assign((t: string) => (t === "order_line_item as li" ? find() : pg(t)), { transaction: pg.transaction });
    const r = await setSaleStoreFrameCost({ resolve: () => wrapped } as never, { id: "poss_1", order_id: "order_1" }, 12.5);
    expect(r).toEqual({ cost_cents: 1250, previous_cents: 3000 });
    expect(db.order_item[0].metadata.store_frame).toMatchObject({ cost_cents: 1250, price: 80 });
    expect(db.order_item[0].unit_price).toBe(140);
  });
});
