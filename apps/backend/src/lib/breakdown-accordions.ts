/*
 * ── Guía en español (F21 · 14-dic-2026) ──
 * Qué es: la CONCILIACIÓN entre los acordeones de «Productos y precios → Reglas» y la cascada del mes: por cada acordeón, lo CONFIGURADO
 *   (importes normalizados al mes, «MENSUAL») y lo CARGADO en el período a la(s) tienda(s) en vista, y en qué línea de la cascada cae.
 *   Más lo que no está en ningún acordeón (costo de lo vendido de catálogo, cargos de cobro y reglas de %), para que
 *   acordeones + eso = costo de lo vendido + variables + fijos de la cascada, al centavo (`check.diff_cents` = 0).
 * Reglas: puro y en centavos; no calcula ninguna cuenta (lee lo que el libro ya cargó). El grupo de una partida es el del panel
 *   (por venta > impuestos > compartido > fijo / variable). «Configurado» es el importe de una partida en un mes promedio (sin mirar vigencia
 *   ni amortización de ese mes); «cargado» es lo que el libro sí le cobró al período. Por eso pueden diferir y la ventana lo explica.
 * Quién lo usa: pnl-breakdown.ts (`accordions`, `not_in_accordions`).
 */
import type { CostRule } from "./costing";
import { rulesInStore } from "./costing";
import { isEnabled, type CostToggleRow } from "./store-cost-toggle";
import { normalizedMonthly, taxCategoryOf, type CostItemLike } from "./store-costs";
import type { EntityMonth } from "./financial-statement";

export const ACCORDION_IDS = ["fixed", "variable", "shared", "per_sale", "taxes", "commissions"] as const;
export type AccordionId = (typeof ACCORDION_IDS)[number];

/** Categories the panel groups as «Impuestos y licencias». */
const TAX_GROUP = new Set(["taxes_licenses", "payroll_taxes"]);

export interface AccordionItem extends CostItemLike {
  id: string;
}

/** Which accordion of the screen holds a cost item: per sale > taxes > shared > fixed / variable (the panel's `groupOf`). */
export function accordionOf(item: Pick<CostItemLike, "per_sale" | "establishment_id" | "kind" | "tax_category" | "category">): Exclude<AccordionId, "commissions"> {
  if (item.per_sale) return "per_sale";
  if (TAX_GROUP.has(taxCategoryOf(item))) return "taxes";
  if (!item.establishment_id) return "shared";
  return item.kind === "fixed" ? "fixed" : "variable";
}

/** The cascade line a charge of a ledger bucket lands on. */
export const LINE_OF_BUCKET = { fixed: "fixed", shared: "fixed", variable: "variable.manual" } as const;

export interface AccordionRow {
  id: AccordionId;
  /** What the accordion's header sums: normalised monthly amounts of its active items (and, per sale, the per-order rules × sales). Cents, an average month. */
  configured: number | null;
  /** What the ledger charged the stores in view in the period for these items. Cents. */
  charged: number;
  /** The cascade line the charge goes to (`fixed`, `variable.manual`, `variable.seller_commission`, `cogs.per_sale+per_order`); `by_line` when it splits over several. */
  line: string;
  by_line: Record<string, number>;
  /** Items counted in `configured`. */
  items: number;
  /** i18n key of the explanatory note the panel shows. */
  note_key: string;
}

export interface NotInAccordion {
  id: "catalog_cogs" | "payment_fees" | "percent_rules";
  charged: number;
  line: string;
  note_key: string;
}

export interface AccordionsInput {
  /** Every cost item of the books (live). */
  items: readonly AccordionItem[];
  /** The summed entity of the stores in view, over the whole period. */
  all: EntityMonth;
  /** Stores in view (ids) and the sales each made in the period. */
  stores: ReadonlyArray<{ id: string; sales_count: number }>;
  /** A single store is in view: its «Se cobra» switches apply to what is configured. */
  storeId: string | null;
  rules: readonly CostRule[];
  toggles: readonly CostToggleRow[];
  /** The cascade's figures, cents. */
  cascade: { cogs: number; payment_fee: number; seller_commission: number; rules_total: number; manual: number; fixed: number };
}

export function accordionsOf(i: AccordionsInput): { accordions: AccordionRow[]; not_in_accordions: NotInAccordion[]; check: { accordions: number; not_in_accordions: number; total_cost: number; diff_cents: number } } {
  const inView = new Set(i.stores.map((s) => s.id));
  const salesOf = (id: string | null) => (id ? i.stores.find((s) => s.id === id)?.sales_count ?? 0 : i.stores.reduce((a, s) => a + s.sales_count, 0));
  const rows = new Map<AccordionId, AccordionRow>(ACCORDION_IDS.map((id) => [id, { id, configured: id === "commissions" ? null : 0, charged: 0, line: "", by_line: {}, items: 0, note_key: `acc.${id}` }]));
  const itemById = new Map(i.items.map((it) => [it.id, it]));

  // configured: the items the screen lists for the view (the stores' own + the shared ones), active and carried by the store in view
  for (const it of i.items) {
    if (it.active === false) continue;
    if (it.establishment_id && !inView.has(it.establishment_id)) continue;
    if (i.storeId && !isEnabled(it.id, i.storeId, i.toggles as CostToggleRow[], "cost")) continue;
    const row = rows.get(accordionOf(it))!;
    row.configured = (row.configured ?? 0) + normalizedMonthly(it, it.per_sale ? salesOf(it.establishment_id) : null);
    row.items += 1;
  }
  // the per-order fixed rules (lab, packaging…) are listed in the same accordion as the per-sale items, × the sales of each store
  const perSale = rows.get("per_sale")!;
  for (const s of i.stores) {
    const rs = rulesInStore([...i.rules], i.storeId ?? s.id, i.toggles).filter((r) => r.active && r.kind === "order_fixed");
    perSale.configured = (perSale.configured ?? 0) + rs.reduce((a, r) => a + Math.round(r.amount * 100) * s.sales_count, 0);
  }

  // charged: every charge of the ledger goes to the accordion of its item
  const add = (id: AccordionId, line: string, cents: number) => {
    if (!cents) return;
    const row = rows.get(id)!;
    row.charged += cents;
    row.by_line[line] = (row.by_line[line] ?? 0) + cents;
  };
  for (const c of i.all.costs) {
    const it = itemById.get(c.item_id);
    const id = it ? accordionOf(it) : c.bucket === "shared" ? "shared" : c.bucket === "variable" ? "variable" : "fixed";
    add(id, LINE_OF_BUCKET[c.bucket], c.cents);
  }
  const perSaleItems = Object.values(i.all.per_sale_items ?? {}).reduce((a, v) => a + v, 0);
  add("per_sale", "cogs.per_sale", perSaleItems);
  add("per_sale", "cogs.per_order", i.all.cogs.per_order);
  add("commissions", "variable.seller_commission", i.cascade.seller_commission);
  for (const row of rows.values()) {
    const lines = Object.keys(row.by_line);
    row.line = lines.length === 1 ? lines[0] : lines.length ? lines.join("+") : row.id === "commissions" ? "variable.seller_commission" : row.id === "per_sale" ? "cogs.per_sale+cogs.per_order" : row.id === "variable" ? "variable.manual" : "fixed";
  }

  // what no accordion holds: the catalog's material cost (frames, lenses, treatments, lab surcharge, manual replacement) and the fee and rule lines
  const catalog = i.cascade.cogs - perSaleItems - i.all.cogs.per_order;
  const notIn: NotInAccordion[] = [
    { id: "catalog_cogs", charged: catalog, line: "cogs", note_key: "acc.not.catalog_cogs" },
    { id: "payment_fees", charged: i.cascade.payment_fee, line: "variable.payment_fee", note_key: "acc.not.payment_fees" },
    { id: "percent_rules", charged: i.cascade.rules_total, line: "variable.percent_rules", note_key: "acc.not.percent_rules" },
  ];
  const accordions = [...rows.values()];
  const a = accordions.reduce((s, r) => s + r.charged, 0);
  const n = notIn.reduce((s, r) => s + r.charged, 0);
  const total = i.cascade.cogs + i.cascade.payment_fee + i.cascade.seller_commission + i.cascade.rules_total + i.cascade.manual + i.cascade.fixed;
  return { accordions, not_in_accordions: notIn, check: { accordions: a, not_in_accordions: n, total_cost: total, diff_cents: a + n - total } };
}
