/**
 * F26 · the warranty catalog: its routes (who, what is refused, soft delete, stores), the migration's seed, what the sale detail
 * and the books say with none, one, two or three paid warranties (plus the included one) and with F24 sales.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { GET, POST } from "../src/api/admin/pos/warranties/route";
import { DELETE, POST as EDIT } from "../src/api/admin/pos/warranties/[id]/route";
import { recordAudit } from "../src/lib/audit";
import { booksAuditOf } from "../src/lib/books-audit";
import type { LedgerFact } from "../src/lib/financial-statement";
import { saleLinesWarranties } from "../src/lib/pos-sale-admin";
import { posScope } from "../src/lib/pos-route";
import { factFromLine } from "../src/lib/sale-facts";
import { isAllowedForRestrictedRole } from "../src/lib/staff-roles";
import { CreatePos2WarrantyCatalog } from "../src/modules/pos/migrations/CreatePos2WarrantyCatalog";
import { A, ALL, FACTS, MONTH, STORES, TZ, ledgerFor } from "./f21-fixture";

jest.mock("../src/lib/audit", () => ({ listAudit: jest.fn(async () => []), recordAudit: jest.fn() }));
jest.mock("../src/lib/establishments", () => ({ ...jest.requireActual("../src/lib/establishments"), listEstablishments: jest.fn(async () => [{ id: "est_1" }, { id: "est_2" }]) }));
jest.mock("../src/lib/pos-route", () => ({ ...jest.requireActual("../src/lib/pos-route"), posScope: jest.fn() }));

type Row = Record<string, unknown> & { id: string; deleted?: boolean };
let rows: Row[];
const service = {
  listPosWarranties: jest.fn(async () => rows.filter((r) => !r.deleted)),
  createPosWarranties: jest.fn(async (data: Record<string, unknown>) => {
    const row = { id: `poswar_${rows.length + 1}`, ...data };
    rows.push(row);
    return row;
  }),
  updatePosWarranties: jest.fn(async (data: Row) => Object.assign(rows.find((r) => r.id === data.id)!, data)),
  softDeletePosWarranties: jest.fn(async ([id]: string[]) => {
    rows.find((r) => r.id === id)!.deleted = true;
  }),
};
const scopeOf = { resolve: (k: string) => (k === ContainerRegistrationKeys.LOGGER ? { error: jest.fn(), warn: jest.fn(), info: jest.fn() } : service) };

async function call(handler: (req: never, res: never) => Promise<void>, req: { body?: unknown; query?: Record<string, string>; id?: string } = {}) {
  const out = { status: 200, body: undefined as never as Record<string, any> };
  const res = {
    status: (s: number) => ((out.status = s), res),
    json: (b: Record<string, any>) => (out.body = b),
  };
  await handler({ scope: scopeOf, body: req.body, query: req.query ?? {}, params: { id: req.id }, auth_context: { actor_id: "u1" } } as never, res as never);
  return out;
}
const as = (is_admin: boolean) => (posScope as jest.Mock).mockResolvedValue({ is_admin, role: is_admin ? "owner" : "seller", user_id: "u1" });
const NEW = { name: { es: "Antirreflejo", en: "Coating" }, applies_to: "ar", price_cents: 2000, months: 6, text: { es: "Texto {months}", en: "Text {months}" } };

beforeEach(() => {
  jest.clearAllMocks();
  rows = [{ id: "poswar_f24_frame", name: { es: "Garantía de montura", en: "Frame warranty" }, applies_to: "frame", price_cents: 3000, months: 12, taxable: false, text: { es: "t", en: "t" }, is_active: true, included: false, establishment_ids: null, sort_order: 0 }];
  as(true);
});

describe("routes: who", () => {
  it("every panel role reads the active ones; hidden ones and every write are the owner's", async () => {
    rows.push({ ...rows[0], id: "hidden", is_active: false });
    as(false);
    expect((await call(GET)).body.warranties.map((w: Row) => w.id)).toEqual(["poswar_f24_frame"]);
    for (const attempt of [call(GET, { query: { all: "1" } }), call(POST, { body: NEW }), call(EDIT, { id: "hidden", body: { is_active: true } }), call(DELETE, { id: "hidden" })]) {
      expect(await attempt).toMatchObject({ status: 403, body: { reason: "forbidden_role" } });
    }
    expect(recordAudit).not.toHaveBeenCalled();
    as(true);
    expect((await call(GET, { query: { all: "1" } })).body.warranties).toHaveLength(2);
  });

  it("the role allow-list lets restricted staff read and nothing else", () => {
    expect(isAllowedForRestrictedRole("GET", "/admin/pos/warranties")).toBe(true);
    expect(isAllowedForRestrictedRole("POST", "/admin/pos/warranties")).toBe(false);
    expect(isAllowedForRestrictedRole("POST", "/admin/pos/warranties/w1")).toBe(false);
    expect(isAllowedForRestrictedRole("DELETE", "/admin/pos/warranties/w1")).toBe(false);
  });
});

describe("routes: create, edit, hide, stores, delete", () => {
  it("creates at the end of the list, with an audit entry", async () => {
    const out = await call(POST, { body: NEW });
    expect(out.body.warranty).toMatchObject({ applies_to: "ar", price_cents: 2000, sort_order: 1, establishment_ids: null, included: false });
    expect(out.body.warranties).toHaveLength(2);
    expect(recordAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ entity: "pos_warranty" }));
  });

  it.each([
    [{ price_cents: 0 }, "warranty_price_required"],
    [{ included: true }, "included_must_be_free"],
    [{ name: undefined }, "warranty_name_required"],
    [{ text: { es: "x".repeat(241), en: "t" } }, "warranty_text_too_long"],
    [{ establishment_ids: ["est_9"] }, "bad_warranty_stores"],
    [{ months: 99 }, "bad_warranty"],
  ])("422 on create: %j → %s", async (over, reason) => {
    expect(await call(POST, { body: { ...NEW, ...over } })).toMatchObject({ status: 422, body: { reason } });
    expect(rows).toHaveLength(1);
  });

  it("hides, limits to a store, and keeps the rest", async () => {
    await call(EDIT, { id: "poswar_f24_frame", body: { is_active: false } });
    expect(rows[0]).toMatchObject({ is_active: false, price_cents: 3000 });
    await call(EDIT, { id: "poswar_f24_frame", body: { is_active: true, establishment_ids: ["est_2"] } });
    expect(rows[0]).toMatchObject({ is_active: true, establishment_ids: ["est_2"] });
    expect(await call(EDIT, { id: "poswar_f24_frame", body: { price_cents: 0 } })).toMatchObject({ status: 422, body: { reason: "warranty_price_required" } });
    expect(await call(EDIT, { id: "nope", body: {} })).toMatchObject({ status: 404, body: { reason: "warranty_not_found" } });
  });

  it("delete is soft", async () => {
    const out = await call(DELETE, { id: "poswar_f24_frame" });
    expect(out.body.warranties).toEqual([]);
    expect(rows[0].deleted).toBe(true);
  });
});

describe("the migration", () => {
  const sql = async () => {
    const m = Object.create(CreatePos2WarrantyCatalog.prototype) as CreatePos2WarrantyCatalog & { out: string[] };
    m.out = [];
    m.addSql = (s: never) => void m.out.push(String(s));
    await m.up();
    return m.out;
  };

  it("only additive and idempotent; seeds the F24 frame warranty and the maker's included one, by fixed id; no AR one", async () => {
    const out = await sql();
    expect(out[0]).toContain("CREATE TABLE IF NOT EXISTS pos_warranty");
    expect(out[1]).toContain("ADD COLUMN IF NOT EXISTS warranty_offered");
    const seeds = out.filter((s) => s.startsWith("INSERT"));
    expect(seeds).toHaveLength(2);
    expect(seeds.every((s) => s.includes("ON CONFLICT (id) DO NOTHING"))).toBe(true);
    expect(seeds[0]).toContain("poswar_f24_frame");
    expect(seeds[0]).toContain("FROM pos_setting WHERE id = 'default'");
    expect(seeds[1]).toContain("'poswar_maker_frame'");
    expect(seeds[1]).toContain("'catalog_frame', 0, 6");
    expect(out.join("\n")).not.toMatch(/\bDROP\b|\bDELETE\b|\bUPDATE\b|'ar'|\?/);
  });
});

const entry = (price: number, over: Record<string, unknown> = {}) => ({ id: `w${price}`, applies_to: "frame", name: { es: "G", en: "W" }, months: 12, price_cents: price, tax_cents: 0, included: false, starts_on: "2026-11-10", expires_on: "2027-11-10", text: { es: "t", en: "t" }, ...over });
const INCLUDED = entry(0, { id: "maker", included: true });

describe("the sale detail: warranties by line id", () => {
  it("F26 and F24 lines, with dates", async () => {
    const items = [
      { id: "li_b", metadata: { warranty: { months: 12, price_cents: 3000, tax_cents: 0, starts_on: "2026-11-10", expires_on: "2027-11-10" } } },
      { id: "li_a", metadata: { warranties: [INCLUDED, entry(2000)] } },
      { id: "li_c", metadata: {} },
    ];
    const container = { resolve: () => ({ graph: async () => ({ data: [{ id: "o", items }] }) }) } as never;
    const lines = await saleLinesWarranties(container, { order_id: "o" });
    expect(lines.map((l) => [l.line_item_id, l.warranties.map((w) => [w.price_cents, w.included, w.expires_on])])).toEqual([
      ["li_b", [[3000, false, "2027-11-10"]]],
      ["li_a", [[0, true, "2027-11-10"], [2000, false, "2027-11-10"]]],
      ["li_c", []],
    ]);
    expect(await saleLinesWarranties(container, { order_id: null })).toEqual([]);
  });
});

describe("the books with 0, 1, 2 and 3 paid warranties on a line, and an F24 sale", () => {
  const factOf = (order: string, md: Record<string, unknown>, warrantyCents: number, taxCents = 0): LedgerFact => {
    const unit = 10000 + warrantyCents + taxCents;
    const item = { id: `li_${order}`, quantity: 1, unit_price: unit / 100, metadata: { kind: "store-frame", list_price: (unit - taxCents) / 100, frame_price: 100, lens_addon: 0, tax_amount: taxCents / 100, lens_config: { design_code: "sv", ar_code: "crystal" }, ...md } };
    const f = factFromLine(item as never, {}, { orderId: order, channel: "pos", saleId: order, saleNumber: order, establishmentId: A, terminalId: null, sellerId: "u1", sellerCode: "ANA", customerId: null, paymentMethods: [], soldAt: new Date("2026-11-10T18:00:00Z"), status: "active", tz: TZ });
    return { ...f, sold_date_local: "2026-11-10" } as unknown as LedgerFact;
  };
  const facts = [
    factOf("none", { warranties: [INCLUDED] }, 0),
    factOf("one", { warranties: [entry(3000)] }, 3000),
    factOf("two", { warranties: [INCLUDED, entry(3000), entry(2000)] }, 5000),
    factOf("three", { warranties: [entry(3000), entry(2000, { tax_cents: 165 }), entry(1500)] }, 6500, 165),
    factOf("f24", { warranty: { months: 12, price_cents: 3000, tax_cents: 0, starts_on: "2026-11-10", expires_on: "2027-11-10" } }, 3000),
  ];

  it("each fact carries the sum; the included one adds nothing; untaxed part only beside a taxed one", () => {
    expect(facts.map((f) => f.warranty_cents)).toEqual([0, 3000, 5000, 6500, 3000]);
    expect(facts.map((f) => f.warranty_untaxed_cents)).toEqual([0, 0, 0, 4500, 0]);
    expect(facts.map((f) => (f as unknown as { discount_cents: number }).discount_cents)).toEqual([0, 0, 0, 0, 0]);
  });

  it("the books audit: 0 failures, Σ line warranties = breakdown", () => {
    const { ledger, rules, items, toggles } = ledgerFor({ name: "F26", facts: [...FACTS, ...facts] });
    const audit = booksAuditOf({ ledger, shownStores: STORES as never, rules, items, toggles, activeStoreIds: ALL } as never, [MONTH]);
    expect(audit.summary.failed).toBe(0);
    expect(audit.rows.find((r) => r.store.id === "all")!.checks.find((c) => c.id === "warranty_lines_vs_breakdown")).toMatchObject({ expected: 175, actual: 175, ok: true });
  });
});
