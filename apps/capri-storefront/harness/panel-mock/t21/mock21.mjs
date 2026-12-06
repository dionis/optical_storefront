import fs from "node:fs";
import { respond as base, install } from "../t20/mock.mjs";
export { install };
const FX = JSON.parse(fs.readFileSync(new URL("./fixtures.json", import.meta.url)));
export const S = [
  { id: "est_a", code: "OP1", name: "Fry Family Clinic", color: "#1B7F4C", active: true },
  { id: "est_b", code: "OP2", name: "El Rancho 39", color: "#B5651D", active: true },
];
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
export const mode = { fail: false, empty: false };
export function respond(method, p, u) {
  const q = Object.fromEntries(u.searchParams);
  if (p === "/admin/pos/context") return j({ stores: S, establishments: S, is_admin: true, role: "owner", terminals: [], methods: [], payment_methods: [], seller: null, settings: {} });
  if (p === "/admin/establishments") return j({ establishments: S, stores: S });
  if (p === "/admin/pos/statement") return j({ store: { id: "all", kind: "all", code: "ALL", name: "Todas" }, business: { name: "Óptica", address: "" }, period: { from: "2026-12-01", to: "2026-12-05" }, totals: { sales: 0, count: 0, units: 0, paid: 0, balance: 0, voided: 0, discount: 0, tax: 0, net: 0, cost: 0, profit: 0 }, sales: [], by_method: [], by_seller: [], by_day: [], sellers: [], days: [], methods: [], settlement: null, access: { profit: true } });
  if (p.startsWith("/admin/store-costs/")) {
    if (mode.fail) return j({ message: "boom" }, 500);
    const key = p + "?" + Object.entries(q).sort().map(([k, v]) => k + "=" + v).join("&");
    return FX[key] ? j(FX[key]) : j({ message: "no fixture " + key }, 404);
  }
  return base(method, p, u);
}
