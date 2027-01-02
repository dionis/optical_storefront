import { knex } from "@mikro-orm/knex";
import type { CostRule } from "../src/lib/costing";
import { ledgerOf, type LedgerFact, type LedgerItem, type LoadedLedger } from "../src/lib/financial-statement";
import { emptyLateEntries, lateCandidatesQuery, lateEntriesOf, loadLateEntries, LATE_ITEMS_MAX, withLateCorrections, type LateSaleInput } from "../src/lib/late-entries";
import { zonedInstant } from "../src/lib/sale-date";
import { statementOfPeriod, storeStatement } from "../src/lib/store-month-statement";
import * as period from "../src/lib/store-period";

/**
 * F10 · «Entradas posteriores al mes». Los meses NO se congelan (dueño, 6-dic-2026): esto es solo el rastro de las ventas
 * que entraron a un mes DESPUÉS de que terminó, en hora de la tienda (America/Chicago). Aquí se fija: la regla pura, la
 * frontera de medianoche de Texas (horario de invierno y de verano), el consolidado = suma de tiendas, el SQL, y que el
 * campo NO cambia ninguna cifra del estado.
 */
const TZ = "America/Chicago";
const at = (date: string, time: string) => zonedInstant(date, time, TZ);
let n = 0;
const sale = (o: { sold: [string, string]; rec: [string, string] | null; voided?: boolean; gross?: number; net?: number; by?: string | null; note?: string | null; money_on?: "sale" | "today" }): LateSaleInput => {
  n += 1;
  return {
    sale_id: `poss_${n}`, number: `Op2-${String(n).padStart(6, "0")}`, display_id: 100 + n, sold_at: at(...o.sold),
    backdate: o.rec ? { recorded_at: at(...o.rec).toISOString(), by: o.by ?? null, money_on: o.money_on ?? "sale", note: o.note ?? null } : null,
    voided: o.voided === true, gross_cents: o.gross ?? 10000, net_cents: o.net ?? 9000,
  };
};
const run = (rows: LateSaleInput[], from = "2026-11", to = "2026-11", extra: { names?: Map<string, string>; limit?: number } = {}) => lateEntriesOf(rows, { from, to, tz: TZ, ...extra });

describe("F10 · la regla de «tardía»", () => {
  it("un mes sin entradas tardías: todo en cero y sin filas", () => {
    expect(run([])).toEqual(emptyLateEntries());
    expect(run([sale({ sold: ["2026-11-10", "12:00"], rec: null })])).toEqual(emptyLateEntries()); // sin backdate: se registró el mismo día
  });

  it("una venta atrasada DENTRO del mismo mes no cuenta (se escribió el 20 con fecha del 5, ambos en noviembre)", () => {
    expect(run([sale({ sold: ["2026-11-05", "12:00"], rec: ["2026-11-20", "10:00"] })]).count).toBe(0);
    // y la registrada el último día del mes, tampoco
    expect(run([sale({ sold: ["2026-11-05", "12:00"], rec: ["2026-11-30", "23:59"] })]).count).toBe(0);
  });

  it("una venta registrada el mes siguiente SÍ cuenta, con quién, cuándo, días y nota", () => {
    const names = new Map([["user_1", "Daniela Ruiz"]]);
    const r = run([sale({ sold: ["2026-11-14", "12:00"], rec: ["2026-12-03", "09:30"], by: "user_1", note: "Venta en papel", money_on: "today", gross: 25000, net: 23000 })], "2026-11", "2026-11", { names });
    expect(r.count).toBe(1);
    expect(r.gross_cents).toBe(25000);
    expect(r.net_cents).toBe(23000);
    expect(r.voided_count).toBe(0);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ sold_date_local: "2026-11-14", recorded_date_local: "2026-12-03", days_late: 3, recorded_by_name: "Daniela Ruiz", money_on: "today", note: "Venta en papel", voided: false });
    expect(r.items[0].display_id).toBeGreaterThan(100);
  });

  it("days_late cuenta desde el último día del mes (30 nov → 1 dic = 1; febrero bisiesto y no bisiesto)", () => {
    expect(run([sale({ sold: ["2026-11-02", "12:00"], rec: ["2026-12-01", "08:00"] })]).items[0].days_late).toBe(1);
    expect(run([sale({ sold: ["2028-02-02", "12:00"], rec: ["2028-03-01", "08:00"] })], "2028-02", "2028-02").items[0].days_late).toBe(1);
    expect(run([sale({ sold: ["2026-10-31", "12:00"], rec: ["2027-01-15", "08:00"] })], "2026-10", "2026-10").items[0].days_late).toBe(76);
  });

  it("anulada: se lista con voided=true y no suma ni al conteo ni a los importes", () => {
    const r = run([
      sale({ sold: ["2026-11-14", "12:00"], rec: ["2026-12-03", "09:30"], gross: 10000, net: 9000 }),
      sale({ sold: ["2026-11-15", "12:00"], rec: ["2026-12-04", "09:30"], gross: 7000, net: 6500, voided: true }),
    ]);
    expect(r.count).toBe(1);
    expect(r.voided_count).toBe(1);
    expect(r.gross_cents).toBe(10000);
    expect(r.net_cents).toBe(9000);
    expect(r.items.map((i) => i.voided)).toEqual([true, false]); // la más reciente primero
  });

  it("solo entra el mes pedido: las ventas de otros meses y las de un rango se separan por SU mes", () => {
    const rows = [
      sale({ sold: ["2026-10-20", "12:00"], rec: ["2026-12-01", "10:00"] }), // octubre
      sale({ sold: ["2026-11-20", "12:00"], rec: ["2026-12-01", "10:00"] }), // noviembre
      sale({ sold: ["2026-12-02", "12:00"], rec: ["2026-12-04", "10:00"] }), // diciembre, mismo mes: no
    ];
    expect(run(rows, "2026-11", "2026-11").count).toBe(1);
    expect(run(rows, "2026-10", "2026-11").count).toBe(2);
    expect(run(rows, "2026-10", "2026-12").count).toBe(2);
    expect(run(rows, "2026-09", "2026-09").count).toBe(0);
  });

  it("orden: la registrada más recientemente primero; items se corta en 200 pero count y totales son del conjunto completo", () => {
    const rows = Array.from({ length: 205 }, (_, i) => sale({ sold: ["2026-11-10", "12:00"], rec: ["2026-12-01", `${String(Math.floor(i / 60) + 1).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`], gross: 100, net: 90 }));
    const r = run(rows);
    expect(LATE_ITEMS_MAX).toBe(200);
    expect(r.items).toHaveLength(200);
    expect(r.count).toBe(205);
    expect(r.gross_cents).toBe(205 * 100);
    expect(r.net_cents).toBe(205 * 90);
    const recs = r.items.map((i) => i.recorded_at);
    expect([...recs].sort().reverse()).toEqual(recs);
  });
});

describe("F10 · frontera de medianoche de Texas (no la de UTC)", () => {
  // Horario de invierno (CST, UTC−6): 30 nov 23:30 = 1 dic 05:30Z; 1 dic 00:30 = 06:30Z.
  it("invierno: registrada el 30-nov 23:30 NO es tardía; el 1-dic 00:30 SÍ lo es", () => {
    const before = sale({ sold: ["2026-11-10", "12:00"], rec: ["2026-11-30", "23:30"] });
    const after = sale({ sold: ["2026-11-10", "12:00"], rec: ["2026-12-01", "00:30"] });
    expect(new Date(before.backdate!.recorded_at!).toISOString()).toBe("2026-12-01T05:30:00.000Z"); // en UTC ya era diciembre
    expect(run([before]).count).toBe(0);
    expect(run([after]).count).toBe(1);
    expect(run([after]).items[0]).toMatchObject({ recorded_date_local: "2026-12-01", days_late: 1 });
  });

  // Horario de verano (CDT, UTC−5): 30 jun 23:30 = 1 jul 04:30Z; 1 jul 00:30 = 05:30Z.
  it("verano: registrada el 30-jun 23:30 NO es tardía; el 1-jul 00:30 SÍ lo es", () => {
    const before = sale({ sold: ["2026-06-10", "12:00"], rec: ["2026-06-30", "23:30"] });
    const after = sale({ sold: ["2026-06-10", "12:00"], rec: ["2026-07-01", "00:30"] });
    expect(new Date(before.backdate!.recorded_at!).toISOString()).toBe("2026-07-01T04:30:00.000Z");
    expect(run([before], "2026-06", "2026-06").count).toBe(0);
    expect(run([after], "2026-06", "2026-06").count).toBe(1);
  });

  it("el mes de la VENTA también se corta en Texas: una venta del 30-nov 23:30 es de noviembre aunque en UTC sea 1-dic", () => {
    const s = sale({ sold: ["2026-11-30", "23:30"], rec: ["2026-12-02", "10:00"] });
    expect(new Date(s.sold_at).toISOString()).toBe("2026-12-01T05:30:00.000Z");
    expect(run([s], "2026-11", "2026-11").count).toBe(1);
    expect(run([s], "2026-12", "2026-12").count).toBe(0);
  });

  it("el día del cambio de hora (8-mar y 1-nov de 2026) la regla sigue igual", () => {
    // Domingo 1-nov-2026: se atrasa el reloj. Una venta del 31-oct registrada el 1-nov 00:30 es tardía para octubre.
    const s = sale({ sold: ["2026-10-31", "12:00"], rec: ["2026-11-01", "00:30"] });
    expect(run([s], "2026-10", "2026-10").count).toBe(1);
    const same = sale({ sold: ["2026-11-01", "12:00"], rec: ["2026-11-01", "23:30"] });
    expect(run([same], "2026-11", "2026-11").count).toBe(0);
  });
});

describe("F10 · consolidado = suma de tiendas", () => {
  it("la regla aplicada a la unión es igual a la suma de aplicarla a cada tienda", () => {
    const storeA = [
      sale({ sold: ["2026-11-03", "12:00"], rec: ["2026-12-02", "10:00"], gross: 12000, net: 11000 }),
      sale({ sold: ["2026-11-04", "12:00"], rec: ["2026-11-10", "10:00"], gross: 5000, net: 4500 }),
      sale({ sold: ["2026-11-05", "12:00"], rec: ["2026-12-05", "10:00"], gross: 3000, net: 2800, voided: true }),
    ];
    const storeB = [
      sale({ sold: ["2026-11-21", "12:00"], rec: ["2027-01-02", "10:00"], gross: 40000, net: 37000 }),
      sale({ sold: ["2026-11-22", "12:00"], rec: ["2026-12-01", "00:30"], gross: 8000, net: 7300 }),
    ];
    const a = run(storeA), b = run(storeB), all = run([...storeA, ...storeB]);
    expect(all.count).toBe(a.count + b.count);
    expect(all.gross_cents).toBe(a.gross_cents + b.gross_cents);
    expect(all.net_cents).toBe(a.net_cents + b.net_cents);
    expect(all.voided_count).toBe(a.voided_count + b.voided_count);
    expect(all.items.map((i) => i.sale_id).sort()).toEqual([...a.items, ...b.items].map((i) => i.sale_id).sort());
  });
});

// ── El cargador: qué pide a la base y cómo arma la respuesta (sin base real: pg simulado) ──
type Call = [string, string, unknown[]];
function fakePg(tables: Record<string, Array<Record<string, unknown>>>) {
  const calls: Call[] = [];
  const builder = (table: string): unknown => {
    const rows = () => Promise.resolve(tables[table] ?? []);
    const b: unknown = new Proxy(function noop() { /* builder */ }, {
      get(_t, prop: string) {
        if (prop === "then") return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => rows().then(res, rej);
        if (prop === "catch") return (f: (e: unknown) => unknown) => rows().catch(f);
        return (...args: unknown[]) => { calls.push([table, prop, args]); return b; };
      },
    });
    return b;
  };
  const pg = ((t: string) => builder(t.split(" as ")[0])) as unknown as Record<string, unknown>;
  pg.raw = (...a: unknown[]) => ({ raw: a });
  return { pg, calls };
}
const containerOf = (pg: unknown) => ({ resolve: (key: string) => { if (key === "__pg_connection__") return pg; throw new Error("no module " + key); } }) as never;

describe("F10 · loadLateEntries (pg simulado)", () => {
  it("pide solo las ventas con backdate de las tiendas en vista, une cifras de sale_fact y nombres, y excluye las del mes ya cerrado en su propio mes", async () => {
    const mk = (id: string, sold: [string, string], rec: [string, string], extra: Record<string, unknown> = {}) => ({
      id, number: `Op2-${id}`, order_id: `order_${id}`, status: "completed", total_cents: 9999, created_at: at(...sold),
      backdate: { recorded_at: at(...rec).toISOString(), by: "user_1", money_on: "sale", note: "papel" }, ...extra,
    });
    const { pg, calls } = fakePg({
      pos_sale: [mk("s1", ["2026-11-14", "12:00"], ["2026-12-03", "10:00"]), mk("s2", ["2026-11-14", "12:00"], ["2026-11-20", "10:00"]), mk("s3", ["2026-11-16", "12:00"], ["2026-12-08", "10:00"], { status: "voided" })],
      sale_fact: [{ sale_id: "s1", total: "25000", tax: "2000" }],
      order: [{ id: "order_s1", display_id: 321 }],
      user: [{ id: "user_1", first_name: "Daniela", last_name: "Ruiz" }],
    });
    const r = await loadLateEntries(containerOf(pg), { from: "2026-11", to: "2026-11", storeIds: ["est_a", "est_b"] });
    expect(r.count).toBe(1);
    expect(r.gross_cents).toBe(25000);
    expect(r.net_cents).toBe(23000);
    expect(r.voided_count).toBe(1);
    const s1 = r.items.find((i) => i.sale_id === "s1")!;
    expect(s1).toMatchObject({ display_id: 321, recorded_by_name: "Daniela Ruiz", note: "papel" });
    // la anulada no tiene cifras en sale_fact: toma el total del mostrador, pero no suma
    expect(r.items.find((i) => i.sale_id === "s3")).toMatchObject({ voided: true, gross_cents: 9999 });
    expect(calls.some(([t, m, a]) => t === "pos_sale" && m === "whereIn" && a[0] === "s.establishment_id" && JSON.stringify(a[1]) === JSON.stringify(["est_a", "est_b"]))).toBe(true);
    expect(calls.some(([t, m, a]) => t === "pos_sale" && m === "whereNotNull" && a[0] === "s.backdate")).toBe(true);
    expect(calls.some(([t, m, a]) => t === "pos_sale" && m === "whereNull" && a[0] === "s.deleted_at")).toBe(true);
  });

  it("sin candidatas devuelve vacío sin más consultas", async () => {
    const { pg, calls } = fakePg({ pos_sale: [] });
    expect(await loadLateEntries(containerOf(pg), { from: "2026-11", to: "2026-11", storeIds: ["est_a"] })).toEqual(emptyLateEntries());
    expect(calls.every(([t]) => t === "pos_sale")).toBe(true);
  });

  it("el SQL de las candidatas es el esperado (sin ejecutar nada)", () => {
    const pg = knex({ client: "pg" });
    const { sql, bindings } = lateCandidatesQuery(pg as never, { from: "2026-11", to: "2026-11", storeIds: ["est_a", "est_b"] }).toSQL();
    expect(sql).toContain('from "pos_sale" as "s"');
    expect(sql).toContain('"s"."deleted_at" is null');
    expect(sql).toContain('"s"."backdate" is not null');
    expect(sql).toContain('"s"."establishment_id" in (?, ?)');
    expect(sql).toContain('"s"."created_at" >= ?');
    expect(bindings.slice(0, 2)).toEqual(["est_a", "est_b"]);
    // la ventana se ensancha 2 días antes y 3 después del mes (el corte exacto lo hace la regla, en hora de Texas)
    expect((bindings[2] as Date).toISOString()).toBe("2026-10-30T00:00:00.000Z");
    expect((bindings[3] as Date).toISOString()).toBe("2026-12-03T00:00:00.000Z");
    void pg.destroy();
  });
});

// ── B4: el campo es informativo; ninguna cifra del estado cambia ──
const A = "est_a";
const B = "est_b";
const rule = (kind: CostRule["kind"], match_key: string, amount: number, label = match_key): CostRule => ({ kind, match_key, label, amount, unit: "fixed", active: true, sort_order: 0 });
const RULES: CostRule[] = [rule("frame_brand", "flexure", 20, "Montura Flexure"), rule("lens_design", "sv", 10, "Lente visión sencilla")];
const fact = (o: Partial<LedgerFact> & { order_id: string }): LedgerFact => ({
  channel: "pos", establishment_id: A, sale_id: o.order_id, seller_id: null, seller_code: null, product_id: "p1", sku: "FX1", qty: 1, total_cents: 20000, tax_cents: 0,
  lens_design: "sv", lens_material: null, lens_photo: null, lens_ar: null, lens_finish: null, sold_date_local: "2026-11-05", category: "frame", ...o,
});
const FACTS: LedgerFact[] = [fact({ order_id: "a1" }), fact({ order_id: "b1", establishment_id: B, sold_date_local: "2026-11-09", total_cents: 50000 })];
const ITEMS = [{ id: "cst_1", establishment_id: A, kind: "fixed", amount_cents: 250000, frequency: "monthly", amortize_months: null, starts_on: "2026-01-01", ends_on: null, allocation: null, description: "Renta A", vendor: null, category: "rent", tax_category: null, active: true, per_sale: false }] as unknown as LedgerItem[];
const STORES = [A, B];
const rows = STORES.map((id) => ({ id, code: id.toUpperCase(), name: id, kind: "own" }));
const loadedOf = (months: string[]): LoadedLedger => {
  const ledger = ledgerOf({ months, facts: FACTS, pays: [], rules: RULES, toggles: [], items: ITEMS, brandOf: () => "flexure", pctOf: () => null, storeIds: STORES, activeStoreIds: STORES, tz: "UTC", web: false, feeBySale: new Map(), collectOrders: false } as never);
  return { ledger, shownStores: rows, stores: rows, rules: RULES, items: ITEMS, toggles: [], activeStoreIds: STORES, netByMonthStore: new Map(ledger.map((l) => [l.month, new Map([...l.entities].map(([id, e]) => [id, e.net_sales]))])) } as unknown as LoadedLedger;
};

describe("F10 · B4: late_entries no cambia ninguna cifra del estado", () => {
  afterEach(() => jest.restoreAllMocks());

  const lateSale = (id: string, sold: string, rec: string, by = "user_1") => ({ id, number: `Op-${id}`, order_id: `order_${id}`, status: "completed", total_cents: 20000, created_at: at(sold, "12:00"), backdate: { recorded_at: at(rec, "10:00").toISOString(), by, money_on: "sale", note: null } });

  it("el estado de un mes con y sin entradas tardías es IDÉNTICO fuera del campo late_entries, y el campo trae lo esperado", async () => {
    const span = period.spanOf({ store: "all", from: "2026-11", to: "2026-11", scopeIds: null });
    const P = period.periodFromLedger(loadedOf([...span.prevMonths, ...span.months]), span);
    jest.spyOn(period, "loadPeriod").mockResolvedValue(P);
    const without = statementOfPeriod(P);

    const { pg } = fakePg({ pos_sale: [lateSale("s1", "2026-11-05", "2026-12-02")], sale_fact: [{ sale_id: "s1", total: "20000", tax: "0" }], order: [{ id: "order_s1", display_id: 7 }], user: [{ id: "user_1", first_name: "Ana", last_name: "Lugo" }] });
    const withLate = await storeStatement(containerOf(pg), { store: "all", from: "2026-11", to: "2026-11", scopeIds: null });
    const { late_entries: late, ...rest } = withLate;
    expect(late).toMatchObject({ count: 1, gross_cents: 20000, net_cents: 20000 });
    // generated_at es la hora de la llamada: se compara todo lo demás
    const strip = (d: typeof without) => ({ ...d, meta: { ...d.meta, generated_at: "", generated_local: "" } });
    expect(strip(rest as typeof without)).toEqual(strip(without));
    expect(rest.ok_reconciles).toBe(true);
    expect(rest.reconciliation).toEqual(without.reconciliation);

    // sin entradas tardías: mismo documento y un campo vacío, no ausente
    const { pg: pg0 } = fakePg({ pos_sale: [] });
    const none = await storeStatement(containerOf(pg0), { store: "all", from: "2026-11", to: "2026-11", scopeIds: null });
    expect(none.late_entries).toEqual(emptyLateEntries());
    expect(strip({ ...none, late_entries: undefined } as typeof without)).toEqual(strip(without));
  });

  it("si la lectura del rastro falla, el estado sale igual y late_entries es null (no un «sin entradas» falso)", async () => {
    const span = period.spanOf({ store: "all", from: "2026-11", to: "2026-11", scopeIds: null });
    const P = period.periodFromLedger(loadedOf([...span.prevMonths, ...span.months]), span);
    jest.spyOn(period, "loadPeriod").mockResolvedValue(P);
    const broken = { resolve: () => { throw new Error("db down"); } } as never;
    const doc = await storeStatement(broken, { store: "all", from: "2026-11", to: "2026-11", scopeIds: null });
    expect(doc.late_entries).toBeNull();
    expect(doc.ok_reconciles).toBe(true);
  });
});

describe("F27 · corrections of articles made in a later month", () => {
  const rows = [
    { sale_id: "s1", number: "Op1-1", sold_at: "2026-11-05T16:00:00Z", corrected_at: "2026-12-02T16:00:00Z", actor_id: null, before_total_cents: 14000, after_total_cents: 18000 },
    // 30-Nov 23:30 in Texas: still November, not late.
    { sale_id: "s2", number: "Op1-2", sold_at: "2026-11-05T16:00:00Z", corrected_at: "2026-12-01T05:30:00Z", actor_id: null, before_total_cents: 100, after_total_cents: 100 },
  ];
  const pg = () => {
    const q: any = { join: () => q, whereNull: () => q, whereIn: () => q, orderBy: () => q, select: async () => rows };
    return q;
  };
  const span = { from: "2026-11", to: "2026-11", storeIds: ["est_a"] };

  it("listed as `corrected`, by the store's calendar; a failed read changes nothing", async () => {
    const out = await withLateCorrections({ resolve: () => pg } as never, span, emptyLateEntries());
    expect(out.corrected).toEqual([{ sale_id: "s1", number: "Op1-1", sold_date_local: "2026-11-05", corrected_date_local: "2026-12-02", corrected_by_name: null, before_total_cents: 14000, after_total_cents: 18000 }]);
    expect(out.count).toBe(0);
    const broken = { resolve: () => () => { throw new Error("no table"); } } as never;
    expect(await withLateCorrections(broken, span, emptyLateEntries())).toEqual(emptyLateEntries());
  });
});
