import type { CostRule } from "../src/lib/costing";
import { ledgerOf, type LedgerFact, type LedgerItem, type LoadedLedger } from "../src/lib/financial-statement";
import { journalOf, journalSaleRefs, type JournalDoc } from "../src/lib/journal";
import { accountsOfPeriod, CHART } from "../src/lib/store-accounts";
import { statementOfPeriod } from "../src/lib/store-month-statement";
import { periodFromLedger, spanOf } from "../src/lib/store-period";
import { isAllowedForRestrictedRole } from "../src/lib/staff-roles";

/**
 * F4 · FC-8 «Libro diario»: cada línea sale de lo que ya suma el estado mensual, y los totales cuadran con él al centavo
 * (consolidado, una tienda, rango de meses); lo que el detalle por venta no explique va en una línea de ajuste, nunca oculto.
 */
const A = "est_a";
const B = "est_b";
const rule = (kind: CostRule["kind"], match_key: string, amount: number, label = match_key): CostRule => ({ kind, match_key, label, amount, unit: "fixed", active: true, sort_order: 0 });
const RULES: CostRule[] = [rule("frame_brand", "flexure", 20, "Montura Flexure"), rule("lens_design", "sv", 10, "Lente visión sencilla"), rule("order_fixed", "lab", 3, "Laboratorio"), { kind: "order_percent", match_key: "reserva", label: "Reserva", amount: 2, unit: "percent", active: true, sort_order: 0 }];
const fact = (o: Partial<LedgerFact> & { order_id: string }): LedgerFact => ({
  channel: "pos", establishment_id: A, sale_id: o.order_id, seller_id: null, seller_code: null, product_id: "p1", sku: "FX1", qty: 1, total_cents: 20000, tax_cents: 0,
  lens_design: "sv", lens_material: null, lens_photo: null, lens_ar: null, lens_finish: null, sold_date_local: "2026-11-05", category: "frame", ...o,
});
const FACTS: LedgerFact[] = [
  fact({ order_id: "a1" }), fact({ order_id: "a2", sold_date_local: "2026-10-12", total_cents: 30000 }),
  fact({ order_id: "b1", establishment_id: B, sold_date_local: "2026-11-09", total_cents: 50000 }), fact({ order_id: "b2", establishment_id: B, sold_date_local: "2026-10-21", total_cents: 10000 }),
];
type Item = LedgerItem & { description: string; vendor: string | null; category: string; tax_category: string | null };
let seq = 0;
const mk = (o: Partial<Item>): Item => ({ id: `cst_${++seq}`, establishment_id: A, kind: "fixed", amount_cents: 100000, frequency: "monthly", amortize_months: null, starts_on: "2026-01-01", ends_on: null, allocation: null, description: "Costo", vendor: null, category: "other", tax_category: null, active: true, per_sale: false, ...o });
const ITEMS: Item[] = [
  mk({ description: "Renta A", category: "rent", amount_cents: 250000, vendor: "Inmobiliaria Sol" }),
  mk({ description: "Renta B", category: "rent", establishment_id: B, amount_cents: 180000 }),
  mk({ description: "Contador", category: "accounting", establishment_id: null, frequency: "annual", amount_cents: 120000, allocation: { method: "percent", shares: { [A]: 60, [B]: 40 } } }),
  mk({ description: "Publicidad", kind: "variable", category: "other", amount_cents: 7000 }),
];
const STORES = [A, B];
const rows = STORES.map((id) => ({ id, code: id.toUpperCase(), name: id, kind: "own" }));
const loadedOf = (months: string[]): LoadedLedger => {
  const ledger = ledgerOf({ months, facts: FACTS, pays: [], rules: RULES, toggles: [], items: ITEMS, brandOf: () => "flexure", pctOf: () => null, storeIds: STORES, activeStoreIds: STORES, tz: "UTC", web: false, feeBySale: new Map([["a1", 580]]), collectOrders: true });
  return { ledger, shownStores: rows, stores: rows, rules: RULES, items: ITEMS, toggles: [], activeStoreIds: STORES, netByMonthStore: new Map(ledger.map((l) => [l.month, new Map([...l.entities].map(([id, e]) => [id, e.net_sales]))])) } as unknown as LoadedLedger;
};
const journal = (store: string, from: string, to = from): { j: JournalDoc; statement: ReturnType<typeof statementOfPeriod> } => {
  const span = spanOf({ store, from, to, scopeIds: null });
  const P = periodFromLedger(loadedOf([...span.prevMonths, ...span.months]), span);
  const statement = statementOfPeriod(P);
  return { j: journalOf({ P, statement, refs: { sale: (id) => `Op-${id.toUpperCase()}`, order: (id) => `WEB-${id}` } }), statement };
};
const cents = (v: number) => Math.round(v * 100);

describe("F4 · FC-8 · el libro cuadra con el estado", () => {
  for (const [name, store, from, to] of [["consolidado, un mes", "all", "2026-11", "2026-11"], ["una tienda", A, "2026-11", "2026-11"], ["consolidado, tres meses", "all", "2026-09", "2026-11"]] as const) {
    it(`${name}: ventas, costo, variables, fijos y resultado coinciden con el estado al centavo`, () => {
      const { j, statement } = journal(store, from, to);
      expect(j.ok_reconciles).toBe(true);
      expect(j.checks.every((c) => c.diff === 0)).toBe(true);
      expect(j.totals.result).toBeCloseTo(statement.result.amount, 2);
      expect(j.totals.credit).toBeCloseTo(statement.income.net.amount, 2);
      expect(j.totals.debit).toBeCloseTo(statement.total_cost.amount, 2);
      expect(cents(j.totals.credit) - cents(j.totals.debit)).toBe(cents(j.totals.result));
    });
  }
  it("el total por cuenta es el de «Por partida» (mismas cuentas 4100 … 7900)", () => {
    const span = spanOf({ store: "all", from: "2026-10", to: "2026-11", scopeIds: null });
    const P = periodFromLedger(loadedOf([...span.prevMonths, ...span.months]), span);
    const statement = statementOfPeriod(P);
    const acc = accountsOfPeriod(P, statement);
    const j = journalOf({ P, statement, refs: { sale: () => undefined, order: () => undefined } });
    for (const a of acc.accounts) {
      const line = j.by_account.find((x) => x.code === a.code);
      const net = line ? cents(line.credit) - cents(line.debit) : 0;
      expect((a.section === "income" ? net : -net) + 0).toBe(cents(a.accrued) + 0);
    }
  });
  it("todas las cuentas del libro están en el plan fijo", () => {
    const { j } = journal("all", "2026-10", "2026-11");
    const codes = new Set(CHART.map((a) => a.code));
    expect(j.lines.length).toBeGreaterThan(0);
    expect(j.lines.every((l) => codes.has(l.code))).toBe(true);
  });
});

describe("F4 · FC-8 · cada línea", () => {
  const { j } = journal("all", "2026-11");
  it("las ventas van al haber de 4100 con su número de venta y su fecha; el costo, al debe", () => {
    const sale = j.lines.find((l) => l.code === 4100 && l.ref === "Op-A1")!;
    expect(sale).toMatchObject({ date: "2026-11-05", kind: "sale", credit: 200, debit: 0, signed: 200, store_id: A });
    const cogs = j.lines.find((l) => l.code === 5100 && l.ref === "Op-A1")!;
    expect(cogs.debit).toBeGreaterThan(0);
    expect(cogs.credit).toBe(0);
    expect(cogs.signed).toBe(-cogs.debit);
  });
  it("los costos fijos van por partida y tienda, con fecha de fin de mes y el proveedor", () => {
    const rent = j.lines.filter((l) => l.code === 7100);
    expect(rent.map((l) => l.ref).sort()).toEqual(["Renta A", "Renta B"]);
    const a = rent.find((l) => l.ref === "Renta A")!;
    expect(a).toMatchObject({ date: "2026-11-30", kind: "item", debit: 2500, description: "Inmobiliaria Sol", store_id: A });
  });
  it("un costo compartido aparece una vez por tienda con su parte (60 / 40)", () => {
    const acc = j.lines.filter((l) => l.ref === "Contador");
    expect(acc).toHaveLength(2);
    expect(acc.find((l) => l.store_id === A)!.debit).toBe(60);
    expect(acc.find((l) => l.store_id === B)!.debit).toBe(40);
  });
  it("el orden es por fecha, cuenta y tienda; ninguna línea tiene importe cero", () => {
    for (let i = 1; i < j.lines.length; i++) expect(j.lines[i - 1].date <= j.lines[i].date).toBe(true);
    expect(j.lines.every((l) => l.debit !== 0 || l.credit !== 0)).toBe(true);
  });
  it("sin ajustes cuando el detalle por venta explica la cuenta; el libro es de un solo lado", () => {
    expect(j.adjustments).toBe(0);
    expect(j.balanced).toBe("single_entry");
  });
});

describe("F4 · FC-8 · ajuste de cuadre y tope", () => {
  it("si el detalle por venta no alcanza, una línea «ADJ» por la diferencia deja el total en el del estado", () => {
    const span = spanOf({ store: A, from: "2026-11", to: "2026-11", scopeIds: null });
    const P = periodFromLedger(loadedOf([...span.prevMonths, ...span.months]), span);
    const statement = statementOfPeriod(P);
    // Se le quita al detalle la venta a1 (como si el libro no la hubiera podido atribuir): el estado no cambia.
    const ent = P.ent(A, "2026-11")!;
    const orders = ent.orders!;
    const saved = orders["a1"];
    delete orders["a1"];
    const j = journalOf({ P, statement, refs: { sale: () => undefined, order: () => undefined } });
    orders["a1"] = saved;
    expect(j.adjustments).toBeGreaterThan(0);
    expect(j.lines.some((l) => l.kind === "adjustment" && l.ref === "ADJ")).toBe(true);
    expect(j.ok_reconciles).toBe(true);
  });
  it("pide los números de venta de una sola vez", () => {
    const span = spanOf({ store: "all", from: "2026-11", to: "2026-11", scopeIds: null });
    const P = periodFromLedger(loadedOf([...span.prevMonths, ...span.months]), span);
    const { saleIds, orderIds } = journalSaleRefs(P);
    expect(saleIds.sort()).toEqual(["a1", "b1"]);
    expect(orderIds).toEqual([]);
  });
  it("un libro más grande que el tope se rechaza en vez de agotar la memoria", () => {
    const span = spanOf({ store: "all", from: "2026-11", to: "2026-11", scopeIds: null });
    const P = periodFromLedger(loadedOf([...span.prevMonths, ...span.months]), span);
    expect(() => journalOf({ P, statement: statementOfPeriod(P), refs: { sale: () => undefined, order: () => undefined }, maxLines: 3 })).toThrow("journal_too_large");
  });
  it("la ruta está abierta con «Ver costos» y cerrada sin él", () => {
    expect(isAllowedForRestrictedRole("GET", "/admin/store-costs/journal", ["costs.view"])).toBe(true);
    expect(isAllowedForRestrictedRole("GET", "/admin/store-costs/journal", ["pos.sell"])).toBe(false);
  });
});
