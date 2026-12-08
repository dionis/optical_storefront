/**
 * F4 · FC-8 — «Libro diario» del período: cada importe del estado de resultados, en una línea con su fecha, su cuenta
 * (plan fijo 4100 … 7900 de `store-accounts.ts`), su tienda y su referencia (nº de venta o nombre del costo).
 *
 * Solo lectura y sin cifras nuevas. Cada línea sale de lo MISMO que ya suma el estado mensual:
 *   · cuentas por venta (4100 ventas netas, 5100–5900 costo de lo vendido, 6100 comisión de vendedores, 6200 comisión de
 *     tarjeta, 6300 reglas de porcentaje): una línea por venta y cuenta, con la fecha de la venta y su número;
 *   · cuentas por partida (6900 variables a mano y 7100–7900 gastos fijos): una línea por costo y mes, con fecha de fin de mes
 *     (devengo) y el nombre del costo.
 * Si las líneas de una cuenta no suman el importe de la cuenta en esa tienda y mes (el propio detalle por venta puede no
 * cuadrar, ver `sales_reconciles` en `/admin/store-costs/accounts/:code`), se añade UNA línea «Ajuste de cuadre» por la
 * diferencia, marcada `kind: "adjustment"`: nunca se fuerza ni se oculta, y así el total SIEMPRE es el del estado.
 *
 * Qué es y qué no es: es el libro de las cuentas de RESULTADOS (ingresos, costos, gastos), de un solo lado: ventas y
 * ajustes de ingreso al HABER, costos y gastos al DEBE. No es partida doble (no hay caja, bancos, cuentas por cobrar ni
 * patrimonio: el sistema no los lleva). `result = Σ haber − Σ debe` es el «Resultado» del estado, al centavo.
 *
 * Código puro (el cargador está en la ruta). Dinero en dólares con dos decimales, como el resto de /admin/store-costs.
 */
/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Pantalla: «Libro diario» (pestaña `journal`; GET /admin/store-costs/journal, privilegio costs.view o costs.manage).
 * Reglas del negocio: partida simple de cuentas de RESULTADOS; Haber − Debe = resultado del mes, igual al Estado mensual. Si las líneas de
 *   una cuenta no suman su importe, se añade UNA línea «Ajuste de cuadre» (`kind: "adjustment"`): nunca se fuerza ni se oculta.
 * Relacionados: store-accounts.ts (plan de cuentas), store-month-statement.ts, tests/journal.test.ts.
 */
import type { OrderAcct } from "./financial-statement";
import { lastDayOf } from "./financial-statement";
import { PosError } from "./pos-data";
import { CHART, accountCents, cellDoc, saleAmount, FIXED_CODES } from "./store-accounts";
import type { StoreMonthStatement } from "./store-month-statement";
import type { PeriodData } from "./store-period";

export type JournalKind = "sale" | "item" | "adjustment";

export interface JournalLine {
  date: string;
  code: number;
  account_es: string;
  account_en: string;
  section: "income" | "cogs" | "variable" | "fixed";
  store_id: string;
  store_code: string;
  store_name: string;
  kind: JournalKind;
  /** Nº de venta (`Op2-000147`), id de pedido web, o nombre del costo. */
  ref: string;
  /** Id de la venta o pedido (`sale_id` / `order_id`) o del costo, para enlazar. */
  ref_id: string | null;
  description: string | null;
  debit: number;
  credit: number;
  /** Efecto en el resultado: haber − debe (ingreso +, costo −). */
  signed: number;
}

export interface JournalTotals {
  debit: number;
  credit: number;
  result: number;
}

export interface JournalDoc {
  meta: { from: string; to: string; months: number; store_id: string; consolidated: boolean; currency: string };
  lines: JournalLine[];
  by_account: Array<{ code: number; es: string; en: string; section: JournalLine["section"]; debit: number; credit: number; lines: number }>;
  totals: JournalTotals;
  /** Lo que dice el estado mensual para el mismo período, y la comparación línea por línea de la cuadratura. */
  statement: { net_sales: number; cogs: number; variable: number; fixed: number; result: number };
  checks: Array<{ id: string; journal: number; statement: number; diff: number }>;
  ok_reconciles: boolean;
  adjustments: number;
  balanced: "single_entry";
}

const c100 = (v: number) => Math.round(v * 100);
const d = (cents: number) => Math.round(cents) / 100;

/** Cómo se rotula una venta o un pedido web: su número o, sin él, su id. */
export interface RefResolver {
  sale: (saleId: string) => string | undefined;
  order: (orderId: string) => string | undefined;
}

export interface JournalInput {
  P: PeriodData;
  statement: StoreMonthStatement;
  refs: RefResolver;
  /** Tope de líneas (protege la memoria); pasarlo = `journal_too_large` (413). */
  maxLines?: number;
}

/** Los ids de pedido que el libro mostrará (para pedir su número en una sola consulta). Puro. */
export function journalSaleRefs(P: PeriodData): { saleIds: string[]; orderIds: string[] } {
  const saleIds = new Set<string>();
  const orderIds = new Set<string>();
  for (const s of P.stores) for (const m of P.months) for (const [orderId, o] of Object.entries(P.ent(s.id, m)?.orders ?? {})) { if (o.sale_id) saleIds.add(o.sale_id); else orderIds.add(orderId); }
  return { saleIds: [...saleIds], orderIds: [...orderIds] };
}

const SECTION_OF = new Map(CHART.map((a) => [a.code, a.section] as const));
const NAME_OF = new Map(CHART.map((a) => [a.code, { es: a.es, en: a.en }] as const));
/** Cuentas que salen de cada venta. */
const SALE_CODES = CHART.filter((a) => a.section === "income" || a.section === "cogs" || [6100, 6200, 6300].includes(a.code)).map((a) => a.code);

export function journalOf(i: JournalInput): JournalDoc {
  const { P, statement, refs } = i;
  const max = i.maxLines ?? 60_000;
  const lines: JournalLine[] = [];
  let adjustments = 0;
  const push = (l: Omit<JournalLine, "account_es" | "account_en" | "section" | "debit" | "credit" | "signed"> & { cents: number }): void => {
    if (!l.cents) return;
    const section = SECTION_OF.get(l.code) ?? "fixed";
    const names = NAME_OF.get(l.code) ?? { es: String(l.code), en: String(l.code) };
    // Ingreso: el importe va al haber (si fuera negativo, al debe). Costos y gastos: al debe (si fueran negativos, al haber).
    const credit = section === "income" ? Math.max(l.cents, 0) : Math.max(-l.cents, 0);
    const debit = section === "income" ? Math.max(-l.cents, 0) : Math.max(l.cents, 0);
    const { cents: _c, ...rest } = l;
    lines.push({ ...rest, account_es: names.es, account_en: names.en, section, debit: d(debit), credit: d(credit), signed: d(credit - debit) });
    if (lines.length > max) throw new PosError("journal_too_large", 413);
  };

  for (const store of P.stores) {
    for (const month of P.months) {
      const doc = cellDoc(P, store, month);
      const totals = accountCents(doc);
      const orders = Object.entries(P.ent(store.id, month)?.orders ?? {}) as Array<[string, OrderAcct]>;
      const base = { store_id: store.id, store_code: store.code, store_name: store.name };
      const monthEnd = lastDayOf(month);
      const taken = new Map<number, number>();
      const take = (code: number, cents: number) => taken.set(code, (taken.get(code) ?? 0) + cents);

      // ── cuentas por venta ──
      for (const [orderId, o] of orders) {
        for (const code of SALE_CODES) {
          const cents = saleAmount(code, o);
          if (!cents) continue;
          take(code, cents);
          const ref = (o.sale_id ? refs.sale(o.sale_id) : refs.order(orderId)) ?? o.sale_id ?? orderId;
          push({ ...base, date: o.date, code, kind: "sale", ref, ref_id: o.sale_id ?? orderId, description: null, cents });
        }
      }
      // ── cuentas por partida: una línea por costo y mes ──
      for (const g of doc.fixed.groups) {
        const code = FIXED_CODES[g.category] ?? 7900;
        for (const it of g.items) {
          const cents = c100(it.amount);
          if (!cents) continue;
          take(code, cents);
          push({ ...base, date: monthEnd, code, kind: "item", ref: it.description || it.item_id, ref_id: it.item_id, description: it.vendor ?? null, cents });
        }
      }
      for (const l of doc.variable.lines) {
        if (l.key !== "manual") continue;
        for (const it of l.items ?? []) {
          const cents = c100(it.amount);
          if (!cents) continue;
          take(6900, cents);
          push({ ...base, date: monthEnd, code: 6900, kind: "item", ref: it.description || it.item_id, ref_id: it.item_id, description: it.vendor ?? null, cents });
        }
      }
      // ── lo que las líneas no alcanzan a explicar: una línea de ajuste por cuenta (nunca se oculta) ──
      for (const [code, v] of totals) {
        const diff = v.accrued - (taken.get(code) ?? 0);
        if (diff === 0) continue;
        adjustments += 1;
        push({ ...base, date: monthEnd, code, kind: "adjustment", ref: "ADJ", ref_id: null, description: null, cents: diff });
      }
    }
  }

  lines.sort((a, b) => a.date.localeCompare(b.date) || a.code - b.code || a.store_code.localeCompare(b.store_code) || a.ref.localeCompare(b.ref));

  const acc = new Map<number, { debit: number; credit: number; lines: number }>();
  let debit = 0;
  let credit = 0;
  for (const l of lines) {
    const a = acc.get(l.code) ?? acc.set(l.code, { debit: 0, credit: 0, lines: 0 }).get(l.code)!;
    a.debit += c100(l.debit);
    a.credit += c100(l.credit);
    a.lines += 1;
    debit += c100(l.debit);
    credit += c100(l.credit);
  }
  const sec = (s: JournalLine["section"]) => lines.filter((l) => l.section === s).reduce((n, l) => n + c100(l.signed), 0);
  const income = sec("income");
  const cogs = -sec("cogs");
  const variable = -sec("variable");
  const fixed = -sec("fixed");
  const st = {
    net_sales: c100(statement.income.net.amount), cogs: c100(statement.cogs.total.amount), variable: c100(statement.variable.total.amount),
    fixed: c100(statement.fixed.total.amount), result: c100(statement.result.amount),
  };
  const checks = [
    { id: "income", journal: income, statement: st.net_sales },
    { id: "cogs", journal: cogs, statement: st.cogs },
    { id: "variable", journal: variable, statement: st.variable },
    { id: "fixed", journal: fixed, statement: st.fixed },
    { id: "result", journal: credit - debit, statement: st.result },
  ].map((x) => ({ id: x.id, journal: d(x.journal), statement: d(x.statement), diff: d(x.journal - x.statement) }));

  return {
    meta: { from: P.from, to: P.to, months: P.months.length, store_id: P.consolidated ? "all" : P.stores[0]?.id ?? "", consolidated: P.consolidated, currency: statement.meta.currency },
    lines,
    by_account: [...acc.entries()].sort((a, b) => a[0] - b[0]).map(([code, v]) => ({ code, es: NAME_OF.get(code)?.es ?? String(code), en: NAME_OF.get(code)?.en ?? String(code), section: SECTION_OF.get(code) ?? "fixed", debit: d(v.debit), credit: d(v.credit), lines: v.lines })),
    totals: { debit: d(debit), credit: d(credit), result: d(credit - debit) },
    statement: { net_sales: d(st.net_sales), cogs: d(st.cogs), variable: d(st.variable), fixed: d(st.fixed), result: d(st.result) },
    checks,
    ok_reconciles: checks.every((c) => c.diff === 0),
    adjustments,
    balanced: "single_entry",
  };
}
