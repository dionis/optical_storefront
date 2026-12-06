/**
 * F4 · FC-2 — «Antigüedad de cuentas por cobrar»: lo que los pacientes y las aseguradoras todavía deben,
 * por tramos de días desde la venta (0–30 / 31–60 / 61–90 / +90), por tienda y consolidado.
 *
 * Solo lectura. NO crea cifras nuevas: reparte en tramos los MISMOS saldos que ya usan las demás pantallas:
 *
 *   · pacientes  = `pos_sale.balance_cents` de las ventas terminadas (`status = completed`, no borradas) con saldo > 0.
 *                  Es exactamente el predicado de `loadOpenSales` (lib/start-map.ts) → «Dinero en la calle» del
 *                  Ejecutivo, y el de «Cobros pendientes» (`GET /admin/pos/sales?pending=1`). Por eso
 *                  `patients.total_cents` ES esa cifra, al centavo (prueba: tests/receivables-aging.test.ts).
 *   · aseguradoras = `insurance_claim` en estado `pending` o `submitted` (lo que `GET /admin/pos/insurance-claims`
 *                  llama `owed`). Es dinero que debe la aseguradora, NO el paciente: va aparte y nunca se suma al
 *                  «Por cobrar» de pacientes.
 *
 * La edad de un saldo = días entre el día de la venta (en la zona horaria de la tienda) y el día de corte (`asof`,
 * hoy). Un saldo no se parte: la venta entera cae en el tramo que le toca. Código puro: no toca la base.
 */
/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Pantalla: «Antigüedad de cobros» (pestaña `receivablesaging`, GET /admin/finance/receivables-aging; ruta en
 *   api/admin/finance/receivables-aging/route.ts). Solo lectura.
 * Reglas del negocio: tramos 0–30 / 31–60 / 61–90 / +90 días desde la venta; los pacientes suman el MISMO saldo que «Cobros pendientes» y
 *   que «Dinero en la calle» del Ejecutivo (`pos_sale.balance_cents` de ventas terminadas con saldo > 0); las aseguradoras (reclamos
 *   `pending` o `submitted`) van aparte y NUNCA se suman al «Por cobrar» de pacientes.
 * Relacionados: sales-insights.ts (alcance y reparto de ventas), start-map.ts (`loadOpenSales`), tests/receivables-aging.test.ts.
 */

export const AGING_BUCKETS = ["d0_30", "d31_60", "d61_90", "d90_plus"] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];

/** Tramo de una edad en días (negativa = venta con fecha futura: cuenta como 0). */
export function bucketOfAge(days: number): AgingBucket {
  const d = Math.max(0, Math.floor(days));
  if (d <= 30) return "d0_30";
  if (d <= 60) return "d31_60";
  if (d <= 90) return "d61_90";
  return "d90_plus";
}

/** Días entre dos fechas YYYY-MM-DD (calendario, sin horas: no cambia con el horario de verano). */
export function daysBetween(fromYmd: string, toYmd: string): number {
  const t = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((t(toYmd) - t(fromYmd)) / 86_400_000);
}

/** Una venta de tienda con saldo, como la lee este informe. */
export interface AgingSale {
  id: string;
  number: string;
  establishment_id: string;
  customer_id: string | null;
  /** Día de la venta en la zona de la tienda (YYYY-MM-DD). */
  sold_on: string;
  balance_cents: number;
}

/** Una reclamación a una aseguradora, pendiente o enviada. */
export interface AgingClaim {
  id: string;
  sale_id: string;
  establishment_id: string;
  payer_name: string;
  covered_cents: number;
  /** Día en que se registró la reclamación (YYYY-MM-DD, zona de la tienda). */
  created_on: string;
}

export interface AgingStore {
  id: string;
  code: string;
  name: string;
}

export type BucketCell = { cents: number; count: number };
export type Buckets = Record<AgingBucket, BucketCell>;

export interface AgingGroup {
  total_cents: number;
  /** Ventas (pacientes) o reclamaciones (aseguradoras). */
  count: number;
  buckets: Buckets;
}

export interface AgingRow extends AgingGroup {
  /** Clave estable: id del cliente o nombre de la aseguradora; «none» = venta sin paciente. */
  key: string;
  name: string | null;
  phone: string | null;
  /** Edad, en días, de lo más antiguo que debe. */
  oldest_days: number;
  /** Números de venta (pacientes) — para abrirlos desde el informe. */
  numbers: string[];
  /** Tiendas en las que debe. */
  store_ids: string[];
}

export interface AgingStoreRow extends AgingGroup {
  store_id: string;
  code: string;
  name: string;
}

export interface AgingSection extends AgingGroup {
  by_store: AgingStoreRow[];
  rows: AgingRow[];
}

export interface AgingDoc {
  asof: string;
  store: string;
  /** Intervalos del informe, en días, para rotular las columnas. */
  buckets: ReadonlyArray<{ key: AgingBucket; from: number; to: number | null }>;
  patients: AgingSection;
  /** null = quien pide no gestiona reclamaciones a aseguradoras. */
  insurers: AgingSection | null;
}

export const BUCKET_RANGES: ReadonlyArray<{ key: AgingBucket; from: number; to: number | null }> = [
  { key: "d0_30", from: 0, to: 30 },
  { key: "d31_60", from: 31, to: 60 },
  { key: "d61_90", from: 61, to: 90 },
  { key: "d90_plus", from: 91, to: null },
];

const emptyBuckets = (): Buckets => ({ d0_30: { cents: 0, count: 0 }, d31_60: { cents: 0, count: 0 }, d61_90: { cents: 0, count: 0 }, d90_plus: { cents: 0, count: 0 } });
const emptyGroup = (): AgingGroup => ({ total_cents: 0, count: 0, buckets: emptyBuckets() });

function put(g: AgingGroup, bucket: AgingBucket, cents: number): void {
  g.total_cents += cents;
  g.count += 1;
  g.buckets[bucket].cents += cents;
  g.buckets[bucket].count += 1;
}

interface Entry {
  key: string;
  name: string | null;
  phone: string | null;
  store_id: string;
  cents: number;
  days: number;
  number: string | null;
}

/** Reparte las entradas por tramo, por tienda y por persona/aseguradora. */
function sectionOf(entries: readonly Entry[], stores: readonly AgingStore[]): AgingSection {
  const total = emptyGroup();
  const byStore = new Map<string, AgingGroup>();
  const byKey = new Map<string, AgingRow>();
  for (const e of entries) {
    const bucket = bucketOfAge(e.days);
    put(total, bucket, e.cents);
    const s = byStore.get(e.store_id) ?? byStore.set(e.store_id, emptyGroup()).get(e.store_id)!;
    put(s, bucket, e.cents);
    const row =
      byKey.get(e.key) ??
      byKey
        .set(e.key, { ...emptyGroup(), key: e.key, name: e.name, phone: e.phone, oldest_days: 0, numbers: [], store_ids: [] })
        .get(e.key)!;
    put(row, bucket, e.cents);
    row.oldest_days = Math.max(row.oldest_days, Math.max(0, e.days));
    if (e.number && !row.numbers.includes(e.number)) row.numbers.push(e.number);
    if (!row.store_ids.includes(e.store_id)) row.store_ids.push(e.store_id);
  }
  const storeName = new Map(stores.map((s) => [s.id, s]));
  return {
    ...total,
    by_store: [...byStore.entries()]
      .map(([id, g]) => ({ ...g, store_id: id, code: storeName.get(id)?.code ?? id, name: storeName.get(id)?.name ?? id }))
      .sort((a, b) => b.total_cents - a.total_cents || a.code.localeCompare(b.code)),
    rows: [...byKey.values()].sort((a, b) => b.total_cents - a.total_cents || b.oldest_days - a.oldest_days || (a.name ?? "").localeCompare(b.name ?? "")),
  };
}

export interface AgingInput {
  /** Día de corte (YYYY-MM-DD, hoy en la zona de la tienda). */
  asof: string;
  store: string;
  stores: readonly AgingStore[];
  sales: readonly AgingSale[];
  /** Quien no gestiona aseguradoras pasa `null`: el informe no las incluye. */
  claims: readonly AgingClaim[] | null;
  /** Nombre y teléfono del paciente (de la tabla de clientes). */
  contactOf: (customerId: string) => { name: string | null; phone: string | null } | undefined;
}

/** El informe completo. Puro. */
export function receivablesAgingOf(i: AgingInput): AgingDoc {
  const patients = sectionOf(
    i.sales
      .filter((s) => s.balance_cents > 0)
      .map((s) => {
        const c = s.customer_id ? i.contactOf(s.customer_id) : undefined;
        return { key: s.customer_id ?? "none", name: c?.name ?? null, phone: c?.phone ?? null, store_id: s.establishment_id, cents: s.balance_cents, days: daysBetween(s.sold_on, i.asof), number: s.number };
      }),
    i.stores
  );
  const insurers = i.claims
    ? sectionOf(
        i.claims
          .filter((c) => c.covered_cents > 0)
          .map((c) => ({ key: c.payer_name.trim().toLowerCase(), name: c.payer_name, phone: null, store_id: c.establishment_id, cents: c.covered_cents, days: daysBetween(c.created_on, i.asof), number: null })),
        i.stores
      )
    : null;
  return { asof: i.asof, store: i.store, buckets: BUCKET_RANGES, patients, insurers };
}
