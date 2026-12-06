/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: LA cuenta única (T18/T19/T21) del dinero de una venta. Puro y en centavos enteros: no lee la base de datos (eso lo hace
 *   finance-waterfall-data.ts) ni formatea; la pantalla solo pinta lo que sale de aquí.
 * Cascada: venta bruta (cobrado por artículos y envío, con impuesto) − impuesto = ingreso neto − costo de lo vendido = ganancia bruta
 *   − gastos variables (comisión del vendedor + comisión de cobro + reglas de % del dueño, p. ej. «Reserva para devoluciones», + costos
 *   manuales) = margen de contribución − gastos fijos = resultado. Los fijos solo existen a nivel de tienda y mes (no por venta).
 * Reglas del negocio: el costo (línea 4) es SOLO material (armazón, lentes, tratamientos, laboratorio, empaque, reglas fijas por pedido,
 *   recargo de laboratorio, artículos «por venta» de la tienda —T19— o el costo manual que el dueño haya puesto al pedido); la comisión
 *   del vendedor sale de commission-pct.ts (perfil → ficha del vendedor → % por defecto del dueño); la del cobro, de los pagos
 *   registrados; las reglas de % del dueño se aplican sobre el ingreso neto. `allocate` reparte un total entre partes por MAYOR RESTO
 *   para que la suma de las partes sea exactamente el total, al centavo.
 * Suma de cascadas: `sumWaterfalls` (F14) suma cascadas ya hechas sin perder un centavo (las filas de un informe suman el total).
 * Quién lo usa: finance-waterfall-data.ts (carga los hechos y arma el contexto), financial-statement.ts, store-pnl.ts,
 *   store-month-statement.ts, pnl-breakdown.ts, sales-insights.ts, store-period.ts y las rutas /admin/costing/summary y
 *   /admin/finance/reconcile (el «juez» que compara Ejecutivo, pedidos y libro).
 * Privacidad: `redactWaterfall` quita costos y ganancias para quien no tiene permiso (el vendedor solo ve su comisión).
 * Prueba: tests/finance-waterfall-parity.test.ts (la misma venta da la misma cifra en todas las pantallas).
 */
import { isPaymentFeeRule, isProfitTargetRule, normalizeMatchKey, rulesInStore, type CostRule } from "./costing";
import type { CostToggleRow } from "./store-cost-toggle";

/**
 * THE ONE ACCOUNT (T18). Every screen that shows sales, cost, commissions,
 * profit or margin takes its figures from here, so the same sale gives the
 * same number everywhere. Pure, integer cents until `waterfallDollars`.
 *
 *   1  gross               what was charged for items + delivery, tax included
 *   2  − tax
 *   3  = net               ingreso neto
 *   4  − cogs              COSTO: materials only (frame, lens, treatments, lab,
 *                          packaging, per-order fixed rules, lab surcharge, or the
 *                          owner's manual material cost of the order)
 *   5  = gross_profit      ganancia bruta
 *   6  − variable          seller commission + payment fee + the owner's
 *                          percentage rules (e.g. «Reserva para devoluciones») +
 *                          the month's manual variable items (month/store only)
 *   7  = contribution      margen de contribución
 *   8  − fixed             month/store only (estado de resultados)
 *   9  = result
 *
 * The formulas below are the ONLY ones: every route calls them.
 */

export interface PercentRulePart {
  key: string;
  label: string;
  cents: number;
}

/** The components of one order (or any sum of orders), in cents. */
export interface WaterfallParts {
  gross: number;
  tax: number;
  cogs: number;
  seller_commission: number;
  payment_fee: number;
  percent_rules: PercentRulePart[];
  /** Month's manual variable items; 0 where the route cannot know them (`manual_included` false). */
  manual: number;
  fixed: number | null;
  /** T19: the part of `cogs` that is the store's «por venta» items (estuche, limpiador…); already INSIDE `cogs`. */
  per_sale: number;
  /** T19: sales (orders) that would have carried a per-sale item but did not: the patient's own frame / no frame sold. */
  exempt_own_frame: number;
  exempt_no_frame: number;
  /** T19: frame cost LEFT OUT (cents) and sales it was left out of: the store does not count the frame as a cost. Not inside `cogs`. */
  frame_skipped: number;
  frame_skipped_sales: number;
}

export const emptyParts = (): WaterfallParts => ({ gross: 0, tax: 0, cogs: 0, seller_commission: 0, payment_fee: 0, percent_rules: [], manual: 0, fixed: null, per_sale: 0, exempt_own_frame: 0, exempt_no_frame: 0, frame_skipped: 0, frame_skipped_sales: 0 });

/** Sum of parts; percent rules are merged by key. */
export function addParts(a: WaterfallParts, b: WaterfallParts): WaterfallParts {
  const rules = new Map<string, PercentRulePart>();
  for (const r of [...a.percent_rules, ...b.percent_rules]) {
    const cur = rules.get(r.key);
    if (cur) cur.cents += r.cents;
    else rules.set(r.key, { ...r });
  }
  return {
    gross: a.gross + b.gross,
    tax: a.tax + b.tax,
    cogs: a.cogs + b.cogs,
    seller_commission: a.seller_commission + b.seller_commission,
    payment_fee: a.payment_fee + b.payment_fee,
    percent_rules: [...rules.values()],
    manual: a.manual + b.manual,
    fixed: a.fixed === null && b.fixed === null ? null : (a.fixed ?? 0) + (b.fixed ?? 0),
    per_sale: (a.per_sale ?? 0) + (b.per_sale ?? 0),
    exempt_own_frame: (a.exempt_own_frame ?? 0) + (b.exempt_own_frame ?? 0),
    exempt_no_frame: (a.exempt_no_frame ?? 0) + (b.exempt_no_frame ?? 0),
    frame_skipped: (a.frame_skipped ?? 0) + (b.frame_skipped ?? 0),
    frame_skipped_sales: (a.frame_skipped_sales ?? 0) + (b.frame_skipped_sales ?? 0),
  };
}

export function sumParts(list: readonly WaterfallParts[]): WaterfallParts {
  return list.reduce(addParts, emptyParts());
}

// ── The single formulas ──────────────────────────────────────────────────────

/** Seller commission of ONE line: % of the line's net, rounded per line. */
export const commissionCents = (netCents: number, pct: number | null | undefined): number => (pct ? Math.round((netCents * pct) / 100) : 0);

/** One percentage rule of the owner over the order's NET (line 3), rounded per order. */
export const percentRuleCents = (netCents: number, pct: number): number => Math.round((Math.max(0, netCents) * pct) / 100);

/** Web gateway fee of an order: % of what the customer paid (delivery included) + the fixed fee. */
export const gatewayFeeCents = (paidCents: number, pct: number, fixedCents: number): number => Math.round((paidCents * pct) / 100) + fixedCents;

/** The gateway rules (active, chain-wide as the books always read them). */
export function gatewayOf(rules: readonly CostRule[]): { pct: number; fixed: number } {
  const active = rules.filter((r) => r.active);
  return {
    pct: active.filter(isPaymentFeeRule).reduce((s, r) => s + r.amount, 0),
    fixed: active.filter((r) => r.kind === "payment_fixed").reduce((s, r) => s + Math.round(r.amount * 100), 0),
  };
}

export interface PercentRuleDef {
  key: string;
  label: string;
  pct: number;
}

/** The owner's percentage rules that count in a store: active, not the gateway fee, not the profit target, not switched off there. */
export function percentRulesOf(rules: readonly CostRule[], storeId: string | null | undefined, toggles: readonly CostToggleRow[] = []): PercentRuleDef[] {
  return rulesInStore([...rules], storeId, toggles)
    .filter((r) => r.active && r.kind === "order_percent" && !isPaymentFeeRule(r) && !isProfitTargetRule(r) && r.amount > 0)
    .map((r) => ({ key: normalizeMatchKey("order_percent", r.match_key), label: r.label, pct: r.amount }));
}

/** An order as the facts describe it (sale_fact lines + what is known about its payments). */
export interface FactOrder {
  channel: string;
  lines: Array<{ total_cents: number; tax_cents: number; seller_id: string | null; seller_code: string | null }>;
  /** Delivery the web customer paid, cents (0 for tills). */
  shipping_cents: number;
  /** Till: Σ fee_cents of the sale's payments (fee of each payment on what it collected). Web: ignored. */
  recorded_fee_cents: number;
  /** Materials of the order, cents (manual override already applied) INCLUDING `per_sale_cents`. */
  cogs_cents: number;
  /** T19: the store's per-sale items this sale carries, cents — the part of `cogs_cents` that is them. */
  per_sale_cents?: number;
  /** T19: why a per-sale item that would have applied did not (the patient's own frame / no frame sold). */
  per_sale_skip?: "own_frame" | "no_frame" | null;
  /** T19: cost of the frame lines left out because the store does not count the frame (cents), and whether the sale had any. */
  frame_skipped_cents?: number;
  frame_skipped_sale?: boolean;
}

export interface WaterfallCtx {
  pctOf: (l: { seller_id: string | null; seller_code: string | null }) => number | null;
  gateway: { pct: number; fixed: number };
  percentRules: readonly PercentRuleDef[];
}

/** The components of ONE order from its facts. The single place where an order is accounted. */
export function orderParts(o: FactOrder, ctx: WaterfallCtx): WaterfallParts {
  const web = o.channel === "web";
  const shipping = web ? Math.max(0, Math.round(o.shipping_cents)) : 0;
  const goods = o.lines.reduce((s, l) => s + l.total_cents, 0);
  const tax = o.lines.reduce((s, l) => s + l.tax_cents, 0);
  const gross = goods + shipping;
  const net = gross - tax;
  const commission = o.lines.reduce((s, l) => s + (l.seller_id || l.seller_code ? commissionCents(l.total_cents - l.tax_cents, ctx.pctOf(l)) : 0), 0);
  return {
    gross,
    tax,
    cogs: Math.round(o.cogs_cents),
    seller_commission: commission,
    payment_fee: web ? gatewayFeeCents(gross, ctx.gateway.pct, ctx.gateway.fixed) : Math.round(o.recorded_fee_cents),
    percent_rules: ctx.percentRules.map((r) => ({ key: r.key, label: r.label, cents: percentRuleCents(net, r.pct) })),
    manual: 0,
    fixed: null,
    per_sale: Math.round(o.per_sale_cents ?? 0),
    exempt_own_frame: o.per_sale_skip === "own_frame" ? 1 : 0,
    exempt_no_frame: o.per_sale_skip === "no_frame" ? 1 : 0,
    frame_skipped: Math.round(o.frame_skipped_cents ?? 0),
    frame_skipped_sales: o.frame_skipped_sale ? 1 : 0,
  };
}

// ── The cascade ──────────────────────────────────────────────────────────────

export interface Waterfall {
  gross: number;
  tax: number;
  net: number;
  cogs: number;
  /** T19: the part of `cogs` that is the store's «por venta» items (estuche, limpiador…). */
  per_sale_total: number;
  /** T19: sales left without a per-sale item because the patient brought the frame / no frame was sold. */
  per_sale_exempt_own_frame: number;
  per_sale_exempt_no_frame: number;
  /** T19: frame cost left out (dollars, NOT in `cogs`) and the sales it was left out of: stores where the frame is not a cost. */
  frame_cost_skipped: number;
  frame_cost_skipped_sales: number;
  gross_profit: number;
  gross_profit_pct: number | null;
  variable: {
    seller_commission: number;
    payment_fee: number;
    percent_rules: Array<{ key: string; label: string; amount: number }>;
    manual: number;
    total: number;
  };
  contribution: number;
  contribution_pct: number | null;
  fixed: number | null;
  result: number | null;
  /** False where the route cannot know the month's manual variable items: the contribution is then BEFORE them. */
  manual_included: boolean;
  /** Where the order money came from: sale_fact (the books) or the order itself (no facts yet). */
  source?: "sale_fact" | "order";
}

const d = (v: number) => v / 100;
const pct1 = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** The cascade in dollars from the parts (cents). */
export function waterfallDollars(p: WaterfallParts, opts: { manualIncluded?: boolean; source?: Waterfall["source"] } = {}): Waterfall {
  const net = p.gross - p.tax;
  const grossProfit = net - p.cogs;
  const rules = p.percent_rules.map((r) => ({ key: r.key, label: r.label, amount: d(r.cents) }));
  const variableTotal = p.seller_commission + p.payment_fee + p.percent_rules.reduce((s, r) => s + r.cents, 0) + p.manual;
  const contribution = grossProfit - variableTotal;
  return {
    gross: d(p.gross),
    tax: d(p.tax),
    net: d(net),
    cogs: d(p.cogs),
    per_sale_total: d(p.per_sale ?? 0),
    per_sale_exempt_own_frame: p.exempt_own_frame ?? 0,
    per_sale_exempt_no_frame: p.exempt_no_frame ?? 0,
    frame_cost_skipped: d(p.frame_skipped ?? 0),
    frame_cost_skipped_sales: p.frame_skipped_sales ?? 0,
    gross_profit: d(grossProfit),
    gross_profit_pct: pct1(grossProfit, net),
    variable: { seller_commission: d(p.seller_commission), payment_fee: d(p.payment_fee), percent_rules: rules, manual: d(p.manual), total: d(variableTotal) },
    contribution: d(contribution),
    contribution_pct: pct1(contribution, net),
    fixed: p.fixed === null ? null : d(p.fixed),
    result: p.fixed === null ? null : d(contribution - p.fixed),
    manual_included: opts.manualIncluded ?? false,
    ...(opts.source ? { source: opts.source } : {}),
  };
}

/** The cents of a dollar figure of a Waterfall (they were cents / 100, so this is exact). */
const cents = (v: number): number => Math.round(v * 100);

/**
 * The parts (cents) a `Waterfall` was made of: the inverse of `waterfallDollars`. Exact, because every dollar figure of a
 * Waterfall is a whole number of cents divided by 100. Used to add finished cascades (F14: the rows of a report) without drift. Pure.
 */
export function partsOfWaterfall(w: Waterfall): WaterfallParts {
  return {
    gross: cents(w.gross),
    tax: cents(w.tax),
    cogs: cents(w.cogs),
    seller_commission: cents(w.variable.seller_commission),
    payment_fee: cents(w.variable.payment_fee),
    percent_rules: w.variable.percent_rules.map((r) => ({ key: r.key, label: r.label, cents: cents(r.amount) })),
    manual: cents(w.variable.manual),
    fixed: w.fixed === null ? null : cents(w.fixed),
    per_sale: cents(w.per_sale_total),
    exempt_own_frame: w.per_sale_exempt_own_frame,
    exempt_no_frame: w.per_sale_exempt_no_frame,
    frame_skipped: cents(w.frame_cost_skipped),
    frame_skipped_sales: w.frame_cost_skipped_sales,
  };
}

/**
 * The cascade that is the SUM of several cascades, to the cent: their parts added in integer cents (percent rules merged by key)
 * and the derived lines recomputed — never a sum of rounded percentages. `[]` gives the all-zero cascade. Pure.
 */
export function sumWaterfalls(list: readonly Waterfall[], opts: { manualIncluded?: boolean; source?: Waterfall["source"] } = {}): Waterfall {
  return waterfallDollars(sumParts(list.map(partsOfWaterfall)), { manualIncluded: opts.manualIncluded ?? (list.length > 0 && list.every((w) => w.manual_included)), source: opts.source ?? list[0]?.source });
}

/** What a viewer without profit access may see of a waterfall: the top three lines (and the commission when allowed). */
export function redactWaterfall(w: Waterfall, access: { profit: boolean; commission: boolean }): Waterfall {
  if (access.profit) return w;
  return {
    ...w,
    cogs: 0,
    per_sale_total: 0,
    per_sale_exempt_own_frame: 0,
    per_sale_exempt_no_frame: 0,
    frame_cost_skipped: 0,
    frame_cost_skipped_sales: 0,
    gross_profit: 0,
    gross_profit_pct: null,
    variable: { seller_commission: access.commission ? w.variable.seller_commission : 0, payment_fee: 0, percent_rules: [], manual: 0, total: 0 },
    contribution: 0,
    contribution_pct: null,
    fixed: null,
    result: null,
  };
}

/** Allocates `amount` cents among weights so the parts add up exactly (largest remainder). */
export function allocate(amount: number, weights: readonly number[]): number[] {
  const n = weights.length;
  if (!n) return [];
  const whole = Math.round(amount);
  if (whole === 0) return weights.map(() => 0);
  const sign = whole < 0 ? -1 : 1;
  const abs = Math.abs(whole);
  let w = weights.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  let total = w.reduce((s, x) => s + x, 0);
  if (total === 0) {
    w = weights.map(() => 1);
    total = n;
  }
  const raw = w.map((x) => (abs * x) / total);
  const parts = raw.map((v) => Math.floor(v));
  let left = abs - parts.reduce((s, v) => s + v, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    parts[i] += 1;
    left -= 1;
  }
  return parts.map((v) => v * sign);
}
