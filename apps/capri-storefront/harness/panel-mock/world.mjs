// Mundo simulado (F1 auditoría): 2 tiendas + web, vendedores, ~150 ventas nov-dic 2026. Determinista.
let seed = 20261205;
export const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
export const TODAY = "2026-12-05";
export const STORES = [
  { id: "est_01", code: "Op1", name: "Fry Family Clinic", color: "#1B7F4C", kind: "own", active: true, is_active: true, address: "1200 Fry Rd, Houston TX", phone: "(713) 555-0101", hours: null, settlement_pct: null, receipt_note: null, created_at: "2026-01-10T00:00:00Z" },
  { id: "est_02", code: "Op2", name: "El Rancho 39", color: "#B5651D", kind: "own", active: true, is_active: true, address: "3920 W Flagler St, Miami FL", phone: "(305) 555-0139", hours: null, settlement_pct: null, receipt_note: "Garantía 30 días", created_at: "2026-01-10T00:00:00Z" },
];
export const SELLERS = [
  { id: "sel_1", code: "DAN", name: "Daniela Ruiz", establishment_id: "est_02", active: true, commission_pct: 5 },
  { id: "sel_2", code: "RR01", name: "Rafael Rojas", establishment_id: "est_02", active: true, commission_pct: null },
  { id: "sel_3", code: "MAR", name: "Marilin García", establishment_id: "est_01", active: true, commission_pct: 4 },
  { id: "sel_4", code: "LUC", name: "Lucía Pérez", establishment_id: "est_01", active: true, commission_pct: 4 },
];
const NAMES = ["Marilin García", "José Hernández", "Ana Lugo", "Pedro Ramos", "Carmen Díaz", "Luis Torres", "Yamila Cruz", "Orlando Pérez", "Maritza Soto", "Eduardo Vega", "Lázaro Peña", "Isabel Ortiz", "Rosa Medina", "Julio Castro"];
const BRANDS = [["DiCaprio", "DC241"], ["Flexure", "FX102"], ["Ray-Ban", "RB5154"], ["Rubi Lens", "RL-08"], ["Oakley", "OX8046"], ["Capri", "CP-310"]];
const LENS = [
  [{ es: "Monofocal · CR-39", en: "Single vision · CR-39" }, 90], [{ es: "Progresivo gama media · Policarbonato · AR", en: "Mid progressive · Polycarbonate · AR" }, 270],
  [{ es: "Monofocal · Policarbonato · Fotocromático", en: "Single vision · Poly · Photochromic" }, 180], [{ es: "Bifocal · CR-39", en: "Bifocal · CR-39" }, 140],
];
const STAGES = ["confirmed", "in_lab", "shipped", "in_transit", "delivered"];
const PRODUCT_COST = { DiCaprio: 17, Flexure: 14, "Ray-Ban": 52, "Rubi Lens": 12, Oakley: 60, Capri: 20 };

export const SALES = [];
let n1 = 100, n2 = 100;
const start = Date.parse("2026-10-20T12:00:00Z");
for (let d = 0; d < 47; d++) {
  const day = new Date(start + d * 864e5); if (day.getUTCDay() === 0) continue;
  const k = 2 + Math.floor(rnd() * 4);
  for (let i = 0; i < k; i++) {
    const store = rnd() < 0.55 ? STORES[1] : STORES[0]; const web = rnd() < 0.12;
    const [brand, model] = pick(BRANDS); const [lens, lensP] = pick(LENS);
    const frameP = brand === "Ray-Ban" || brand === "Oakley" ? 160 : 90 + Math.floor(rnd() * 3) * 20;
    const total = Math.round((frameP + lensP) * (rnd() < 0.15 ? 0.9 : 1) * 100) / 100;
    const paidFull = rnd() < 0.78; const paid = paidFull ? total : Math.round(total * (0.3 + rnd() * 0.4) * 100) / 100;
    const seller = SELLERS.filter((s) => s.establishment_id === store.id)[Math.floor(rnd() * 2)];
    const age = Math.round((Date.parse("2026-12-05T12:00:00Z") - day.getTime()) / 864e5);
    const id = web ? `order_${n1}` : `sale_${(n2++)}`; const number = web ? `#${n1++ + 40}` : `${store.code}-${String(n2 + 20).padStart(6, "0")}`;
    const stage = age > 14 ? "delivered" : age > 9 ? pick(["shipped", "delivered", "in_transit"]) : age > 4 ? pick(["in_lab", "shipped"]) : pick(["confirmed", "in_lab"]);
    const cost = Math.round(((PRODUCT_COST[brand] || 20) + lensP * 0.22 + 10) * 100) / 100;
    SALES.push({
      order_id: "order_" + SALES.length, sale_id: web ? null : id, number, channel: web ? "web" : "pos", establishment_id: web ? null : store.id,
      seller_code: web ? null : seller.code, customer: pick(NAMES), sold_at: day.toISOString(), total, discount: rnd() < 0.15 ? 10 : 0, units: 1, status: "completed",
      items: `${brand} ${model} + ${lens.es}`, paid, balance: Math.round((total - paid) * 100) / 100, customer_phone: "(305) 555-" + String(1000 + SALES.length * 7).slice(-4),
      frame_brand: brand, frame_model: model, frame_color: pick(["Negro", "Carey", "Dorado", "Azul"]), frame_sku: model + "-01", own_frame: rnd() < 0.06, has_rx: true, lens: { design: "sv", material: "cr39", photo: null, ar: null }, lens_summary: lens,
      net: total, cost, fee: paidFull ? Math.round(total * 0.029 * 100) / 100 : 0, commission: web ? 0 : Math.round(total * (seller.commission_pct || 0) / 100 * 100) / 100,
      profit: 0, margin_pct: 0, missing_cost: rnd() < 0.05, _stage: stage, _day: day.toISOString().slice(0, 10), _store: web ? "web" : store.id, _age: age,
    });
    const s = SALES[SALES.length - 1]; s.profit = Math.round((s.net - s.cost - s.fee - s.commission) * 100) / 100; s.margin_pct = Math.round(s.profit / s.net * 1000) / 10;
    s.waterfall = { gross: s.total, tax: 0, net: s.net, cogs: s.cost, gross_profit: s.net - s.cost, gross_profit_pct: Math.round((s.net - s.cost) / s.net * 1000) / 10, variable: { seller_commission: s.commission, payment_fee: s.fee, percent_rules: [{ key: "reserva", label: "Reserva para devoluciones", amount: Math.round(s.net * 0.03 * 100) / 100 }], manual: 0 }, contribution: s.profit, contribution_pct: s.margin_pct };
  }
}
export const inRange = (s, from, to, store) => s._day >= from && s._day <= to && (!store || store === "all" || s._store === store);
export const sum = (a, f) => Math.round(a.reduce((x, y) => x + (Number(f(y)) || 0), 0) * 100) / 100;
export function figures(list) {
  const sales = sum(list, (s) => s.total), cost = sum(list, (s) => s.cost), fee = sum(list, (s) => s.fee), commission = sum(list, (s) => s.commission);
  const net = sales; const profit = Math.round((net - cost - fee - commission) * 100) / 100;
  return { sales, net, tax: 0, cost, fee, commission, profit, margin_pct: net ? Math.round(profit / net * 1000) / 10 : null, paid: sum(list, (s) => s.paid), balance: sum(list, (s) => s.balance), count: list.length, units: list.length, avg_ticket: list.length ? Math.round(sales / list.length * 100) / 100 : 0,
    waterfall: { gross: sales, tax: 0, net, cogs: cost, gross_profit: Math.round((net - cost) * 100) / 100, gross_profit_pct: net ? Math.round((net - cost) / net * 1000) / 10 : null, variable: { seller_commission: commission, payment_fee: fee, percent_rules: [{ key: "reserva", label: "Reserva para devoluciones", amount: Math.round(net * 0.03 * 100) / 100 }], manual: 0, total: Math.round((commission + fee + net * 0.03) * 100) / 100 }, contribution: Math.round((net - cost - fee - commission - net * 0.03) * 100) / 100, contribution_pct: null } };
}

// F15: impuesto de venta por venta (contrato F16 §3). Determinista: 1 de cada 2 ventas de caja lleva 8,25 % (el resto, exenta). Solo con MOCK_F16 ≠ 0.
const r2w = (v) => Math.round(v * 100) / 100;
export const taxOf = (s) => (process.env.MOCK_F16 !== "0" && s.channel === "pos" && SALES.indexOf(s) % 2 === 0 ? r2w(s.total * 0.0825) : 0);
/** Margen de contribución de UNA venta (ingreso neto − costo − cobro − comisión − reserva), a centavos. */
export const contribOf = (s) => r2w(s.net - s.cost - s.fee - s.commission - s.net * 0.03);
