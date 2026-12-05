import {
  OFFLINE_STATUSES,
  countsByStatus,
  itemsForPanel,
  offlineAccessFor,
  pageWindow,
  panelRow,
  parseOfflineRequest,
  planStatusChange,
  storeOfflineRequest,
  toRow,
  type OfflineRequestInput,
  type OfflineRequestStore,
} from "../src/lib/offline-request";
import { isAllowedForRestrictedRole } from "../src/lib/staff-roles";

const ID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const item = (over: Record<string, unknown> = {}) => ({
  kind: "frame",
  slug: "dc406",
  title: "DC406",
  sku: "",
  color: "negro",
  qty: 1,
  shown_price: 120,
  lens_summary: "",
  ...over,
});
const body = (over: Record<string, unknown> = {}) => ({
  v: 1,
  id: ID,
  created_at: "2026-12-05T18:30:00.000Z",
  locale: "es",
  contact: { name: "Ana Pérez", phone: "+1 555 123 4567", email: "" },
  consent: true,
  items: [item()],
  shown_total: 120,
  note: "",
  website: "",
  ...over,
});
const ok = (b: unknown): OfflineRequestInput => {
  const r = parseOfflineRequest(b);
  if (r.kind !== "ok") throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.data;
};
const invalid = (b: unknown) => {
  const r = parseOfflineRequest(b);
  return r.kind === "invalid" ? r.issues.map((i) => i.path) : r.kind;
};

describe("parseOfflineRequest", () => {
  it("accepts the contract's payload, with and without the server-only item fields", () => {
    expect(parseOfflineRequest(body()).kind).toBe("ok");
    const rx = { sphere_od: -2.25, cyl_od: -0.5, axis_od: 90 };
    const full = body({ items: [item({ kind: "configured", variant_id: "variant_1", lens_selection: { type: "progressive", rx } })] });
    expect(ok(full).items[0].lens_selection).toEqual({ type: "progressive", rx });
    expect(ok(body({ items: [item({ variant_id: null, lens_selection: null })], shown_total: null })).shown_total).toBeNull();
    expect(ok(body({ items: [item({ shown_price: null })], contact: { name: "Ana", phone: "1234567", email: "ana@example.com" } }))).toBeTruthy();
  });

  it("a filled `website` is a bot: dropped before anything else is checked", () => {
    expect(parseOfflineRequest(body({ website: "http://spam" }))).toEqual({ kind: "honeypot", id: ID });
    // Even a malformed payload gets the quiet 200, and a junk id is not echoed.
    expect(parseOfflineRequest({ website: "x", id: "<script>" })).toEqual({ kind: "honeypot", id: null });
  });

  it("rejects what the contract forbids", () => {
    expect(invalid(null)).toEqual([""]);
    expect(invalid(body({ v: 2 }))).toContain("v");
    expect(invalid(body({ id: "not-a-uuid" }))).toContain("id");
    expect(invalid(body({ id: "3f2b8c1e-9a4d-1e6f-8b7a-1c2d3e4f5a6b" }))).toContain("id"); // not v4
    expect(invalid(body({ created_at: "yesterday" }))).toContain("created_at");
    expect(invalid(body({ locale: "fr" }))).toContain("locale");
    expect(invalid(body({ consent: false }))).toContain("consent");
    expect(invalid(body({ consent: undefined }))).toContain("consent");
    expect(invalid(body({ note: "x".repeat(501) }))).toContain("note");
    expect(invalid(body({ shown_total: "120" }))).toContain("shown_total");
    expect(invalid(body({ extra: 1 }))).toBe("ok"); // unknown keys are ignored (a newer storefront must not be refused)
  });

  it("checks the contact", () => {
    expect(invalid(body({ contact: { name: "A", phone: "1234567", email: "" } }))).toContain("contact.name");
    expect(invalid(body({ contact: { name: "x".repeat(81), phone: "1234567", email: "" } }))).toContain("contact.name");
    expect(invalid(body({ contact: { name: "Ana", phone: "123456", email: "" } }))).toContain("contact.phone");
    expect(invalid(body({ contact: { name: "Ana", phone: "1".repeat(21), email: "" } }))).toContain("contact.phone");
    expect(invalid(body({ contact: { name: "Ana", phone: "1234567", email: "nope" } }))).toContain("contact.email");
  });

  it("checks the items: 1..20, kinds, quantity 1..10", () => {
    expect(invalid(body({ items: [] }))).toContain("items");
    expect(parseOfflineRequest(body({ items: Array.from({ length: 20 }, () => item()) })).kind).toBe("ok");
    expect(invalid(body({ items: Array.from({ length: 21 }, () => item()) }))).toContain("items");
    expect(invalid(body({ items: [item({ kind: "lens" })] }))).toContain("items.0.kind");
    expect(invalid(body({ items: [item({ qty: 0 })] }))).toContain("items.0.qty");
    expect(invalid(body({ items: [item({ qty: 11 })] }))).toContain("items.0.qty");
    expect(invalid(body({ items: [item({ qty: 1.5 })] }))).toContain("items.0.qty");
    expect(invalid(body({ items: [item({ shown_price: -1 })] }))).toContain("items.0.shown_price");
    expect(invalid(body({ items: [item({ shown_price: Number.NaN })] }))).toContain("items.0.shown_price");
    expect(invalid(body({ items: [item({ lens_selection: "rx" })] }))).toContain("items.0.lens_selection");
  });

  it("never echoes a submitted value in its issues (the prescription is health data)", () => {
    const r = parseOfflineRequest(body({ items: [item({ lens_selection: "SECRET-RX-VALUE" })] }));
    expect(r.kind).toBe("invalid");
    expect(JSON.stringify(r)).not.toContain("SECRET-RX-VALUE");
  });
});

/** A fake of the module service with a unique index on request_id. */
function fakeStore(opts: { racer?: boolean; failCreate?: boolean } = {}) {
  const rows: Array<Record<string, unknown>> = [];
  const calls = { create: 0, list: 0 };
  const store: OfflineRequestStore = {
    async listOfflineRequests(filter) {
      calls.list++;
      return rows.filter((r) => r.request_id === filter.request_id) as never;
    },
    async createOfflineRequests(data) {
      calls.create++;
      if (opts.racer) rows.push({ id: "ofr_other", request_id: data.request_id }); // the other retry won
      if (opts.failCreate || opts.racer) throw new Error("duplicate key value violates unique constraint");
      rows.push({ id: `ofr_${rows.length + 1}`, ...data });
      return rows[rows.length - 1];
    },
  };
  return { store, rows, calls };
}

describe("storeOfflineRequest (idempotent)", () => {
  it("stores a new request as `new`, with the payload as it came", async () => {
    const { store, rows } = fakeStore();
    const data = ok(body({ items: [item({ lens_selection: { rx: { sphere_od: -1 } } })], contact: { name: "Ana", phone: "1234567", email: "" } }));
    expect(await storeOfflineRequest(store, data)).toEqual({ duplicate: false });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ request_id: ID, status: "new", name: "Ana", email: null, locale: "es", shown_total: 120, note: "" });
    expect((rows[0].items as Array<Record<string, unknown>>)[0].lens_selection).toEqual({ rx: { sphere_od: -1 } });
    expect(rows[0].client_created_at).toEqual(new Date("2026-12-05T18:30:00.000Z"));
  });

  it("the same id again is a duplicate and writes nothing", async () => {
    const { store, rows, calls } = fakeStore();
    await storeOfflineRequest(store, ok(body()));
    expect(await storeOfflineRequest(store, ok(body({ note: "changed" })))).toEqual({ duplicate: true });
    expect(rows).toHaveLength(1);
    expect(calls.create).toBe(1);
  });

  it("losing the race on the unique index is a duplicate, not an error", async () => {
    const { store, rows } = fakeStore({ racer: true });
    expect(await storeOfflineRequest(store, ok(body()))).toEqual({ duplicate: true });
    expect(rows).toHaveLength(1);
  });

  it("a real failure (no row with that id afterwards) is re-thrown", async () => {
    const { store } = fakeStore({ failCreate: true });
    await expect(storeOfflineRequest(store, ok(body()))).rejects.toThrow("duplicate key");
  });

  it("toRow keeps an empty email as null", () => {
    expect(toRow(ok(body())).email).toBeNull();
  });
});

describe("planStatusChange", () => {
  const now = new Date("2026-12-06T10:00:00Z");
  it("a real change stamps who and when", () => {
    expect(planStatusChange("new", "contacted", "user_1", now)).toEqual({ kind: "change", patch: { status: "contacted", handled_by: "user_1", handled_at: now } });
    expect(planStatusChange("contacted", "converted", "user_2", now)).toMatchObject({ kind: "change", patch: { status: "converted", handled_by: "user_2" } });
  });
  it("the same status changes nothing (so who handled it first is kept)", () => {
    expect(planStatusChange("contacted", "contacted", "user_2", now)).toEqual({ kind: "unchanged" });
  });
  it("a mistake can be undone, and every status is reachable", () => {
    for (const from of OFFLINE_STATUSES) {
      for (const to of OFFLINE_STATUSES) {
        expect(planStatusChange(from, to, "u", now).kind).toBe(from === to ? "unchanged" : "change");
      }
    }
  });
  it("only the four statuses exist; there is no delete", () => {
    expect(OFFLINE_STATUSES).toEqual(["new", "contacted", "converted", "discarded"]);
    for (const bad of ["deleted", "delete", "", null, undefined, 3, "NEW"]) {
      expect(planStatusChange("new", bad, "u", now)).toEqual({ kind: "invalid_status" });
    }
  });
});

describe("what the panel sees", () => {
  const rx = { rx: { sphere_od: -2.25 } };
  const row = {
    id: "ofr_1",
    request_id: ID,
    status: "new",
    name: "Ana",
    phone: "1234567",
    email: null,
    locale: "es",
    items: [item({ kind: "configured", lens_summary: "Progresivo · 1.67", variant_id: "variant_1", lens_selection: rx }), item()],
    shown_total: "240.5",
    note: "",
    client_created_at: new Date("2026-12-05T18:30:00Z"),
    handled_by: null,
    handled_at: null,
    created_at: new Date("2026-12-05T18:31:00Z"),
  };

  it("the list never carries the lens selection, only a flag and the summary", () => {
    const out = panelRow(row, false);
    const items = out.items as Array<Record<string, unknown>>;
    expect(items[0]).toMatchObject({ lens_summary: "Progresivo · 1.67", has_lens_selection: true, variant_id: "variant_1" });
    expect(items[0]).not.toHaveProperty("lens_selection");
    expect(items[1]).toMatchObject({ has_lens_selection: false });
    expect(JSON.stringify(out)).not.toContain("sphere_od");
  });

  it("the detail returns it only when asked for with permission", () => {
    expect(JSON.stringify(panelRow(row, true))).toContain("sphere_od");
    const items = itemsForPanel(row.items, true);
    expect(items[0].lens_selection).toEqual(rx);
    expect(items[1].lens_selection).toBeNull();
  });

  it("numbers and dates come out normalised", () => {
    const out = panelRow(row, false);
    expect(out.shown_total).toBe(240.5);
    expect(out.created_at).toBe("2026-12-05T18:31:00.000Z");
    expect(out.handled_at).toBeNull();
    expect(panelRow({ ...row, shown_total: null }, false).shown_total).toBeNull();
  });

  it("does not mutate the stored items", () => {
    panelRow(row, false);
    expect((row.items[0] as Record<string, unknown>).lens_selection).toEqual(rx);
  });

  it("who may read: admins everything, supervisors and managers without the prescription, sellers nothing", () => {
    expect(offlineAccessFor({ is_admin: true, role: "owner" })).toEqual({ allowed: true, rx: true });
    expect(offlineAccessFor({ is_admin: true, role: "superadmin" })).toEqual({ allowed: true, rx: true });
    expect(offlineAccessFor({ is_admin: false, role: "supervisor" })).toEqual({ allowed: true, rx: false });
    expect(offlineAccessFor({ is_admin: false, role: "manager" })).toEqual({ allowed: true, rx: false });
    expect(offlineAccessFor({ is_admin: false, role: "seller" })).toEqual({ allowed: false, reason: "forbidden_role" });
    expect(offlineAccessFor({ is_admin: false, role: null })).toEqual({ allowed: false, reason: "forbidden_role" });
  });

  it("the guard lets restricted roles reach only these routes (the route then refuses sellers)", () => {
    expect(isAllowedForRestrictedRole("GET", "/admin/offline-requests?status=new&limit=20")).toBe(true);
    expect(isAllowedForRestrictedRole("GET", "/admin/offline-requests/ofr_1")).toBe(true);
    expect(isAllowedForRestrictedRole("POST", "/admin/offline-requests/ofr_1/status")).toBe(true);
    expect(isAllowedForRestrictedRole("DELETE", "/admin/offline-requests/ofr_1")).toBe(false);
    expect(isAllowedForRestrictedRole("POST", "/admin/offline-requests/ofr_1")).toBe(false);
    expect(isAllowedForRestrictedRole("GET", "/admin/offline-requests/ofr_1/status")).toBe(false);
  });

  it("counts per status include zeros and ignore unknown statuses", () => {
    expect(countsByStatus([{ status: "new", n: "3" }, { status: "converted", n: 1 }, { status: "weird", n: 9 }])).toEqual({ new: 3, contacted: 0, converted: 1, discarded: 0 });
  });

  it("pages are capped", () => {
    expect(pageWindow(undefined, undefined)).toEqual({ limit: 20, offset: 0 });
    expect(pageWindow("500", "-4")).toEqual({ limit: 100, offset: 0 });
    expect(pageWindow("10", "30")).toEqual({ limit: 10, offset: 30 });
  });
});
