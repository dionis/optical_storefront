import { knex, type Knex } from "@mikro-orm/knex";
import type { MedusaContainer } from "@medusajs/framework/types";
import type { CostRule } from "../src/lib/costing";
import { emptyParts, partsOfWaterfall, waterfallDollars, type Waterfall } from "../src/lib/finance-waterfall";
import { INSURANCE_ROWS_MAX, saleListRowOf, salesSummary, type SaleListRaw } from "../src/lib/sales-analytics";
import {
  attachSaleEconomics,
  buildInsights,
  insightAccess,
  lineEconomics,
  listTotalsOf,
  sumEconomicsByOrder,
  type EconomicsContext,
  type InsightAccess,
  type InsightLine,
} from "../src/lib/sales-insights";
import { BREAKDOWNS } from "../src/lib/sales-analytics";

/**
 * F16 · la lista de ventas por pedido: cada fila lleva `tax`, `discount` y `contribution`, y `totals` cubre TODO el filtro.
 * Σ filas de todas las páginas = `totals` = `insights.totals`, al centavo, con ventas de caja y web (con envío), comisiones por línea,
 * reglas de %, pedidos de varias líneas y un costo manual; y con permisos: quien no ve ganancia no recibe `contribution`.
 * También: `insurance_rows` del Panel de ventas (misma consulta que `insurance_due`, tope de 200).
 */
const rule = (kind: CostRule["kind"], match_key: string, amount: number, unit: CostRule["unit"] = "fixed"): CostRule => ({ kind, match_key, label: match_key, amount, unit, active: true, sort_order: 0 });
const RULES = [
  rule("frame_brand", "flexure", 20), rule("lens_design", "sv", 10), rule("lens_design", "prog", 33.33), rule("order_fixed", "lab", 1),
  rule("order_percent", "payment_fee", 2.9, "percent"), rule("payment_fixed", "payment_fee_fixed", 0.3), rule("order_percent", "reserva_devoluciones", 3, "percent"), rule("order_percent", "rent", 7.77, "percent"),
];
const PCT = (l: { seller_id: string | null; seller_code: string | null }) => (l.seller_id === "u_ana" ? 10 : l.seller_id === "u_luis" ? 7.5 : l.seller_code === "PROMO" ? 5 : null);

const base = (over: Partial<InsightLine>): InsightLine => ({
  order_id: "o1", sale_id: "s1", channel: "pos", establishment_id: "est_1", terminal_id: "t1", seller_id: "u_ana", seller_code: "ANA", product_id: "p1", sku: "FX1", title: "F", brand: "Flexure", brand_slug: "flexure",
  category: "frame", lens_design: "sv", lens_material: null, lens_photo: null, lens_ar: null, payment_methods: ["cash"], qty: 1, total_cents: 15000, tax_cents: 0, sold_date_local: "2026-11-05", hour: 12, ...over,
});
const LINES: InsightLine[] = [
  base({}),
  base({ order_id: "o2", sale_id: "s2", total_cents: 10707, tax_cents: 707, lens_design: null }),
  base({ order_id: "o3", sale_id: "s3", lens_design: "prog", total_cents: 20001, tax_cents: 1001, seller_id: "u_luis", seller_code: "LUIS", establishment_id: "est_2" }),
  base({ order_id: "o4", sale_id: "s4", sku: "ZZ9", brand: null, brand_slug: null, lens_design: null, total_cents: 8003, tax_cents: 333, seller_id: null, seller_code: null }),
  base({ order_id: "o5", sale_id: null, channel: "web", establishment_id: null, seller_id: null, seller_code: "PROMO", total_cents: 10001, payment_methods: ["card"] }), // web with delivery
  base({ order_id: "o6", sale_id: "s6", total_cents: 9001 }),
  base({ order_id: "o6", sale_id: "s6", sku: "FX2", total_cents: 6001, lens_design: "prog" }),
  base({ order_id: "o7", sale_id: "s7", total_cents: 33333, tax_cents: 2475, seller_id: "u_luis", seller_code: "LUIS", establishment_id: "est_2", category: "own_frame", brand: null, brand_slug: null, sku: null, product_id: null }),
  base({ order_id: "o8", sale_id: "s8", total_cents: 7777, tax_cents: 577 }),
];
const DISCOUNT: Record<string, number> = { o1: 1500, o2: 0, o3: 333, o4: 0, o5: 0, o6: 701, o7: 3001, o8: 0 };
const FEES = new Map([["s1", 0], ["s2", 341], ["s3", 437], ["s4", 0], ["s6", 151], ["s7", 223], ["s8", 99]]);
const SHIPPING = new Map([["o5", 501]]);
const OVERRIDES = new Map([["o6", 2501]]);

const orderTotals = (lines: InsightLine[]) => {
  const m = new Map<string, { gross: number; net: number; lines: number; frames: number; own: number }>();
  for (const l of lines) {
    const o = m.get(l.order_id) ?? { gross: 0, net: 0, lines: 0, frames: 0, own: 0 };
    o.gross += l.total_cents; o.net += l.total_cents - l.tax_cents; o.lines += 1;
    if (l.category !== "own_frame" && l.category !== "case") o.frames += 1;
    if (l.category === "own_frame") o.own += 1;
    m.set(l.order_id, o);
  }
  return m;
};
const ctxOf = (lines: InsightLine[]): EconomicsContext => ({ rules: RULES, orders: orderTotals(lines), saleFees: FEES, commissionPct: PCT as never, shipping: SHIPPING, overrides: OVERRIDES });
const ZERO = { sales: 0, net: 0, tax: 0, cost: 0, fee: 0, commission: 0, profit: 0, margin_pct: null, paid: 0, balance: 0, count: 0, units: 0, avg_ticket: 0 };

const FULL: InsightAccess = { profit: true, commission: true };
const SELLER: InsightAccess = { profit: false, commission: true };
const NONE: InsightAccess = { profit: false, commission: false };

const c = (v: number | null) => Math.round((v ?? 0) * 100);
const orderIds = [...new Set(LINES.map((l) => l.order_id))];
const summaryOfLines = (lines: InsightLine[]) => {
  const ids = new Set(lines.map((l) => l.order_id));
  return {
    count: ids.size,
    total: lines.reduce((s, l) => s + l.total_cents, 0) / 100,
    tax: lines.reduce((s, l) => s + l.tax_cents, 0) / 100,
    discount: [...ids].reduce((s, id) => s + (DISCOUNT[id] ?? 0), 0) / 100,
  };
};

/** The rows of ONE page, built the way the route builds them: raw aggregate → saleListRowOf → attachSaleEconomics over that page's economics. */
function pageRows(ids: string[], access: InsightAccess) {
  const pageLines = LINES.filter((l) => ids.includes(l.order_id));
  // economics of the page's lines with the WHOLE-order context (as loadOrderContext does), not the page's own
  const econ = lineEconomics(pageLines, { ...ctxOf(LINES) });
  const byOrder = sumEconomicsByOrder(pageLines, econ);
  const raws: SaleListRow[] = ids.map((id) => {
    const ls = LINES.filter((l) => l.order_id === id);
    const raw: SaleListRaw = {
      order_id: id, sale_id: ls[0].sale_id, number: id, channel: ls[0].channel, establishment_id: ls[0].establishment_id, seller_code: ls[0].seller_code, customer_id: null, sold_at: "2026-11-05T12:00:00Z",
      total: ls.reduce((s, l) => s + l.total_cents, 0), discount: DISCOUNT[id] ?? 0, tax: ls.reduce((s, l) => s + l.tax_cents, 0), units: ls.length, status: "active", items: "x",
      frame_brand: null, frame_model: null, frame_sku: null, frame_line_id: null, own_frame: false, has_rx: false, lens_design: null, lens_material: null, lens_photo: null, lens_ar: null,
    };
    return saleListRowOf(raw);
  });
  return attachSaleEconomics(raws, byOrder, access);
}
type SaleListRow = ReturnType<typeof saleListRowOf>;

describe("F16 · filas de la lista de ventas: tax, discount, contribution", () => {
  it("saleListRowOf lleva el impuesto del pedido en dólares (y 0 si el llamador no lo trae)", () => {
    const raw = { order_id: "o", sale_id: null, number: null, channel: "web", establishment_id: null, seller_code: null, customer_id: null, sold_at: "2026-11-05T12:00:00Z", total: 10707, discount: 250, tax: 707, units: 1, status: "active", items: "", frame_brand: null, frame_model: null, frame_sku: null, frame_line_id: null, own_frame: false, has_rx: false, lens_design: null, lens_material: null, lens_photo: null, lens_ar: null } as SaleListRaw;
    expect(saleListRowOf(raw)).toMatchObject({ total: 107.07, tax: 7.07, discount: 2.5 });
    const { tax: _t, ...older } = raw;
    expect(saleListRowOf(older as SaleListRaw).tax).toBe(0);
  });

  it("contribution = waterfall.contribution de la fila; null sin permiso de ganancia (como profit)", () => {
    const [full] = pageRows(["o1"], FULL);
    expect(full.contribution).toBe((full.waterfall as Waterfall).contribution);
    expect(full.contribution).not.toBeNull();
    for (const access of [SELLER, NONE]) {
      const [r] = pageRows(["o1"], access);
      expect(r.contribution).toBeNull();
      expect(r.profit).toBeNull();
      expect(r.cost).toBeNull();
      expect((r.waterfall as Waterfall).contribution).toBe(0);
    }
    // the seller keeps `commission`, the others nothing
    expect(pageRows(["o1"], SELLER)[0].commission).not.toBeNull();
    expect(pageRows(["o1"], NONE)[0].commission).toBeNull();
    // the discount and the tax do not follow the profit privilege: they are not a cost
    const [n] = pageRows(["o1"], NONE);
    expect(n).toMatchObject({ discount: 15, tax: 0 });
  });

  it("el rol vendedor (sin costs.view) no recibe margen: insightAccess", () => {
    expect(insightAccess({ is_admin: false, role: "seller", privileges: [] })).toMatchObject({ profit: false, commission: true });
    expect(insightAccess({ is_admin: false, role: "manager", privileges: [] })).toMatchObject({ profit: false });
    expect(insightAccess({ is_admin: true, role: "owner", privileges: [] })).toMatchObject({ profit: true });
  });
});

describe("F16 · totals de TODO el filtro = suma de las filas de todas las páginas = insights", () => {
  const econAll = lineEconomics(LINES, ctxOf(LINES));
  const insights = buildInsights({ from: "2026-11-01", to: "2026-11-30", grain: "day", by: "seller", bys: BREAKDOWNS, lines: LINES, econ: econAll, previous: ZERO, previousRange: { from: "2026-10-01", to: "2026-10-31" }, labels: { store: () => null, sellerName: () => null }, costRulesMissing: false, truncated: false });
  const totals = listTotalsOf(summaryOfLines(LINES), { lines: LINES, econ: econAll, truncated: false }, FULL);

  it("el escenario ejerce comisión, reglas de %, tarifa, envío web y costo manual (no es trivial)", () => {
    const w = totals.waterfall as Waterfall;
    expect(totals.commission).toBeGreaterThan(0);
    expect(w.variable.percent_rules.length).toBeGreaterThan(0);
    expect(w.variable.payment_fee).toBeGreaterThan(0);
    expect(totals.discount).toBe(55.35);
  });

  it("totals = insights.totals del mismo filtro (bruto, impuesto, neto, comisión, margen de contribución)", () => {
    expect(c(totals.gross)).toBe(c(insights.totals.sales));
    expect(c(totals.tax)).toBe(c(insights.totals.tax));
    expect(c(totals.net)).toBe(c(insights.totals.net));
    expect(c(totals.commission)).toBe(c(insights.totals.commission));
    expect(c(totals.contribution)).toBe(c((insights.totals.waterfall as Waterfall).contribution));
    expect(totals.count).toBe(insights.totals.count);
    expect(totals.waterfall).toEqual(insights.totals.waterfall);
  });

  for (const size of [1, 2, 3, 5, 100]) {
    it(`Σ filas de todas las páginas (de ${size}) = totals, al centavo`, () => {
      const rows: ReturnType<typeof pageRows> = [];
      for (let i = 0; i < orderIds.length; i += size) rows.push(...pageRows(orderIds.slice(i, i + size), FULL));
      expect(rows).toHaveLength(totals.count);
      const sum = (f: (r: (typeof rows)[number]) => number | null) => rows.reduce((s, r) => s + c(f(r)), 0);
      expect(sum((r) => r.total)).toBe(c(totals.gross));
      expect(sum((r) => r.tax ?? 0)).toBe(c(totals.tax));
      expect(sum((r) => r.net)).toBe(c(totals.net));
      expect(sum((r) => r.discount)).toBe(c(totals.discount));
      expect(sum((r) => r.commission)).toBe(c(totals.commission));
      expect(sum((r) => r.contribution)).toBe(c(totals.contribution));
      // and the cascade of the rows adds to the cascade of the filter
      const parts = rows.reduce((p, r) => {
        const w = partsOfWaterfall(r.waterfall as Waterfall);
        return { ...p, gross: p.gross + w.gross, tax: p.tax + w.tax, cogs: p.cogs + w.cogs, seller_commission: p.seller_commission + w.seller_commission, payment_fee: p.payment_fee + w.payment_fee };
      }, emptyParts());
      const t = partsOfWaterfall(totals.waterfall as Waterfall);
      expect(parts).toMatchObject({ gross: t.gross, tax: t.tax, cogs: t.cogs, seller_commission: t.seller_commission, payment_fee: t.payment_fee });
      // the judge's «suma por pedido» (reconcile `sales_rows`): Σ the per-order parts, rebuilt as a cascade, is the filter's cascade
      const byOrder = sumEconomicsByOrder(LINES, econAll);
      let acc = emptyParts();
      for (const e of byOrder.values()) acc = { ...acc, gross: acc.gross + (e.wf?.gross ?? 0), tax: acc.tax + (e.wf?.tax ?? 0), cogs: acc.cogs + (e.wf?.cogs ?? 0), seller_commission: acc.seller_commission + (e.wf?.seller_commission ?? 0), payment_fee: acc.payment_fee + (e.wf?.payment_fee ?? 0), percent_rules: [...acc.percent_rules, ...(e.wf?.percent_rules ?? [])].reduce((m, r) => { const k = m.find((x) => x.key === r.key); if (k) k.cents += r.cents; else m.push({ ...r }); return m; }, [] as typeof acc.percent_rules) };
      expect(waterfallDollars(acc, { source: "sale_fact" }).contribution).toBe((insights.totals.waterfall as Waterfall).contribution);
    });
  }

  it("sin ganancia: el vendedor recibe comisión pero ni contribución ni cascada de costos; sin nada, solo lo visible", () => {
    const seller = listTotalsOf(summaryOfLines(LINES), { lines: LINES, econ: econAll, truncated: false }, SELLER);
    expect(seller.commission).toBe(totals.commission);
    expect(seller.contribution).toBeNull();
    expect((seller.waterfall as Waterfall).contribution).toBe(0);
    expect((seller.waterfall as Waterfall).cogs).toBe(0);
    // the summary figures are the same for everyone who sees the sales
    expect(seller).toMatchObject({ count: totals.count, gross: totals.gross, tax: totals.tax, net: totals.net, discount: totals.discount });
    const none = listTotalsOf(summaryOfLines(LINES), null, NONE);
    expect(none).toMatchObject({ commission: null, contribution: null, waterfall: null, truncated: false, count: totals.count, gross: totals.gross });
  });

  it("truncated se propaga cuando el filtro pasa de MAX_INSIGHT_LINES", () => {
    expect(listTotalsOf(summaryOfLines(LINES), { lines: LINES, econ: econAll, truncated: true }, FULL).truncated).toBe(true);
  });

  it("filtro vacío: ceros, no null", () => {
    const empty = listTotalsOf({ count: 0, total: 0, tax: 0, discount: 0 }, { lines: [], econ: [], truncated: false }, FULL);
    expect(empty).toMatchObject({ count: 0, gross: 0, tax: 0, net: 0, discount: 0, commission: 0, contribution: 0 });
  });
});

// ── Panel de ventas: lo que deben las aseguradoras ───────────────────────────

type Q = { sql: string; bindings: unknown[]; response?: unknown };
function fakeSummaryDb(claims: Array<Record<string, unknown>>, log: Array<{ sql: string; bindings: unknown[] }>): Knex {
  const db = knex({ client: "pg" }) as unknown as Knex & { client: { acquireConnection: () => Promise<unknown>; releaseConnection: () => Promise<void>; _query: (c: unknown, o: Q) => Promise<unknown> } };
  db.client.acquireConnection = async () => ({});
  db.client.releaseConnection = async () => undefined;
  db.client._query = async (_c: unknown, obj: Q) => {
    const sql = obj.sql;
    const b = (obj.bindings ?? []) as unknown[];
    log.push({ sql, bindings: b });
    let rows: Array<Record<string, unknown>> = [];
    const ofStores = (r: Record<string, unknown>) => (sql.includes('"establishment_id" in') ? b.includes(r.establishment_id) : true);
    const open = claims.filter((r) => (r.status === "pending" || r.status === "submitted") && ofStores(r));
    if (sql.includes('from "sale_fact"')) rows = [{ total: "0", count: 0, units: 0, discount: "0", tax: "0" }];
    else if (sql.includes('from "insurance_claim" as "c"')) rows = open.slice(0, Number(b[b.length - 1]) || 1000).map((r) => ({ id: r.id, sale_id: r.sale_id, payer_name: r.payer_name, covered_cents: r.covered_cents }));
    else if (sql.includes('from "insurance_claim"')) rows = [{ v: String(open.reduce((s, r) => s + Number(r.covered_cents), 0)) }];
    else if (sql.includes("SUM(balance_cents)")) rows = [{ v: "0" }];
    else if (sql.includes('from "pos_sale" where "id" in')) rows = [...new Set(open.map((r) => r.sale_id))].filter((id) => b.includes(id)).map((id) => ({ id, number: `T-${id}`, order_id: `ord_${id}` }));
    else if (sql.includes('from "order" where "id" in')) rows = b.filter((x) => String(x).startsWith("ord_")).map((id, i) => ({ id, display_id: 1000 + i }));
    obj.response = { rows, rowCount: rows.length, command: "SELECT" };
    return obj;
  };
  return db;
}
const containerOf = (db: Knex) => ({ resolve: (k: string) => { if (k === "__pg_connection__") return db; throw new Error(`unexpected ${k}`); } }) as unknown as MedusaContainer;
const claim = (i: number, over: Record<string, unknown> = {}) => ({ id: `ic_${i}`, sale_id: `s${i}`, establishment_id: "est_1", payer_name: i % 2 ? "Aetna" : "Cigna", covered_cents: 1000 + i * 37, status: "pending", ...over });
const F = { from: "2026-11-01", to: "2026-11-30", stores: null, sellers: null };

describe("F16 · salesSummary.insurance_rows", () => {
  it("las filas son las reclamaciones abiertas y su suma = insurance_due, al centavo", async () => {
    const claims = [claim(1), claim(2, { status: "submitted" }), claim(3, { status: "paid" }), claim(4, { status: "rejected" }), claim(5, { establishment_id: "est_2" })];
    const log: Array<{ sql: string; bindings: unknown[] }> = [];
    const out = await salesSummary(containerOf(fakeSummaryDb(claims, log)), F, { insuranceRows: true });
    expect(out.insurance_rows).toHaveLength(3);
    expect(out.insurance_rows_partial).toBe(false);
    expect(out.insurance_rows!.reduce((s, r) => s + Math.round(r.amount_due * 100), 0)).toBe(Math.round(out.insurance_due * 100));
    expect(out.insurance_rows![0]).toEqual({ claim_id: "ic_1", sale_id: "s1", display_id: 1000, number: "T-s1", insurer: "Aetna", amount_due: 10.37 });
    // nothing clinical on the row
    expect(Object.keys(out.insurance_rows![0]).sort()).toEqual(["amount_due", "claim_id", "display_id", "insurer", "number", "sale_id"]);
  });

  it("filtra por las tiendas del filtro: la suma sigue igual a insurance_due", async () => {
    const claims = [claim(1), claim(2), claim(5, { establishment_id: "est_2" })];
    const out = await salesSummary(containerOf(fakeSummaryDb(claims, [])), { ...F, stores: ["est_2"] }, { insuranceRows: true });
    expect(out.insurance_rows!.map((r) => r.claim_id)).toEqual(["ic_5"]);
    expect(out.insurance_rows!.reduce((s, r) => s + Math.round(r.amount_due * 100), 0)).toBe(Math.round(out.insurance_due * 100));
  });

  it("un vendedor (filtro por sus ventas): insurance_due = 0, sin filas y sin consultar reclamaciones", async () => {
    const log: Array<{ sql: string; bindings: unknown[] }> = [];
    const out = await salesSummary(containerOf(fakeSummaryDb([claim(1)], log)), { ...F, sellers: ["u_ana"] }, { insuranceRows: true });
    expect(out.insurance_due).toBe(0);
    expect(out.insurance_rows).toEqual([]);
    expect(out.insurance_rows_partial).toBe(false);
    expect(log.some((q) => q.sql.includes("insurance_claim"))).toBe(false);
  });

  it("más de 200: se corta en 200 y avisa insurance_rows_partial (entonces las filas ya no suman la cifra)", async () => {
    const claims = Array.from({ length: INSURANCE_ROWS_MAX + 20 }, (_, i) => claim(i + 1));
    const out = await salesSummary(containerOf(fakeSummaryDb(claims, [])), F, { insuranceRows: true });
    expect(out.insurance_rows).toHaveLength(INSURANCE_ROWS_MAX);
    expect(out.insurance_rows_partial).toBe(true);
    expect(out.insurance_rows!.reduce((s, r) => s + Math.round(r.amount_due * 100), 0)).toBeLessThan(Math.round(out.insurance_due * 100));
  });

  it("sin la opción, la respuesta no cambia (Estado de tienda la llama tres veces)", async () => {
    const out = await salesSummary(containerOf(fakeSummaryDb([claim(1)], [])), F);
    expect(out).not.toHaveProperty("insurance_rows");
    expect(Object.keys(out).sort()).toEqual(["balance_due", "current", "insurance_due", "previous"]);
  });
});

// ── El juez: reconcile `sales_rows` ──────────────────────────────────────────

import { salesRowsWaterfall } from "../src/lib/sales-insights";

describe("F16 · salesRowsWaterfall (camino sales_rows de /admin/finance/reconcile)", () => {
  const idsDb = (ids: string[]) => {
    const db = knex({ client: "pg" }) as unknown as Knex & { client: { acquireConnection: () => Promise<unknown>; releaseConnection: () => Promise<void>; _query: (c: unknown, o: Q) => Promise<unknown> } };
    db.client.acquireConnection = async () => ({});
    db.client.releaseConnection = async () => undefined;
    db.client._query = async (_c: unknown, obj: Q) => {
      obj.response = { rows: ids.map((order_id) => ({ order_id })), rowCount: ids.length, command: "SELECT" };
      return obj;
    };
    return containerOf(db);
  };
  /** Stands in for `orderEconomics`: costs the page's lines with the whole-order context, like the real loaders. */
  const page = jest.fn(async (_c: MedusaContainer, _f: unknown, ids: string[]) => {
    const lines = LINES.filter((l) => ids.includes(l.order_id));
    return sumEconomicsByOrder(lines, lineEconomics(lines, ctxOf(LINES)));
  });

  for (const size of [1, 3, 200]) {
    it(`páginas de ${size}: la cascada de las filas = la de insights, al centavo`, async () => {
      page.mockClear();
      const econAll = lineEconomics(LINES, ctxOf(LINES));
      const ins = buildInsights({ from: "2026-11-01", to: "2026-11-30", grain: "day", by: "seller", bys: BREAKDOWNS, lines: LINES, econ: econAll, previous: ZERO, previousRange: { from: "2026-10-01", to: "2026-10-31" }, labels: { store: () => null, sellerName: () => null }, costRulesMissing: false, truncated: false });
      const out = await salesRowsWaterfall(idsDb(orderIds), F, size, page as never);
      expect(out.orders).toBe(orderIds.length);
      expect(out.pages).toBe(Math.ceil(orderIds.length / size));
      expect(page).toHaveBeenCalledTimes(out.pages);
      expect(out.waterfall).toEqual(ins.totals.waterfall);
    });
  }

  it("sin pedidos: cascada en ceros y ninguna lectura de páginas", async () => {
    page.mockClear();
    const out = await salesRowsWaterfall(idsDb([]), F, 200, page as never);
    expect(out).toMatchObject({ orders: 0, pages: 0 });
    expect(out.waterfall.gross).toBe(0);
    expect(page).not.toHaveBeenCalled();
  });
});
