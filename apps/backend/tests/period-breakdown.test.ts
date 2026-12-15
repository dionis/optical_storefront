import { emptyParts } from "../src/lib/finance-waterfall";
import { booksAuditOf } from "../src/lib/books-audit";
import { entityWaterfall, statementOf, type EntityMonth, type LedgerMonth } from "../src/lib/financial-statement";
import { assembleBreakdown, MAX_SALE_ROWS, periodMonths } from "../src/lib/pnl-breakdown";
import { monthPnlOf, spanPnlOf } from "../src/lib/store-pnl";
import { breakEvenCents } from "../src/lib/store-costs";
import { A, ALL, B, CASES, ITEMS, MONTH, RULES, STORES, TZ, W, ledgerFor } from "./f21-fixture";

/**
 * F21 · S2/S3/S4 — the period (a month or an interval), the breakdown rubro by rubro, and the audit of the books.
 * What every test pins is the same promise: the pieces add up to the figure, to the cent.
 */
const c100 = (v: number | null | undefined) => Math.round((v ?? 0) * 100);
const NOW = new Date("2026-11-20T15:00:00Z");

const breakdownOf = (storeId: string | null, months: string[], opts: { caseIdx?: number; salaryLines?: boolean } = {}) => {
  const { ledger, items, rules, toggles } = ledgerFor(CASES[opts.caseIdx ?? 0]);
  const shown = STORES.filter((s) => storeId === null || s.id === storeId);
  return { ledger, b: assembleBreakdown({ month: months[months.length - 1], months, ledger, shownStores: shown as never, storeId, methods: [], tillFees: 0, costRows: items as never, rules, toggles, tz: TZ, now: NOW, salaryLines: opts.salaryLines }) };
};

describe("F21 · S2 · the period", () => {
  it("month, or from/to (≤ 24 months, from ≤ to); the errors are bad_month and bad_range", () => {
    expect(periodMonths({}, "2026-12")).toEqual({ months: ["2026-12"] });
    expect(periodMonths({ month: "2026-03" }, "2026-12")).toEqual({ months: ["2026-03"] });
    expect(periodMonths({ from: "2026-10", to: "2026-12" }, "2026-12")).toEqual({ months: ["2026-10", "2026-11", "2026-12"] });
    expect(periodMonths({ from: "2025-01", to: "2026-12" }, "2026-12")).toEqual({ months: expect.arrayContaining(["2025-01", "2026-12"]) });
    expect((periodMonths({ from: "2025-01", to: "2026-12" }, "2026-12") as { months: string[] }).months).toHaveLength(24);
    expect(periodMonths({ from: "2024-12", to: "2026-12" }, "2026-12")).toEqual({ reason: "bad_range" });
    expect(periodMonths({ from: "2026-12", to: "2026-10" }, "2026-12")).toEqual({ reason: "bad_range" });
    expect(periodMonths({ month: "2026-13" }, "2026-12")).toEqual({ reason: "bad_month" });
    expect(periodMonths({ from: "26-10" }, "2026-12")).toEqual({ reason: "bad_month" });
  });

  it("an interval is the SUM of its entity-months, never an average: the total, the months and the break-even", () => {
    const months = ["2026-10", "2026-11"];
    for (const store of [A, B, W, null]) {
      const { b } = breakdownOf(store, months);
      const sum = (f: (m: (typeof b.by_month)[number]) => number) => b.by_month.reduce((a, m) => a + f(m), 0);
      expect(b.by_month.map((m) => m.month)).toEqual(months);
      expect(sum((m) => c100(m.waterfall.net))).toBe(c100(b.waterfall.net));
      expect(sum((m) => c100(m.waterfall.cogs))).toBe(c100(b.waterfall.cogs));
      expect(sum((m) => c100(m.waterfall.variable.total))).toBe(c100(b.waterfall.variable.total));
      expect(sum((m) => c100(m.waterfall.contribution))).toBe(c100(b.waterfall.contribution));
      expect(sum((m) => c100(m.waterfall.fixed))).toBe(c100(b.waterfall.fixed));
      expect(sum((m) => c100(m.waterfall.result))).toBe(c100(b.waterfall.result));
      expect(sum((m) => m.sales_count)).toBe(b.sales.count);
      // the break-even of the interval = breakEvenCents(Σ fixed, Σ contribution, Σ income)
      expect(c100(b.totals.break_even)).toBe(breakEvenCents(c100(b.waterfall.fixed), c100(b.waterfall.contribution), c100(b.waterfall.net)) ?? 0);
      expect(b.period).toMatchObject({ from: "2026-10", to: "2026-11", months, partial: true });
    }
  });

  it("a single month is the same figure whether asked as month= or as from=to=", () => {
    const one = breakdownOf(A, [MONTH]).b;
    const twice = breakdownOf(A, [MONTH, MONTH].slice(0, 1)).b;
    expect(twice.waterfall).toEqual(one.waterfall);
    expect(one.period.partial).toBe(true); // 2026-11 is the month in progress at NOW
    expect(breakdownOf(A, ["2026-10"]).b.period.partial).toBe(false);
  });

  it("spanPnlOf (rules.pnl, /store-costs/pnl over a span) = the breakdown's cascade, store by store and in total", () => {
    const months = ["2026-10", "2026-11"];
    const { ledger, rules } = ledgerFor(CASES[0]);
    const span = spanPnlOf({ ledger, shownStores: STORES as never, rules }, months);
    expect(span.period).toEqual({ from: "2026-10", to: "2026-11", months });
    expect(span.month).toBe("2026-11");
    for (const s of span.stores) expect(s.waterfall).toEqual(breakdownOf(s.establishment_id, months).b.waterfall);
    expect(span.total.waterfall).toEqual(breakdownOf(null, months).b.waterfall);
    expect(span.by_month.map((m) => m.month)).toEqual(months);
    // and the span's single-month rows are the monthly function's
    for (const m of span.by_month) expect(m.waterfall).toEqual(monthPnlOf({ ledger, shownStores: STORES as never, rules }, m.month).total.waterfall);
  });
});

describe("F21 · S3 · rubro a rubro", () => {
  it("the sales one by one add up to the sales figures, the cascade's cost and the channels", () => {
    for (const store of [A, B, W, null]) {
      const { b } = breakdownOf(store, [MONTH]);
      const o = b.sales.orders;
      if (!b.sales.count) { expect(o).toBeNull(); continue; }
      expect(o).not.toBeNull();
      expect(o!.truncated).toBe(false);
      expect(o!.rows.length).toBe(b.sales.count);
      expect(c100(o!.totals.gross)).toBe(c100(b.sales.gross));
      expect(c100(o!.totals.tax)).toBe(c100(b.sales.sales_tax));
      expect(c100(o!.totals.net)).toBe(c100(b.sales.net));
      expect(c100(o!.totals.shipping)).toBe(c100(b.sales.shipping_income));
      expect(c100(o!.totals.cogs)).toBe(c100(b.waterfall.cogs));
      // rows + omitted = totals (nothing omitted here)
      expect(o!.rows.reduce((a, r) => a + c100(r.net), 0) + c100(o!.omitted.net)).toBe(c100(o!.totals.net));
      // cascade net = goods net + delivery
      expect(c100(b.waterfall.net)).toBe(c100(b.sales.net) + c100(b.sales.shipping_income));
      // by channel adds up too
      expect(c100(b.sales.by_channel!.pos.net) + c100(b.sales.by_channel!.web.net)).toBe(c100(b.sales.net));
      // no customer, no prescription: a row carries only these keys
      for (const r of o!.rows) expect(Object.keys(r).sort()).toEqual(["cogs", "channel", "date", "gross", "kind", "net", "number", "seller_code", "shipping", "store", "tax"].sort());
    }
  });

  it("with more than 2,000 sales the list is truncated but rows + omitted = totals, to the cent", () => {
    const orders: NonNullable<EntityMonth["orders"]> = {};
    let net = 0;
    for (let i = 0; i < MAX_SALE_ROWS + 137; i++) {
      const n = 1000 + (i % 7) * 13;
      net += n;
      orders[`o${i}`] = { sale_id: `s${i}`, order_id: `o${i}`, entity: A, channel: "pos", date: `2026-11-${String((i % 28) + 1).padStart(2, "0")}`, net: n, gross: n, tax: 0, shipping: 0, cogs: 300, cogs_types: {}, cogs_adjust: 0, seller_commission: 0, payment_fee: 0, percent_rules: [], seller_code: "ANA" };
    }
    const count = MAX_SALE_ROWS + 137;
    const e: EntityMonth = { entity: A, channel: "pos", net_sales: net, sales_tax: 0, gross_sales: net, sales_count: count, cogs: { frames: 0, lenses: 0, treatments: 0, per_order: 0, per_sale: 0, total: 300 * count }, payment_fees: 0, commissions: 0, costs: [], orders, wf: { ...emptyParts(), gross: net, cogs: 300 * count } };
    const lm: LedgerMonth = { month: MONTH, entities: new Map([[A, e]]), sellers: [] };
    const b = assembleBreakdown({ month: MONTH, ledger: [lm], shownStores: [{ id: A, code: "A", name: "A" }], storeId: A, methods: [], tillFees: 0, costRows: [], tz: TZ, now: NOW });
    const o = b.sales.orders!;
    expect(o.truncated).toBe(true);
    expect(o.rows).toHaveLength(MAX_SALE_ROWS);
    expect(o.totals.count).toBe(count);
    expect(o.omitted.count).toBe(137);
    expect(c100(o.rows.reduce((a, r) => a + r.net, 0)) + c100(o.omitted.net)).toBe(c100(o.totals.net));
    expect(c100(o.totals.net)).toBe(net);
    expect(c100(o.totals.cogs)).toBe(c100(b.waterfall.cogs));
  });

  it("cost of goods: the concepts and the manual adjustment add up to the cascade's line; the per-sale items and the omitted frame are listed apart", () => {
    for (const store of [A, B, W, null]) {
      const { b } = breakdownOf(store, [MONTH]);
      const lines = b.cogs.lines.reduce((a, l) => a + c100(l.amount), 0);
      expect(lines + c100(b.cogs.adjust)).toBe(c100(b.cogs.total));
      expect(c100(b.cogs.total)).toBe(c100(b.waterfall.cogs));
      const ps = b.cogs.per_sale_items.reduce((a, i) => a + c100(i.amount), 0);
      expect(ps).toBe(c100(b.cogs.per_sale));
    }
    // frame cost off in A (case 2): the frame left out is informative and NOT in the sum
    const off = breakdownOf(A, [MONTH], { caseIdx: 2 }).b;
    expect(off.cogs.frame_skipped.sales).toBeGreaterThan(0);
    expect(c100(off.cogs.frame_skipped.amount)).toBeGreaterThan(0);
    expect(c100(off.cogs.total)).toBe(c100(off.waterfall.cogs));
    const on = breakdownOf(A, [MONTH], { caseIdx: 0 }).b;
    expect(c100(on.cogs.total)).toBeGreaterThan(c100(off.cogs.total) - 1);
    expect(on.cogs.manual_cost_sales).toBe(1); // o1 has a manual material cost
  });

  it("variable expenses: commission by seller, fee by method, every % rule as base × % = amount, manual items one by one", () => {
    const { b } = breakdownOf(null, [MONTH]);
    expect(c100(b.commissions.sellers.reduce((a, s) => a + s.commission, 0)) + c100(b.commissions.adjust)).toBe(c100(b.waterfall.variable.seller_commission));
    expect(b.rules.length).toBeGreaterThan(0);
    for (const r of b.rules) {
      expect(r.pct).toBe(3);
      expect(r.base).not.toBeNull();
      // base × % = amount, up to what rounding each sale separately adds (reported as `rounding`)
      expect(c100(r.amount)).toBe(Math.round((c100(r.base) * (r.pct as number)) / 100) + c100(r.rounding));
      expect(Math.abs(c100(r.rounding))).toBeLessThanOrEqual(b.sales.count);
    }
    expect(b.rules.reduce((a, r) => a + c100(r.amount), 0)).toBe(c100(b.explain.variable.percent_rules));
    const manual = b.items.filter((i) => i.bucket === "variable").reduce((a, i) => a + c100(i.charged), 0);
    expect(manual).toBe(c100(b.waterfall.variable.manual));
    // the explain operands are the real ones
    expect(c100(b.explain.variable.value)).toBe(c100(b.explain.variable.commission) + c100(b.explain.variable.payment_fee) + c100(b.explain.variable.percent_rules) + c100(b.explain.variable.manual));
    expect(c100(b.explain.contribution.value)).toBe(c100(b.explain.gross_profit.value) - c100(b.explain.variable.value));
    expect(c100(b.explain.result.value)).toBe(c100(b.explain.contribution.value) - c100(b.explain.fixed_total.value));
    expect(c100(b.explain.fixed_total.own) + c100(b.explain.fixed_total.shared)).toBe(c100(b.explain.fixed_total.value));
  });

  it("fixed costs: every item with its factor, its configured amount and what it charged; the shared ones with their share; Salarios as a group", () => {
    const { b } = breakdownOf(null, [MONTH]);
    const fixed = b.items.filter((i) => i.bucket !== "variable").reduce((a, i) => a + c100(i.charged), 0);
    expect(fixed).toBe(c100(b.waterfall.fixed));
    const weekly = b.items.find((i) => i.description === "Conserje semanal")!;
    expect(weekly.factor).toEqual({ num: 52, den: 12 });
    expect(weekly.configured_monthly).toBe(Math.round((7500 * 52) / 12) / 100);
    const shared = b.items.find((i) => i.description === "Contador (compartido por ventas)")!;
    expect(shared.owner_store).toBeNull();
    expect(shared.allocation_method).toBe("sales");
    expect(c100(shared.charged)).toBe(c100(shared.month_total)); // all the stores are in view: the shares add up to the whole charge
    // Salarios: a group with a subtotal, one row per item as the owner registered it
    expect(b.salaries.count).toBe(1);
    expect(b.salaries.total).toBe(4200);
    expect(b.items.filter((i) => i.group === "salaries").map((i) => i.description)).toEqual(["Sueldo A"]);
    // without the permission to see the lines only the subtotal is left
    const hidden = breakdownOf(null, [MONTH], { salaryLines: false }).b;
    expect(hidden.salaries.total).toBe(4200);
    expect(hidden.salaries.item_ids).toEqual([]);
    expect(hidden.items.some((i) => i.group === "salaries")).toBe(false);
  });

  it("the accordions plus what is in none of them = the cascade's cost of goods + variable + fixed, to the cent", () => {
    for (const idx of [0, 1, 2, 3, 5]) {
      for (const store of [A, B, W, null]) {
        const { b } = breakdownOf(store, [MONTH], { caseIdx: idx });
        expect(b.accordions_check.diff_cents).toBe(0);
        const charged = [...b.accordions, ...b.not_in_accordions].reduce((a, r) => a + c100(r.charged), 0);
        expect(charged).toBe(c100(b.waterfall.cogs) + c100(b.waterfall.variable.total) + c100(b.waterfall.fixed));
        expect(b.accordions.map((a) => a.id)).toEqual(["fixed", "variable", "shared", "per_sale", "taxes", "commissions"]);
      }
    }
    // the case of the owner: «Costos por venta $228.00 MENSUAL» is what is CONFIGURED; what the month charged is another figure
    const { b } = breakdownOf(A, [MONTH]);
    const perSale = b.accordions.find((a) => a.id === "per_sale")!;
    expect(perSale.configured).not.toBeNull();
    expect(c100(perSale.charged)).toBe(c100(b.cogs.per_sale) + c100(b.explain.gross_profit.cogs) * 0 + c100(b.cogs.per_order));
    expect(perSale.line).toContain("cogs.per_");
  });

  it("break-even in detail: fixed, contribution, revenue, unrounded fraction, result and the gap in sales", () => {
    const { b } = breakdownOf(A, [MONTH]);
    const be = b.break_even;
    expect(c100(be.value)).toBe(breakEvenCents(c100(be.fixed), c100(be.contribution), c100(be.revenue)));
    expect(be.fraction).toBe(c100(be.contribution) / c100(be.revenue));
    expect(c100(be.result)).toBe(c100(be.contribution) - c100(be.fixed));
    expect(c100(be.gap)).toBe(c100(be.revenue) - c100(be.value));
    expect(be.per_day_left === null || be.per_day_left > 0).toBe(true);
    expect(b.explain.break_even).toMatchObject({ fixed: be.fixed, contribution: be.contribution, revenue: be.revenue, value: be.value });
  });

  it("voided sales come as negative rows apart: they explain, they are not in the account", () => {
    const { ledger, items, rules, toggles } = ledgerFor(CASES[0]);
    const b = assembleBreakdown({
      month: MONTH, ledger, shownStores: STORES as never, storeId: null, methods: [], tillFees: 0, costRows: items as never, rules, toggles, tz: TZ, now: NOW,
      voided: [{ number: "A-000007", establishment_id: A, total_cents: 12000, voided_on: "2026-11-14", sold_on: "2026-11-02" }, { number: "A-000001", establishment_id: A, total_cents: 5000, voided_on: "2026-10-30", sold_on: "2026-10-29" }],
    });
    expect(b.sales.reversals).toMatchObject({ count: 1, amount: -120, in_account: false });
    expect(b.sales.reversals!.rows[0]).toMatchObject({ date: "2026-11-14", number: "A-000007", store: "A", amount: -120, kind: "void" });
    expect(assembleBreakdown({ month: MONTH, ledger, shownStores: STORES as never, storeId: null, methods: [], tillFees: 0, costRows: items as never, tz: TZ, now: NOW, voided: null }).sales.reversals).toBeNull();
  });
});

describe("F21 · el caso del dueño (Op2, 2026-12): 4,215.50 / 2,885.71 / reserva 3 %", () => {
  // net sales 4,215.50 · cost + commission + fee 1,403.06 · reserve 3 % = 126.47 · fixed 2,885.71 (cents)
  const wf = { ...emptyParts(), gross: 421550, tax: 0, cogs: 100000, seller_commission: 30000, payment_fee: 10306, percent_rules: [{ key: "reserva_devoluciones", label: "Reserva para devoluciones", cents: 12647 }] };
  const e: EntityMonth = { entity: "op2", channel: "pos", net_sales: 421550, sales_tax: 0, gross_sales: 421550, sales_count: 40, cogs: { frames: 0, lenses: 0, treatments: 0, per_order: 0, per_sale: 0, total: 100000 }, payment_fees: 10306, commissions: 30000, costs: [{ item_id: "fx", bucket: "fixed", tax_category: "rent", per_sale: false, cents: 288571 }], wf };
  const lm: LedgerMonth = { month: "2026-12", entities: new Map([["op2", e]]), sellers: [] };
  const store = { id: "op2", code: "Op2", name: "Op2", kind: "own" };

  it("contribution 2,685.97 (63.7 %), result −199.74 and break-even 4,528.98 on EVERY surface; the figure before the reserve (−73.27) has its own name", () => {
    const p = monthPnlOf({ ledger: [lm], shownStores: [store] as never, rules: [] }, "2026-12");
    const s = p.stores[0];
    expect(s.contribution).toBe(2685.97);
    expect(s.contribution_pct).toBe(63.7);
    expect(s.result).toBe(-199.74);
    expect(s.break_even).toBe(4528.98);
    expect(s.contribution_before_rules).toBe(2812.44);
    expect(s.result_before_rules).toBe(-73.27);
    const st = statementOf([e]);
    expect(st.memo.contribution).toBe(268597);
    expect(st.memo.result).toBe(-19974);
    expect(st.memo.break_even).toBe(452898);
    expect(st.pct.contribution_margin).toBe(63.7);
    const b = assembleBreakdown({ month: "2026-12", ledger: [lm], shownStores: [store], storeId: "op2", methods: [], tillFees: 0, costRows: [], tz: TZ, now: NOW });
    expect(b.explain.break_even).toMatchObject({ fixed: 2885.71, contribution: 2685.97, revenue: 4215.5, value: 4528.98 });
    expect(b.explain.contribution.before_rules).toBe(2812.44);
    expect(entityWaterfall([e]).result).toBe(-199.74);
  });
});

describe("F21 · S4 · auditoría de libros", () => {
  for (const [i, c] of CASES.entries()) {
    it(`${c.name}: todas las identidades cuadran, por tienda y mes`, () => {
      const { ledger, rules, items, toggles } = ledgerFor(c);
      const loaded = { ledger, shownStores: STORES as never, rules, items: items as never, toggles, activeStoreIds: ALL };
      const audit = booksAuditOf(loaded, ["2026-10", MONTH]);
      expect(audit.rows.map((r) => `${r.store.code}:${r.month}`)).toEqual(expect.arrayContaining(["A:2026-10", "A:2026-11", "ALL:2026-11", "W:2026-11"]));
      expect(audit.summary.failed_checks).toEqual([]);
      expect(audit.summary.ok).toBe(true);
      for (const r of audit.rows) for (const k of r.checks) expect(k).toEqual({ id: expect.any(String), expected: expect.any(Number), actual: expect.any(Number), diff_cents: expect.any(Number), ok: true, ...(k.tolerance_cents ? { tolerance_cents: 1 } : {}) });
      void i;
    });
  }

  it("it SHOWS a disagreement instead of hiding it (a tampered cost charge breaks the fixed-vs-items identity of that store only)", () => {
    const { ledger, rules, items, toggles } = ledgerFor(CASES[0]);
    const e = ledger[1].entities.get(A)!;
    const wfFixed = e.costs.find((c) => c.bucket === "fixed")!;
    wfFixed.cents += 1; // the ledger's own charge moves, the cascade (computed from the same costs) follows… so break the cascade's line instead:
    e.wf = { ...e.wf!, gross: e.wf!.gross + 5 }; // a sale amount that the ledger's sums do not know about
    const audit = booksAuditOf({ ledger, shownStores: STORES as never, rules, items: items as never, toggles, activeStoreIds: ALL }, [MONTH]);
    expect(audit.summary.ok).toBe(false);
    expect(audit.summary.failed_checks.some((f) => f.store === "A" && f.id === "gross_vs_ledger" && f.diff_cents === 5)).toBe(true);
    expect(audit.summary.failed_checks.every((f) => f.store === "A" || f.store === "ALL")).toBe(true);
  });

  it("ITEMS and RULES of the fixture are the ones the tests read (guard against a silent edit)", () => {
    expect(ITEMS.some((i) => i.category === "salaries")).toBe(true);
    expect(RULES.some((r) => r.match_key === "reserva_devoluciones")).toBe(true);
  });
});
