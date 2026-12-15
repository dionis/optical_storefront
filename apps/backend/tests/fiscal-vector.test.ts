import { buildFiscalVector, type FiscalVector, type ReceivablesInput } from "../src/lib/fiscal-vector";
import { buildStatement, statementOf, type EntityMonth, type StatementEntity } from "../src/lib/financial-statement";
import { assembleBreakdown, feesByMethod } from "../src/lib/pnl-breakdown";
import { monthPnlOf, spanPnlOf } from "../src/lib/store-pnl";
import { receivablesAgingOf, type AgingClaim, type AgingSale } from "../src/lib/receivables-aging";
import { isAllowedForRestrictedRole } from "../src/lib/staff-roles";
import { A, B, C, CASES, ITEMS, MONTH, PAYS, STORES, TZ, W, ledgerFor } from "./f21-fixture";

/**
 * F22 · Vector fiscal (parte S): la función pura `buildFiscalVector` arregla en filas lo que ya dicen el desglose F21 (la cascada), el estado y la
 * antigüedad de cobros. Lo que se prueba es siempre lo mismo: nada se calcula aparte, y todo cuadra al centavo.
 */
const NOW = new Date("2026-11-20T15:00:00Z");
const BUSINESS = { name: "Negocio de prueba", legal_name: "Negocio de prueba LLC", timezone: TZ, currency: "USD" };
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const c100 = (v: number | null | undefined) => Math.round((v ?? 0) * 100);
/** Every identity of the document holds (the `data` checks depend on what the receivables queries returned, and are tested on their own). */
const idOk = (v: FiscalVector) => v.explain.checks.filter((x) => x.kind === "identity").every((x) => x.ok && x.diff_cents === 0);

const PATIENTS: Record<string, { name: string; phone: string }> = { c1: { name: "Ana Lugo", phone: "555-0101" }, c2: { name: "Beto Paz", phone: "555-0202" } };
const sale = (id: string, o: Partial<AgingSale>): AgingSale => ({ id, number: `T-${id}`, establishment_id: A, customer_id: "c1", sold_on: "2026-11-05", balance_cents: 10000, ...o });
const SALES: AgingSale[] = [sale("1", { balance_cents: 7000 }), sale("2", { sold_on: "2026-11-12", customer_id: "c2", balance_cents: 3333 }), sale("3", { establishment_id: B, sold_on: "2026-11-20", balance_cents: 5000, customer_id: "c2" })];
const OLD: AgingSale[] = [sale("9", { sold_on: "2026-08-01", balance_cents: 2500, customer_id: "c1" })];
const CLAIMS: AgingClaim[] = [{ id: "k1", sale_id: "1", establishment_id: A, payer_name: "Aseguradora X", covered_cents: 12000, created_on: "2026-11-06" }];
const STORE_ROWS = STORES.map((s) => ({ id: s.id, code: s.code, name: s.name }));

function receivablesFor(storeId: string | null, o: { claims?: AgingClaim[] | null; cash?: ReceivablesInput["cash"]; executive?: number | null } = {}): ReceivablesInput {
  const inView = (s: AgingSale) => storeId === null || s.establishment_id === storeId;
  const claims = o.claims === undefined ? CLAIMS : o.claims;
  const mk = (sales: AgingSale[]) => receivablesAgingOf({ asof: "2026-11-20", store: storeId ?? "all", stores: STORE_ROWS, sales: sales.filter(inView), claims: claims ? claims.filter((k) => storeId === null || k.establishment_id === storeId) : null, contactOf: (id) => PATIENTS[id] });
  const period = mk(SALES);
  const street = mk([...SALES, ...OLD]);
  const executive = o.executive === undefined ? period.patients.total_cents : o.executive;
  return {
    asof: "2026-11-20",
    period,
    street,
    period_check: { on_street_cents: period.patients.total_cents, on_street_ok: true, executive_cents: executive, executive_ok: executive === null ? null : executive === period.patients.total_cents },
    street_check: { on_street_cents: street.patients.total_cents, on_street_ok: true, executive_cents: null, executive_ok: null },
    cash: o.cash === undefined ? { paid_cents: 0, balance_cents: period.patients.total_cents, sales: 3 } : o.cash,
  };
}

function build(storeId: string | null, months: string[], o: { caseIdx?: number; items?: typeof ITEMS; receivables?: ReceivablesInput | null; claims?: AgingClaim[] | null } = {}) {
  const base = ledgerFor(CASES[o.caseIdx ?? 0]);
  const items = o.items ?? base.items;
  const { ledger, rules, toggles } = o.items ? ledgerFor({ ...CASES[o.caseIdx ?? 0], items: o.items }) : base;
  const shown = STORES.filter((s) => storeId === null || s.id === storeId);
  const ids = new Set(shown.map((x) => x.id));
  const pays = ((CASES[o.caseIdx ?? 0].pays ?? PAYS) as Array<Record<string, unknown>>).filter((p) => ids.has(String(p.establishment_id))).map((p) => ({ ...p, method_code: "card" }));
  const fees = feesByMethod(pays, months, TZ);
  const b = assembleBreakdown({ month: months[months.length - 1], months, ledger, shownStores: shown as never, storeId, methods: fees.methods, tillFees: fees.tillFees, costRows: items as never, rules, toggles, tz: TZ, now: NOW });
  const ents = shown.flatMap((s) => months.map((m) => ledger.find((l) => l.month === m)?.entities.get(s.id)).filter((e): e is EntityMonth => Boolean(e)));
  const statement = statementOf(ents);
  const receivables = o.receivables === undefined ? receivablesFor(storeId, { claims: o.claims }) : o.receivables;
  const v = buildFiscalVector({ breakdown: b, statement, generated_at: NOW.toISOString(), business: BUSINESS, includes_web: true, receivables, receivables_reason: receivables ? undefined : "read_failed" });
  return { v, b, statement, ledger, shown, ents, rules };
}

const SELECTIONS: Array<[string, string | null]> = [["todas", null], ["A", A], ["B", B], ["C (sin ventas)", C], ["W (en línea)", W]];
const INTERVALS: string[][] = [[MONTH], ["2026-10", "2026-11"]];

describe("F22 · identidades del documento", () => {
  for (let ci = 0; ci < CASES.length; ci++) {
    for (const [name, store] of SELECTIONS) {
      for (const months of INTERVALS) {
        it(`caso ${ci} · ${name} · ${months.join("→")}: cada total = suma de sus filas y todas las comprobaciones cuadran (diff_cents 0)`, () => {
          const { v, b } = build(store, months, { caseIdx: ci });
          // each total is the sum of its rows, in whole cents
          expect(v.inflows.total_cents).toBe(sum(v.inflows.rows.map((r) => r.amount_cents)));
          for (const g of v.outflows.groups) expect(g.subtotal_cents).toBe(sum(g.rows.map((r) => r.amount_cents)));
          expect(v.outflows.total_cents).toBe(sum(v.outflows.groups.map((g) => g.subtotal_cents)));
          expect(v.balance.amount_cents).toBe(v.inflows.total_cents - v.pass_through.sales_tax_cents - v.outflows.total_cents);
          expect(v.balance.negative).toBe(v.balance.amount_cents < 0);
          // dollars are the cents ÷ 100, never the other way
          for (const g of v.outflows.groups) for (const r of g.rows) expect(Math.round(r.amount * 100)).toBe(r.amount_cents);
          // every identity evaluated, none off by a cent
          expect(v.explain.checks.length).toBeGreaterThan(15);
          const bad = v.explain.checks.filter((x) => !x.ok && x.kind === "identity");
          expect(bad).toEqual([]);
          for (const x of v.explain.checks.filter((y) => y.kind === "identity")) expect(x.diff_cents).toBe(0);
          expect(v.explain.failed).toBe(v.explain.checks.filter((x) => !x.ok).length);
          expect(v.explain.ok).toBe(v.explain.failed === 0);
          // the cascade the document sits on is the breakdown's
          expect(v.balance.cascade.result_cents).toBe(c100(b.waterfall.result));
        });
      }
    }
  }
});

describe("F22 · = la cascada, el desglose F21, el Resultado por tienda, el Estado mensual y el Informe fiscal, al centavo", () => {
  it("el saldo es el resultado de la cascada y de computePnl; el puente termina en la utilidad neta del estado", () => {
    for (const months of INTERVALS) {
      for (const [, store] of SELECTIONS) {
        const { v, b, statement, ledger, shown } = build(store, months);
        const span = spanPnlOf({ ledger, shownStores: shown as never, rules: [] }, months);
        expect(v.balance.amount_cents).toBe(c100(b.waterfall.result));
        expect(v.balance.amount_cents).toBe(c100(b.totals.result));
        expect(v.balance.amount_cents).toBe(c100(span.total.result));
        expect(v.balance.amount_cents).toBe(statement.memo.result);
        expect(v.bridge.start.balance_cents).toBe(statement.memo.result);
        expect(v.bridge.end.net_income_cents).toBe(statement.net_income);
        expect(v.bridge.diff_cents).toBe(0);
        // each step is the statement's own bridge
        const br = statement.memo.result_bridge;
        expect(v.bridge.steps.map((s) => [s.key, s.delta_cents])).toEqual([
          ["percent_rules", br.percent_rules], ["manual_material_cost", br.manual_material_cost], ["fee_timing", br.fee_timing], ["commission_diff", br.commission_diff], ["revenue_diff", br.revenue_diff],
        ]);
        expect(v.bridge.fiscal.net_income_cents).toBe(statement.net_income);
        expect(v.bridge.fiscal.revenue_cents).toBe(statement.revenue.total);
      }
    }
  });

  it("coincide con el «Informe fiscal» (buildStatement, el de GET /admin/finance/statement): ingresos, costo, gastos, salarios, impuesto y utilidad", () => {
    const months = ["2026-10", "2026-11"];
    const { ledger } = ledgerFor(CASES[0]);
    const entities: StatementEntity[] = [...STORES.map((s) => ({ id: s.id, code: s.code, name: s.name, color: null, kind: "store" as const })), { id: "total", code: "TOTAL", name: "Consolidated", color: null, kind: "total" as const }];
    const doc = buildStatement(ledger, "month", entities);
    for (const [, store] of SELECTIONS) {
      const { v } = build(store, months);
      const s = doc.statements.all[store ?? "total"];
      expect(v.bridge.fiscal).toMatchObject({ revenue_cents: s.revenue.total, cogs_cents: s.cogs.total_all, gross_profit_cents: s.gross_profit, opex_cents: s.opex.total, operating_income_cents: s.operating_income, net_income_cents: s.net_income, sales_tax_cents: s.sales_tax, payroll_cents: s.opex.payroll, payroll_taxes_cents: s.opex.payroll_taxes });
      // the tax in the document is the statement's liability; salaries = its payroll lines
      expect(v.pass_through.sales_tax_cents).toBe(s.sales_tax);
      expect(v.salaries.total_cents).toBe(s.opex.payroll + s.opex.payroll_taxes);
      expect(v.salaries.wages_cents).toBe(s.opex.payroll);
      // entradas = ingresos + impuesto: lo que se le cobró al cliente (gross_sales) más el envío
      expect(v.inflows.total_cents).toBe(s.gross_sales + s.revenue.shipping);
    }
  });

  it("cada renglón fiscal del documento (lo que el dueño asignó) suma lo mismo que esa línea del estado", () => {
    const { v } = build(null, ["2026-10", "2026-11"]);
    const lines = v.explain.checks.filter((x) => x.id.startsWith("tax_line."));
    expect(lines.length).toBeGreaterThan(3);
    expect(lines.every((x) => x.ok)).toBe(true);
    const fixed = v.outflows.groups.find((g) => g.key === "fixed")!;
    for (const row of fixed.rows) {
      expect(row.amount_cents).toBe(Number(row.own_cents) + Number(row.shared_cents));
      expect(row.amount_cents).toBe(sum((row.items as Array<{ amount_cents: number }>).map((i) => i.amount_cents)));
      expect(row.label_key).toBe(`fv.tax.${row.key}`);
    }
    // shared items carry their part (share_pct) and are marked shared
    const shared = fixed.rows.flatMap((r) => r.items as Array<{ shared: boolean; share_pct: number | null }>).filter((i) => i.shared);
    expect(shared.length).toBeGreaterThan(0);
    expect(shared.every((i) => i.share_pct !== null)).toBe(true);
  });

  it("el Estado mensual de un mes: el saldo del vector de ese mes = el resultado de monthPnlOf", () => {
    const { ledger, rules } = ledgerFor(CASES[0]);
    const m = monthPnlOf({ ledger, shownStores: STORES as never, rules }, MONTH);
    const { v } = build(null, [MONTH]);
    expect(v.balance.amount_cents).toBe(c100(m.total.result));
    for (const s of m.stores) expect(v.by_store!.find((x) => x.id === s.establishment_id)!.balance_cents).toBe(c100(s.result));
  });
});

describe("F22 · una tienda vs. todas, y el intervalo", () => {
  it("todas: Σ por tienda = total (entradas, impuesto, salidas, salarios, saldo, por cobrar); una tienda: sin `by_store`", () => {
    const { v } = build(null, ["2026-10", "2026-11"]);
    const rows = v.by_store!;
    expect(rows.map((r) => r.id).sort()).toEqual([A, B, C, W].sort());
    expect(sum(rows.map((r) => r.inflows_cents))).toBe(v.inflows.total_cents);
    expect(sum(rows.map((r) => r.tax_cents))).toBe(v.pass_through.sales_tax_cents);
    expect(sum(rows.map((r) => r.outflows_cents))).toBe(v.outflows.total_cents);
    expect(sum(rows.map((r) => r.salaries_cents))).toBe(v.salaries.total_cents);
    expect(sum(rows.map((r) => r.balance_cents))).toBe(v.balance.amount_cents);
    if (!v.receivables.available) throw new Error("receivables");
    expect(sum(rows.map((r) => r.receivable_cents ?? 0))).toBe(v.receivables.period.total_cents);
    for (const r of rows) expect(r.negative).toBe(r.balance_cents < 0);
    expect(build(A, [MONTH]).v.by_store).toBeNull();
  });

  it("el vector de una tienda es la fila de esa tienda en «todas»", () => {
    const all = build(null, ["2026-10", "2026-11"]).v;
    for (const store of [A, B, C, W]) {
      const one = build(store, ["2026-10", "2026-11"]).v;
      const row = all.by_store!.find((r) => r.id === store)!;
      expect(one.inflows.total_cents).toBe(row.inflows_cents);
      expect(one.outflows.total_cents).toBe(row.outflows_cents);
      expect(one.balance.amount_cents).toBe(row.balance_cents);
      expect(one.scope.store?.id).toBe(store);
    }
    expect(all.scope.store).toBeNull();
    expect(all.scope.stores).toHaveLength(4);
  });

  it("intervalo: mes a mes suma el total (centavos, no promedios) y un mes = el mismo mes pedido solo", () => {
    const { v } = build(null, ["2026-10", "2026-11"]);
    expect(v.period).toMatchObject({ from: "2026-10", to: "2026-11", months: ["2026-10", "2026-11"], partial: true, from_day: "2026-10-01", to_day: "2026-11-30" });
    expect(v.by_month.map((m) => m.month)).toEqual(["2026-10", "2026-11"]);
    expect(sum(v.by_month.map((m) => m.inflows_cents))).toBe(v.inflows.total_cents);
    expect(sum(v.by_month.map((m) => m.outflows_cents))).toBe(v.outflows.total_cents);
    expect(sum(v.by_month.map((m) => m.balance_cents))).toBe(v.balance.amount_cents);
    expect(sum(v.pass_through.by_month.map((m) => m.amount_cents))).toBe(v.pass_through.sales_tax_cents);
    const nov = build(null, [MONTH]).v;
    expect(nov.by_month).toHaveLength(1);
    expect(nov.by_month[0].balance_cents).toBe(v.by_month[1].balance_cents);
    expect(nov.period.partial).toBe(true);
    expect(build(null, ["2026-10"]).v.period.partial).toBe(false);
  });

  it("el impuesto de venta aparte: gravado + exento = ventas de bienes netas; la entrada incluye el impuesto y el saldo lo descuenta", () => {
    const { v, b } = build(null, [MONTH]);
    expect(v.pass_through.sales_tax_cents).toBeGreaterThan(0);
    expect(v.pass_through.taxable_sales_cents + v.pass_through.exempt_sales_cents).toBe(c100(b.sales.net));
    expect(v.balance.amount_cents).toBe(v.inflows.total_cents - v.pass_through.sales_tax_cents - v.outflows.total_cents);
  });
});

describe("F22 · tienda sin ventas, saldo negativo, sin salarios", () => {
  it("una tienda sin ventas: entradas 0, el margen es null (no se inventa), los fijos la ponen en rojo y todo cuadra", () => {
    const { v } = build(C, [MONTH]);
    expect(v.inflows.total_cents).toBe(0);
    expect(v.balance.margin_pct).toBeNull();
    expect(v.balance.amount_cents).toBe(-v.outflows.total_cents);
    expect(v.balance.negative).toBe(v.outflows.total_cents > 0);
    expect(v.balance.break_even.value).toBeNull();
    expect(idOk(v)).toBe(true);
    expect(v.inflows.rows.every((r) => r.amount_cents === 0)).toBe(true);
  });

  it("saldo negativo: `negative` true, el saldo es negativo en centavos y en dólares, y el margen sale con signo", () => {
    const { v } = build(A, [MONTH], { items: [...ITEMS, { ...ITEMS[0], id: "cst_big", description: "Gasto grande", amount_cents: 9_000_000 } as never] });
    expect(v.balance.negative).toBe(true);
    expect(v.balance.amount_cents).toBeLessThan(0);
    expect(v.balance.amount).toBeLessThan(0);
    expect(v.balance.margin_pct).toBeLessThan(0);
    expect(idOk(v)).toBe(true);
    // and a positive one is not flagged
    const ok = build(A, ["2026-10", "2026-11"], { items: [] });
    expect(ok.v.balance.amount_cents).toBeGreaterThan(0);
    expect(ok.v.balance.negative).toBe(false);
  });

  it("sin salarios registrados: el grupo Salarios sale (siempre visible) en 0 con el aviso y los meses sin sueldos; el resto no cambia", () => {
    const noPay = ITEMS.filter((i) => i.category !== "salaries");
    const { v } = build(A, ["2026-10", "2026-11"], { items: noPay });
    const g = v.outflows.groups.find((x) => x.key === "salaries")!;
    expect(g).toBeDefined();
    expect(g.subtotal_cents).toBe(0);
    expect(g.registered).toBe(false);
    expect(g.warning_key).toBe("fv.salaries.not_registered");
    expect(g.missing_months).toEqual(["2026-10", "2026-11"]);
    expect(v.salaries).toMatchObject({ total_cents: 0, registered: false, warning_key: "fv.salaries.not_registered", missing_months: ["2026-10", "2026-11"] });
    expect(idOk(v)).toBe(true);
    // with them registered the same view has no warning and the subtotal is wages + payroll taxes
    const withPay = build(A, ["2026-10", "2026-11"]).v;
    expect(withPay.salaries.registered).toBe(true);
    expect(withPay.salaries.warning_key).toBeNull();
    expect(withPay.salaries.total_cents).toBe(withPay.salaries.wages_cents + withPay.salaries.payroll_taxes_cents);
    expect(withPay.salaries.total_cents).toBeGreaterThan(0);
    expect(withPay.outflows.total_cents - v.outflows.total_cents).toBe(withPay.salaries.total_cents);
  });

  it("sueldos e impuestos de nómina: dos filas con sus partidas; un sueldo cargado «a mano» (variable) cuenta en Salarios, no en variables a mano", () => {
    const items = [...ITEMS, { ...ITEMS[2], id: "cst_pay_manual", description: "Sueldo por horas", kind: "variable", amount_cents: 30000 } as never, { ...ITEMS[2], id: "cst_ptax", description: "Impuestos de nómina", tax_category: "payroll_taxes", amount_cents: 42000 } as never];
    const { v } = build(A, [MONTH], { items });
    const sal = v.outflows.groups.find((x) => x.key === "salaries")!;
    const wages = sal.rows.find((r) => r.key === "wages")!;
    const taxes = sal.rows.find((r) => r.key === "payroll_taxes")!;
    expect((wages.items as Array<{ description: string }>).map((i) => i.description).sort()).toEqual(["Sueldo A", "Sueldo por horas"]);
    expect((taxes.items as Array<{ description: string }>).map((i) => i.description)).toEqual(["Impuestos de nómina"]);
    expect(sal.subtotal_cents).toBe(wages.amount_cents + taxes.amount_cents);
    expect(v.outflows.groups.find((x) => x.key === "manual")!.rows.map((r) => r.label)).not.toContain("Sueldo por horas");
    expect(idOk(v)).toBe(true);
  });
});

describe("F22 · POR COBRAR", () => {
  it("el saldo del período y el de la calle, por tramo y por tienda; la relación con lo cobrado; no se resta del saldo", () => {
    const rv = build(null, [MONTH]).v.receivables;
    if (!rv.available) throw new Error("not available");
    expect(rv.period.total_cents).toBe(7000 + 3333 + 5000);
    expect(rv.street.total_cents).toBe(7000 + 3333 + 5000 + 2500);
    expect(rv.street.total_cents).toBeGreaterThan(rv.period.total_cents);
    for (const a of [rv.period, rv.street]) {
      expect(sum(a.buckets.map((x) => x.cents))).toBe(a.total_cents);
      expect(sum(a.by_store.map((x) => x.total_cents))).toBe(a.total_cents);
    }
    expect(rv.note_key).toBe("fv.receivables.not_subtracted");
    expect(rv.definitions.period_key).toBe("fv.receivables.def_period");
    // informative: the balance is the same with and without the receivables block
    const without = build(null, [MONTH], { receivables: null }).v;
    expect(without.balance.amount_cents).toBe(build(null, [MONTH]).v.balance.amount_cents);
    expect(without.receivables).toEqual({ available: false, reason: "read_failed" });
  });

  it("lo cobrado + lo por cobrar = las ventas del período, o se dice que no cuadra (nunca se fuerza)", () => {
    const { v } = build(null, [MONTH]);
    if (!v.receivables.available) throw new Error("x");
    const rel = v.receivables.relation;
    expect(rel.sales_gross_cents).toBe(v.inflows.total_cents);
    expect(rel.net_sales_cents).toBe(v.balance.cascade.net_cents);
    expect(rel.receivable_cents).toBe(v.receivables.period.total_cents);
    // make the till's paid amount the rest of the gross of the till sales so that it closes: collected = gross − receivable
    const pos = v.inflows.rows.find((r) => r.key === "pos")!.amount_cents;
    const web = v.inflows.rows.find((r) => r.key === "web")!.amount_cents + v.inflows.rows.find((r) => r.key === "shipping")!.amount_cents;
    const paid = pos - v.receivables.period.total_cents;
    const closed = build(null, [MONTH], { receivables: receivablesFor(null, { cash: { paid_cents: paid, balance_cents: v.receivables.period.total_cents, sales: 5 } }) }).v;
    if (!closed.receivables.available) throw new Error("x");
    expect(closed.receivables.collected).toMatchObject({ available: true, pos_cents: paid, web_cents: web, amount_cents: paid + web });
    expect(closed.receivables.relation).toMatchObject({ ok: true, diff_cents: 0, collected_cents: paid + web });
    expect(closed.receivables.relation.collected_pct! + closed.receivables.relation.receivable_pct!).toBeCloseTo(100, 0);
    expect(closed.explain.checks.find((x) => x.id === "receivables_relation")).toMatchObject({ ok: true, kind: "data", diff_cents: 0 });
    // and when it does not close, the check says so with the difference
    const open = v.explain.checks.find((x) => x.id === "receivables_relation")!;
    expect(open.ok).toBe(false);
    expect(open.diff_cents).toBe(open.actual_cents - open.expected_cents);
    expect(v.explain.ok).toBe(false);
    expect(v.explain.checks.filter((x) => !x.ok).every((x) => x.kind === "data")).toBe(true);
  });

  it("con sale_fact: «Por cobrar» del Ejecutivo = el del período; sin fila de hechos (no cuadra) se dice, no se oculta", () => {
    const withFact = build(A, [MONTH], { receivables: receivablesFor(A, { executive: 10333 }) }).v;
    const ok = withFact.explain.checks.find((x) => x.id === "receivables_executive")!;
    expect(ok).toMatchObject({ ok: true, expected_cents: 10333, actual_cents: 10333, kind: "data" });
    // a sale without a sale_fact row: the Ejecutivo's number is smaller
    const noFact = build(A, [MONTH], { receivables: receivablesFor(A, { executive: 3333 }) }).v;
    const bad = noFact.explain.checks.find((x) => x.id === "receivables_executive")!;
    expect(bad).toMatchObject({ ok: false, expected_cents: 3333, actual_cents: 10333, diff_cents: 7000 });
    if (!noFact.receivables.available) throw new Error("x");
    expect(noFact.receivables.check.period).toMatchObject({ executive_ok: false, executive_cents: 3333 });
    // the books' identities are untouched by it
    expect(noFact.explain.checks.filter((x) => !x.ok).map((x) => x.id)).toEqual(expect.arrayContaining(["receivables_executive"]));
    expect(idOk(noFact)).toBe(true);
    // no executive figure at all: no check made up
    const none = build(A, [MONTH], { receivables: receivablesFor(A, { executive: null }) }).v;
    expect(none.explain.checks.find((x) => x.id === "receivables_executive")).toBeUndefined();
  });

  it("sin la consulta de lo cobrado: `collected` dice por qué no hay y no se inventa; el resto de por cobrar sigue", () => {
    const { v } = build(A, [MONTH], { receivables: receivablesFor(A, { cash: null }) });
    if (!v.receivables.available) throw new Error("x");
    expect(v.receivables.collected).toMatchObject({ available: false, reason: "cash_not_read", amount_cents: null, pos_cents: null });
    expect(v.receivables.relation).toMatchObject({ available: false, collected_cents: null, ok: null, diff_cents: null });
    expect(v.receivables.period.total_cents).toBe(10333);
    expect(v.explain.checks.find((x) => x.id === "receivables_relation")).toBeUndefined();
  });
});

describe("F22 · permisos y privacidad", () => {
  it("aseguradoras: quien no gestiona la tienda no las recibe (`available:false`, motivo `role`); el dueño sí, aparte del por cobrar de pacientes", () => {
    const owner = build(null, [MONTH]).v.receivables;
    const manager = build(null, [MONTH], { claims: null }).v.receivables;
    if (!owner.available || !manager.available) throw new Error("x");
    expect(owner.insurers).toMatchObject({ available: true });
    if (owner.insurers.available) {
      expect(owner.insurers.street.total_cents).toBe(12000);
      expect(owner.insurers.rows[0]).toMatchObject({ payer: "Aseguradora X", total_cents: 12000 });
    }
    // never added to the patients' balance
    expect(owner.period.total_cents).toBe(manager.period.total_cents);
    expect(manager.insurers).toEqual({ available: false, reason: "role" });
  });

  it("sin nombres de pacientes en ninguna parte salvo `receivables.people` (printable:false)", () => {
    const { v } = build(null, [MONTH]);
    if (!v.receivables.available) throw new Error("x");
    const people = v.receivables.people!;
    expect(people.printable).toBe(false);
    expect(people.rows.map((r) => r.name).sort()).toEqual(["Ana Lugo", "Beto Paz"]);
    expect(JSON.stringify(people)).not.toContain("555-0101"); // no phones
    const rest = { ...v, receivables: { ...v.receivables, people: null } };
    const text = JSON.stringify(rest);
    for (const p of Object.values(PATIENTS)) {
      expect(text).not.toContain(p.name);
      expect(text).not.toContain(p.phone);
    }
    // the sales one by one are not part of the document
    expect(text).not.toContain('"orders"');
    expect(people.rows.every((r) => r.buckets.length === 4)).toBe(true);
    expect(sum(people.rows.map((r) => r.total_cents))).toBe(v.receivables.period.total_cents);
  });

  it("la lectura es la de costos: costs.view / costs.manage abren la ruta; sin privilegio, no", () => {
    const path = "/admin/finance/fiscal-vector?from=2026-10&to=2026-11&store=all";
    expect(isAllowedForRestrictedRole("GET", path)).toBe(false);
    expect(isAllowedForRestrictedRole("GET", path, ["costs.view"])).toBe(true);
    expect(isAllowedForRestrictedRole("GET", path, ["costs.manage"])).toBe(true);
    expect(isAllowedForRestrictedRole("GET", path, ["payments.manage"])).toBe(false);
    expect(isAllowedForRestrictedRole("POST", "/admin/finance/fiscal-vector", ["costs.manage"])).toBe(false);
  });
});

describe("F22 · «cómo se calcula»: operandos reales", () => {
  const allIds = (v: FiscalVector): string[] => {
    const ids = [...v.inflows.rows.map((r) => r.id), "inflow.total", "tax.total", "out.total", "balance", "bridge.end"];
    for (const g of v.outflows.groups) ids.push(g.id, ...g.rows.map((r) => r.id));
    for (const s of v.by_store ?? []) ids.push(`store.${s.id}`);
    for (const m of v.by_month) ids.push(`month.${m.month}`);
    return ids;
  };

  it("cada fila, grupo y total de la hoja tiene su explicación: fórmula, operandos con cifras reales, y a dónde abre en F21", () => {
    const { v } = build(null, ["2026-10", "2026-11"]);
    for (const id of allIds(v)) {
      const e = v.explain.rows[id];
      expect(e).toBeDefined();
      expect(e.formula_key).toMatch(/^fv\.f\./);
      const emptyGroup = id.startsWith("out.") && v.outflows.groups.some((g) => g.id === id && g.rows.length === 0);
      if (!emptyGroup && e.operands.length === 0) throw new Error("sin operandos: " + id);
      expect(e.rows_ref).toMatchObject({ from: expect.stringMatching(/^2026-/), to: expect.stringMatching(/^2026-/) });
    }
    expect(v.explain.rows["balance"].rows_ref).toMatchObject({ tab: "result", store: null, from: "2026-10", to: "2026-11" });
    expect(build(A, [MONTH]).v.explain.rows["balance"].rows_ref).toMatchObject({ store: A, from: MONTH, to: MONTH });
  });

  it("los operandos de un total son sus filas, en centavos reales; el del saldo, entradas − impuesto − salidas", () => {
    const { v } = build(A, [MONTH]);
    const tot = v.explain.rows["out.total"];
    expect(tot.operands.map((o) => o.key)).toEqual(v.outflows.groups.map((g) => g.id));
    expect(sum(tot.operands.map((o) => o.amount_cents ?? 0))).toBe(v.outflows.total_cents);
    expect(tot.result_cents).toBe(v.outflows.total_cents);
    const bal = v.explain.rows["balance"];
    expect(Object.fromEntries(bal.operands.map((o) => [o.key, o.amount_cents]))).toEqual({ inflows: v.inflows.total_cents, sales_tax: v.pass_through.sales_tax_cents, outflows: v.outflows.total_cents, balance: v.balance.amount_cents });
    const it = v.explain.rows[`out.fixed.item.${ITEMS[0].id}`];
    expect(it.formula_key).toBe("fv.f.cost_item");
    expect(it.operands.find((o) => o.key === "typed_amount")).toMatchObject({ amount_cents: 250033, label: "Alquiler A" });
    expect(it.operands.find((o) => o.key === "charged")!.amount_cents).toBe(it.result_cents);
    // a percentage rule: base × % = amount, with what rounding each sale added
    const rule = v.outflows.groups.find((g) => g.key === "rules")!.rows[0];
    const re = v.explain.rows[rule.id];
    expect(re.operands.map((o) => o.key)).toEqual(expect.arrayContaining(["base", "pct", "amount"]));
    expect(re.operands.find((o) => o.key === "pct")!.value).toBe(3);
    expect(rule.provision).toBe(true);
  });

  it("las reglas por porcentaje se rotulan como reserva/provisión (no es un pago a un tercero)", () => {
    const { v } = build(null, [MONTH]);
    const g = v.outflows.groups.find((x) => x.key === "rules")!;
    expect(g.provision).toBe(true);
    expect(g.note_key).toBe("fv.rules.provision");
    expect(g.rows.length).toBeGreaterThan(0);
    expect(g.rows.every((r) => r.provision === true)).toBe(true);
  });

  it("nada del cliente como literal: las llaves de texto son `fv.*`; el texto libre sale solo de datos del dueño", () => {
    const { v } = build(null, [MONTH]);
    const keys: string[] = [];
    const walk = (x: unknown): void => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === "object") for (const [k, val] of Object.entries(x)) {
        if (/_key$/.test(k) && typeof val === "string") keys.push(val);
        else walk(val);
      }
    };
    walk({ ...v, explain: { ...v.explain, rows: {} } });
    expect(keys.length).toBeGreaterThan(10);
    expect(keys.every((k) => k.startsWith("fv."))).toBe(true);
  });

  it("el documento no trae el listado de ventas ni recetas: solo cifras y las partidas del dueño", () => {
    const text = JSON.stringify(build(null, [MONTH]).v);
    expect(text).not.toMatch(/prescription|receta|sale_id|order_id/);
  });
});
