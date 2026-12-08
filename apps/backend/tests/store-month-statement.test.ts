import type { CostRule } from "../src/lib/costing";
import { ledgerOf, monthsBetween, type LedgerFact, type LedgerItem } from "../src/lib/financial-statement";
import { buildStoreMonthStatement, cogsTypeOfConcept, cycleProgress, cyclePosition, paymentDates, paymentWindow, previousMonthOf, type StoreMonthStatement } from "../src/lib/store-month-statement";
import { monthPnlOf } from "../src/lib/store-pnl";
import type { CostToggleRow } from "../src/lib/store-cost-toggle";
import { isAllowedForRestrictedRole } from "../src/lib/staff-roles";
import { monthlyCharge, normalizedMonthly } from "../src/lib/store-costs";

/**
 * T21 · the monthly statement of a store. The engine already prorates (annual ÷ 12, quarterly ÷ 3, one-time over N
 * months, running round); these tests pin that a year adds up EXACTLY, that the CASH view pays an annual item only in
 * its anniversary month, and that every total of the document reconciles to the cent with `monthPnlOf` (the function
 * behind /admin/store-costs/pnl).
 */
const A = "est_a";
const B = "est_b";
const rule = (kind: CostRule["kind"], match_key: string, amount: number, label = match_key): CostRule => ({ kind, match_key, label, amount, unit: "fixed", active: true, sort_order: 0 });
const pct = (match_key: string, amount: number, label: string): CostRule => ({ kind: "order_percent", match_key, label, amount, unit: "percent", active: true, sort_order: 0 });
const RULES: CostRule[] = [
  rule("frame_brand", "flexure", 20, "Montura Flexure"),
  rule("lens_design", "sv", 10, "Lente visión sencilla"),
  rule("lens_photo", "photo-gray", 7, "Fotocromático gris"),
  rule("lens_ar", "ar-green", 5, "Antirreflejo verde"),
  rule("order_fixed", "lab", 3, "Laboratorio"),
  pct("reserva_devoluciones", 2, "Reserva para devoluciones"),
];

const fact = (o: Partial<LedgerFact> & { order_id: string }): LedgerFact => ({
  channel: "pos", establishment_id: A, sale_id: o.order_id, seller_id: null, seller_code: null, product_id: "p1", sku: "FX1", qty: 1, total_cents: 20000, tax_cents: 0,
  lens_design: "sv", lens_material: null, lens_photo: null, lens_ar: null, lens_finish: null, sold_date_local: "2026-11-05", category: "frame", ...o,
});
const FACTS: LedgerFact[] = [
  fact({ order_id: "o1" }),
  fact({ order_id: "o2", lens_photo: "photo-gray", lens_ar: "ar-green", total_cents: 32100, tax_cents: 2100, sold_date_local: "2026-11-12" }),
  fact({ order_id: "o3", sold_date_local: "2026-10-20", total_cents: 10000 }),
];

type Item = LedgerItem & { description: string; vendor: string | null; category: string; tax_category: string | null };
let seq = 0;
const mk = (o: Partial<Item>): Item => ({
  id: `cst_${++seq}`, establishment_id: A, kind: "fixed", amount_cents: 100000, frequency: "monthly", amortize_months: null, starts_on: "2026-01-01", ends_on: null, allocation: null,
  description: "Costo", vendor: null, category: "other", tax_category: null, active: true, per_sale: false, ...o,
});

const c100 = (v: number | null | undefined) => Math.round((v ?? 0) * 100);
const centsOf = (p: any) => ({ net: c100(p.waterfall.net), net_sales_plus_shipping: c100(p.net_sales) + c100(p.shipping_income), cogs: c100(p.waterfall.cogs), variable: c100(p.waterfall.variable.total), manual: c100(p.variable_manual), contribution: c100(p.waterfall.contribution), fixed: c100(p.waterfall.fixed), fixed_items: c100(p.fixed) + c100(p.shared), result: c100(p.waterfall.result) });
const build = (items: Item[], opts: { month?: string; toggles?: CostToggleRow[]; facts?: LedgerFact[]; stores?: string[]; store?: string; tamper?: (p: any) => any } = {}) => {
  const month = opts.month ?? "2026-11";
  const store = opts.store ?? A;
  const stores = opts.stores ?? [A, B];
  const toggles = opts.toggles ?? [];
  const months = [previousMonthOf(month), month];
  const ledger = ledgerOf({ months, facts: opts.facts ?? FACTS, pays: [], rules: RULES, toggles, items, brandOf: () => "flexure", pctOf: () => null, storeIds: stores, activeStoreIds: stores, tz: "UTC", web: false, feeBySale: new Map([["o1", 580]]) });
  const cur = ledger[1].entities.get(store)!;
  const rows = stores.map((id) => ({ id, code: id.toUpperCase(), name: id, kind: "own" })) as never;
  const pnl = monthPnlOf({ ledger, shownStores: rows, rules: RULES }, month).stores.find((s) => s.establishment_id === store)!;
  const doc: StoreMonthStatement = buildStoreMonthStatement({
    month, store: { id: store, code: store.toUpperCase(), name: store, kind: "own" }, cur, prev: ledger[0].entities.get(store) ?? null, items, toggles, activeStoreIds: stores,
    weights: new Map([...ledger[1].entities.entries()].map(([id, e]) => [id, e.net_sales])), generatedAt: new Date("2026-12-05T15:00:00Z"), tz: "America/Chicago", currency: "USD", business: { name: "Óptica", legal_name: "Óptica LLC" },
    pnl: (opts.tamper ?? ((p) => p))(centsOf(pnl)),
  });
  return { doc, pnl, cur, ledger };
};

const YEAR26 = monthsBetween("2026-01-01", "2026-12-31");
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("T21 · proration of the engine (what the statement shows, never re-implemented)", () => {
  it("an annual item of $1,200 is 12 × $100.00, and one of $1,956 starting in March is 12 × $163 over March → February", () => {
    const annual = mk({ frequency: "annual", amount_cents: 120000 });
    expect(YEAR26.map((m) => monthlyCharge(annual, m))).toEqual(Array(12).fill(10000));
    const march = mk({ frequency: "annual", amount_cents: 195600, starts_on: "2026-03-10" });
    const span = monthsBetween("2026-03-01", "2027-02-28");
    expect(span.map((m) => monthlyCharge(march, m))).toEqual(Array(12).fill(16300));
    expect(sum(span.map((m) => monthlyCharge(march, m)))).toBe(195600);
    expect(monthlyCharge(march, "2026-02")).toBe(0);
  });

  it("an annual that does not divide evenly still adds up to the cent over its 12 months ($1,000.00 → 83.33 … 83.37)", () => {
    const odd = mk({ frequency: "annual", amount_cents: 100000, starts_on: "2026-03-01" });
    const span = monthsBetween("2026-03-01", "2027-02-28");
    expect(sum(span.map((m) => monthlyCharge(odd, m)))).toBe(100000);
    expect(new Set(span.map((m) => monthlyCharge(odd, m))).size).toBe(2);
  });

  it("a one-time item amortised over 12 months adds up exactly (and not a cent more, ever)", () => {
    const eq = mk({ frequency: "one_time", amount_cents: 123457, amortize_months: 12, starts_on: "2026-02-15" });
    const span = monthsBetween("2026-02-01", "2028-02-28");
    expect(sum(span.map((m) => monthlyCharge(eq, m)))).toBe(123457);
    expect(monthlyCharge(eq, "2027-03")).toBe(0);
    expect(normalizedMonthly(eq)).toBe(10288);
  });
});

describe("T21 · cash rule per frequency (section B)", () => {
  it("annual from March: the full amount only in March of each year, 0 the other months", () => {
    const x = mk({ frequency: "annual", amount_cents: 195600, starts_on: "2026-03-10" });
    const paid = (m: string) => paymentDates(x, m).length;
    expect(monthsBetween("2026-01-01", "2027-12-31").filter((m) => paid(m)).sort()).toEqual(["2026-03", "2027-03"]);
    expect(paymentDates(x, "2026-03")).toEqual(["2026-03-10"]);
    expect(paymentDates(x, "2027-03")).toEqual(["2027-03-10"]);
    expect(paymentWindow(x, "2026-11")).toEqual({ last: "2026-03-10", next: "2027-03-10" });
  });

  it("quarterly: every third month from the start; monthly: every month on the start's day (clamped)", () => {
    const q = mk({ frequency: "quarterly", amount_cents: 30000, starts_on: "2026-01-31" });
    expect(YEAR26.filter((m) => paymentDates(q, m).length)).toEqual(["2026-01", "2026-04", "2026-07", "2026-10"]);
    expect(paymentDates(q, "2026-04")).toEqual(["2026-04-30"]);
    const m = mk({ frequency: "monthly", starts_on: "2026-01-31" });
    expect(paymentDates(m, "2026-02")).toEqual(["2026-02-28"]);
  });

  it("one-time (even amortised): the whole amount in its start month only", () => {
    const x = mk({ frequency: "one_time", amount_cents: 120000, amortize_months: 12, starts_on: "2026-09-20" });
    expect(YEAR26.filter((m) => paymentDates(x, m).length)).toEqual(["2026-09"]);
    expect(paymentDates(x, "2026-09")).toEqual(["2026-09-20"]);
  });

  it("weekly counts the real occurrences from starts_on (Nov 2026: 4, Dec 2026: 5); daily counts days; biweekly steps 14", () => {
    const w = mk({ frequency: "weekly", amount_cents: 5000, starts_on: "2026-11-04" });
    expect(paymentDates(w, "2026-11")).toEqual(["2026-11-04", "2026-11-11", "2026-11-18", "2026-11-25"]);
    expect(paymentDates(w, "2026-12")).toEqual(["2026-12-02", "2026-12-09", "2026-12-16", "2026-12-23", "2026-12-30"]);
    expect(paymentDates(w, "2026-10")).toEqual([]);
    const dly = mk({ frequency: "daily", amount_cents: 100, starts_on: "2026-11-25" });
    expect(paymentDates(dly, "2026-11")).toHaveLength(6);
    expect(paymentDates(dly, "2026-12")).toHaveLength(31);
    const bi = mk({ frequency: "biweekly", amount_cents: 100, starts_on: "2026-11-01" });
    expect(paymentDates(bi, "2026-11")).toEqual(["2026-11-01", "2026-11-15", "2026-11-29"]);
    expect(paymentDates(bi, "2026-12")).toEqual(["2026-12-13", "2026-12-27"]);
  });

  it("an inactive, per-sale or out-of-validity item pays nothing", () => {
    expect(paymentDates(mk({ active: false }), "2026-11")).toEqual([]);
    expect(paymentDates(mk({ per_sale: true }), "2026-11")).toEqual([]);
    expect(paymentDates(mk({ ends_on: "2026-06-30" }), "2026-11")).toEqual([]);
    expect(paymentDates(mk({ starts_on: "2027-01-01" }), "2026-11")).toEqual([]);
  });

  it("the cycle: month n of N and the balance reach 0 at the cycle's last month", () => {
    const x = mk({ frequency: "annual", amount_cents: 195600, starts_on: "2026-03-10" });
    expect(cyclePosition(x, "2026-11")).toEqual({ n: 9, of: 12 });
    expect(cycleProgress(x, "2026-11")).toEqual({ accrued: 146700, balance: 48900 });
    expect(cycleProgress(x, "2027-02")).toEqual({ accrued: 195600, balance: 0 });
    expect(cyclePosition(x, "2027-03")).toEqual({ n: 1, of: 12 });
    const eq = mk({ frequency: "one_time", amount_cents: 100000, amortize_months: 12, starts_on: "2026-01-01" });
    expect(cycleProgress(eq, "2026-12")).toEqual({ accrued: 100000, balance: 0 });
    expect(cyclePosition(eq, "2027-01")).toBeNull();
  });
});

describe("T21 · the statement document", () => {
  const ITEMS = [
    mk({ description: "Alquiler", category: "rent", amount_cents: 250000, vendor: "Landlord LLC" }),
    mk({ description: "Seguro anual", category: "insurance", frequency: "annual", amount_cents: 195600, starts_on: "2026-03-10", vendor: "Seguros SA" }),
    mk({ description: "Equipo de examen", category: "equipment", frequency: "one_time", amount_cents: 120000, amortize_months: 12, starts_on: "2026-11-02" }),
    mk({ description: "Limpieza semanal", category: "supplies", kind: "variable", frequency: "weekly", amount_cents: 5000, starts_on: "2026-11-04" }),
    mk({ description: "Estuche", category: "supplies", per_sale: true, amount_cents: 150 }),
  ];

  it("income, cost of goods by type, variable, fixed, result and total cost add up (and equal the pnl's cascade)", () => {
    const { doc, pnl } = build(ITEMS);
    expect(doc.income.net.amount).toBe(pnl.waterfall.net);
    expect(doc.cogs.total.amount).toBe(pnl.waterfall.cogs);
    expect(doc.variable.total.amount).toBe(pnl.waterfall.variable.total);
    expect(doc.fixed.total.amount).toBe(pnl.waterfall.fixed);
    expect(doc.result.amount).toBe(pnl.waterfall.result);
    expect(doc.total_cost.amount).toBe(Math.round((doc.cogs.total.amount + doc.variable.total.amount + doc.fixed.total.amount) * 100) / 100);
    expect(doc.result.amount).toBe(Math.round((doc.income.net.amount - doc.total_cost.amount) * 100) / 100);
    expect(doc.ok_reconciles).toBe(true);
    expect(doc.reconciliation.differences).toEqual([]);
  });

  it("cost of goods is one line per type with units, and the lines add up to the total", () => {
    const { doc } = build(ITEMS);
    const by = Object.fromEntries(doc.cogs.lines.map((l) => [l.type, l]));
    expect(by.frame.amount).toBe(40); // 2 sales × $20
    expect(by.frame.units).toBe(2);
    expect(by.frame.avg_cost).toBe(20);
    expect(by.lens.amount).toBe(20); // 2 × $10
    expect(by.photo.amount).toBe(7);
    expect(by.ar.amount).toBe(5);
    expect(by.lab.amount).toBe(6); // 2 × $3
    expect(by.per_sale.amount).toBe(3); // 2 × $1.50: the case is cost of goods, not a fixed or variable expense
    expect(by.per_sale.sales).toBe(2);
    expect(Math.round(doc.cogs.lines.reduce((s, l) => s + l.amount * 100, 0))).toBe(Math.round(doc.cogs.total.amount * 100));
    expect(doc.cogs.total.amount).toBe(81);
    // no double counting: the per-sale item is nowhere in fixed, variable or payments
    expect(doc.fixed.groups.flatMap((g) => g.items).map((x) => x.description)).not.toContain("Estuche");
    expect(doc.payments.items.map((r) => r.description)).not.toContain("Estuche");
    expect(doc.variable.lines.find((l) => l.key === "manual")!.items!.map((x) => x.description)).toEqual(["Limpieza semanal"]);
  });

  it("variation against the previous month: the October sale shows as the prior cost of goods", () => {
    const { doc } = build(ITEMS);
    expect(doc.meta.previous_month).toBe("2026-10");
    expect(doc.meta.previous_available).toBe(true);
    expect(doc.income.net.prev).toBe(100);
    expect(doc.income.net.variation).toBe(doc.income.net.amount - 100);
    const rent = doc.fixed.groups.find((g) => g.category === "rent")!.items[0];
    expect(rent.prev).toBe(2500);
    expect(rent.variation).toBe(0);
  });

  it("fixed expenses by category: rent, insurance (annual 1/12) and equipment (amortised) — each on its line with its cycle", () => {
    const { doc } = build(ITEMS);
    const flat = Object.fromEntries(doc.fixed.groups.flatMap((g) => g.items).map((x) => [x.description, x]));
    expect(flat["Alquiler"].amount).toBe(2500);
    expect(flat["Seguro anual"].amount).toBe(163);
    expect(flat["Seguro anual"].original_amount).toBe(1956);
    expect(flat["Seguro anual"].period).toEqual({ n: 9, of: 12 });
    expect(flat["Equipo de examen"].amount).toBe(100);
    expect(flat["Equipo de examen"].period).toEqual({ n: 1, of: 12 });
    expect(doc.fixed.total.amount).toBe(2763);
    expect(doc.fixed.groups.map((g) => g.category)).toEqual(["rent", "insurance", "equipment"]);
    expect(doc.fixed.groups[0].subtotal.amount).toBe(2500);
  });

  it("payments of the month: the annual premium is paid in March only; the amortised equipment is paid whole in its first month; weekly counts occurrences", () => {
    const nov = build(ITEMS).doc;
    const row = (n: string) => nov.payments.items.find((r) => r.description === n)!;
    expect(row("Alquiler").to_pay).toBe(2500);
    expect(row("Seguro anual").to_pay).toBe(0);
    expect(row("Seguro anual").kind).toBe("none_this_month");
    expect(row("Seguro anual").accrued).toBe(163);
    expect(row("Equipo de examen").to_pay).toBe(1200);
    expect(row("Equipo de examen").kind).toBe("amortized");
    expect(row("Equipo de examen").difference).toBe(1100);
    expect(row("Limpieza semanal").occurrences).toBe(4);
    expect(row("Limpieza semanal").to_pay).toBe(200);
    expect(nov.payments.total_to_pay).toBe(3900);
    // reconciliation line: accrued 2,763 fixed + 216.67… weekly accrued by the engine (52/12 × $50) vs paid
    expect(nov.payments.reconciliation.paid).toBe(3900);
    expect(nov.payments.reconciliation.accrued_fixed).toBe(2763);
    expect(nov.payments.reconciliation.difference).toBe(Math.round((3900 - nov.payments.reconciliation.accrued_items) * 100) / 100);
    // sorted by estimated date; those with nothing to pay go last
    expect(nov.payments.items.map((r) => r.description)).toEqual(["Alquiler", "Equipo de examen", "Limpieza semanal", "Seguro anual"]);
    const mar = build(ITEMS, { month: "2026-03", facts: [] }).doc;
    expect(mar.payments.items.find((r) => r.description === "Seguro anual")!.to_pay).toBe(1956);
    expect(mar.payments.items.find((r) => r.description === "Seguro anual")!.kind).toBe("prepaid");
  });

  it("the proration table lists only non-monthly or amortised items with month n of N, accrued to date, balance and next payment", () => {
    const { doc } = build(ITEMS);
    expect(doc.schedule.map((s) => s.description).sort()).toEqual(["Equipo de examen", "Limpieza semanal", "Seguro anual"]);
    const ins = doc.schedule.find((s) => s.description === "Seguro anual")!;
    expect(ins).toMatchObject({ total: 1956, months: 12, installment: 163, position: { n: 9, of: 12 }, accrued_to_date: 1467, balance: 489, progress_pct: 75, last_payment: "2026-03-10", next_payment: "2027-03-10", pays_this_month: false });
    const eq = doc.schedule.find((s) => s.description === "Equipo de examen")!;
    expect(eq).toMatchObject({ total: 1200, months: 12, installment: 100, accrued_to_date: 100, balance: 1100, next_payment: "2026-11-02", pays_this_month: true });
    expect(doc.schedule.find((s) => s.description === "Limpieza semanal")!.recurrent).toBe(true);
  });

  it("an item switched off in the store is in no figure and no payment (and is noted)", () => {
    const rent = ITEMS[0];
    const off: CostToggleRow[] = [{ establishment_id: A, ref_kind: "cost", ref_id: rent.id, enabled: false } as CostToggleRow];
    const { doc } = build(ITEMS, { toggles: off });
    expect(doc.fixed.groups.flatMap((g) => g.items).map((x) => x.description)).not.toContain("Alquiler");
    expect(doc.payments.items.map((r) => r.description)).not.toContain("Alquiler");
    expect(doc.notes.find((n) => n.code === "items_off")!.count).toBe(1);
    expect(doc.ok_reconciles).toBe(true);
  });

  it("a shared item charges the store its share in the accrual AND in the cash payment, with the same weights", () => {
    const shared = mk({ establishment_id: null, description: "Contador", category: "accounting", frequency: "annual", amount_cents: 120000, starts_on: "2026-11-15", allocation: { method: "percent", shares: { [A]: 60, [B]: 40 } } });
    const nov = build([shared], { stores: [A, B] }).doc;
    const line = nov.fixed.groups[0].items[0];
    expect(line.amount).toBe(60); // 100 × 60 %
    expect(line.bucket).toBe("shared");
    expect(line.shared).toMatchObject({ method: "percent", share_pct: 60, item_month_total: 100 });
    const pay = nov.payments.items[0];
    expect(pay.to_pay).toBe(720); // 1,200 × 60 %, the whole annual payment falls in November
    expect(pay.shared!.share_pct).toBe(60);
    const b = build([shared], { stores: [A, B], store: B }).doc;
    expect(b.payments.items[0].to_pay).toBe(480);
    expect(nov.payments.items[0].to_pay + b.payments.items[0].to_pay).toBe(1200);
    expect(nov.ok_reconciles && b.ok_reconciles).toBe(true);
  });

  it("a month without sales: only expenses, no income, no percentages, still reconciles", () => {
    const { doc } = build(ITEMS, { month: "2026-12", facts: [] });
    expect(doc.income.net.amount).toBe(0);
    expect(doc.income.net.pct).toBeNull();
    expect(doc.income.avg_ticket.value).toBeNull();
    expect(doc.cogs.total.amount).toBe(0);
    expect(doc.break_even.sales).toBeNull();
    expect(doc.result.amount).toBeLessThan(0);
    expect(doc.notes.some((n) => n.code === "no_sales")).toBe(true);
    expect(doc.ok_reconciles).toBe(true);
  });

  it("the cost types of the ledger's concepts", () => {
    expect(cogsTypeOfConcept("frame_brand:flexure", "frames")).toBe("frame");
    expect(cogsTypeOfConcept("lens_design:sv", "lenses")).toBe("lens");
    expect(cogsTypeOfConcept("lens_photo:photo-gray", "treatments")).toBe("photo");
    expect(cogsTypeOfConcept("lens_ar:ar-green", "treatments")).toBe("ar");
    expect(cogsTypeOfConcept("order_fixed:lab", "per_order")).toBe("lab");
    expect(cogsTypeOfConcept("lab_surcharge", "lenses")).toBe("lab");
    expect(cogsTypeOfConcept("order_fixed:packaging", "per_order")).toBe("other");
    expect(cogsTypeOfConcept("store_per_sale:cst_1", "per_sale")).toBe("per_sale");
  });

  it("the percentage rule (reserva) is its own variable line and the commission/fee lines carry the sale's recorded fee", () => {
    const { doc, pnl } = build([]);
    const reserva = doc.variable.lines.find((l) => l.label === "Reserva para devoluciones")!;
    expect(reserva.amount).toBe(Math.round(doc.income.net.amount * 2) / 100);
    expect(doc.variable.lines.find((l) => l.key === "payment_fee")!.amount).toBe(5.8);
    expect(doc.variable.total.amount).toBe(pnl.waterfall.variable.total);
  });

  it("a pnl that does not match is REPORTED as a difference, never hidden", () => {
    const { doc } = build(ITEMS, { tamper: (p) => ({ ...p, cogs: p.cogs + 50 }) });
    expect(doc.ok_reconciles).toBe(false);
    expect(doc.reconciliation.differences.map((x) => x.id)).toEqual(expect.arrayContaining(["cogs_vs_pnl"]));
    expect(doc.reconciliation.differences.find((x) => x.id === "cogs_vs_pnl")!.diff).toBe(-0.5);
  });

  it("counts the material lines whose cost is still «sin definir» (rule with amount 0) for the footnote", () => {
    const l = ledgerOf({ months: ["2026-11"], facts: FACTS, pays: [], rules: [rule("frame_brand", "flexure", 0, "Montura Flexure"), rule("lens_design", "sv", 10)], items: [], brandOf: () => "flexure", pctOf: () => null, storeIds: [A], activeStoreIds: [A], tz: "UTC", web: false });
    expect(l[0].entities.get(A)!.undefined_lines).toBe(4); // 2 frames + the photochromic and AR codes of o2 (no rule)
    expect(l[0].entities.get(A)!.cogs_lines!["lens_design:sv"]).toMatchObject({ cents: 2000, qty: 2, orders: 2 });
  });

  it("the route is open to «Ver costos» / «Gestionar costos» and closed to a restricted role without them", () => {
    expect(isAllowedForRestrictedRole("GET", "/admin/store-costs/statement", ["costs.view"])).toBe(true);
    expect(isAllowedForRestrictedRole("GET", "/admin/store-costs/statement", ["costs.manage"])).toBe(true);
    expect(isAllowedForRestrictedRole("GET", "/admin/store-costs/statement", [])).toBe(false);
    expect(isAllowedForRestrictedRole("POST", "/admin/store-costs/statement", ["costs.view"])).toBe(false);
  });
});
