/**
 * T21 · «POR PARTIDA» — the statement of a store (or the whole chain) over a month or a range, by ACCOUNT of a fixed chart.
 *
 *   4100            Ventas netas
 *   5100 … 5900     Costo de lo vendido (armazones, lentes, fotocromático, antirreflejo, laboratorio, materiales por venta, ajuste a mano, otros)
 *   6100 … 6900     Gastos variables (comisión de vendedores, comisión de tarjeta, reglas de porcentaje, costos a mano)
 *   7100 … 7900     Gastos fijos, one account per cost category of the owner's list
 *
 * Every amount comes from the SAME document the statement shows (`buildStoreMonthStatement` per store and month, summed), so an
 * account is never computed a second time: Σ accounts of a section = the section's total of the statement, to the cent
 * (`checks`), consolidated = Σ stores, range = Σ months. A shared item charges each store its share and the chain once.
 *
 * Wording matters: nothing here is «pagado». `accrued` = devengado (what the period consumed / earned), `cash_due` = a pagar
 * según calendario (items by frequency and start date). The system records NO real supplier payments, so material is
 * «consumido en N ventas» and never «pagado» (an owner decision: it would be a new module).
 * Money out is DOLLARS, like every other /admin/store-costs route.
 */
/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: el estado «por partida» (T21): el estado de resultados de una tienda (o de toda la cadena) en un mes o un rango, repartido en las
 *   CUENTAS de un plan fijo: 4100 ventas netas · 5100…5900 costo de lo vendido (armazones, lentes, fotocromático, antirreflejo,
 *   laboratorio, materiales por venta, ajuste a mano, otros) · 6100…6900 gastos variables (comisión de vendedores, comisión de tarjeta,
 *   reglas de porcentaje, costos a mano) · 7100…7900 gastos fijos (una cuenta por categoría del dueño).
 * Regla de oro: no calcula nada nuevo; suma los mismos documentos de store-month-statement.ts (por tienda y mes), así que Σ cuentas de
 *   una sección = total de la sección del estado, al centavo (`checks`); consolidado = Σ tiendas; rango = Σ meses. Devengado
 *   (`accrued`) = lo que el período consumió o ganó; `cash_due` = a pagar según calendario. Nada es «pagado».
 * Quién lo usa: /admin/store-costs/accounts, /admin/store-costs/accounts/:code (detalle de una cuenta, venta por venta) y journal.ts.
 * Prueba: tests/store-accounts.test.ts.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { COST_TYPES, type CostType } from "./costing";
import type { OrderAcct } from "./financial-statement";
import { localParts } from "./alerts";
import { PosError } from "./pos-data";
import { COST_CATEGORIES } from "./store-costs";
import { buildStoreMonthStatement, cashViewOf, sortCash, statementOfPeriod, type StmtNote, type StoreMonthStatement } from "./store-month-statement";
import { loadPeriod, sumEntities, type PeriodData } from "./store-period";
import { tenant } from "./tenant";

const d = (cents: number) => Math.round(cents) / 100;
const c100 = (v: number) => Math.round(v * 100);

export type AccountSection = "income" | "cogs" | "variable" | "fixed";
export type AccountBasis = "revenue" | "consumed" | "accrued_sales" | "accrued_calendar";

export interface ChartAccount { code: number; section: AccountSection; key: string; es: string; en: string; basis: AccountBasis }

export const COGS_CODE: Record<CostType, number> = { frame: 5100, lens: 5200, photo: 5300, ar: 5400, lab: 5500, per_sale: 5600, other: 5900 };
const COGS_NAMES: Record<CostType, [string, string]> = {
  frame: ["Armazones", "Frames"], lens: ["Lentes", "Lenses"], photo: ["Fotocromático", "Photochromic"], ar: ["Antirreflejo", "Anti-reflective"],
  lab: ["Laboratorio y taller", "Lab and workshop"], per_sale: ["Materiales por venta (estuches, paños…)", "Per-sale materials (cases, cloths…)"], other: ["Otros costos de lo vendido", "Other cost of goods"],
};
const CATEGORY_NAMES: Record<string, [string, string]> = {
  rent: ["Renta", "Rent"], maintenance: ["Mantenimiento", "Maintenance"], utilities: ["Servicios (luz, agua, internet)", "Utilities"], salaries: ["Sueldos y nómina", "Salaries and payroll"],
  insurance: ["Seguros", "Insurance"], licenses: ["Licencias y permisos", "Licenses and permits"], subscriptions: ["Suscripciones", "Subscriptions"], equipment: ["Equipo", "Equipment"],
  supplies: ["Suministros", "Supplies"], shipping: ["Envíos", "Shipping"], repairs: ["Reparaciones", "Repairs"], remakes: ["Remakes y garantías", "Remakes and warranty"],
  accounting: ["Contabilidad", "Accounting"], other: ["Otros gastos fijos", "Other fixed expenses"],
};

// the owner's 14 categories do not fit 7100…7900 by hundreds: they take 7100 + 10 per category in the owner's order; «other» is 7900
export const FIXED_CODES: Record<string, number> = Object.fromEntries(COST_CATEGORIES.map((c, i) => [c, c === "other" ? 7900 : 7100 + i * 10]));

/** The fixed chart of accounts. Codes never change; an unknown category falls to 7900. */
export const CHART: readonly ChartAccount[] = [
  { code: 4100, section: "income", key: "net_sales", es: "Ventas netas", en: "Net sales", basis: "revenue" },
  ...COST_TYPES.map((t) => ({ code: COGS_CODE[t], section: "cogs" as const, key: `cogs:${t}`, es: COGS_NAMES[t][0], en: COGS_NAMES[t][1], basis: "consumed" as const })),
  { code: 5800, section: "cogs", key: "cogs:manual", es: "Ajuste de costo escrito a mano", en: "Manual cost adjustment", basis: "consumed" },
  { code: 6100, section: "variable", key: "seller_commission", es: "Comisión de vendedores", en: "Seller commissions", basis: "accrued_sales" },
  { code: 6200, section: "variable", key: "payment_fee", es: "Comisión de tarjeta", en: "Card fees", basis: "accrued_sales" },
  { code: 6300, section: "variable", key: "rules", es: "Reglas de porcentaje sobre la venta", en: "Percent-of-sale rules", basis: "accrued_sales" },
  { code: 6900, section: "variable", key: "manual", es: "Otros gastos variables (a mano)", en: "Other variable expenses (manual)", basis: "accrued_calendar" },
  ...COST_CATEGORIES.map((c) => ({ code: FIXED_CODES[c], section: "fixed" as const, key: `fixed:${c}`, es: CATEGORY_NAMES[c][0], en: CATEGORY_NAMES[c][1], basis: "accrued_calendar" as const })),
];
const BY_CODE = new Map(CHART.map((a) => [a.code, a]));
export const accountOf = (code: number) => BY_CODE.get(code);

export interface AccountRow {
  code: number;
  section: AccountSection;
  key: string;
  name: { es: string; en: string };
  basis: AccountBasis;
  accrued: number;
  /** A pagar según calendario (fixed items and variable-by-hand items); null when the system has no payment data (material, commissions, fees). */
  cash_due: number | null;
  count: { kind: "items" | "sales" | "none"; n: number };
  /** Units charged (pieces / jobs) for the cost-of-goods accounts. */
  units: number | null;
  by_store: Array<{ store_id: string; code: string; name: string; accrued: number; cash_due: number | null }>;
  by_month: Array<{ month: string; accrued: number; cash_due: number | null }>;
  previous: { accrued: number; variation: number; variation_pct: number | null };
  /** % of the period's net sales and of its total cost. */
  pct_of_sales: number | null;
  pct_of_cost: number | null;
}

export interface AccountsDoc {
  meta: { scope: { from: string; to: string; months: number; consolidated: boolean; previous: { from: string; to: string } }; store: { id: string; name: string }; stores: Array<{ id: string; code: string; name: string }>; currency: string; generated_at: string };
  accounts: AccountRow[];
  totals: { net_sales: number; cogs: number; variable: number; fixed: number; total_cost: number; result: number; cash_due: number; previous_total_cost: number };
  /** Cards for the owner's usual questions. */
  highlights: { rent_this_period: number; per_sale_materials: { amount: number; sales: number }; cash_due: number; total_cost: number };
  notes: StmtNote[];
  checks: Array<{ id: string; a: number; b: number; diff: number }>;
  ok_reconciles: boolean;
}

interface Cell { store: { id: string; code: string; name: string }; month: string; doc: StoreMonthStatement }

/** The statement of one store and one month (no previous, no pnl): the unit every account is summed from. */
export function cellDoc(P: PeriodData, store: PeriodData["stores"][number], month: string): StoreMonthStatement {
  const t = tenant();
  const items = P.loaded.items as never;
  const cur = P.ent(store.id, month) ?? sumEntities([]);
  return buildStoreMonthStatement({
    month, store: { id: store.id, code: store.code, name: store.name, kind: store.kind }, cur, prev: null, items,
    toggles: P.loaded.toggles, activeStoreIds: P.loaded.activeStoreIds, generatedAt: new Date(), tz: t.timezone, currency: t.currency.toUpperCase(),
    business: { name: t.name, legal_name: t.legalName }, cash: sortCash(cashViewOf({ store, month, cur, items, toggles: P.loaded.toggles, activeStoreIds: P.loaded.activeStoreIds, weights: P.weights(month) })), costRulesMissing: P.costRulesMissing,
  });
}

export interface Cents { accrued: number; cash: number | null; units: number; n: number }
const emptyCents = (cash: number | null): Cents => ({ accrued: 0, cash, units: 0, n: 0 });

/** What one store-month doc puts on each account (cents). */
export function accountCents(doc: StoreMonthStatement): Map<number, Cents> {
  const out = new Map<number, Cents>();
  const put = (code: number, v: Partial<Cents>) => {
    const cur = out.get(code) ?? emptyCents(null);
    cur.accrued += v.accrued ?? 0;
    if (v.cash != null) cur.cash = (cur.cash ?? 0) + v.cash;
    cur.units += v.units ?? 0;
    cur.n += v.n ?? 0;
    out.set(code, cur);
  };
  put(4100, { accrued: c100(doc.income.net.amount), n: doc.income.sales_count.value });
  for (const l of doc.cogs.lines) put(COGS_CODE[l.type], { accrued: c100(l.amount), units: l.units, n: l.sales });
  if (doc.cogs.manual_adjustment) put(5800, { accrued: c100(doc.cogs.manual_adjustment.amount) });
  for (const l of doc.variable.lines) {
    if (l.key === "seller_commission") put(6100, { accrued: c100(l.amount), n: doc.income.sales_count.value });
    else if (l.key === "payment_fee") put(6200, { accrued: c100(l.amount), n: doc.income.sales_count.value });
    else if (l.key === "manual") put(6900, { accrued: c100(l.amount), n: l.items?.length ?? 0 });
    else put(6300, { accrued: c100(l.amount), n: doc.income.sales_count.value });
  }
  for (const g of doc.fixed.groups) put(FIXED_CODES[g.category] ?? 7900, { accrued: c100(g.subtotal.amount), n: g.items.filter((i) => i.amount).length });
  for (const p of doc.payments.items) {
    const code = p.bucket === "variable" ? 6900 : (FIXED_CODES[p.category] ?? 7900);
    put(code, { accrued: 0, cash: c100(p.to_pay) });
  }
  return out;
}

const pct1 = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

export function accountsOfPeriod(P: PeriodData, statement: StoreMonthStatement): AccountsDoc {
  const cells = (months: string[]): Cell[] => months.flatMap((month) => P.stores.map((s) => ({ store: { id: s.id, code: s.code, name: s.name }, month, doc: cellDoc(P, s, month) })));
  const cur = cells(P.months);
  const prev = cells(P.prevMonths);
  const curC = cur.map((c) => ({ c, m: accountCents(c.doc) }));
  const prevC = prev.map((c) => ({ c, m: accountCents(c.doc) }));
  // items accounts count DISTINCT items over the whole span (not item × store × month)
  const itemIds = new Map<number, Set<string>>();
  for (const { c } of curC) {
    for (const g of c.doc.fixed.groups) for (const i of g.items) if (i.amount) (itemIds.get(FIXED_CODES[g.category] ?? 7900) ?? itemIds.set(FIXED_CODES[g.category] ?? 7900, new Set()).get(FIXED_CODES[g.category] ?? 7900)!).add(i.item_id);
    for (const l of c.doc.variable.lines) if (l.key === "manual") for (const i of l.items ?? []) if (i.amount) (itemIds.get(6900) ?? itemIds.set(6900, new Set()).get(6900)!).add(i.item_id);
  }
  const noCash = (code: number) => ({ 4100: true, 5100: true, 5200: true, 5300: true, 5400: true, 5500: true, 5600: true, 5800: true, 5900: true, 6100: true, 6200: true, 6300: true } as Record<number, boolean>)[code] === true;
  const net = c100(statement.income.net.amount);
  const totalCost = c100(statement.total_cost.amount);
  const accounts: AccountRow[] = CHART.map((a) => {
    let accrued = 0, cash = 0, units = 0, n = 0;
    const byStore = new Map<string, { accrued: number; cash: number }>();
    const byMonth = new Map<string, { accrued: number; cash: number }>(P.months.map((m) => [m, { accrued: 0, cash: 0 }]));
    for (const { c, m } of curC) {
      const v = m.get(a.code);
      if (!v) continue;
      accrued += v.accrued; cash += v.cash ?? 0; units += v.units; n += v.n;
      const s = byStore.get(c.store.id) ?? byStore.set(c.store.id, { accrued: 0, cash: 0 }).get(c.store.id)!;
      s.accrued += v.accrued; s.cash += v.cash ?? 0;
      const mm = byMonth.get(c.month)!;
      mm.accrued += v.accrued; mm.cash += v.cash ?? 0;
    }
    const prevAccrued = prevC.reduce((s, { m }) => s + (m.get(a.code)?.accrued ?? 0), 0);
    const hasCash = !noCash(a.code);
    const kind: "items" | "sales" | "none" = a.section === "fixed" || a.code === 6900 ? "items" : a.code === 5800 ? "none" : "sales";
    return {
      code: a.code, section: a.section, key: a.key, name: { es: a.es, en: a.en }, basis: a.basis,
      accrued: d(accrued), cash_due: hasCash ? d(cash) : null, count: { kind, n: kind === "items" ? itemIds.get(a.code)?.size ?? 0 : n }, units: a.section === "cogs" && a.code !== 5800 ? units : null,
      by_store: P.stores.map((s) => ({ store_id: s.id, code: s.code, name: s.name, accrued: d(byStore.get(s.id)?.accrued ?? 0), cash_due: hasCash ? d(byStore.get(s.id)?.cash ?? 0) : null })),
      by_month: P.months.map((month) => ({ month, accrued: d(byMonth.get(month)!.accrued), cash_due: hasCash ? d(byMonth.get(month)!.cash) : null })),
      previous: { accrued: d(prevAccrued), variation: d(accrued - prevAccrued), variation_pct: prevAccrued ? Math.round(((accrued - prevAccrued) / Math.abs(prevAccrued)) * 1000) / 10 : null },
      pct_of_sales: a.section === "income" ? null : pct1(accrued, net),
      pct_of_cost: a.section === "income" ? null : pct1(accrued, totalCost),
    };
  });
  const sum = (sec: AccountSection) => accounts.filter((a) => a.section === sec).reduce((s, a) => s + c100(a.accrued), 0);
  const cogs = sum("cogs"), variable = sum("variable"), fixed = sum("fixed"), income = sum("income");
  const cashDue = accounts.reduce((s, a) => s + c100(a.cash_due ?? 0), 0);
  const checks = [
    { id: "income_vs_statement", a: income, b: c100(statement.income.net.amount) },
    { id: "cogs_vs_statement", a: cogs, b: c100(statement.cogs.total.amount) },
    { id: "variable_vs_statement", a: variable, b: c100(statement.variable.total.amount) },
    { id: "fixed_vs_statement", a: fixed, b: c100(statement.fixed.total.amount) },
    { id: "cash_vs_statement", a: cashDue, b: c100(statement.payments.total_to_pay) },
    { id: "result_identity", a: income - cogs - variable - fixed, b: c100(statement.result.amount) },
  ].map((x) => ({ id: x.id, a: d(x.a), b: d(x.b), diff: d(x.a - x.b) }));
  const rent = accounts.find((a) => a.code === FIXED_CODES.rent)!;
  const perSale = accounts.find((a) => a.code === 5600)!;
  const notes: StmtNote[] = [
    { code: "no_supplier_payments", severity: "info", text: "El sistema no registra pagos reales a proveedores: el material se muestra «consumido en N ventas» y nunca «pagado». Registrarlos sería un módulo nuevo (decisión del dueño)." },
    { code: "cash_is_calendar", severity: "info", text: "«A pagar según calendario» sale de la frecuencia y la fecha de inicio de cada costo; no confirma que se haya pagado." },
    ...statement.notes.filter((n) => ["undefined_costs", "cost_rules_missing", "manual_cost", "items_off", "frame_excluded"].includes(n.code)),
  ];
  return {
    meta: { scope: statement.meta.scope, store: { id: statement.meta.store.id, name: statement.meta.store.name }, stores: P.stores.map((s) => ({ id: s.id, code: s.code, name: s.name })), currency: statement.meta.currency, generated_at: statement.meta.generated_at },
    accounts,
    totals: { net_sales: d(income), cogs: d(cogs), variable: d(variable), fixed: d(fixed), total_cost: d(cogs + variable + fixed), result: d(income - cogs - variable - fixed), cash_due: d(cashDue), previous_total_cost: d(prevC.reduce((s, { m }) => s + [...m.entries()].filter(([k]) => k >= 5100).reduce((q, [, v]) => q + v.accrued, 0), 0)) },
    highlights: { rent_this_period: rent.accrued, per_sale_materials: { amount: perSale.accrued, sales: perSale.count.n }, cash_due: d(cashDue), total_cost: d(cogs + variable + fixed) },
    notes,
    checks,
    ok_reconciles: checks.every((c) => c.diff === 0),
  };
}

// ── Detail of one account ────────────────────────────────────────────────────

export interface AccountItemDetail {
  item_id: string; description: string | null; vendor: string | null; frequency: string | null; accrued: number; cash_due: number | null;
  by_store: Array<{ store_id: string; accrued: number; cash_due: number | null }>;
}
export interface AccountSaleDetail { order_id: string; sale_id: string | null; date: string; store_id: string; store_name: string; amount: number }

export interface AccountDetail {
  account: AccountRow;
  /** `items` for fixed / manual accounts, `lines` for cost-of-goods concepts, plus `sales` (paginated) when each sale carries the account. */
  kind: "items" | "sales";
  items: AccountItemDetail[];
  lines: Array<{ label: string; amount: number; units: number }>;
  sales: { rows: AccountSaleDetail[]; total_rows: number; page: number; page_size: number; sum: number } | null;
  /** Σ of the detail (items, or lines) and the account's amount: equal to the cent. */
  detail_sum: number;
  detail_reconciles: boolean;
  /** Σ of ALL the sales and whether it equals the account (a sale-level view that does not reconcile says so, it is never forced). */
  sales_reconciles: boolean | null;
}

export const saleAmount = (code: number, o: OrderAcct): number => {
  switch (code) {
    case 4100: return o.net;
    case 5800: return o.cogs_adjust;
    case 6100: return o.seller_commission;
    case 6200: return o.payment_fee;
    case 6300: return o.percent_rules.reduce((s, r) => s + r.cents, 0);
    default: {
      const t = (Object.keys(COGS_CODE) as CostType[]).find((k) => COGS_CODE[k] === code);
      return t ? o.cogs_types[t] ?? 0 : 0;
    }
  }
};

export function accountDetailOf(P: PeriodData, statement: StoreMonthStatement, code: number, page = 1, pageSize = 25): AccountDetail {
  const acc = accountsOfPeriod(P, statement);
  const account = acc.accounts.find((a) => a.code === code);
  if (!account) throw new PosError("account_not_found", 404);
  const cells = P.months.flatMap((month) => P.stores.map((s) => ({ s, month, doc: cellDoc(P, s, month) })));
  const items = new Map<string, AccountItemDetail>();
  const touch = (id: string, base: Omit<AccountItemDetail, "accrued" | "cash_due" | "by_store">) => items.get(id) ?? items.set(id, { ...base, accrued: 0, cash_due: null, by_store: [] }).get(id)!;
  const bump = (it: AccountItemDetail, storeId: string, accrued: number, cash: number | null) => {
    it.accrued += accrued;
    if (cash != null) it.cash_due = (it.cash_due ?? 0) + cash;
    const row = it.by_store.find((x) => x.store_id === storeId) ?? (it.by_store.push({ store_id: storeId, accrued: 0, cash_due: null }), it.by_store[it.by_store.length - 1]);
    row.accrued += accrued;
    if (cash != null) row.cash_due = (row.cash_due ?? 0) + cash;
  };
  const isFixed = account.section === "fixed";
  if (isFixed || code === 6900) {
    for (const { s, doc } of cells) {
      if (isFixed) {
        for (const g of doc.fixed.groups) if ((FIXED_CODES[g.category] ?? 7900) === code) for (const l of g.items) bump(touch(l.item_id, { item_id: l.item_id, description: l.description, vendor: l.vendor, frequency: l.frequency }), s.id, c100(l.amount), 0);
      } else {
        for (const l of doc.variable.lines) if (l.key === "manual") for (const it of l.items ?? []) bump(touch(it.item_id, { item_id: it.item_id, description: it.description, vendor: it.vendor, frequency: null }), s.id, c100(it.amount), 0);
      }
      for (const p of doc.payments.items) {
        if ((p.bucket === "variable" ? 6900 : (FIXED_CODES[p.category] ?? 7900)) !== code) continue;
        bump(touch(p.item_id, { item_id: p.item_id, description: p.description, vendor: p.vendor, frequency: p.frequency }), s.id, 0, c100(p.to_pay));
      }
    }
  }
  const list = [...items.values()].map((it) => ({ ...it, accrued: d(it.accrued), cash_due: it.cash_due == null ? null : d(it.cash_due), by_store: it.by_store.map((b) => ({ ...b, accrued: d(b.accrued), cash_due: b.cash_due == null ? null : d(b.cash_due) })) })).sort((a, b) => b.accrued - a.accrued || (a.description ?? "").localeCompare(b.description ?? ""));
  const lines: AccountDetail["lines"] = [];
  const type = (Object.keys(COGS_CODE) as CostType[]).find((k) => COGS_CODE[k] === code);
  if (type) {
    const m = new Map<string, { cents: number; units: number }>();
    for (const { doc } of cells) for (const l of doc.cogs.lines) if (l.type === type) for (const x of l.detail) { const r = m.get(x.label) ?? m.set(x.label, { cents: 0, units: 0 }).get(x.label)!; r.cents += c100(x.amount); r.units += x.units; }
    for (const [label, r] of m) lines.push({ label, amount: d(r.cents), units: r.units });
    lines.sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));
  }
  // sales that carry the account (only the accounts a sale produces)
  let sales: AccountDetail["sales"] = null;
  let salesReconciles: boolean | null = null;
  const perSale = !isFixed && code !== 6900;
  if (perSale) {
    const rows: AccountSaleDetail[] = [];
    for (const s of P.stores) for (const month of P.months) {
      for (const [orderId, o] of Object.entries(P.ent(s.id, month)?.orders ?? {})) {
        const amount = saleAmount(code, o);
        if (amount) rows.push({ order_id: orderId, sale_id: o.sale_id, date: o.date, store_id: s.id, store_name: s.name, amount: d(amount) });
      }
    }
    rows.sort((a, b) => b.date.localeCompare(a.date) || a.order_id.localeCompare(b.order_id));
    const total = rows.reduce((s, r) => s + c100(r.amount), 0);
    const size = Math.min(100, Math.max(1, Math.floor(pageSize) || 25));
    const pg = Math.max(1, Math.floor(page) || 1);
    sales = { rows: rows.slice((pg - 1) * size, pg * size), total_rows: rows.length, page: pg, page_size: size, sum: d(total) };
    salesReconciles = total === c100(account.accrued);
  }
  const detailSum = isFixed || code === 6900 ? list.reduce((s, i) => s + c100(i.accrued), 0) : type ? lines.reduce((s, l) => s + c100(l.amount), 0) : sales ? c100(sales.sum) : c100(account.accrued);
  return { account, kind: isFixed || code === 6900 ? "items" : "sales", items: list, lines, sales, detail_sum: d(detailSum), detail_reconciles: detailSum === c100(account.accrued), sales_reconciles: salesReconciles };
}

export async function storeAccounts(container: MedusaContainer, args: { store: string; from: string; to: string; scopeIds: string[] | null }): Promise<AccountsDoc> {
  const P = await loadPeriod(container, { ...args, collectOrders: false });
  return accountsOfPeriod(P, statementOfPeriod(P));
}

export async function storeAccountDetail(container: MedusaContainer, args: { store: string; from: string; to: string; scopeIds: string[] | null; code: number; page?: number; pageSize?: number }): Promise<AccountDetail> {
  const P = await loadPeriod(container, { ...args, collectOrders: true });
  return accountDetailOf(P, statementOfPeriod(P), args.code, args.page, args.pageSize);
}

export const currentMonth = () => localParts(new Date(), tenant().timezone).date.slice(0, 7);
