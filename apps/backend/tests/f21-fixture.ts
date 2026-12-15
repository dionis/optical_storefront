import { FRAME_COST_REF, type CostRule } from "../src/lib/costing";
import { ledgerOf, type LedgerFact, type LedgerItem } from "../src/lib/financial-statement";
import { previousMonthOf } from "../src/lib/store-month-statement";
import type { CostToggleRow } from "../src/lib/store-cost-toggle";

/** F21 · shared fixture of the one-account tests: stores A (own), B (family, settlement 30 %), C (no sales), W (the online store); October + November. */
export const A = "est_a";
export const B = "est_b";
export const C = "est_c";
export const W = "est_web";
export const TZ = "America/Chicago";

export const rule = (kind: CostRule["kind"], match_key: string, amount: number, label = match_key): CostRule => ({ kind, match_key, label, amount, unit: "fixed", active: true, sort_order: 0 });
export const pct = (match_key: string, amount: number, label: string): CostRule => ({ kind: "order_percent", match_key, label, amount, unit: "percent", active: true, sort_order: 0 });
export const RULES: CostRule[] = [
  rule("frame_brand", "flexure", 20, "Montura Flexure"),
  rule("lens_design", "sv", 10, "Lente visión sencilla"),
  rule("order_fixed", "lab", 3, "Laboratorio"),
  pct("reserva_devoluciones", 3, "Reserva para devoluciones"),
  pct("payment_fee", 2.9, "Cargo de cobro"),
  rule("payment_fixed", "payment_fee_fixed", 0.3, "Fijo por cobro"),
];
export const fact = (o: Partial<LedgerFact> & { order_id: string }): LedgerFact => ({
  channel: "pos", establishment_id: A, sale_id: o.order_id, seller_id: "u1", seller_code: "ANA", product_id: "p1", sku: "FX1", qty: 1, total_cents: 20000, tax_cents: 0,
  lens_design: "sv", lens_material: null, lens_photo: null, lens_ar: null, lens_finish: null, sold_date_local: "2026-11-05", category: "frame", ...o,
});

export type Item = LedgerItem & { description: string; vendor: string | null; category: string; tax_category: string | null };
let seq = 0;
export const mk = (o: Partial<Item>): Item => ({ id: `cst_${++seq}`, establishment_id: A, kind: "fixed", amount_cents: 100000, frequency: "monthly", amortize_months: null, starts_on: "2026-01-01", ends_on: null, allocation: null, description: "Costo", vendor: null, category: "other", tax_category: null, active: true, per_sale: false, ...o });
export const ITEMS: Item[] = [
  mk({ description: "Alquiler A", category: "rent", amount_cents: 250033 }),
  mk({ description: "Alquiler B", category: "rent", establishment_id: B, amount_cents: 180000 }),
  mk({ description: "Sueldo A", category: "salaries", amount_cents: 420000 }),
  mk({ description: "Conserje semanal", category: "other", amount_cents: 7500, frequency: "weekly" }),
  mk({ description: "Seguro anual", category: "insurance", amount_cents: 195600, frequency: "annual", starts_on: "2026-03-01" }),
  mk({ description: "Licencia trimestral", category: "licenses", amount_cents: 45000, frequency: "quarterly", starts_on: "2026-01-01" }),
  mk({ description: "Equipo amortizado", category: "equipment", amount_cents: 600000, frequency: "one_time", amortize_months: 12, starts_on: "2026-06-01" }),
  mk({ description: "Contador (compartido por ventas)", category: "accounting", establishment_id: null, amount_cents: 31001, allocation: { method: "sales" } as never }),
  mk({ description: "Marketing (compartido por %)", category: "other", establishment_id: null, amount_cents: 100001, allocation: { method: "percent", shares: { [A]: 60, [B]: 30, [C]: 10 } } as never }),
  mk({ description: "Limpieza (a mano)", category: "supplies", kind: "variable", amount_cents: 5017 }),
  mk({ description: "Estuche (por venta)", category: "supplies", per_sale: true, kind: "variable", amount_cents: 150 }),
  mk({ description: "Alquiler web", category: "rent", establishment_id: W, amount_cents: 90000 }),
];

export const FACTS: LedgerFact[] = [
  // October (the previous month of the statement, and a late sale)
  fact({ order_id: "o0", total_cents: 18000, sold_date_local: "2026-10-28" }),
  fact({ order_id: "oL", total_cents: 25000, sold_date_local: "2026-10-30" }), // paid in November (late payment)
  // November
  fact({ order_id: "o1", total_cents: 45000 }),
  fact({ order_id: "o2", total_cents: 32100, tax_cents: 2100, sold_date_local: "2026-11-12", seller_code: "LUC", seller_id: "u2" }),
  fact({ order_id: "o2", total_cents: 9999, tax_cents: 0, sold_date_local: "2026-11-12", seller_code: "LUC", seller_id: "u2", sku: "CS1", category: "case" }),
  fact({ order_id: "o3", establishment_id: B, total_cents: 61000, sold_date_local: "2026-11-20", seller_id: null, seller_code: null }),
  fact({ order_id: "o4", establishment_id: B, total_cents: 12345, tax_cents: 345, sold_date_local: "2026-11-21", category: "own_frame", sku: null, product_id: null }),
  // a web order of the online store, with delivery charged
  fact({ order_id: "w1", channel: "web", establishment_id: null, sale_id: null, total_cents: 30000, tax_cents: 0, sold_date_local: "2026-11-09", seller_id: null, seller_code: "REF1" }),
  fact({ order_id: "w2", channel: "web", establishment_id: null, sale_id: null, total_cents: 5050, tax_cents: 0, sold_date_local: "2026-11-15", seller_id: null, seller_code: null, lens_design: null }),
  // a refund recorded as a negative line (the sale it reverses was another month's)
  fact({ order_id: "o5", total_cents: -4000, sold_date_local: "2026-11-25", seller_code: "ANA", lens_design: null }),
];
export const PAYS = [
  { establishment_id: A, fee_cents: 580, created_at: "2026-11-05T15:00:00Z", sale_status: "completed" },
  { establishment_id: A, fee_cents: 320, created_at: "2026-11-12T15:00:00Z", sale_status: "completed" },
  { establishment_id: A, fee_cents: 725, created_at: "2026-11-03T15:00:00Z", sale_status: "completed" }, // oL: a sale of OCTOBER paid in November
  { establishment_id: A, fee_cents: 999, created_at: "2026-11-14T15:00:00Z", sale_status: "voided" }, // a voided sale: no fee
  { establishment_id: B, fee_cents: 410, created_at: "2026-11-20T15:00:00Z", sale_status: "completed" },
  { establishment_id: A, fee_cents: 210, created_at: "2026-10-28T15:00:00Z", sale_status: "completed" },
];
export const FEE_BY_SALE = new Map([["o0", 210], ["oL", 725], ["o1", 580], ["o2", 320], ["o3", 410], ["o4", 0], ["o5", 0]]);
export const SHIPPING = new Map([["w1", 1250], ["w2", 799]]);
export const OVERRIDES = new Map([["o1", 9000]]); // the owner typed the material cost of o1 by hand

export const STORES = [
  { id: A, code: "A", name: "A", kind: "own", settlement_pct: null as number | null },
  { id: B, code: "B", name: "B", kind: "family", settlement_pct: 30 },
  { id: C, code: "C", name: "C", kind: "own", settlement_pct: null },
  { id: W, code: "W", name: "W", kind: "online", settlement_pct: null },
];
export const ALL = STORES.map((s) => s.id);
export const MONTH = "2026-11";

export interface Case {
  name: string;
  facts?: LedgerFact[];
  pays?: typeof PAYS;
  rules?: CostRule[];
  toggles?: CostToggleRow[];
  items?: Item[];
  overrides?: ReadonlyMap<string, number>;
  withWeb?: boolean;
}
export const CASES: Case[] = [
  { name: "tienda propia + liquidación + tienda sin ventas + tienda en línea, todo a la vez", withWeb: true, overrides: OVERRIDES },
  { name: "sin tienda en línea (solo mostrador), sin costo manual", overrides: new Map(), facts: FACTS.filter((f) => f.channel === "pos") },
  { name: "«costo de montura» apagado en A", toggles: [{ id: "t1", created_by: null, establishment_id: A, ref_kind: "rule", ref_id: FRAME_COST_REF, enabled: false }], withWeb: true },
  { name: "sin reglas de porcentaje", rules: RULES.filter((r) => r.match_key !== "reserva_devoluciones"), withWeb: true },
  { name: "mes sin ventas en el mostrador (solo gastos)", facts: FACTS.filter((f) => f.sold_date_local.startsWith("2026-10")), pays: [] },
  { name: "sin partidas de costo (solo ventas)", items: [], withWeb: true },
];


export function ledgerFor(c: Case) {
  const rules = c.rules ?? RULES;
  const items = c.items ?? ITEMS;
  const ledger = ledgerOf({
    months: [previousMonthOf(MONTH), MONTH],
    facts: c.facts ?? FACTS,
    pays: (c.pays ?? PAYS) as never,
    rules,
    toggles: c.toggles ?? [],
    items,
    brandOf: () => "flexure",
    pctOf: () => 4,
    storeIds: ALL,
    activeStoreIds: ALL,
    tz: TZ,
    web: false,
    onlineStoreId: W,
    feeBySale: FEE_BY_SALE,
    shippingByOrder: SHIPPING,
    overrides: c.overrides ?? OVERRIDES,
    collectOrders: true,
  });
  return { ledger, rules, items, toggles: c.toggles ?? [] };
}
