import { POST } from "../src/api/admin/pos/sales/route";
import { POST as QUOTE } from "../src/api/admin/pos/quote/route";
import { POST as SETTINGS, GET as SETTINGS_GET } from "../src/api/admin/pos/settings/route";
import { GET as CONTEXT } from "../src/api/admin/pos/context/route";
import { checkPrescriptions, createPosSale } from "../src/lib/pos-data";
import { getPosSettings, savePosSettings } from "../src/lib/pos-settings";
import { recordAudit } from "../src/lib/audit";

/**
 * F17: lo que hace el servidor con `rx_use` al registrar una venta del mostrador: lo valida (400 invalid_rx_use),
 * lo normaliza, lo manda a guardar y a las reglas de lentes; el ajuste de la tienda lo puede apagar.
 */
jest.mock("../src/lib/warranty-data", () => ({ listWarranties: jest.fn(async () => []) }));
jest.mock("../src/lib/alerts-data", () => ({ emitAlert: jest.fn() }));
jest.mock("../src/lib/pos-after-sale", () => ({ runAfterSale: jest.fn() }));
jest.mock("../src/lib/audit", () => ({ recordAudit: jest.fn(async () => undefined) }));
jest.mock("../src/lib/pos-data", () => ({
  PosError: class PosError extends Error {
    constructor(public reason: string, public status = 422, public extra: Record<string, unknown> = {}) {
      super(reason);
    }
  },
  checkPrescriptions: jest.fn(() => ({ warnings: [] })),
  createPosSale: jest.fn(),
  listPaymentMethods: jest.fn(async () => []),
  listTerminals: jest.fn(async () => [{ id: "t1", is_active: true }]),
  rxContexts: jest.fn(() => []),
  rxDesigns: jest.fn(() => [{ code: "sv-basic", category: "sv", requires_add: false }]),
  ensureTerminal: jest.fn(async () => []),
  VOID_REASONS: [],
}));
jest.mock("../src/lib/pos-promotion", () => ({
  quoteWithPromotion: jest.fn(async () => ({ quote: { total_cents: 1000, discount_pct: 0, below_minimum: false, lines: [] }, promotion: null, discount_source: "manual" })),
}));
jest.mock("../src/lib/pos-route", () => ({
  ownSalesOnly: jest.fn(),
  posHandler: (_req: unknown, _res: unknown, fn: () => Promise<void>) => fn(),
  posScope: jest.fn(async () => ({ user_id: "u1", seller_code: "S1", is_admin: true, role: "owner", privileges: [] })),
  scopeStoreIds: jest.fn(),
  sellableStore: jest.fn(async () => ({ id: "s1", code: "S1", name: "Store" })),
  canVoid: jest.fn(() => true),
}));
jest.mock("../src/lib/pos-settings", () => ({
  discountLimitFor: jest.fn(() => null),
  getPosSettings: jest.fn(),
  savePosSettings: jest.fn(),
  settingsDenied: jest.requireActual("../src/lib/pos-settings").settingsDenied,
  DEFAULT_DISCOUNT_LIMITS: {},
  MAX_DISCOUNT_LIMIT: 50,
}));
jest.mock("../src/lib/pos", () => ({
  cleanCustomer: jest.fn(() => ({ customer: { email: "" } })),
  cleanDiscountPct: jest.fn(() => ({ pct: 0 })),
  cleanLines: jest.fn(() => ({ lines: [] })),
  cleanPayments: jest.fn(() => ({ payments: [] })),
  cleanRxMeta: jest.fn(() => ({ rx_date: null, rx_date_approx: false, worn_source: null })),
  discountNeedsApproval: jest.fn(() => false),
  needsPrescription: jest.fn(() => true),
  sellerTillProblem: jest.fn(() => null),
  missingCustomerData: jest.fn(() => []),
  sellableStores: jest.fn(() => []),
  acceptedAt: jest.fn(() => true),
}));
jest.mock("../src/lib/establishments", () => ({ ONLINE_KIND: "online", listEstablishments: jest.fn(async () => []) }));
jest.mock("../src/lib/promotions-data", () => ({ livePromotions: jest.fn(async () => []) }));
jest.mock("../src/lib/lab-surcharge", () => ({ DEFAULT_LAB_SURCHARGES: [] }));
jest.mock("../src/lib/sale-facts", () => ({ reconcileLabSurcharges: jest.fn() }));

const container = { resolve: () => ({}) } as never;
const SETTING_ON = { enabled: true, default: "full" };
const MULTI = { rx: { od: { sph: -2, add: 2.5 }, os: { sph: -2, add: 2.5 }, seg_height: 18 } };
const MONO = { rx: { od: { sph: -2, add: null }, os: { sph: -2, add: null } } };

const sale = { id: "sale1", number: "S1-1", total: 10, rx_use: "near" };
const post = async (body: Record<string, unknown>) => {
  (createPosSale as jest.Mock).mockResolvedValue(sale);
  const res = { json: jest.fn() };
  let error: { reason?: string; status?: number } | null = null;
  try {
    await POST({ body: { terminal_id: "t1", ...body }, scope: container } as never, res as never);
  } catch (e) {
    error = e as { reason?: string; status?: number };
  }
  return { res, error };
};
const sentUse = () => (createPosSale as jest.Mock).mock.calls[0][1].rxUse;
const checkedUse = () => (checkPrescriptions as jest.Mock).mock.calls[0][5];

beforeEach(() => {
  jest.clearAllMocks();
  (getPosSettings as jest.Mock).mockResolvedValue({ discount_limits: {}, optical_thresholds: {}, rx_use: SETTING_ON });
});

describe("POST /admin/pos/sales con rx_use", () => {
  it("valor desconocido → 400 invalid_rx_use y no se registra nada", async () => {
    const { error } = await post({ prescriptions: { new: MULTI }, rx_use: "bifocal" });
    expect(error).toMatchObject({ reason: "invalid_rx_use", status: 400 });
    expect(createPosSale).not.toHaveBeenCalled();
  });
  it("receta multifocal + near: se guarda near, las reglas de lentes lo ven y la receta viaja COMPLETA", async () => {
    await post({ prescriptions: { new: MULTI }, rx_use: "near" });
    expect(sentUse()).toBe("near");
    expect(checkedUse()).toBe("near");
    const sent = (createPosSale as jest.Mock).mock.calls[0][1].prescriptions.new;
    expect(sent.rx.od.add).toBe(2.5); // la receta no se altera
    expect(sent.rx.seg_height).toBe(18);
  });
  it("multifocal + distance", async () => {
    await post({ prescriptions: { new: MULTI }, rx_use: "distance" });
    expect(sentUse()).toBe("distance");
  });
  it("sin rx_use: toda la receta (el valor inicial del ajuste es full)", async () => {
    await post({ prescriptions: { new: MULTI } });
    expect(sentUse()).toBe("full");
  });
  it("sin rx_use y con el defecto de la tienda cambiado: el defecto", async () => {
    (getPosSettings as jest.Mock).mockResolvedValue({ rx_use: { enabled: true, default: "distance" } });
    await post({ prescriptions: { new: MULTI } });
    expect(sentUse()).toBe("distance");
  });
  it("monofocal + distance se normaliza a full (no es error)", async () => {
    const { error } = await post({ prescriptions: { new: MONO }, rx_use: "distance" });
    expect(error).toBeNull();
    expect(sentUse()).toBe("full");
  });
  it("monofocal + near: near exige adición (422 rx_use_near_needs_add)", async () => {
    const { error } = await post({ prescriptions: { new: MONO }, rx_use: "near" });
    expect(error).toMatchObject({ reason: "rx_use_near_needs_add", status: 422 });
    expect(createPosSale).not.toHaveBeenCalled();
  });
  it("graduación pendiente (sin receta): full", async () => {
    await post({ rx_pending: true, rx_use: "near" });
    expect(sentUse()).toBe("full");
  });
  it("con el ajuste apagado el servidor fuerza full", async () => {
    (getPosSettings as jest.Mock).mockResolvedValue({ rx_use: { enabled: false, default: "full" } });
    await post({ prescriptions: { new: MULTI }, rx_use: "near" });
    expect(sentUse()).toBe("full");
    expect(checkedUse()).toBe("full");
  });
  it("una venta near deja huella en la bitácora; una full no", async () => {
    await post({ prescriptions: { new: MULTI }, rx_use: "near" });
    await new Promise((r) => setImmediate(r));
    expect(recordAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "sale.rx_use", after: expect.objectContaining({ rx_use: "near" }) }));
    (recordAudit as jest.Mock).mockClear();
    (createPosSale as jest.Mock).mockResolvedValue({ ...sale, rx_use: "full" });
    await POST({ body: { terminal_id: "t1", prescriptions: { new: MULTI } }, scope: container } as never, { json: jest.fn() } as never);
    await new Promise((r) => setImmediate(r));
    expect(recordAudit).not.toHaveBeenCalled();
  });
});

describe("POST /admin/pos/quote con rx_use", () => {
  const quote = async (body: Record<string, unknown>) => {
    const res = { json: jest.fn() };
    let error: { reason?: string; status?: number } | null = null;
    try {
      await QUOTE({ body: { store: "s1", lines: [], ...body }, scope: container } as never, res as never);
    } catch (e) {
      error = e as { reason?: string; status?: number };
    }
    return { res, error };
  };
  it("pasa el uso a las mismas reglas que la venta", async () => {
    await quote({ prescription: MULTI, rx_use: "distance" });
    expect(checkedUse()).toBe("distance");
  });
  it("valor desconocido → 400", async () => {
    expect((await quote({ prescription: MULTI, rx_use: "x" })).error).toMatchObject({ reason: "invalid_rx_use", status: 400 });
  });
});

describe("ajuste de la tienda por la API", () => {
  it("GET trae los valores iniciales: activo y full", async () => {
    const res = { json: jest.fn() };
    await SETTINGS_GET({ scope: container } as never, res as never);
    expect(res.json.mock.calls[0][0].defaults.rx_use).toEqual({ enabled: true, default: "full" });
  });
  it("el dueño lo cambia y queda en la bitácora; un valor roto es 422", async () => {
    const after = { discount_limits: {}, optical_thresholds: {}, lab_surcharges: [], backdate_limits: {}, rx_use: { enabled: false, default: "full" } };
    (savePosSettings as jest.Mock).mockResolvedValue({ before: { ...after, rx_use: SETTING_ON }, after });
    const res = { json: jest.fn() };
    await SETTINGS({ body: { rx_use: { enabled: false } }, scope: container } as never, res as never);
    expect(savePosSettings).toHaveBeenCalledWith(expect.anything(), { rx_use: { enabled: false } }, "u1");
    expect(recordAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ after: expect.objectContaining({ rx_use: { enabled: false, default: "full" } }) }));
    await expect(SETTINGS({ body: { rx_use: { default: "ambos" } }, scope: container } as never, { json: jest.fn() } as never)).rejects.toMatchObject({ reason: "bad_rx_use_setting" });
  });
});

describe("GET /admin/pos/context", () => {
  it("la caja se entera del ajuste", async () => {
    (getPosSettings as jest.Mock).mockResolvedValue({ discount_limits: {}, optical_thresholds: {}, backdate_limits: {}, rx_use: { enabled: false, default: "near" } });
    const res = { json: jest.fn() };
    await CONTEXT({ scope: container, auth_context: { actor_id: "u1" } } as never, res as never);
    expect(res.json.mock.calls[0][0].rx_use).toEqual({ enabled: false, default: "near" });
  });
});
