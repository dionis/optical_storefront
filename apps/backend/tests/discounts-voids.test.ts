import { discountsVoidsOf, listOf, type DvSale } from "../src/lib/discounts-voids";

/** F4 · FC-7 «Descuentos y anulaciones»: cada venta en una sola categoría, el % medio y los motivos. */
const stores = [{ id: "est_a", code: "Op1", name: "El Rancho" }, { id: "est_b", code: "Op2", name: "Fry Family" }];
const sellers: Record<string, { code: string; name: string }> = { u1: { code: "DAN", name: "Daniela" }, u2: { code: "MAR", name: "Marilin" } };
const mk = (id: string, o: Partial<DvSale>): DvSale => ({
  id, number: `Op1-${id}`, establishment_id: "est_a", seller_id: "u1", seller_code: "DAN", sold_on: "2026-11-10", status: "completed", total_cents: 10000, list_cents: null, discount_cents: 0, discount_pct: 0,
  voided_at: null, void_reason: null, void_note: null, voided_by: null, deleted_at: null, delete_reason: null, deleted_by: null, ...o,
});
const SALES: DvSale[] = [
  mk("1", { total_cents: 9000, list_cents: 10000, discount_cents: 1000, discount_pct: 10 }),
  mk("2", { total_cents: 17000, list_cents: 20000, discount_cents: 3000, discount_pct: 15 }),
  mk("3", {}),
  mk("4", { seller_id: "u2", seller_code: "MAR", establishment_id: "est_b", total_cents: 25000 }),
  mk("5", { seller_id: "u2", seller_code: "MAR", establishment_id: "est_b", sold_on: "2026-12-02", status: "voided", total_cents: 30000, voided_at: "2026-12-03T15:00:00.000Z", void_reason: "price_error", void_note: "precio mal puesto", voided_by: "u9", discount_cents: 500, discount_pct: 5 }),
  mk("6", { status: "voided", total_cents: 12000, void_reason: "price_error" }),
  mk("7", { total_cents: 8000, deleted_at: "2026-11-20T10:00:00.000Z", delete_reason: "prueba", deleted_by: "u9", status: "voided", void_reason: "other" }),
  mk("8", { seller_id: null, seller_code: null, total_cents: 4000 }),
];
const doc = discountsVoidsOf({ from: "2026-11-01", to: "2026-12-05", store: "all", sales: SALES, stores, sellerOf: ({ id }) => (id ? sellers[id] : undefined) });

describe("F4 · FC-7 · una venta, una categoría", () => {
  it("terminadas, anuladas y eliminadas suman todas las ventas, sin repetir ninguna", () => {
    const t = doc.totals;
    expect(t.sales_count + t.voided_count + t.deleted_count).toBe(SALES.length);
    expect(t.sales_count).toBe(5);
    expect(t.voided_count).toBe(2);
    expect(t.deleted_count).toBe(1);
  });
  it("una venta eliminada que antes estaba anulada cuenta solo como eliminada, con su motivo de eliminación", () => {
    expect(doc.deletions).toHaveLength(1);
    expect(doc.deletions[0]).toMatchObject({ number: "Op1-7", reason: "prueba", total_cents: 8000 });
    expect(doc.voids.map((v) => v.number).sort()).toEqual(["Op1-5", "Op1-6"]);
    expect(doc.totals.deleted_cents).toBe(8000);
  });
  it("las anuladas llevan motivo, nota, fecha de la anulación y quién; el motivo ausente se rotula «none»", () => {
    const v = doc.voids.find((x) => x.number === "Op1-5")!;
    expect(v).toMatchObject({ reason: "price_error", note: "precio mal puesto", by: "u9", total_cents: 30000, seller_name: "Marilin" });
    expect(v.at).toBe("2026-12-03T15:00:00.000Z");
    expect(doc.void_reasons).toEqual([{ reason: "price_error", count: 2, cents: 42000 }]);
  });
  it("una venta anulada no cuenta su descuento (el dinero no se movió)", () => {
    expect(doc.totals.discount_cents).toBe(4000);
    expect(doc.totals.discount_count).toBe(2);
  });
});

describe("F4 · FC-7 · descuentos y % medio", () => {
  it("el % medio ponderado es descuento ÷ lista; el simple es el promedio de los %", () => {
    expect(doc.totals.discount_list_cents).toBe(30000);
    expect(doc.totals.avg_pct).toBe(13.3); // 4000 / 30000
    expect(doc.totals.avg_pct_simple).toBe(12.5); // (10 + 15) / 2
  });
  it("sin lista guardada, la lista es total + descuento", () => {
    expect(listOf({ list_cents: null, total_cents: 9000, discount_cents: 1000 })).toBe(10000);
    expect(listOf({ list_cents: 0, total_cents: 9000, discount_cents: 1000 })).toBe(10000);
  });
  it("sin descuentos el % es nulo, no cero", () => {
    expect(doc.by_seller.find((s) => s.seller_code === "MAR")!.avg_pct).toBeNull();
  });
});

describe("F4 · FC-7 · por vendedor, tienda y mes", () => {
  it("las filas suman el total en cada medida", () => {
    for (const k of ["sales_count", "sales_cents", "discount_count", "discount_cents", "voided_count", "voided_cents", "deleted_count", "deleted_cents"] as const) {
      expect(doc.rows.reduce((s, r) => s + r[k], 0)).toBe(doc.totals[k]);
      expect(doc.by_seller.reduce((s, r) => s + r[k], 0)).toBe(doc.totals[k]);
      expect(doc.by_store.reduce((s, r) => s + r[k], 0)).toBe(doc.totals[k]);
      expect(doc.by_month.reduce((s, r) => s + r[k], 0)).toBe(doc.totals[k]);
    }
  });
  it("el mes es el de la venta; el vendedor lleva su nombre y la venta sin vendedor, «none»", () => {
    expect(doc.by_month.map((m) => m.month)).toEqual(["2026-11", "2026-12"]);
    expect(doc.by_month.find((m) => m.month === "2026-12")!.voided_count).toBe(1);
    expect(doc.by_seller.find((s) => s.seller_key === "u1")).toMatchObject({ seller_code: "DAN", seller_name: "Daniela", discount_cents: 4000 });
    expect(doc.by_seller.find((s) => s.seller_key === "none")).toMatchObject({ seller_name: null, sales_count: 1 });
  });
  it("el vendedor con más descuento va primero", () => {
    expect(doc.by_seller[0].seller_key).toBe("u1");
  });
});
