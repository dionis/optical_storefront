import type { CostRule } from "../src/lib/costing";
import { emptyParts, partsOfWaterfall, sumParts, sumWaterfalls, waterfallDollars, type Waterfall } from "../src/lib/finance-waterfall";
import { BREAKDOWNS } from "../src/lib/sales-analytics";
import {
  buildInsights,
  GRAINS,
  keysOf,
  lineEconomics,
  redactInsights,
  rowsWaterfall,
  seriesWaterfall,
  sumEconomicsByOrder,
  type EconomicsContext,
  type InsightLine,
  type Insights,
} from "../src/lib/sales-insights";

/**
 * F14 · cascada por fila. Cada fila de cada dimensión, cada punto de la serie y el total llevan `waterfall` (lib/finance-waterfall.ts);
 * la suma de las filas de una dimensión que PARTICIONA las ventas (+ `rest`, lo que pasa de 100 filas) = la cascada total del período =
 * la suma de la serie = la suma por pedido, al centavo, con ventas de caja y web (con envío), reglas de %, comisiones por línea,
 * costo manual y pedidos de varias líneas. `/admin/finance/reconcile` compara `rowsWaterfall(vendedores)` con ese total.
 */
const rule = (kind: CostRule["kind"], match_key: string, amount: number, unit: CostRule["unit"] = "fixed"): CostRule => ({
  kind, match_key, label: match_key === "reserva_devoluciones" ? "Reserva para devoluciones" : match_key, amount, unit, active: true, sort_order: 0,
});
const RULES = [
  rule("frame_brand", "flexure", 20),
  rule("lens_design", "sv", 10),
  rule("lens_design", "prog", 33.33),
  rule("order_fixed", "lab", 1),
  rule("order_percent", "payment_fee", 2.9, "percent"),
  rule("payment_fixed", "payment_fee_fixed", 0.3),
  rule("order_percent", "reserva_devoluciones", 3, "percent"),
  rule("order_percent", "rent", 7.77, "percent"),
  rule("order_percent", "profit_target", 30, "percent"),
];
const PCT = (l: { seller_id: string | null; seller_code: string | null }) => (l.seller_id === "u_ana" ? 10 : l.seller_id === "u_luis" ? 7.5 : l.seller_code === "PROMO" ? 5 : null);

const base = (over: Partial<InsightLine>): InsightLine => ({
  order_id: "o1", sale_id: "s1", channel: "pos", establishment_id: "est_1", terminal_id: "t1", seller_id: "u_ana", seller_code: "ANA", product_id: "p1", sku: "FX1", title: "F", brand: "Flexure", brand_slug: "flexure",
  category: "frame", lens_design: "sv", lens_material: null, lens_photo: null, lens_ar: null, payment_methods: ["cash"], qty: 1, total_cents: 15000, tax_cents: 0, sold_date_local: "2026-11-05", hour: 12, ...over,
});
const LINES: InsightLine[] = [
  base({}),
  base({ order_id: "o2", sale_id: "s2", total_cents: 10707, tax_cents: 707, lens_design: null, sold_date_local: "2026-11-06", payment_methods: ["cash", "card"] }), // paid two ways
  base({ order_id: "o3", sale_id: "s3", lens_design: "prog", total_cents: 20001, tax_cents: 1001, seller_id: "u_luis", seller_code: "LUIS", establishment_id: "est_2", sold_date_local: "2026-11-07", product_id: "p2", brand: "Zeta", brand_slug: "zeta", payment_methods: ["card"] }),
  base({ order_id: "o4", sale_id: "s4", sku: "ZZ9", brand: null, brand_slug: null, product_id: "p9", lens_design: null, total_cents: 8003, tax_cents: 333, seller_id: null, seller_code: null, sold_date_local: "2026-11-08" }), // nobody's sale
  base({ order_id: "o5", sale_id: null, channel: "web", establishment_id: null, seller_id: null, seller_code: "PROMO", total_cents: 10001, sold_date_local: "2026-11-09", payment_methods: ["card"] }), // web with delivery
  base({ order_id: "o6", sale_id: "s6", total_cents: 9001, sold_date_local: "2026-11-10" }), // two lines, manual cost
  base({ order_id: "o6", sale_id: "s6", sku: "FX2", total_cents: 6001, sold_date_local: "2026-11-10", lens_design: "prog" }),
  base({ order_id: "o7", sale_id: "s7", total_cents: 33333, tax_cents: 2475, seller_id: "u_luis", seller_code: "LUIS", establishment_id: "est_2", sold_date_local: "2026-11-10", hour: 17, category: "own_frame", brand: null, brand_slug: null, sku: null, product_id: null }),
];
const FEES = new Map([["s1", 0], ["s2", 341], ["s3", 437], ["s4", 0], ["s6", 151], ["s7", 223]]);
const SHIPPING = new Map([["o5", 501]]);
const OVERRIDES = new Map([["o6", 2501]]);

const totalsOf = (lines: InsightLine[]) => {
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
const ctxOf = (lines: InsightLine[]): EconomicsContext => ({ rules: RULES, orders: totalsOf(lines), saleFees: FEES, commissionPct: PCT as never, shipping: SHIPPING, overrides: OVERRIDES });
const ZERO = { sales: 0, net: 0, tax: 0, cost: 0, fee: 0, commission: 0, profit: 0, margin_pct: null, paid: 0, balance: 0, count: 0, units: 0, avg_ticket: 0 };

const insightsOf = (lines: InsightLine[], grain: (typeof GRAINS)[number] = "day", from = "2026-11-01", to = "2026-11-30"): { ins: Insights; econ: ReturnType<typeof lineEconomics> } => {
  const econ = lineEconomics(lines, ctxOf(lines));
  const ins = buildInsights({ from, to, grain, by: "seller", bys: BREAKDOWNS, lines, econ, previous: ZERO, previousRange: { from: "2026-10-01", to: "2026-10-31" }, labels: { store: () => null, sellerName: () => null }, costRulesMissing: false, truncated: false });
  return { ins, econ };
};
/** Same cascade by value (dollar figures compared as cents). */
const cents = (w: Waterfall) => partsOfWaterfall(w);

describe("F14 · cada fila lleva su cascada y las filas suman el total", () => {
  const { ins, econ } = insightsOf(LINES);
  const total = ins.totals.waterfall as Waterfall;

  it("el total tiene datos reales (el escenario ejerce comisiones, reglas de %, tarifa, envío y costo manual)", () => {
    expect(total.gross).toBeGreaterThan(0);
    expect(total.variable.seller_commission).toBeGreaterThan(0);
    expect(total.variable.payment_fee).toBeGreaterThan(0);
    expect(total.variable.percent_rules.map((r) => r.key).sort()).toEqual(["rent", "reserva_devoluciones"]);
    expect(Math.round(total.gross * 100)).toBe(LINES.reduce((n, l) => n + l.total_cents, 0) + 501); // lines + the web delivery
  });

  for (const dim of BREAKDOWNS) {
    it(`dimensión ${dim}: cada fila trae waterfall; ${dim === "payment_method" ? "NO es partición (una venta pagada de dos maneras está en ambas)" : "Σ filas = total, al centavo"}`, () => {
      const b = ins.breakdowns[dim]!;
      expect(b.rows.length).toBeGreaterThan(0);
      for (const r of b.rows) {
        expect(r.waterfall).toBeDefined();
        const w = r.waterfall as Waterfall;
        // the cascade of the row closes by its own formulas
        expect(Math.round((w.gross - w.tax) * 100)).toBe(Math.round(w.net * 100));
        expect(Math.round((w.net - w.cogs) * 100)).toBe(Math.round(w.gross_profit * 100));
        expect(Math.round((w.gross_profit - w.variable.total) * 100)).toBe(Math.round(w.contribution * 100));
        expect(w.fixed).toBeNull(); // fixed expenses are never split by row
      }
      expect(b.partition).toBe(dim !== "payment_method");
      const sum = rowsWaterfall(b);
      if (b.partition) expect(sum).toEqual(total);
      else {
        expect(cents(sum).gross).toBeGreaterThan(cents(total).gross); // the two-way sale counts twice
        expect(sum.net).toBeGreaterThanOrEqual(total.net);
      }
    });
  }

  it("la cascada de una fila es la suma de las partes de SUS líneas (las mismas fórmulas, sin redondear otra vez)", () => {
    for (const dim of ["seller", "establishment", "brand", "category", "lens_design"] as const) {
      for (const row of ins.breakdowns[dim]!.rows) {
        const parts = LINES.flatMap((l, i) => (keysOf(l, dim).includes(row.key) ? [econ[i].wf ?? emptyParts()] : []));
        expect({ dim, key: row.key, w: cents(row.waterfall as Waterfall) }).toEqual({ dim, key: row.key, w: cents(waterfallDollars(sumParts(parts), { source: "sale_fact" })) });
      }
    }
  });

  it("Σ de la serie, por cada granularidad = total; y Σ por pedido (sumEconomicsByOrder) = total", () => {
    for (const grain of GRAINS) {
      const g = insightsOf(LINES, grain);
      expect(seriesWaterfall(g.ins.series)).toEqual(g.ins.totals.waterfall);
      for (const p of g.ins.series) expect(p.waterfall).toBeDefined();
    }
    const perOrder = [...sumEconomicsByOrder(LINES, econ).values()].map((o) => o.wf ?? emptyParts());
    expect(cents(waterfallDollars(sumParts(perOrder), { source: "sale_fact" }))).toEqual(cents(total));
  });

  it("la suma de las cascadas de los vendedores es la que compara /admin/finance/reconcile: sin diferencia", () => {
    const sellers = ins.breakdowns.seller!;
    expect(sellers.rows.map((r) => r.key).sort()).toEqual([null, "ANA", "LUIS", "PROMO"].sort());
    const flat = (w: Waterfall) => ({ gross: w.gross, net: w.net, cogs: w.cogs, gross_profit: w.gross_profit, commission: w.variable.seller_commission, fee: w.variable.payment_fee, contribution: w.contribution, rules: w.variable.percent_rules });
    expect(flat(rowsWaterfall(sellers))).toEqual(flat(total));
    expect(sumWaterfalls(sellers.rows.map((r) => r.waterfall as Waterfall))).toEqual(rowsWaterfall(sellers));
  });

  it("sumWaterfalls es exacto: partsOfWaterfall deshace waterfallDollars y la suma no pierde centavos (1000 cascadas de 0.01)", () => {
    const one = waterfallDollars({ ...emptyParts(), gross: 1, tax: 0, cogs: 0, payment_fee: 0, percent_rules: [{ key: "r", label: "R", cents: 1 }] });
    const many = sumWaterfalls(Array.from({ length: 1000 }, () => one));
    expect(many.gross).toBe(10);
    expect(many.variable.percent_rules).toEqual([{ key: "r", label: "R", amount: 10 }]);
    expect(partsOfWaterfall(one)).toMatchObject({ gross: 1, percent_rules: [{ key: "r", cents: 1 }] });
    expect(sumWaterfalls([]).gross).toBe(0);
  });
});

describe("F14 · más de 100 grupos: lo que pasa de MAX_ROWS viaja en `rest` y el total no cambia", () => {
  const many: InsightLine[] = Array.from({ length: 130 }, (_, i) => base({ order_id: `m${i}`, sale_id: `sm${i}`, product_id: `prod${i}`, sku: `SKU${i}`, total_cents: 1000 + i * 7, tax_cents: i % 9, sold_date_local: `2026-11-${String(1 + (i % 28)).padStart(2, "0")}` }));
  const { ins } = insightsOf(many);
  const b = ins.breakdowns.product!;
  it("100 filas + rest(30 grupos) suman el total al centavo", () => {
    expect(b.rows).toHaveLength(100);
    expect(b.rest).toMatchObject({ groups: 30 });
    expect(rowsWaterfall(b)).toEqual(ins.totals.waterfall);
    expect(b.rest!.count).toBe(30);
    expect(b.rows.reduce((s, r) => s + r.sales, 0) * 100 + b.rest!.sales * 100).toBeCloseTo(many.reduce((s, l) => s + l.total_cents, 0), 0);
  });
  it("una dimensión que cabe entera no trae rest", () => {
    expect(ins.breakdowns.seller!.rest).toBeNull();
  });
});

describe("F14 · permisos: la cascada por fila se redacta como el resto", () => {
  const { ins } = insightsOf(LINES);
  it("sin permiso de ganancias: filas, serie y total sin costo ni ganancia; las comparativas en cero", () => {
    const r = redactInsights(ins, { profit: false, commission: false });
    for (const row of r.rows) {
      const w = row.waterfall as Waterfall;
      expect([w.cogs, w.gross_profit, w.contribution, w.variable.payment_fee, w.variable.seller_commission]).toEqual([0, 0, 0, 0, 0]);
      expect(w.net).toBeGreaterThan(0 - 1); // gross, tax and net stay
    }
    for (const p of r.series) expect((p.waterfall as Waterfall).cogs).toBe(0);
    for (const c of r.compare) expect([...c.gross_profit, ...c.contribution].every((v) => v === 0)).toBe(true);
    for (const b of Object.values(r.breakdowns)) for (const row of b!.rows) expect((row.waterfall as Waterfall).gross_profit).toBe(0);
  });
  it("con permiso: la misma cascada, y la serie y las comparativas la llevan", () => {
    const r = redactInsights(ins, { profit: true, commission: true });
    expect(r.totals.waterfall).toEqual(ins.totals.waterfall);
    expect(seriesWaterfall(r.series)).toEqual(ins.totals.waterfall);
    const lead = ins.compare[0];
    expect(lead.gross_profit).toHaveLength(ins.series.length);
    expect(lead.contribution).toHaveLength(ins.series.length);
    // each bucket of a leader's series is the cascade of ITS lines of that day, by the same formulas
    const econ = lineEconomics(LINES, ctxOf(LINES));
    ins.series.forEach((p, i) => {
      const parts = LINES.flatMap((l, k) => (l.sold_date_local === p.bucket && keysOf(l, "seller").includes(lead.key) ? [econ[k].wf ?? emptyParts()] : []));
      const w = waterfallDollars(sumParts(parts));
      expect(lead.gross_profit[i]).toBe(w.gross_profit);
      expect(lead.contribution[i]).toBe(w.contribution);
    });
  });
});
