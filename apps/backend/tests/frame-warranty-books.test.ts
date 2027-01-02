/**
 * F24 · the frame warranty in the books and on paper. Each rule of S3 is pinned here, so a later change cannot move the warranty
 * silently: net sales, cost of goods (0), percentage rules / commission / fees (same base as today), discounts, the books audit,
 * the breakdown and fiscal vector «Garantías», the documents (store color, age, warranty row and small print).
 */
import { booksAuditOf } from "../src/lib/books-audit";
import { listOf, type DvSale } from "../src/lib/discounts-voids";
import { renderReceiptEmail } from "../src/lib/email/pos-emails";
import { entityWaterfall, ledgerOf, type EntityMonth, type LedgerFact } from "../src/lib/financial-statement";
import { buildFiscalVector, type FiscalVector } from "../src/lib/fiscal-vector";
import { DEFAULT_WARRANTY_TEXT, warrantiesOf, warrantyNotes } from "../src/lib/frame-warranty";
import { assembleBreakdown, feesByMethod } from "../src/lib/pnl-breakdown";
import { docLineWarranty, type SaleDocument } from "../src/lib/pos-documents";
import { buildSales, statementTotals } from "../src/lib/pos-statement";
import { factFromLine } from "../src/lib/sale-facts";
import { statementOf } from "../src/lib/financial-statement";
import { A, ALL, B, CASES, FACTS, FEE_BY_SALE, ITEMS, MONTH, OVERRIDES, PAYS, RULES, SHIPPING, STORES, TZ, W, WARRANTY_FACTS, fact, ledgerFor } from "./f21-fixture";

const NOW = new Date("2026-11-30T15:00:00Z");
const WCASE = CASES.find((c) => c.name.includes("garantía"))!;

const input = (facts: LedgerFact[]) => ({
  months: ["2026-10", MONTH],
  facts,
  pays: PAYS as never,
  rules: RULES,
  toggles: [],
  items: ITEMS,
  brandOf: () => "flexure",
  pctOf: () => 4,
  storeIds: ALL,
  activeStoreIds: ALL,
  tz: TZ,
  web: false,
  onlineStoreId: W,
  feeBySale: FEE_BY_SALE,
  shippingByOrder: SHIPPING,
  overrides: OVERRIDES,
  collectOrders: true,
});
/** The same warranty sales WITHOUT the warranty: each line is what it sold before (total, tax and warranty columns less the warranty). */
const withoutWarranty = (f: LedgerFact): LedgerFact => ({ ...f, total_cents: f.total_cents - (f.warranty_cents ?? 0) - (f.warranty_tax_cents ?? 0), tax_cents: f.tax_cents - (f.warranty_tax_cents ?? 0), warranty_cents: 0, warranty_tax_cents: 0 });
const BEFORE = [...FACTS, ...WARRANTY_FACTS.map(withoutWarranty)];
const entity = (facts: LedgerFact[], id: string): EntityMonth => ledgerOf(input(facts)).find((l) => l.month === MONTH)!.entities.get(id)!;

describe("S3 · ventas netas: la garantía cuenta como venta del mes de la venta (vista de gestión, nada se difiere)", () => {
  it("net sales, gross and tax of the month rise by exactly the warranties (plus their own tax), in the month sold", () => {
    const a1 = entity([...FACTS, ...WARRANTY_FACTS], A);
    const a0 = entity(BEFORE, A);
    expect(a1.net_sales - a0.net_sales).toBe(3000 + 3000); // ww1 + ww2, both of store A
    expect(a1.gross_sales - a0.gross_sales).toBe(6000);
    expect(a1.sales_tax - a0.sales_tax).toBe(0); // neither carries tax of its own on the warranty
    expect(a1.warranty_sales).toBe(6000);
    const b1 = entity([...FACTS, ...WARRANTY_FACTS], B);
    const b0 = entity(BEFORE, B);
    expect(b1.net_sales - b0.net_sales).toBe(3000);
    expect(b1.sales_tax - b0.sales_tax).toBe(248); // the taxable warranty's tax: a liability, not revenue
    expect(b1.gross_sales - b0.gross_sales).toBe(3248);
    expect(b1.warranty_sales).toBe(3000);
    expect(a0.warranty_sales).toBeUndefined();
  });

  it("another month is not touched", () => {
    const oct = ledgerOf(input([...FACTS, ...WARRANTY_FACTS])).find((l) => l.month === "2026-10")!.entities.get(A)!;
    expect(oct.warranty_sales).toBeUndefined();
  });

  it("the sales-tax return: an untaxed warranty beside a taxed frame is not a taxable sale; a taxed one is", () => {
    const a1 = entity([...FACTS, ...WARRANTY_FACTS], A);
    const a0 = entity(BEFORE, A);
    expect(a1.taxable_net_sales! - a0.taxable_net_sales!).toBe(0); // ww1: no tax at all; ww2: the $30 is not taxable, the $100 frame already was
    const b1 = entity([...FACTS, ...WARRANTY_FACTS], B);
    const b0 = entity(BEFORE, B);
    expect(b1.taxable_net_sales! - b0.taxable_net_sales!).toBe(3000); // ww3: only the warranty carries tax
  });
});

describe("S3 · costo de lo vendido: la garantía cuesta 0 y no mueve ningún costo", () => {
  it("cost of goods (by line and by concept) is identical with and without the warranty", () => {
    for (const id of [A, B]) {
      const w = entity([...FACTS, ...WARRANTY_FACTS], id);
      const n = entity(BEFORE, id);
      expect(w.cogs).toEqual(n.cogs);
      expect(w.cogs_lines).toEqual(n.cogs_lines);
      expect(w.wf!.cogs).toBe(n.wf!.cogs);
      expect(w.wf!.per_sale).toBe(n.wf!.per_sale);
    }
  });
});

describe("S3 · porcentajes, cargos y comisiones: la misma base de hoy — el neto (total − impuesto) de cada venta; la garantía queda dentro", () => {
  it("the owner's % rule (reserva 3 %) is 3 % of the net of the sale, warranty included", () => {
    const w = entity([...FACTS, ...WARRANTY_FACTS], A).orders!;
    const n = entity(BEFORE, A).orders!;
    const reserve = (o: (typeof w)[string]) => o.percent_rules.find((r) => r.key === "reserva_devoluciones")!.cents;
    expect(reserve(w.ww1)).toBe(Math.round(21000 * 0.03));
    expect(reserve(w.ww1) - reserve(n.ww1)).toBe(90); // 3 % of the $30
    expect(reserve(w.ww2) - reserve(n.ww2)).toBe(90);
  });

  it("the seller's commission is pct × net: it grows by pct × the warranty", () => {
    const w = entity([...FACTS, ...WARRANTY_FACTS], A).orders!;
    const n = entity(BEFORE, A).orders!;
    expect(w.ww1.seller_commission - n.ww1.seller_commission).toBe(120); // 4 % of 3000
    expect(w.ww2.seller_commission - n.ww2.seller_commission).toBe(120);
  });

  it("the till's payment fee is the one recorded with the payments (not recomputed from the sale): unchanged by the warranty", () => {
    const w = entity([...FACTS, ...WARRANTY_FACTS], A);
    const n = entity(BEFORE, A);
    expect(w.wf!.payment_fee).toBe(n.wf!.payment_fee);
  });

  it("the account still closes: gross − tax = net, contribution = gross profit − variable", () => {
    for (const id of [A, B]) {
      const k = entityWaterfall([entity([...FACTS, ...WARRANTY_FACTS], id)]);
      expect(Math.round(k.gross * 100) - Math.round(k.tax * 100)).toBe(Math.round(k.net * 100));
    }
  });
});

describe("S3 · auditoría de libros con ventas con garantía", () => {
  const loaded = () => {
    const { ledger, rules, items, toggles } = ledgerFor(WCASE);
    return { ledger, shownStores: STORES as never, rules, items, toggles, activeStoreIds: ALL } as never;
  };

  it("0 failures, and the new check «suma de garantías de las líneas = garantías del desglose» is there and says 3 × $30 for all stores", () => {
    const audit = booksAuditOf(loaded(), [MONTH]);
    expect(audit.summary.failed).toBe(0);
    const all = audit.rows.find((r) => r.store.id === "all")!;
    const check = all.checks.find((c) => c.id === "warranty_lines_vs_breakdown")!;
    expect(check).toMatchObject({ expected: 90, actual: 90, diff_cents: 0, ok: true });
    expect(audit.rows.find((r) => r.store.id === A)!.checks.find((c) => c.id === "warranty_lines_vs_breakdown")).toMatchObject({ expected: 60, actual: 60, ok: true });
  });

  it("it SHOWS a disagreement: a sale of the breakdown that lost its warranty breaks that check only", () => {
    const l = loaded() as { ledger: Array<{ month: string; entities: Map<string, EntityMonth> }> };
    const a = l.ledger.find((m) => m.month === MONTH)!.entities.get(A)!;
    a.orders!.ww1 = { ...a.orders!.ww1, warranty: 0 };
    const audit = booksAuditOf(l as never, [MONTH]);
    expect(audit.summary.failed_checks.map((c) => c.id)).toEqual(expect.arrayContaining(["warranty_lines_vs_breakdown"]));
    expect(audit.summary.failed_checks.every((c) => c.id === "warranty_lines_vs_breakdown")).toBe(true);
    expect(audit.summary.failed_checks.find((c) => c.store === "A")!.diff_cents).toBe(-3000);
  });

  it("a ledger that did not carry the sales one by one skips the check instead of failing it", () => {
    const l = loaded() as { ledger: Array<{ entities: Map<string, EntityMonth> }> };
    for (const m of l.ledger) for (const e of m.entities.values()) delete e.orders;
    const audit = booksAuditOf(l as never, [MONTH]);
    expect(audit.summary.failed).toBe(0);
    expect(audit.rows.every((r) => !r.checks.some((c) => c.id === "warranty_lines_vs_breakdown"))).toBe(true);
  });
});

describe("S4 · desglose y vector fiscal: «Garantías» en su propio renglón y la suma sigue dando el total al centavo", () => {
  const build = (storeId: string | null, months = [MONTH], facts?: LedgerFact[]) => {
    const c = facts ? { ...WCASE, facts } : WCASE;
    const { ledger, rules, items, toggles } = ledgerFor(c);
    const shown = STORES.filter((s) => storeId === null || s.id === storeId);
    const fees = feesByMethod(((c.pays ?? PAYS) as Array<Record<string, unknown>>).map((p) => ({ ...p, method_code: "card" })), months, TZ);
    const b = assembleBreakdown({ month: months[months.length - 1], months, ledger, shownStores: shown as never, storeId, methods: fees.methods, tillFees: fees.tillFees, costRows: items as never, rules, toggles, tz: TZ, now: NOW });
    const ents = shown.flatMap((s) => months.map((m) => ledger.find((l) => l.month === m)?.entities.get(s.id)).filter((e): e is EntityMonth => Boolean(e)));
    const v = buildFiscalVector({
      breakdown: b, statement: statementOf(ents), generated_at: NOW.toISOString(), business: { name: "N", legal_name: "N LLC", timezone: TZ, currency: "USD" }, includes_web: true, receivables: null, receivables_reason: "read_failed",
    });
    return { b, v };
  };
  const c100 = (x: number) => Math.round(x * 100);

  it("the breakdown: each sale row carries its warranty; rows, channels and the period add up", () => {
    const { b } = build(null);
    expect(c100(b.sales.warranty)).toBe(9000);
    const rows = b.sales.orders!.rows;
    expect(rows.reduce((s, r) => s + c100(r.warranty), 0)).toBe(9000);
    expect(rows.filter((r) => r.warranty > 0).length).toBe(3);
    // gross = goods (net, with the warranty) + tax, row by row
    for (const r of rows) expect(c100(r.gross)).toBe(c100(r.net) + c100(r.tax));
    expect(c100(b.sales.by_channel!.pos.warranty) + c100(b.sales.by_channel!.web.warranty)).toBe(9000);
    expect(b.sales.warranty).toBeGreaterThan(0);
    // one store
    expect(c100(build(A).b.sales.warranty)).toBe(6000);
    expect(c100(build(B).b.sales.warranty)).toBe(3000);
  });

  it("the fiscal vector: a row «Garantías de montura» inside the inflows, only when there is one; Σ rows = gross + delivery, every identity at 0", () => {
    const { v } = build(null);
    const rows = v.inflows.rows;
    const war = rows.find((r) => r.key === "warranty")!;
    expect(war).toBeDefined();
    expect(war.label_key).toBe("fv.inflow.warranty");
    expect(war.amount_cents).toBe(9000);
    expect(v.inflows.total_cents).toBe(rows.reduce((s, r) => s + r.amount_cents, 0));
    expect(v.explain.checks.filter((x) => x.kind === "identity" && !x.ok)).toEqual([]);
    expect(v.explain.checks.find((x) => x.id === "inflows_sales")!.diff_cents).toBe(0);
    expect(v.explain.rows[war.id]).toMatchObject({ formula_key: "fv.f.warranty", result_cents: 9000 });
    // the channel rows are what each channel charged WITHOUT its warranty
    const pos = rows.find((r) => r.key === "pos")!;
    const withoutRow = build(null, [MONTH], FACTS).v.inflows.rows.find((r) => r.key === "pos")!;
    expect(pos.amount_cents - withoutRow.amount_cents).toBe(21000 + 13825 + 27248 - 9000); // the three warranty sales charged 62,073 in all, of which 9,000 is now in its own row
  });

  it("without any warranty there is no such row (nothing invented)", () => {
    const { v } = build(null, [MONTH], FACTS);
    expect(v.inflows.rows.find((r) => r.key === "warranty")).toBeUndefined();
    expect(v.explain.checks.filter((x) => x.kind === "identity" && !x.ok)).toEqual([]);
  });
});

describe("S3 · descuentos: el % y el importe se miden sobre montura + lentes", () => {
  it("the line fact keeps list / discount / tax identities, and the warranty is a column of its own inside list and total", () => {
    const item = { id: "li1", quantity: 1, unit_price: 156, product_id: null, metadata: { kind: "store-frame", list_price: 170, frame_price: 72, lens_addon: 54, tax_amount: 0, warranty: { months: 12, price_cents: 3000, tax_cents: 0, starts_on: "2026-12-20", expires_on: "2027-12-20" }, lens_config: { design_code: "sv" } } };
    const f = factFromLine(item as never, {}, { orderId: "o", channel: "pos", saleId: "s", saleNumber: "A-1", establishmentId: A, terminalId: null, sellerId: null, sellerCode: null, customerId: null, paymentMethods: [], soldAt: new Date("2026-12-20T18:00:00Z"), status: "active", tz: TZ });
    expect(f).toMatchObject({ list_cents: 17000, total_cents: 15600, tax_cents: 0, discount_cents: 1400, frame_cents: 7200, lenses_cents: 5400, warranty_cents: 3000, warranty_tax_cents: 0 });
    expect(f.frame_cents + f.lenses_cents + f.warranty_cents).toBe(f.total_cents - f.tax_cents);
    // 10 % of frame + lenses (140), not of the 170
    expect(Math.round((f.discount_cents / (f.list_cents - f.warranty_cents)) * 100)).toBe(10);
    const none = factFromLine({ ...item, metadata: { ...item.metadata, warranty: undefined } } as never, {}, { orderId: "o", channel: "pos", saleId: "s", saleNumber: "A-1", establishmentId: A, terminalId: null, sellerId: null, sellerCode: null, customerId: null, paymentMethods: [], soldAt: new Date(), status: "active", tz: TZ });
    expect(none).toMatchObject({ warranty_cents: 0, warranty_tax_cents: 0 });
  });

  it("«Descuentos y anulaciones»: the average % is of the list WITHOUT the warranty", () => {
    const sale: Pick<DvSale, "list_cents" | "total_cents" | "discount_cents"> & { warranty_cents?: number } = { list_cents: 17000, total_cents: 15600, discount_cents: 1400, warranty_cents: 3000 };
    expect(listOf(sale)).toBe(14000);
    expect(Math.round((sale.discount_cents / listOf(sale)) * 1000) / 10).toBe(10);
    expect(listOf({ list_cents: 14000, total_cents: 12600, discount_cents: 1400 })).toBe(14000);
    expect(listOf({ list_cents: null, total_cents: 12600, discount_cents: 1400 })).toBe(14000);
  });

  it("the sales statement: the line carries its warranty, the sale and the totals add it up, and list − discount + tax = total still holds", () => {
    const sales = buildSales({
      sales: [{ id: "s1", number: "A-1", establishment_id: A, created_at: "2026-12-20T18:00:00Z", seller_code: "ANA", customer_id: null, delivery: "pickup", status: "completed", list_cents: 17000, discount_cents: 1400, total_cents: 15600, paid_cents: 15600, insurance_cents: 0, balance_cents: 0 }],
      payments: [],
      facts: [{ sale_id: "s1", line_item_id: "li1", title: "Ray-Ban", brand: null, category: "frame", lens_design: "sv", lens_material: null, lens_photo: null, lens_ar: null, qty: 1, list_cents: 17000, tax_cents: 0, frame_cents: 7200, lenses_cents: 5400, warranty_cents: 3000 }],
      variants: new Map(), customers: new Map(), storeCodes: new Map([[A, "A"]]), methods: [], tz: TZ,
    } as never);
    expect(sales[0].items[0]).toMatchObject({ frame_cents: 7200, lens_cents: 5400, warranty_cents: 3000, list_cents: 17000 });
    expect(sales[0].warranty_cents).toBe(3000);
    const t = statementTotals(sales);
    expect(t.warranty_cents).toBe(3000);
    expect(t.list_cents - t.discount_cents + t.tax_cents).toBe(t.total_cents);
  });
});

describe("S5 · el documento: la garantía de la línea y la letra pequeña", () => {
  const stored = { months: 12, price_cents: 3000, tax_cents: 0, starts_on: "2026-12-20", expires_on: "2027-12-20" };

  it("an F24 line reads as one frame warranty in dollars, with its small print in both languages", () => {
    const [w] = warrantiesOf({ warranty: stored });
    expect(docLineWarranty(w)).toEqual({ applies_to: "frame", name: { es: "Garantía de montura", en: "Frame warranty" }, months: 12, price: 30, tax: 0, included: false, expires_on: "2027-12-20" });
    expect(docLineWarranty({ ...w, tax_cents: 248 })).toMatchObject({ price: 30, tax: 2.48 });
    const [note] = warrantyNotes([w]);
    expect(note.text.es).toBe("Garantía de 12 meses sobre la montura, pagada ($30.00). Vigente hasta el 20 dic 2027. Incluye mantenimiento y cambio según las condiciones de la tienda; no cubre pérdida ni daño intencional.");
    expect(note.text.en).toContain("12-month frame warranty, paid ($30.00). Valid until Dec 20, 2027.");
    expect(DEFAULT_WARRANTY_TEXT.es).toContain("{months}");
  });

  const doc = (over: Partial<SaleDocument> = {}, line: Record<string, unknown> = {}) =>
    ({
      kind: "receipt",
      business: { name: "RUBI LENS", legal_name: "RUBI", url: "https://x", support_email: null, timezone: "America/Chicago" },
      store: { code: "Op1", name: "Tienda Norte", address: null, phone: null, receipt_note: "Gracias", hours: null, color: "#1B2A4A" },
      terminal: { code: "Op1-POS1", receipt_locale: "es", ticket_locale: "en", printer: null },
      sale: { id: "s1", number: "Op1-000001", created_at: "2026-12-20T18:00:00Z", updated_at: "2026-12-20T18:00:00Z", promised_on: null, seller_code: "ANA", tray: null, status: "completed", voided_at: null, delivery: "pickup" },
      customer: { name: "Dionis Nota", phone: null, age: 47 },
      tracking_url: "https://x/my-orders",
      print: { count: 0, reprint: false, first_at: null },
      warranty_notes: [{ name: { es: "Garantía de montura", en: "Frame warranty" }, text: { es: "Garantía de 12 meses sobre la montura, pagada ($30.00). Vigente hasta el 20 dic 2027.", en: "12-month frame warranty, paid ($30.00). Valid until Dec 20, 2027." } }],
      warranty_offered: true,
      lines: [{ kind: "frame", title: "Di Caprio 407", variant_title: "Negro", sku: "DC407", list: 170, unit_price: 156, tax_amount: 0, frame_price: 72, lens_price: 54, design_code: "sv", lens: null, handling: "frame_supplied", frame: { brand: "Di Caprio", model: "407", material: null, eye_size: 52, bridge: 18 }, own_frame: null, prescription_id: null, promo: null, warranties: [{ applies_to: "frame", name: { es: "Garantía de montura", en: "Frame warranty" }, months: 12, price: 30, tax: 0, included: false, expires_on: "2027-12-20" }], ...line }],
      totals: { list: 170, discount: 14, discount_pct: 10, tax: 0, total: 156, paid: 156, insurance: 0, balance: 0 },
      payments: [],
      ...over,
    }) as unknown as SaleDocument;

  it("the receipt email shows the warranty as its own row, the line without it, and the small print in the receipt's language", () => {
    const es = renderReceiptEmail(doc(), "es");
    expect(es.html).toContain("Garantía de montura · 12 meses");
    expect(es.html).toContain("$30.00");
    expect(es.html).toContain("$140.00"); // the line: frame + lenses at LIST, the warranty on its own row
    expect(es.html).toContain("Garantía de 12 meses sobre la montura, pagada ($30.00).");
    expect(es.text).toContain("Garantía de montura · 12 meses: $30.00");
    expect(es.text).toContain("Garantía de 12 meses sobre la montura");
    const en = renderReceiptEmail(doc(), "en");
    expect(en.html).toContain("Frame warranty · 12 months");
    expect(en.html).toContain("12-month frame warranty, paid ($30.00).");
    expect(en.html).not.toContain("Garantía de 12 meses");
  });

  it("without a warranty the block still prints: not purchased, or none offered", () => {
    const plain = (warranty_offered: boolean | null) => renderReceiptEmail(doc({ warranty_notes: [], warranty_offered }, { warranties: [], list: 140 }), "es");
    for (const body of [plain(true).html, plain(true).text]) expect(body).toContain("Garantías: no contratadas");
    for (const offered of [false, null]) {
      expect(plain(offered).text).toContain("Sin garantías");
      expect(plain(offered).html).not.toContain("no contratadas");
    }
    expect(plain(true).html).toContain("$140.00");
  });

  it("the block says what was bought and until when", () => {
    expect(renderReceiptEmail(doc(), "es").text).toContain("✓ Garantía de montura · 12 meses · vigente hasta 20 dic 2027");
    expect(renderReceiptEmail(doc(), "en").text).toContain("✓ Frame warranty · 12 months · valid until Dec 20, 2027");
  });

  it("an included warranty: listed in the block, never a price row; the paid one is said not to have been bought", () => {
    const maker = { applies_to: "catalog_frame", name: { es: "Garantía del fabricante", en: "Manufacturer warranty" }, months: 6, price: 0, tax: 0, included: true, expires_on: "2027-06-20" };
    const only = (warranty_offered: boolean) => renderReceiptEmail(doc({ warranty_notes: [], warranty_offered }, { warranties: [maker], list: 140 }), "es");
    expect(only(true).text).toContain("Incluida · Garantía del fabricante · 6 meses · vigente hasta 20 jun 2027");
    expect(only(true).text).toContain("Garantía adicional: no contratada");
    expect(only(true).text).not.toContain("Garantía del fabricante · 6 meses:");
    expect(only(false).text).not.toContain("no contratada");
    expect(only(false).text).not.toContain("Sin garantías");
    const both = renderReceiptEmail(doc({ warranty_offered: true }, { warranties: [maker, { ...maker, applies_to: "frame", name: { es: "Extra", en: "Extra" }, months: 12, price: 30, included: false }] }), "es").text;
    expect(both.indexOf("Incluida ·")).toBeLessThan(both.indexOf("✓ Extra"));
    expect(both).not.toContain("no contratada");
  });

  it("an older document (no warranty fields at all) renders", () => {
    const old = doc();
    delete (old as { warranty_notes?: unknown }).warranty_notes;
    delete (old as { warranty_offered?: unknown }).warranty_offered;
    delete (old.lines![0] as { warranties?: unknown }).warranties;
    expect(() => renderReceiptEmail(old, "es")).not.toThrow();
  });

  it("the email never carries the patient's age or birth date", () => {
    const r = renderReceiptEmail(doc(), "es", { detailed: true });
    expect(r.text).not.toMatch(/\b47\b/);
    expect(r.html).not.toMatch(/>\s*47\s*</);
    expect(r.text.toLowerCase()).not.toContain("años");
    expect(r.html.toLowerCase()).not.toContain("edad");
    expect(r.text.toLowerCase()).not.toContain("edad");
  });
});
