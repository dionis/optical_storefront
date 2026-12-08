/**
 * In-memory stand-in for the seller module and the container around it, for the F18 affiliate tests.
 * It enforces the one rule the real database enforces that matters here: two live promoters with a password cannot share an email.
 */
type Row = Record<string, unknown>;

const DEFAULTS: Row = {
  kind: "counter",
  status: "approved",
  active: true,
  commission_pct: 0,
  customer_discount_pct: 0,
  login_failures: 0,
  token_version: 1,
  allow_self_edit: true,
  password_hash: null,
  locked_until: null,
  reset_token_hash: null,
  reset_expires_at: null,
  deleted_at: null,
};

export function makeFakeSellerService() {
  const rows: Row[] = [];
  const settings: Row[] = [];
  let n = 0;
  const matches = (r: Row, f: Row) => Object.entries(f).every(([k, v]) => r[k] === v);
  const checkUnique = (candidate: Row) => {
    if (candidate["kind"] !== "promoter" || !candidate["password_hash"] || !candidate["email"] || candidate["deleted_at"]) return;
    const clash = rows.find((r) => r !== candidate && r["id"] !== candidate["id"] && !r["deleted_at"] && r["kind"] === "promoter" && r["password_hash"] && String(r["email"]).toLowerCase() === String(candidate["email"]).toLowerCase());
    if (clash) throw new Error('duplicate key value violates unique constraint "IDX_seller_promoter_login_email"');
  };
  const svc = {
    rows,
    settings,
    async listSellers(filter: Row = {}) {
      return rows.filter((r) => matches(r, filter)).map((r) => ({ ...r }));
    },
    async createSellers(data: Row) {
      const row = { ...DEFAULTS, ...data, id: `sel_${++n}` };
      checkUnique(row);
      rows.push(row);
      return { ...row };
    },
    async updateSellers(list: Row[]) {
      const out: Row[] = [];
      for (const patch of list) {
        const row = rows.find((r) => r["id"] === patch["id"]);
        if (!row) continue;
        const next = { ...row, ...patch };
        checkUnique(next);
        Object.assign(row, patch);
        out.push({ ...row });
      }
      return out;
    },
    async listAffiliateSettings(filter: Row = {}) {
      return settings.filter((r) => matches(r, filter)).map((r) => ({ ...r }));
    },
    async createAffiliateSettings(data: Row) {
      settings.push({ ...data });
      return data;
    },
    async updateAffiliateSettings(data: Row) {
      const row = settings.find((r) => r["id"] === data["id"]);
      if (row) Object.assign(row, data);
      return row;
    },
  };
  return svc;
}

export function makeFakeContainer(svc: ReturnType<typeof makeFakeSellerService>, extra: Record<string, unknown> = {}) {
  const logs: string[] = [];
  const logger = { info: (m: string) => logs.push(`info ${m}`), warn: (m: string) => logs.push(`warn ${m}`), error: (m: string) => logs.push(`error ${m}`) };
  const notifications: Row[] = [];
  const registry: Record<string, unknown> = {
    seller: svc,
    logger,
    notification: { createNotifications: async (n: Row) => void notifications.push(n) },
    ...extra,
  };
  return {
    container: { resolve: (k: string) => registry[k] } as never,
    logs,
    notifications,
  };
}
