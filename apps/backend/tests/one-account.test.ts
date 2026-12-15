import { booksAuditOf } from "../src/lib/books-audit";
import { cascadeCents } from "../src/lib/cascade-core";
import { sumParts } from "../src/lib/finance-waterfall";
import { buildInsights, lineEconomics, sumEconomicsByOrder, type InsightLine } from "../src/lib/sales-insights";
import { buildStatement, entityWaterfall, statementDollars, statementOf, type EntityMonth, type LedgerMonth } from "../src/lib/financial-statement";
import { assembleBreakdown } from "../src/lib/pnl-breakdown";
import { buildStoreMonthStatement } from "../src/lib/store-month-statement";
import { monthPnlOf } from "../src/lib/store-pnl";
import { A, ALL, B, C, CASES, FACTS, FEE_BY_SALE, MONTH, STORES, TZ, W, ledgerFor, type Case } from "./f21-fixture";
import { breakEvenCents } from "../src/lib/store-costs";

/**
 * F21 · S1 — ONE ACCOUNT. «Una sola cuenta: la cascada» (lib/finance-waterfall.ts).
 *
 * The same store-month is read through every surface that shows the accounting of a month:
 *   rules.pnl (= monthPnlOf, the body of GET /admin/finance/rules and /admin/store-costs/pnl) · the breakdown
 *   (assembleBreakdown, GET /admin/store-costs/breakdown) · the financial statement (statementOf) · the Estado mensual
 *   (buildStoreMonthStatement) · the report by categories (buildStatement → statementDollars).
 * They must give the SAME net income, cost of goods, variable expenses, contribution, %, fixed costs, result and
 * break-even, to the cent, for every store and for the total of all of them. Before F21 `monthPnlOf` and `statementOf`
 * left the owner's percentage rules (the «Reserva para devoluciones») out of the contribution and the result while the
 * break-even already counted them: the strip of the Reglas screen showed a result of −73.27 beside a break-even of
 * 4,528.98 that did not produce it.
 */
const c100 = (v: number | null | undefined) => Math.round((v ?? 0) * 100);

interface Account { net: number; cogs: number; gross_profit: number; variable: number; contribution: number; pct: number | null; fixed: number; result: number; break_even: number | null }
const ENTITY = (lm: LedgerMonth, id: string): EntityMonth | undefined => lm.entities.get(id);


/** What each surface says, for one store (or `null` = all of them), as the SAME shape in cents. */
function surfaces(c: Case, storeId: string | null): Record<string, Account> {
  const { ledger, rules, items, toggles } = ledgerFor(c);
  const shown = STORES.filter((s) => storeId === null || s.id === storeId);
  const ents = shown.map((s) => ENTITY(ledger[1], s.id)).filter((e): e is EntityMonth => Boolean(e));
  const out: Record<string, Account> = {};
  const fromPnl = (p: { net_sales: number; shipping_income: number; cogs: number; variable_total: number; contribution: number; contribution_pct: number | null; fixed_total: number; result: number; break_even: number | null }): Account => {
    const net = c100(p.net_sales) + c100(p.shipping_income);
    return { net, cogs: c100(p.cogs), gross_profit: net - c100(p.cogs), variable: c100(p.variable_total), contribution: c100(p.contribution), pct: p.contribution_pct, fixed: c100(p.fixed_total), result: c100(p.result), break_even: p.break_even === null ? null : c100(p.break_even) };
  };

  // 1 · rules.pnl and /store-costs/pnl — the same MonthPnl
  const pnl = monthPnlOf({ ledger, shownStores: STORES as never, rules }, MONTH);
  out.rules_pnl = fromPnl(storeId === null ? pnl.total : pnl.stores.find((s) => s.establishment_id === storeId)!);
  // the strip's cascade (focus.waterfall) is the same account
  const wfOf = storeId === null ? pnl.total.waterfall : pnl.stores.find((s) => s.establishment_id === storeId)!.waterfall;
  out.rules_waterfall = { net: c100(wfOf.net), cogs: c100(wfOf.cogs), gross_profit: c100(wfOf.gross_profit), variable: c100(wfOf.variable.total), contribution: c100(wfOf.contribution), pct: wfOf.contribution_pct, fixed: c100(wfOf.fixed), result: c100(wfOf.result), break_even: out.rules_pnl.break_even };

  // 2 · /store-costs/breakdown
  const b = assembleBreakdown({ month: MONTH, lm: ledger[1] as never, shownStores: shown as never, storeId, methods: [], tillFees: 0, costRows: items as never, tz: TZ, now: new Date("2026-12-05T15:00:00Z") });
  out.breakdown = fromPnl({ ...b.totals, net_sales: b.totals.net_sales, shipping_income: b.totals.shipping_income });

  // 3 · the financial statement (IRS presentation + the memo of the cascade)
  const st = statementOf(ents);
  out.statement = statementAccount(st);

  // 4 · the report by categories: buildStatement → statementDollars, the entity (or total) column
  const entities = [...shown.map((s) => ({ id: s.id, code: s.code, name: s.name, color: null, kind: "store" as const })), { id: "total", code: "TOTAL", name: "Consolidated", color: null, kind: "total" as const }];
  const doc = buildStatement(ledger, "month", entities);
  const col = statementDollars(doc.statements[MONTH][storeId ?? "total"]);
  out.category_report = statementAccount(col, true);

  // 5 · Estado mensual (one store; for all of them the consolidated statement is the sum of its entities, as statementOfPeriod does)
  const one = (id: string): Account => {
    const p = pnl.stores.find((s) => s.establishment_id === id)!;
    const doc2 = buildStoreMonthStatement({
      month: MONTH, store: { id, code: id, name: id, kind: "own" }, cur: ledger[1].entities.get(id)!, prev: ledger[0].entities.get(id) ?? null, items, toggles, activeStoreIds: ALL,
      weights: new Map([...ledger[1].entities.entries()].map(([k, e]) => [k, e.net_sales])), generatedAt: new Date("2026-12-05T15:00:00Z"), tz: TZ, currency: "USD", business: { name: "Óptica", legal_name: "Óptica LLC" },
      pnl: { net: c100(p.waterfall.net), net_sales_plus_shipping: c100(p.net_sales) + c100(p.shipping_income), cogs: c100(p.waterfall.cogs), variable: c100(p.waterfall.variable.total), manual: c100(p.variable_manual), contribution: c100(p.waterfall.contribution), fixed: c100(p.waterfall.fixed), fixed_items: c100(p.fixed) + c100(p.shared), result: c100(p.waterfall.result) },
    });
    expect(doc2.ok_reconciles).toBe(true);
    return { net: c100(doc2.income.net.amount), cogs: c100(doc2.cogs.total.amount), gross_profit: c100(doc2.gross_profit.amount), variable: c100(doc2.variable.total.amount), contribution: c100(doc2.contribution.amount), pct: doc2.contribution.pct, fixed: c100(doc2.fixed.total.amount), result: c100(doc2.result.amount), break_even: doc2.break_even.sales === null ? null : c100(doc2.break_even.sales) };
  };
  if (storeId !== null) out.month_statement = one(storeId);
  return out;
}

/** The statement's memo as an Account (cents, or dollars when `dollars`). The F21 fields are read by name, so the test fails loudly where they are missing. */
function statementAccount(s: any, dollars = false): Account {
  const k = (v: number | undefined) => (v === undefined ? NaN : dollars ? c100(v) : v);
  const net = k(s.revenue.total);
  return { net, cogs: k(s.memo.cogs), gross_profit: k(s.memo.gross_profit), variable: k(s.memo.variable_total), contribution: k(s.memo.contribution), pct: s.pct.contribution_margin, fixed: k(s.memo.fixed_total), result: k(s.memo.result), break_even: s.memo.break_even === null ? null : k(s.memo.break_even) };
}

describe("F21 · S1 · una sola cuenta en todas las salidas", () => {
  for (const c of CASES) {
    for (const store of [A, B, C, W, null]) {
      it(`${c.name} · ${store ?? "todas las tiendas"}: pnl = cascada = desglose = estado financiero = estado mensual = reporte por categorías`, () => {
        const s = surfaces(c, store);
        const ref = s.rules_waterfall;
        for (const [name, acc] of Object.entries(s)) expect({ name, ...acc }).toEqual({ name, ...ref });
      });
    }
  }

  for (const c of CASES) {
    it(`${c.name}: las identidades de la cuenta, por tienda y para todas`, () => {
      const { ledger, rules } = ledgerFor(c);
      const pnl = monthPnlOf({ ledger, shownStores: STORES as never, rules }, MONTH);
      for (const x of [...pnl.stores, pnl.total]) {
        const w = x.waterfall;
        // bruto − impuesto = neto; neto − costo de lo vendido = ganancia bruta; − variables = contribución; − fijos = resultado
        expect(c100(w.gross) - c100(w.tax)).toBe(c100(w.net));
        expect(c100(w.net) - c100(w.cogs)).toBe(c100(w.gross_profit));
        const variable = c100(w.variable.seller_commission) + c100(w.variable.payment_fee) + w.variable.percent_rules.reduce((a, r) => a + c100(r.amount), 0) + c100(w.variable.manual);
        expect(variable).toBe(c100(w.variable.total));
        expect(c100(w.gross_profit) - variable).toBe(c100(w.contribution));
        expect(c100(w.contribution) - c100(w.fixed)).toBe(c100(w.result));
        // ... and the figures of the P&L object are those of the cascade
        expect(c100(x.net_sales) + c100(x.shipping_income)).toBe(c100(w.net));
        expect(c100(x.cogs)).toBe(c100(w.cogs));
        expect(c100(x.variable_total)).toBe(variable);
        expect(c100(x.contribution)).toBe(c100(w.contribution));
        expect(x.contribution_pct).toBe(w.contribution_pct);
        expect(c100(x.fixed_total)).toBe(c100(w.fixed));
        expect(c100(x.result)).toBe(c100(w.result));
        // the break-even is THE function over the cascade's own figures; at that sales level the result is 0 (±1 cent of rounding)
        const be = breakEvenCents(c100(w.fixed), c100(w.contribution), c100(w.net));
        expect(x.break_even === null ? null : c100(x.break_even)).toBe(be);
        if (be !== null && c100(w.net) > 0) expect(Math.abs((be * c100(w.contribution)) / c100(w.net) - c100(w.fixed))).toBeLessThanOrEqual(1);
      }
      // Σ stores = total, line by line (the shared items split by largest remainder add up to the item)
      const sum = (f: (s: (typeof pnl.stores)[number]) => number) => pnl.stores.reduce((a, s) => a + f(s), 0);
      const t = pnl.total.waterfall;
      expect(sum((s) => c100(s.waterfall.net))).toBe(c100(t.net));
      expect(sum((s) => c100(s.waterfall.cogs))).toBe(c100(t.cogs));
      expect(sum((s) => c100(s.waterfall.variable.total))).toBe(c100(t.variable.total));
      expect(sum((s) => c100(s.waterfall.contribution))).toBe(c100(t.contribution));
      expect(sum((s) => c100(s.waterfall.fixed))).toBe(c100(t.fixed));
      expect(sum((s) => c100(s.waterfall.result))).toBe(c100(t.result));
    });
  }

  it("el caso del dueño: la reserva por porcentaje ya está en la contribución, el resultado y el equilibrio — una sola cuenta", () => {
    const { ledger, rules } = ledgerFor(CASES[0]);
    const pnl = monthPnlOf({ ledger, shownStores: STORES as never, rules }, MONTH);
    const p = pnl.stores.find((s) => s.establishment_id === A)!;
    const reserve = p.waterfall.variable.percent_rules.reduce((a, r) => a + c100(r.amount), 0);
    expect(reserve).toBeGreaterThan(0);
    // contribución − fijos = resultado, y el equilibrio sale de ESA contribución
    expect(c100(p.contribution) - c100(p.fixed_total)).toBe(c100(p.result));
    expect(c100(p.break_even)).toBe(breakEvenCents(c100(p.fixed_total), c100(p.contribution), c100(p.net_sales) + c100(p.shipping_income)));
    // the figure before the reserve has its own name
    expect(c100((p as any).contribution_before_rules)).toBe(c100(p.contribution) + reserve);
    expect(c100((p as any).result_before_rules)).toBe(c100(p.result) + reserve);
  });
});

/**
 * F21 · Ejecutivo (lib/sales-insights.ts): its «profit» is the cascade's contribution, not a second arithmetic. For the same
 * store-month the Ejecutivo's lines add up to the ledger's account (net, cost, variable, contribution) to the cent, and every
 * figure it names profit/margin equals `waterfall.contribution` / its % over the cascade's net.
 */
describe("F21 · el Ejecutivo habla la cuenta única", () => {
  const POS_CASE: Case = { name: "mostrador, sin partidas", facts: FACTS.filter((f) => f.channel === "pos"), overrides: new Map(), items: [] };
  const lines = FACTS.filter((f) => f.channel === "pos" && f.establishment_id === A && f.sold_date_local.startsWith(MONTH)).map((f) => ({ ...f, terminal_id: "t1", title: null, brand: "Flexure", brand_slug: "flexure", payment_methods: ["cash"], hour: 12 })) as unknown as InsightLine[];
  const orders = new Map<string, { gross: number; net: number; lines: number }>();
  for (const l of lines) {
    const cur = orders.get(l.order_id) ?? { gross: 0, net: 0, lines: 0 };
    orders.set(l.order_id, { gross: cur.gross + l.total_cents, net: cur.net + l.total_cents - l.tax_cents, lines: cur.lines + 1 });
  }
  const { ledger, rules } = ledgerFor(POS_CASE);
  const econ = lineEconomics(lines, { rules, orders, saleFees: new Map(FEE_BY_SALE), commissionPct: () => 4 });

  it("Σ de las líneas del Ejecutivo = la cascada de la tienda en el libro, al centavo", () => {
    const wf = cascadeCents(sumParts(econ.map((e) => e.wf!)));
    const led = entityWaterfall([ENTITY(ledger[1], A)!]);
    expect(wf.net).toBe(c100(led.net));
    expect(wf.cogs).toBe(c100(led.cogs));
    expect(wf.variable).toBe(c100(led.variable.total));
    expect(wf.contribution).toBe(c100(led.contribution));
  });

  it("profit = contribución de la cascada, por línea, por venta y en el total; el margen es contribución / neto de la cascada", () => {
    const data = buildInsights({ from: "2026-11-01", to: "2026-11-30", grain: "day", by: "seller", bys: [], lines, econ, previous: null as never, previousRange: { from: "2026-10-01", to: "2026-10-31" }, labels: { store: () => null, sellerName: () => null }, costRulesMissing: false, truncated: false });
    const t = data.totals;
    expect(t.profit).toBe(t.waterfall!.contribution);
    expect(t.margin_pct).toBe(Math.round((c100(t.waterfall!.contribution) / c100(t.waterfall!.net)) * 1000) / 10);
    econ.forEach((e) => expect(e.profit).toBe(cascadeCents(e.wf!).contribution));
    const perSale = sumEconomicsByOrder(lines, econ);
    for (const s of perSale.values()) expect(s.profit).toBe(cascadeCents(s.wf!).contribution);
    expect(econ.reduce((a, e) => a + e.profit, 0)).toBe(c100(t.profit));
    // …and the Ejecutivo's contribution is the ledger's one (the figure the owner sees on Reglas)
    expect(c100(t.profit)).toBe(c100(entityWaterfall([ENTITY(ledger[1], A)!]).contribution));
  });
});

/**
 * F21 · Salarios, siempre explícitos («si te pagas salario, eso no es ganancia»). Solo lo REGISTRADO (partidas de costo de categoría
 * fiscal `payroll` / `payroll_taxes`); nada se estima. El total de salarios del desglose es el renglón de nómina del estado financiero
 * y del reporte por categorías para el mismo período y las mismas tiendas, al centavo.
 */
describe("F21 · salarios explícitos y la misma cifra en todas las pantallas", () => {
  const MONTHS = ["2026-10", MONTH];
  const NOW = new Date("2026-12-05T15:00:00Z");
  const run = (storeId: string | null, months: string[], c: Case = CASES[0]) => {
    const { ledger, items, rules, toggles } = ledgerFor(c);
    const shown = STORES.filter((s) => storeId === null || s.id === storeId);
    const b = assembleBreakdown({ month: months[months.length - 1], months, ledger, shownStores: shown as never, storeId, methods: [], tillFees: 0, costRows: items as never, rules, toggles, tz: TZ, now: NOW });
    const ents = ledger.filter((l) => months.includes(l.month)).flatMap((l) => shown.map((s) => l.entities.get(s.id)).filter((e): e is EntityMonth => Boolean(e)));
    return { b, ledger, shown, ents };
  };

  for (const months of [[MONTH], MONTHS]) {
    for (const store of [A, B, C, W, null]) {
      it(`${store ?? "todas"} · ${months.join("+")}: salarios del desglose = renglón de nómina del estado y del reporte por categorías`, () => {
        const { b, ledger, shown, ents } = run(store, months);
        const st = statementOf(ents);
        expect(c100(b.salaries.wages.total)).toBe(st.opex.payroll);
        expect(c100(b.salaries.payroll_taxes.total)).toBe(st.opex.payroll_taxes);
        expect(c100(b.salaries.total)).toBe(c100(b.salaries.wages.total) + c100(b.salaries.payroll_taxes.total));
        // the report by categories, same period: the «total» column of every month added up
        const entities = [...shown.map((s) => ({ id: s.id, code: s.code, name: s.name, color: null, kind: "store" as const })), { id: "total", code: "TOTAL", name: "Consolidated", color: null, kind: "total" as const }];
        const doc = buildStatement(ledger, "month", entities);
        const col = (k: "payroll" | "payroll_taxes") => months.reduce((a, m) => a + c100(statementDollars(doc.statements[m][store ?? "total"]).opex[k]), 0);
        expect(col("payroll")).toBe(c100(b.salaries.wages.total));
        expect(col("payroll_taxes")).toBe(c100(b.salaries.payroll_taxes.total));
        // by store: the same total, registered and missing months as the ledger says
        expect(b.salaries.by_store.reduce((a, s) => a + c100(s.wages), 0)).toBe(c100(b.salaries.wages.total));
        for (const s of b.salaries.by_store) {
          const missing = months.filter((m) => !ledger.find((l) => l.month === m)!.entities.get(s.id)?.costs.some((c) => c.tax_category === "payroll" && c.cents));
          expect(s.missing_months).toEqual(missing);
          expect(s.registered).toBe(missing.length === 0);
        }
        // fixed = wages + payroll taxes + the other own fixed + the share of the other shared ones, to the cent
        const r = b.explain.result;
        expect(c100(r.salaries) + c100(r.payroll_taxes) + c100(r.other_fixed) + c100(r.shared)).toBe(c100(r.fixed));
        expect(c100(r.fixed)).toBe(c100(b.waterfall.fixed));
        expect(c100(r.contribution) - c100(r.fixed)).toBe(c100(r.value));
      });
    }
  }

  it("lo registrado se muestra, lo que falta se avisa y nada se inventa", () => {
    const { b } = run(null, MONTHS);
    expect(b.salaries.wages.total).toBe(8400); // Sueldo A: one monthly item, charged in both months
    expect(b.salaries.by_store.find((s) => s.id === A)).toMatchObject({ registered: true, missing_months: [] });
    expect(b.salaries.by_store.find((s) => s.id === B)).toMatchObject({ total: 0, registered: false, missing_months: MONTHS });
    expect(b.salaries.registered).toBe(false);
    const one = run(B, [MONTH]).b;
    expect(one.salaries).toMatchObject({ registered: false, missing_months: [MONTH], total: 0 });
    expect(run(A, [MONTH]).b.salaries).toMatchObject({ registered: true, missing_months: [] });
    // without payroll items nothing is invented
    const none = run(null, [MONTH], { ...CASES[0], items: [] }).b.salaries;
    expect(none).toMatchObject({ total: 0, registered: false });
    expect(none.wages.rows).toEqual([]);
  });

  it("la auditoría de libros avisa (sin fallar) cuando una tienda-mes no tiene salarios registrados", () => {
    const { ledger, items, rules, toggles } = ledgerFor(CASES[0]);
    const audit = booksAuditOf({ ledger, shownStores: STORES as never, rules, items: items as never, toggles, activeStoreIds: ALL }, [MONTH]);
    const notice = (code: string) => audit.rows.find((r) => r.store.code === code)!.notices.find((n) => n.id === "salaries_registered")!;
    expect(notice("A")).toMatchObject({ registered: true, wages: 4200 });
    expect(notice("B")).toMatchObject({ registered: false, wages: 0 });
    expect(audit.summary.notices.some((n) => n.store === "B" && n.month === MONTH)).toBe(true);
    expect(audit.summary.ok).toBe(true); // an informative notice is not a failed identity
  });
});
