/**
 * F25 · contract C3: which photo a printed line shows (one test per case of S4), never a broken URL, and the owner's diagnosis
 * (`?debug=photos`) without keys or links. buildSaleDocument runs end to end over a stubbed data layer.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { catalogPhoto, takenPhoto } from "../src/lib/doc-photo";
import { productImageUrl } from "../src/lib/email/order-enrich";
import { getSale } from "../src/lib/pos-data";
import { buildSaleDocument } from "../src/lib/pos-documents";
import { getPosSettings } from "../src/lib/pos-settings";
import { presignPrescriptionUrl } from "../src/lib/s3";
import { DEFAULT_OWN_FRAME_NOTICE } from "../src/lib/own-frame-notice";
import { GET as documentsGet } from "../src/api/admin/pos/sales/[id]/documents/route";
import { posScope, saleInScope } from "../src/lib/pos-route";

jest.mock("../src/lib/pos-data", () => ({ ...jest.requireActual("../src/lib/pos-data"), getSale: jest.fn(), listPaymentMethods: jest.fn(async () => []), listTerminals: jest.fn(async () => []) }));
jest.mock("../src/lib/establishments", () => ({ ...jest.requireActual("../src/lib/establishments"), listEstablishments: jest.fn(async () => [{ id: "est_1", code: "Op1", name: "Norte", address: null, phone: null, receipt_note: null, color: "#1B2A4A" }]) }));
jest.mock("../src/lib/audit", () => ({ listAudit: jest.fn(async () => []), recordAudit: jest.fn() }));
jest.mock("../src/lib/frame-specs", () => ({ ...jest.requireActual("../src/lib/frame-specs"), loadProductMetadata: jest.fn(async () => new Map()) }));
jest.mock("../src/lib/pos-settings", () => ({ getPosSettings: jest.fn() }));
jest.mock("../src/lib/s3", () => ({ ...jest.requireActual("../src/lib/s3"), presignPrescriptionUrl: jest.fn() }));
jest.mock("../src/lib/pos-route", () => ({
  posHandler: async (_req: unknown, _res: unknown, run: () => Promise<void>) => run(),
  posScope: jest.fn(),
  saleInScope: jest.fn(),
}));

const BASE = "https://cdn.store.test/assets";
const RENDER = "https://x.supabase.co/storage/v1/object/public/assets";

describe("productImageUrl: never a broken URL", () => {
  it("a key on a configured base; an absolute URL as it is (spaces stay encoded once)", () => {
    expect(productImageUrl("products/a/a_00.webp", 480, BASE)).toBe(`${BASE}/products/a/a_00.webp`);
    expect(productImageUrl("/products/a/rose gold #1.webp", 480, BASE)).toBe(`${BASE}/products/a/rose%20gold%20%231.webp`);
    expect(productImageUrl("https://caprioptics.com/wp/DC406%20Black.jpg", 480, BASE)).toBe("https://caprioptics.com/wp/DC406%20Black.jpg");
    expect(productImageUrl("products/a.webp", 480, RENDER)).toBe("https://x.supabase.co/storage/v1/render/image/public/assets/products/a.webp?width=480&resize=contain&quality=80");
  });

  it("base not configured (empty, «undefined», relative): null, never `undefined/key`", () => {
    for (const base of ["", "   ", "undefined", "undefined/bucket", "/static", "https://undefined"]) expect(productImageUrl("products/a.webp", 480, base)).toBeNull();
  });

  it("a key that cannot be one, or a URL an unset variable built: null", () => {
    for (const v of [null, undefined, "", "undefined", "undefined/a.webp", "null/a.webp", "https://undefined/a.webp", `${BASE}/undefined/a.webp`, "data:image/png;base64,AA", "blob:x", "../a.webp", "/brands/logo.png"]) {
      expect(productImageUrl(v as string, 480, BASE)).toBeNull();
    }
  });

  it("with R2_PUBLIC_URL broken in the environment nothing is built on it", () => {
    const before = process.env.R2_PUBLIC_URL;
    process.env.R2_PUBLIC_URL = "undefined";
    expect(productImageUrl("products/a.webp")).toBeNull();
    if (before === undefined) delete process.env.R2_PUBLIC_URL;
    else process.env.R2_PUBLIC_URL = before;
  });
});

describe("catalog frame: sold colour → thumbnail → first image → none", () => {
  const all = { productId: "p1", variantImage: "v.webp", lineThumbnail: "line.webp", productThumbnail: "thumb.webp", productImages: ["i0.webp", "i1.webp"] };
  const url = (k: string) => `${BASE}/${k}`;

  it("the sold variant with its own photo", () => {
    expect(catalogPhoto(all, BASE)).toEqual({ url: url("v.webp"), source: "catalog", reason: null });
    expect(catalogPhoto({ ...all, variantImage: null, variantThumbnail: "vt.webp" }, BASE).url).toBe(url("vt.webp"));
  });

  it("only a thumbnail", () => {
    expect(catalogPhoto({ productId: "p1", productThumbnail: "thumb.webp" }, BASE).url).toBe(url("thumb.webp"));
    expect(catalogPhoto({ ...all, variantImage: "" }, BASE).url).toBe(url("line.webp"));
  });

  it("only images (the scraped models with no thumbnail): the first one", () => {
    expect(catalogPhoto({ productId: "p1", productImages: ["i0.webp", "i1.webp"] }, BASE).url).toBe(url("i0.webp"));
  });

  it("an unusable candidate (http, broken) is skipped for the next", () => {
    expect(catalogPhoto({ productId: "p1", variantImage: "http://supplier.test/a.jpg", productThumbnail: "undefined/a.webp", productImages: ["i0.webp"] }, BASE).url).toBe(url("i0.webp"));
  });

  it("nothing: null with a reason", () => {
    expect(catalogPhoto({ productId: "p1", productImages: [] }, BASE)).toEqual({ url: null, source: "catalog", reason: "no_thumbnail" });
    expect(catalogPhoto({ productId: null }, BASE).reason).toBe("no_product");
    expect(catalogPhoto({ productId: "p1", lookupFailed: true }, BASE).reason).toBe("catalog_lookup_failed");
    expect(catalogPhoto({ productId: "p1", productThumbnail: "http://a.test/x.jpg" }, BASE).reason).toBe("bad_image_reference");
  });

  it("base not configured: null, asset_base_missing", () => {
    expect(catalogPhoto(all, "")).toEqual({ url: null, source: "catalog", reason: "asset_base_missing" });
  });
});

describe("photos taken at the store", () => {
  it("off the catalog with a public URL: that URL, no signing needed", () => {
    expect(takenPhoto({ source: "store_photo", publicUrl: `${BASE}/pos-store-frame/m.jpg`, signing: false }, BASE)).toEqual({ url: `${BASE}/pos-store-frame/m.jpg`, source: "store_photo", reason: null });
  });

  it("the customer's frame with a private key: the signed link, untouched; never the key", () => {
    const signed = "https://s3.store.test/private/posframe/abc.jpg?X-Amz-Signature=deadbeef";
    expect(takenPhoto({ source: "customer_photo", privateKey: "posframe/abc.jpg", signedUrl: signed, signing: true }, BASE)).toEqual({ url: signed, source: "customer_photo", reason: null });
    for (const [p, reason] of [
      [{ privateKey: "posframe/abc.jpg", signedUrl: null, signing: true }, "signing_unavailable"],
      [{ privateKey: "posframe/abc.jpg", signing: false }, "photo_urls_not_requested"],
      [{ privateKey: "posframe/abc.jpg", signedUrl: "http://minio:9000/x", signing: true }, "bad_image_reference"],
      [{ privateKey: null, signing: true }, "no_photo_key"],
    ] as const) {
      expect(takenPhoto({ source: "customer_photo", ...p }, BASE)).toEqual({ url: null, source: "customer_photo", reason });
    }
  });

  it("a store frame whose public URL was built on an unset base: asset_base_missing", () => {
    expect(takenPhoto({ source: "store_photo", publicUrl: `${BASE}/undefined/pos-store-frame/m.jpg`, signing: true }, BASE).reason).toBe("asset_base_missing");
  });
});

// ---------------------------------------------------------------------------
// buildSaleDocument, end to end
// ---------------------------------------------------------------------------

const stored = (over: Record<string, unknown>) => ({ id: "poswar_frame", applies_to: "frame", name: { es: "Garantía de montura", en: "Frame warranty" }, months: 12, price_cents: 3000, tax_cents: 0, included: false, starts_on: "2026-12-26", expires_on: "2027-12-26", text: { es: "Montura, pagada ($30.00).", en: "Frame, paid ($30.00)." }, ...over });
const MAKER_SOLD = stored({ id: "poswar_maker", applies_to: "catalog_frame", name: { es: "Garantía del fabricante", en: "Manufacturer warranty" }, months: 6, price_cents: 0, included: true, expires_on: "2027-06-26", text: { es: "Fabricante 6 meses.", en: "Maker 6 months." } });
const SOLD = [MAKER_SOLD, stored({}), stored({ id: "poswar_ar", applies_to: "ar", name: { es: "Antirreflejo", en: "Coating" }, price_cents: 2000, text: { es: "Antirreflejo, pagada ($20.00).", en: "Coating, paid ($20.00)." } })];

const ITEMS = [
  { id: "li1", title: "DC407", product_title: "DC407", variant_title: "Black", variant_id: "var_1", product_id: "p1", quantity: 1, unit_price: 250, thumbnail: null, metadata: { kind: "configured-frame", list_price: 250, frame_price: 100, lens_addon: 100, tax_amount: 0, lens_config: { design_code: "sv", ar_code: "crystal" }, warranties: SOLD, promo: { before_cents: 25000 } } },
  { id: "li2", title: "Patient's frame", quantity: 1, unit_price: 80, metadata: { kind: "own-frame", list_price: 80, lens_config: { design_code: "sv" }, own_frame: { description: "Ray-Ban", photo_key: "posframe/secret-key.jpg" } } },
  { id: "li3", title: "Store frame", quantity: 1, unit_price: 90, metadata: { kind: "store-frame", list_price: 90, lens_config: { design_code: "frame-only" }, store_frame: { brand: "X", photo_url: null, photo_key: null } } },
];

function container(tables: Record<string, unknown[]>, items: unknown[]) {
  const pg = (table: string) => {
    const chain: Record<string, unknown> = {};
    for (const m of ["whereIn", "whereNull", "where", "orderBy"]) chain[m] = () => chain;
    chain.select = async () => tables[table] ?? [];
    chain.first = async () => (tables[table] ?? [])[0];
    return chain;
  };
  const registry: Record<string, unknown> = {
    [ContainerRegistrationKeys.PG_CONNECTION]: pg,
    [ContainerRegistrationKeys.QUERY]: { graph: jest.fn(async () => ({ data: [{ id: "o1", shipping_address: { first_name: "Ana", last_name: "R" }, items }] })) },
  };
  return { resolve: (k: string) => registry[k] } as never;
}

const SALE = { id: "s1", order_id: "o1", establishment_id: "est_1", terminal_id: null, customer_id: null, number: "Op1-000001", created_at: "2026-12-26T18:00:00.000Z", status: "completed", payments: [], list: 420, discount: 0, discount_pct: 0, total: 420, paid: 420, insurance: 0, balance: 0, rx_use: "full" };
const CATALOG = { product: [{ id: "p1", thumbnail: null }], image: [{ product_id: "p1", url: "products/dc407/dc407_00.webp" }], product_variant: [{ id: "var_1", metadata: { color: "Black", image: "https://caprioptics.com/DC407%20Black.jpg" }, thumbnail: null }] };

beforeEach(() => {
  jest.clearAllMocks();
  process.env.R2_PUBLIC_URL = BASE;
  (getSale as jest.Mock).mockResolvedValue(SALE);
  (getPosSettings as jest.Mock).mockResolvedValue({ own_frame_notice: DEFAULT_OWN_FRAME_NOTICE });
  (presignPrescriptionUrl as jest.Mock).mockImplementation(async (k: string | null) => (k ? "https://s3.store.test/signed?sig=1" : null));
});
afterAll(() => delete process.env.R2_PUBLIC_URL);

describe("buildSaleDocument (F25)", () => {
  it("each line gets its photo and source; its warranties, one note each and the own-frame notice", async () => {
    const doc = await buildSaleDocument(container(CATALOG, ITEMS), "s1", "receipt", { withPhotoUrls: true });
    const [cat, own, off] = doc.lines!;
    expect([cat.image_url, cat.image_source]).toEqual(["https://caprioptics.com/DC407%20Black.jpg", "catalog"]);
    expect([own.image_url, own.image_source]).toEqual(["https://s3.store.test/signed?sig=1", "customer_photo"]);
    expect([off.image_url, off.image_source]).toEqual([null, null]);
    expect(cat.line_item_id).toBe("li1");
    expect(cat.warranties).toEqual([
      { applies_to: "catalog_frame", name: { es: "Garantía del fabricante", en: "Manufacturer warranty" }, months: 6, price: 0, tax: 0, included: true, expires_on: "2027-06-26" },
      { applies_to: "frame", name: { es: "Garantía de montura", en: "Frame warranty" }, months: 12, price: 30, tax: 0, included: false, expires_on: "2027-12-26" },
      { applies_to: "ar", name: { es: "Antirreflejo", en: "Coating" }, months: 12, price: 20, tax: 0, included: false, expires_on: "2027-12-26" },
    ]);
    expect(cat.promo?.before).toBe(250);
    expect(own.warranties).toEqual([]);
    expect(doc.warranty_notes!.map((n) => n.text.es)).toEqual(["Fabricante 6 meses.", "Montura, pagada ($30.00).", "Antirreflejo, pagada ($20.00)."]);
    expect(doc.warranty_offered).toBeNull();
    expect(doc.own_frame_notice).toEqual(DEFAULT_OWN_FRAME_NOTICE.text);
    expect(doc.lines!.every((l) => l.photo_debug === undefined)).toBe(true);
  });

  it("only the first image when there is no variant photo nor thumbnail; the lab ticket carries the same fields", async () => {
    const doc = await buildSaleDocument(container({ ...CATALOG, product_variant: [] }, ITEMS), "s1", "job", { withPhotoUrls: true });
    expect(doc.tickets![0].line.image_url).toBe(`${BASE}/products/dc407/dc407_00.webp`);
    expect(doc.own_frame_notice).not.toBeNull();
    expect(doc.warranty_notes).toHaveLength(3);
  });

  it("no own frame and no warranty: no notice, no small print, and the settings are not read", async () => {
    const plain = [{ ...ITEMS[0], metadata: { ...ITEMS[0].metadata, warranties: undefined } }];
    const doc = await buildSaleDocument(container(CATALOG, plain), "s1", "receipt_duo", { withPhotoUrls: true });
    expect(doc.own_frame_notice).toBeNull();
    expect(doc.warranty_notes).toEqual([]);
    expect(getPosSettings).not.toHaveBeenCalled();
  });

  it("an F24 sale (metadata.warranty) reads as one frame warranty with its default text; the sale's offered flag is carried", async () => {
    (getSale as jest.Mock).mockResolvedValue({ ...SALE, warranty_offered: true });
    const f24 = [{ ...ITEMS[0], metadata: { ...ITEMS[0].metadata, warranties: undefined, warranty: { months: 12, price_cents: 3000, tax_cents: 0, starts_on: "2026-12-26", expires_on: "2027-12-26" } } }];
    const doc = await buildSaleDocument(container(CATALOG, f24), "s1", "receipt", { withPhotoUrls: true });
    expect(doc.lines![0].warranties).toMatchObject([{ applies_to: "frame", price: 30, included: false }]);
    expect(doc.warranty_notes![0].text.es).toContain("sobre la montura, pagada ($30.00). Vigente hasta el 26 dic 2027.");
    expect(doc.warranty_offered).toBe(true);
  });

  it("debugPhotos: a reason on each line without a photo, no key and no link in it", async () => {
    (presignPrescriptionUrl as jest.Mock).mockResolvedValue(null);
    const doc = await buildSaleDocument(container({ product: [{ id: "p1" }] }, ITEMS), "s1", "receipt", { withPhotoUrls: true, debugPhotos: true });
    const debug = doc.lines!.map((l) => l.photo_debug);
    expect(debug).toEqual([
      { source: "catalog", reason: "no_thumbnail" },
      { source: "customer_photo", reason: "signing_unavailable" },
      { source: "store_photo", reason: "no_photo_key" },
    ]);
    expect(JSON.stringify(debug)).not.toMatch(/http|posframe|secret/);
  });
});

describe("GET documents ?debug=photos is for the owner and superadmins only", () => {
  const call = async (isAdmin: boolean, query: Record<string, string>) => {
    (posScope as jest.Mock).mockResolvedValue({ is_admin: isAdmin });
    (saleInScope as jest.Mock).mockResolvedValue({ id: "s1" });
    const json = jest.fn();
    await documentsGet({ scope: container({ product: [{ id: "p1" }] }, ITEMS), params: { id: "s1" }, query } as never, { json } as never);
    return json.mock.calls[0][0].document.lines as Array<{ photo_debug?: unknown }>;
  };

  it("admin with the flag sees it; admin without it and a seller with it do not", async () => {
    expect((await call(true, { kind: "receipt", debug: "photos" })).some((l) => l.photo_debug)).toBe(true);
    expect((await call(true, { kind: "receipt" })).some((l) => l.photo_debug)).toBe(false);
    expect((await call(false, { kind: "receipt", debug: "photos" })).some((l) => l.photo_debug)).toBe(false);
  });
});
