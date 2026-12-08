import { AGING_BUCKETS, bucketOfAge, daysBetween, receivablesAgingOf, type AgingClaim, type AgingSale } from "../src/lib/receivables-aging";
import { pendingOf, type OpenSaleRow } from "../src/lib/start-map";
import { isAllowedForRestrictedRole } from "../src/lib/staff-roles";

/**
 * F4 · FC-2 «Antigüedad de cuentas por cobrar»: los tramos, la edad desde la venta y, sobre todo, la prueba de igualdad:
 * el total de pacientes es EXACTAMENTE el «Dinero en la calle» del mapa de inicio (`pendingOf`) para las mismas ventas.
 */
const ASOF = "2026-12-05";
const stores = [{ id: "est_a", code: "Op1", name: "El Rancho" }, { id: "est_b", code: "Op2", name: "Fry Family" }];
const sale = (id: string, o: Partial<AgingSale>): AgingSale => ({ id, number: `Op1-${id}`, establishment_id: "est_a", customer_id: "c1", sold_on: "2026-12-01", balance_cents: 10000, ...o });
const SALES: AgingSale[] = [
  sale("1", { sold_on: "2026-12-05", balance_cents: 5000 }), // 0 días
  sale("2", { sold_on: "2026-11-05", balance_cents: 12345 }), // 30 días: aún 0–30
  sale("3", { sold_on: "2026-11-04", balance_cents: 8000, customer_id: "c2" }), // 31 días
  sale("4", { sold_on: "2026-10-06", balance_cents: 7000, customer_id: "c2", establishment_id: "est_b" }), // 60 días
  sale("5", { sold_on: "2026-10-05", balance_cents: 3333, customer_id: "c3" }), // 61 días
  sale("6", { sold_on: "2026-09-06", balance_cents: 2000, customer_id: null }), // 90 días
  sale("7", { sold_on: "2026-09-05", balance_cents: 9999, customer_id: "c3", establishment_id: "est_b" }), // 91 días
  sale("8", { sold_on: "2026-06-01", balance_cents: 1, customer_id: "c1" }), // muy vieja
  sale("9", { sold_on: "2026-12-02", balance_cents: 0 }), // sin saldo: no entra
];
const contacts: Record<string, { name: string; phone: string }> = { c1: { name: "Ana Lugo", phone: "555-1" }, c2: { name: "Beto Paz", phone: "555-2" }, c3: { name: "Carla Gil", phone: "555-3" } };
const CLAIMS: AgingClaim[] = [
  { id: "k1", sale_id: "1", establishment_id: "est_a", payer_name: "VSP", covered_cents: 20000, created_on: "2026-11-20" },
  { id: "k2", sale_id: "3", establishment_id: "est_a", payer_name: "vsp ", covered_cents: 15000, created_on: "2026-08-01" },
  { id: "k3", sale_id: "4", establishment_id: "est_b", payer_name: "EyeMed", covered_cents: 5000, created_on: "2026-12-04" },
];
const doc = receivablesAgingOf({ asof: ASOF, store: "all", stores, sales: SALES, claims: CLAIMS, contactOf: (id) => contacts[id] });
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("F4 · FC-2 · tramos y edad", () => {
  it("los límites de cada tramo son 0–30, 31–60, 61–90 y +90 (días desde la venta)", () => {
    expect([0, 30].map(bucketOfAge)).toEqual(["d0_30", "d0_30"]);
    expect([31, 60].map(bucketOfAge)).toEqual(["d31_60", "d31_60"]);
    expect([61, 90].map(bucketOfAge)).toEqual(["d61_90", "d61_90"]);
    expect([91, 400].map(bucketOfAge)).toEqual(["d90_plus", "d90_plus"]);
    expect(bucketOfAge(-3)).toBe("d0_30");
  });
  it("los días se cuentan por calendario, también al cruzar el cambio de horario", () => {
    expect(daysBetween("2026-12-01", "2026-12-05")).toBe(4);
    expect(daysBetween("2026-03-01", "2026-03-31")).toBe(30);
    expect(daysBetween("2026-11-01", "2026-12-05")).toBe(34);
  });
  it("cada venta cae en su tramo y la suma de tramos es el total, en cada grupo", () => {
    const b = doc.patients.buckets;
    expect(b.d0_30).toEqual({ cents: 5000 + 12345, count: 2 });
    expect(b.d31_60).toEqual({ cents: 8000 + 7000, count: 2 });
    expect(b.d61_90).toEqual({ cents: 3333 + 2000, count: 2 });
    expect(b.d90_plus).toEqual({ cents: 9999 + 1, count: 2 });
    for (const g of [doc.patients, ...doc.patients.by_store, ...doc.patients.rows, doc.insurers!, ...doc.insurers!.by_store, ...doc.insurers!.rows]) {
      expect(sum(AGING_BUCKETS.map((k) => g.buckets[k].cents))).toBe(g.total_cents);
      expect(sum(AGING_BUCKETS.map((k) => g.buckets[k].count))).toBe(g.count);
    }
  });
  it("las ventas sin saldo no entran; consolidado = suma de tiendas = suma de personas", () => {
    expect(doc.patients.count).toBe(8);
    expect(sum(doc.patients.by_store.map((s) => s.total_cents))).toBe(doc.patients.total_cents);
    expect(sum(doc.patients.rows.map((r) => r.total_cents))).toBe(doc.patients.total_cents);
  });
  it("cada paciente con su edad más antigua y sus ventas; la venta sin paciente se agrupa aparte", () => {
    const ana = doc.patients.rows.find((r) => r.key === "c1")!;
    expect(ana.name).toBe("Ana Lugo");
    expect(ana.total_cents).toBe(5000 + 12345 + 1);
    expect(ana.oldest_days).toBe(daysBetween("2026-06-01", ASOF));
    expect(ana.numbers).toEqual(["Op1-1", "Op1-2", "Op1-8"]);
    expect(doc.patients.rows.find((r) => r.key === "none")!.total_cents).toBe(2000);
    expect(doc.patients.rows[0].total_cents).toBeGreaterThanOrEqual(doc.patients.rows[1].total_cents);
  });
});

describe("F4 · FC-2 · aseguradoras aparte", () => {
  it("se agrupan por aseguradora sin importar mayúsculas y espacios, y no se suman a los pacientes", () => {
    expect(doc.insurers!.total_cents).toBe(40000);
    const vsp = doc.insurers!.rows.find((r) => r.name === "VSP")!;
    expect(vsp.total_cents).toBe(35000);
    expect(vsp.count).toBe(2);
    expect(doc.insurers!.buckets.d90_plus.cents).toBe(15000);
    expect(doc.patients.total_cents).toBe(sum(SALES.map((s) => s.balance_cents)));
  });
  it("quien no gestiona aseguradoras no las recibe", () => {
    expect(receivablesAgingOf({ asof: ASOF, store: "est_a", stores, sales: SALES, claims: null, contactOf: () => undefined }).insurers).toBeNull();
  });
});

describe("F4 · FC-2 · prueba de igualdad con «Dinero en la calle» y «Cobros pendientes»", () => {
  const open: OpenSaleRow[] = SALES.map((s) => ({ id: s.id, establishment_id: s.establishment_id, seller_id: null, order_id: null, status: "completed", total_cents: 0, balance_cents: s.balance_cents, promised_on: null, delivered_at: null }));
  it("el total de pacientes es el `on_street` del mapa de inicio, al centavo y con el mismo número de ventas", () => {
    const { pending } = pendingOf(open, () => undefined, { today: ASOF, ownSellerId: null, collectStores: null });
    expect(doc.patients.total_cents).toBe(pending.on_street.cents);
    expect(doc.patients.count).toBe(pending.on_street.count);
  });
  it("por tienda también es el `on_street` de esa tienda", () => {
    for (const s of stores) {
      const { pending } = pendingOf(open, () => undefined, { today: ASOF, ownSellerId: null, collectStores: [s.id] });
      expect(doc.patients.by_store.find((x) => x.store_id === s.id)!.total_cents).toBe(pending.on_street.cents);
    }
  });
  it("el total es lo que suma la lista de «Cobros pendientes» (todas las ventas con saldo)", () => {
    expect(doc.patients.total_cents).toBe(sum(SALES.filter((s) => s.balance_cents > 0).map((s) => s.balance_cents)));
  });
});

describe("F4 · FC-2 · permisos", () => {
  it("la ruta está abierta a los mismos roles que «Cobros pendientes» (la ruta acota por tienda)", () => {
    expect(isAllowedForRestrictedRole("GET", "/admin/finance/receivables-aging", [])).toBe(true);
    expect(isAllowedForRestrictedRole("GET", "/admin/finance/discounts-voids", [])).toBe(false);
    expect(isAllowedForRestrictedRole("GET", "/admin/finance/discounts-voids", ["costs.view"])).toBe(false);
  });
});
