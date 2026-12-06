/**
 * F4 · FC-7 — «Descuentos y anulaciones» por vendedor, tienda y mes.
 *
 * Solo lectura y sin cifras nuevas: lee las columnas que la venta de tienda (`pos_sale`) ya guarda:
 *   descuentos   `discount_cents`, `discount_pct`, `list_cents` (precio de lista antes del descuento)
 *   anuladas     `status = voided` con `voided_at`, `void_reason`, `void_note`, `voided_by`
 *   eliminadas   `deleted_at`, `delete_reason`, `deleted_by` (borrado suave del dueño; la venta se puede restaurar)
 *
 * Reglas de conteo (cada venta cae en UNA sola categoría, para que nada se sume dos veces):
 *   1. eliminada (`deleted_at`)         → «eliminadas» (aunque antes estuviera anulada)
 *   2. si no, anulada (`status voided`) → «anuladas»
 *   3. si no, terminada                 → «ventas» y, si tiene `discount_cents > 0`, también «con descuento»
 * Mes = el día de la VENTA en la zona de la tienda (no el día en que se anuló); la fecha de la anulación va en el detalle.
 * `avg_pct` = descuento total ÷ precio de lista total de las ventas con descuento (ponderado por importe);
 * `avg_pct_simple` = promedio de los porcentajes de cada venta (lo que ve el vendedor al descontar).
 * Dinero en centavos. Código puro: no toca la base.
 */
/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Pantalla: «Descuentos y anulaciones» (pestaña `discountsvoids`, solo dueño y superadmin; GET /admin/finance/discounts-voids).
 * Reglas del negocio: cada venta cae en UNA sola categoría (eliminada → anulada → terminada, con «con descuento» si discount_cents > 0);
 *   el mes es el día de la VENTA en la zona de la tienda, no el día en que se anuló; el descuento medio se da ponderado por importe
 *   (Σ descuento ÷ Σ precio de lista) y también simple (promedio de los %). La venta eliminada se puede restaurar.
 * Relacionados: financial-statement.ts (período y alcance), tests/discounts-voids.test.ts.
 */

export interface DvSale {
  id: string;
  number: string;
  establishment_id: string;
  seller_id: string | null;
  seller_code: string | null;
  /** Día de la venta en la zona de la tienda. */
  sold_on: string;
  status: "completed" | "voided";
  total_cents: number;
  list_cents: number | null;
  discount_cents: number;
  discount_pct: number;
  voided_at: string | null;
  void_reason: string | null;
  void_note: string | null;
  voided_by: string | null;
  deleted_at: string | null;
  delete_reason: string | null;
  deleted_by: string | null;
}

export interface DvStore {
  id: string;
  code: string;
  name: string;
}

export interface DvTotals {
  sales_count: number;
  sales_cents: number;
  discount_count: number;
  discount_cents: number;
  /** Precio de lista de las ventas con descuento (base del % medio). */
  discount_list_cents: number;
  avg_pct: number | null;
  avg_pct_simple: number | null;
  voided_count: number;
  voided_cents: number;
  deleted_count: number;
  deleted_cents: number;
}

export interface DvRow extends DvTotals {
  month: string;
  store_id: string;
  store_code: string;
  store_name: string;
  seller_key: string;
  seller_code: string | null;
  seller_name: string | null;
}

export interface DvDetail {
  sale_id: string;
  number: string;
  date: string;
  store_id: string;
  store_code: string;
  seller_code: string | null;
  seller_name: string | null;
  total_cents: number;
  reason: string | null;
  note: string | null;
  /** Cuándo se anuló / eliminó (ISO) y quién (id de usuario). */
  at: string | null;
  by: string | null;
}

export interface DvReason {
  reason: string;
  count: number;
  cents: number;
}

export interface DvDoc {
  from: string;
  to: string;
  store: string;
  rows: DvRow[];
  totals: DvTotals;
  by_seller: Array<DvTotals & { seller_key: string; seller_code: string | null; seller_name: string | null }>;
  by_store: Array<DvTotals & { store_id: string; store_code: string; store_name: string }>;
  by_month: Array<DvTotals & { month: string }>;
  voids: DvDetail[];
  deletions: DvDetail[];
  void_reasons: DvReason[];
  delete_reasons: DvReason[];
}

const NO_REASON = "none";

const emptyTotals = (): DvTotals => ({
  sales_count: 0, sales_cents: 0, discount_count: 0, discount_cents: 0, discount_list_cents: 0, avg_pct: null, avg_pct_simple: null,
  voided_count: 0, voided_cents: 0, deleted_count: 0, deleted_cents: 0,
});

/** Acumulador interno: además de los totales, la suma de porcentajes para el promedio simple. */
type Acc = DvTotals & { pct_sum: number };
const emptyAcc = (): Acc => ({ ...emptyTotals(), pct_sum: 0 });

/** Precio de lista de una venta: el guardado o, sin él, total + descuento. */
export const listOf = (s: Pick<DvSale, "list_cents" | "total_cents" | "discount_cents">): number => (s.list_cents && s.list_cents > 0 ? s.list_cents : s.total_cents + s.discount_cents);

function add(a: Acc, s: DvSale): void {
  if (s.deleted_at) {
    a.deleted_count += 1;
    a.deleted_cents += s.total_cents;
    return;
  }
  if (s.status === "voided") {
    a.voided_count += 1;
    a.voided_cents += s.total_cents;
    return;
  }
  a.sales_count += 1;
  a.sales_cents += s.total_cents;
  if (s.discount_cents > 0) {
    a.discount_count += 1;
    a.discount_cents += s.discount_cents;
    a.discount_list_cents += listOf(s);
    a.pct_sum += Number(s.discount_pct) || 0;
  }
}

const r1 = (v: number) => Math.round(v * 10) / 10;

function finish(a: Acc): DvTotals {
  const { pct_sum, ...t } = a;
  return { ...t, avg_pct: a.discount_list_cents > 0 ? r1((a.discount_cents / a.discount_list_cents) * 100) : null, avg_pct_simple: a.discount_count > 0 ? r1(pct_sum / a.discount_count) : null };
}

export interface DvInput {
  from: string;
  to: string;
  store: string;
  sales: readonly DvSale[];
  stores: readonly DvStore[];
  /** Nombre del vendedor por id o por código. */
  sellerOf: (key: { id: string | null; code: string | null }) => { code: string | null; name: string | null } | undefined;
}

/** El informe completo. Puro. */
export function discountsVoidsOf(i: DvInput): DvDoc {
  const storeOf = new Map(i.stores.map((s) => [s.id, s]));
  const rows = new Map<string, { head: Omit<DvRow, keyof DvTotals>; acc: Acc }>();
  const bySeller = new Map<string, { head: { seller_key: string; seller_code: string | null; seller_name: string | null }; acc: Acc }>();
  const byStore = new Map<string, Acc>();
  const byMonth = new Map<string, Acc>();
  const total = emptyAcc();
  const voids: DvDetail[] = [];
  const deletions: DvDetail[] = [];
  const voidReasons = new Map<string, DvReason>();
  const deleteReasons = new Map<string, DvReason>();
  const bump = (m: Map<string, DvReason>, reason: string | null, cents: number) => {
    const k = (reason ?? "").trim() || NO_REASON;
    const cur = m.get(k) ?? m.set(k, { reason: k, count: 0, cents: 0 }).get(k)!;
    cur.count += 1;
    cur.cents += cents;
  };

  for (const s of i.sales) {
    const month = s.sold_on.slice(0, 7);
    const st = storeOf.get(s.establishment_id);
    const seller = i.sellerOf({ id: s.seller_id, code: s.seller_code });
    const sellerKey = s.seller_id ?? (s.seller_code ? `code:${s.seller_code}` : "none");
    const sellerHead = { seller_key: sellerKey, seller_code: seller?.code ?? s.seller_code ?? null, seller_name: seller?.name ?? null };
    const rk = `${month}|${s.establishment_id}|${sellerKey}`;
    const row = rows.get(rk) ?? rows.set(rk, { head: { month, store_id: s.establishment_id, store_code: st?.code ?? s.establishment_id, store_name: st?.name ?? s.establishment_id, ...sellerHead }, acc: emptyAcc() }).get(rk)!;
    add(row.acc, s);
    add((bySeller.get(sellerKey) ?? bySeller.set(sellerKey, { head: sellerHead, acc: emptyAcc() }).get(sellerKey)!).acc, s);
    add(byStore.get(s.establishment_id) ?? byStore.set(s.establishment_id, emptyAcc()).get(s.establishment_id)!, s);
    add(byMonth.get(month) ?? byMonth.set(month, emptyAcc()).get(month)!, s);
    add(total, s);

    const detail = (reason: string | null, note: string | null, at: string | null, by: string | null): DvDetail => ({
      sale_id: s.id, number: s.number, date: s.sold_on, store_id: s.establishment_id, store_code: st?.code ?? s.establishment_id, seller_code: sellerHead.seller_code, seller_name: sellerHead.seller_name,
      total_cents: s.total_cents, reason, note, at, by,
    });
    if (s.deleted_at) {
      deletions.push(detail(s.delete_reason, null, s.deleted_at, s.deleted_by));
      bump(deleteReasons, s.delete_reason, s.total_cents);
    } else if (s.status === "voided") {
      voids.push(detail(s.void_reason, s.void_note, s.voided_at, s.voided_by));
      bump(voidReasons, s.void_reason, s.total_cents);
    }
  }

  const cmpMonth = (a: { month: string }, b: { month: string }) => a.month.localeCompare(b.month);
  const byName = (a: { seller_name: string | null; seller_code: string | null }, b: { seller_name: string | null; seller_code: string | null }) => (a.seller_name ?? a.seller_code ?? "~").localeCompare(b.seller_name ?? b.seller_code ?? "~");
  return {
    from: i.from,
    to: i.to,
    store: i.store,
    rows: [...rows.values()].map((r) => ({ ...r.head, ...finish(r.acc) })).sort((a, b) => cmpMonth(a, b) || a.store_code.localeCompare(b.store_code) || byName(a, b)),
    totals: finish(total),
    by_seller: [...bySeller.values()].map((r) => ({ ...r.head, ...finish(r.acc) })).sort((a, b) => b.discount_cents - a.discount_cents || byName(a, b)),
    by_store: [...byStore.entries()].map(([id, a]) => ({ store_id: id, store_code: storeOf.get(id)?.code ?? id, store_name: storeOf.get(id)?.name ?? id, ...finish(a) })).sort((a, b) => a.store_code.localeCompare(b.store_code)),
    by_month: [...byMonth.entries()].map(([month, a]) => ({ month, ...finish(a) })).sort(cmpMonth),
    voids: voids.sort((a, b) => b.date.localeCompare(a.date) || a.number.localeCompare(b.number)),
    deletions: deletions.sort((a, b) => b.date.localeCompare(a.date) || a.number.localeCompare(b.number)),
    void_reasons: [...voidReasons.values()].sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    delete_reasons: [...deleteReasons.values()].sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
  };
}
