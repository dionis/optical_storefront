// F22 «Vector fiscal»: API simulada de GET /admin/finance/fiscal-vector para la Parte P (panel). SIN servidores reales.
// Contrato REAL: /home/claude/bk/apps/backend/src/lib/fiscal-vector.ts (tipos y `buildFiscalVector`) e INFORME-F22-servidor.md. Esto es un PORTE a JS de
// ese constructor, alimentado con el desglose F21 que ya sirve routes21.mjs (`breakdownOf`): mismas llaves (`fv.*`), mismos ids de `explain.rows`, mismas
// comprobaciones. Lo que el servidor real toma del libro (estado fiscal, antigüedad de cobros) aquí se FABRICA coherente (ver «Qué simulé» en el informe).
//
// Se APAGA por defecto. Se enciende con MOCK_F22=1 o con `s22.mode.on = true`.
//   · s22.mode.server = "new" | "old"      "old" = servidor sin F22: la ruta contesta 404
//   · s22.mode.salaries = "partial"        forma real: agregado registered:false con missing_months:[] y tiendas sin sueldos en by_store (est_01)
//   · s22.mode.salaries = "none"           sin salarios registrados (los sueldos salen del libro: fijos −sueldos, resultado +sueldos)
//   · s22.mode.optic = "b"                 OTRA óptica (nombre, tiendas, vendedores y moneda distintos): nada del cliente va como literal en el panel
//   · s22.mode.recUnavailable = "report_too_large" | "read_failed"   por cobrar: bloque sin datos con su motivo
//   · s22.mode.noInsurers / s22.mode.people (nombres de pacientes) / s22.mode.cashFail / s22.mode.relationOff (hace fallar un check `data`)
//   · s22.mode.channelSplit = false        sin reparto por canal (una fila «ventas»)
//   · s22.mode.skew                        un saldo por tienda que NO suma (para ver el «no cuadra»)
//   · s22.mode.fail                        500 · s22.mode.raw = <objeto>  respuesta tal cual (p. ej. el ejemplo real del informe)
//   · s22.log                              cada lectura (consulta)
import { breakdownOf, STORES } from "./routes21.mjs";

const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
export const s22 = { mode: { on: process.env.MOCK_F22 === "1", server: "new" }, log: [] };
export const reset22 = (over = {}) => { s22.mode = { on: process.env.MOCK_F22 === "1", server: "new", ...over }; s22.log = []; };

const c = (v) => Math.round((v ?? 0) * 100) + 0;
const d = (x) => x / 100 + 0;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const mo = (x) => ({ amount: d(x), amount_cents: x });
const pct1 = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const CUR = "2026-12";
const AGE = (month) => { const [y, m] = month.split("-").map(Number); const [cy, cm] = CUR.split("-").map(Number); return (cy - y) * 12 + (cm - m); };
const BUCKET_OF = (age) => (age <= 0 ? "d0_30" : age === 1 ? "d31_60" : age === 2 ? "d61_90" : "d90_plus");
const RANGES = [{ key: "d0_30", from: 0, to: 30 }, { key: "d31_60", from: 31, to: 60 }, { key: "d61_90", from: 61, to: 90 }, { key: "d90_plus", from: 91, to: null }];
const BK = RANGES.map((r) => r.key);
const lastDay = (ym) => { const [y, m] = ym.split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`; };

const op = (key, cents, label, label_key) => ({ key, ...(label !== undefined ? { label } : {}), ...(label_key !== undefined ? { label_key } : {}), ...mo(cents) });
const val = (key, value, unit, label) => ({ key, value, ...(unit ? { unit } : {}), ...(label !== undefined ? { label } : {}) });

// ── «Otra óptica»: mismos números, otros nombres (para probar que el panel no lleva al cliente como literal) ──
const OPTIC_B = { name: "Visión Clara Óptica", legal: "Visión Clara Óptica, LLC", tz: "America/Denver", cur: "usd", stores: { est_01: ["VC1", "Centro"], est_02: ["VC2", "Plaza Norte"] }, sellers: { LUZ: "AN1", PAT: "AN2", DAN: "BE1", RR01: "BE2", MAR: "BE3" } };

function agingAgg(rows) {
  // rows: [{store_id, code, name, buckets:{k:{cents,count}}}]
  const buckets = RANGES.map((r) => ({ key: r.key, from: r.from, to: r.to, amount: d(sum(rows.map((x) => x.buckets[r.key].cents))), cents: sum(rows.map((x) => x.buckets[r.key].cents)), count: sum(rows.map((x) => x.buckets[r.key].count)) }));
  const total = sum(buckets.map((b) => b.cents));
  return {
    total: d(total), total_cents: total, count: sum(buckets.map((b) => b.count)), buckets,
    by_store: rows.map((x) => { const t = sum(BK.map((k) => x.buckets[k].cents)); return { store_id: x.store_id, code: x.code, name: x.name, total: d(t), total_cents: t, count: sum(BK.map((k) => x.buckets[k].count)), buckets: BK.map((k) => ({ key: k, cents: x.buckets[k].cents, count: x.buckets[k].count })) }; }),
  };
}

function build(q) {
  const m = s22.mode;
  const store = q.store && q.store !== "all" ? q.store : null;
  const B = breakdownOf({ ...(q.month ? { month: q.month } : { from: q.from, to: q.to }), ...(store ? { store } : {}) });
  const wf0 = B.waterfall;
  const months = B.period.months;
  const skin = m.optic === "b" ? OPTIC_B : null;
  const codeOf = (id) => (skin ? skin.stores[id][0] : STORES.find((s) => s.id === id)?.code);
  const nameOf = (id) => (skin ? skin.stores[id][1] : STORES.find((s) => s.id === id)?.name);
  const sellerCode = (x) => (skin && x ? skin.sellers[x] || x : x);

  // Salarios: los del libro (items con group salaries); `none` los quita del libro (fijos − sueldos).
  const salItemsAll = B.items.filter((x) => x.group === "salaries");
  const noSal = m.salaries === "none";
  // «partial»: forma del servidor real cuando sólo a algunas tiendas les faltan salarios: el agregado dice registered:false con missing_months:[] y el detalle va en by_store.
  const partialSal = m.salaries === "partial";
  const salOfStore = (id, mon) => { const bb = breakdownOf({ ...(mon ? { month: mon } : { from: months[0], to: months[months.length - 1] }), store: id }); return sum(bb.items.filter((x) => x.group === "salaries").map((x) => c(x.charged))); };
  const dropSal = (w, cents) => (noSal && cents ? { ...w, fixed: d(c(w.fixed) - cents), result: d(c(w.result) + cents) } : w);
  const wf = dropSal(wf0, sum(salItemsAll.map((x) => c(x.charged))));
  const items = noSal ? B.items.filter((x) => x.group !== "salaries") : B.items;

  const K = { gross: c(wf.gross), tax: c(wf.tax), net: c(wf.net), cogs: c(wf.cogs), gross_profit: c(wf.gross_profit), commission: c(wf.variable.seller_commission), fee: c(wf.variable.payment_fee), rules: sum(wf.variable.percent_rules.map((r) => c(r.amount))), manual: c(wf.variable.manual), variable: c(wf.variable.total), contribution: c(wf.contribution), fixed: c(wf.fixed), result: c(wf.result) };
  const totalCost = K.cogs + K.variable + K.fixed;
  const from = B.period.from, to = B.period.to, storeId = store;
  const ref = (tab, extra = {}) => ({ tab, store: storeId, from, to, ...extra });
  const explain = {};
  const put = (id, formula_key, operands, rows_ref, result_cents) => { explain[id] = { formula_key, operands, rows_ref, result_cents }; };
  const mkRow = (id, key, label_key, label, cents, extra = {}) => ({ id, key, label_key, label, ...mo(cents), ...extra });
  const rowOps = (rows) => rows.map((r) => op(r.id, r.amount_cents, r.label, r.label_key));
  const mkGroup = (id, key, label_key, rows, extra = {}) => { const subtotal = sum(rows.map((r) => r.amount_cents)); return { id, key, label_key, rows, ...extra, subtotal: d(subtotal), subtotal_cents: subtotal }; };

  // ENTRADAS
  const by = B.sales.by_channel;
  const split = m.channelSplit !== false && by !== null;
  const inRows = [];
  const shipTotal = c(B.sales.shipping_income);
  if (split) {
    const rPos = mkRow("inflow.pos", "pos", "fv.inflow.pos", null, c(by.pos.gross), { sales_count: by.pos.count });
    const rWeb = mkRow("inflow.web", "web", "fv.inflow.web", null, c(by.web.gross), { sales_count: by.web.count });
    const rShip = mkRow("inflow.shipping", "shipping", "fv.inflow.shipping", null, c(by.pos.shipping) + c(by.web.shipping), { sales_count: null });
    inRows.push(rPos, rWeb, rShip);
    for (const [r, f, name] of [[rPos, by.pos, "pos"], [rWeb, by.web, "web"]]) put(r.id, "fv.f.gross_channel", [val("sales", f.count, "count"), op("gross", c(f.gross)), op("tax", c(f.tax)), op("net", c(f.net))], ref("sales", { keys: [name] }), r.amount_cents);
    put(rShip.id, "fv.f.shipping", [val("sales_with_delivery", by.web.count, "count"), op("shipping", rShip.amount_cents)], ref("sales", { keys: ["shipping"] }), rShip.amount_cents);
  } else {
    const rAll = mkRow("inflow.sales", "sales", "fv.inflow.sales", null, K.gross - shipTotal, { sales_count: B.sales.count });
    const rShip = mkRow("inflow.shipping", "shipping", "fv.inflow.shipping", null, shipTotal, { sales_count: null });
    inRows.push(rAll, rShip);
    put(rAll.id, "fv.f.gross_channel", [val("sales", B.sales.count, "count"), op("gross", rAll.amount_cents), op("tax", K.tax)], ref("sales"), rAll.amount_cents);
    put(rShip.id, "fv.f.shipping", [op("shipping", shipTotal)], ref("sales", { keys: ["shipping"] }), shipTotal);
  }
  const inTotal = sum(inRows.map((r) => r.amount_cents));
  put("inflow.total", "fv.f.sum_rows", rowOps(inRows), ref("sales"), inTotal);
  const taxable = c(B.sales.taxable_net), exempt = c(B.sales.exempt_net);
  put("tax.total", "fv.f.tax_collected", [val("sales", B.sales.count, "count"), op("taxable_sales", taxable), op("exempt_sales", exempt), op("sales_tax", K.tax)], ref("sales", { keys: ["tax"] }), K.tax);
  put("tax.taxable", "fv.f.taxable_sales", [op("taxable_sales", taxable), op("sales_tax", K.tax)], ref("sales", { keys: ["tax"] }), taxable);
  put("tax.exempt", "fv.f.exempt_sales", [op("net_goods", taxable + exempt), op("taxable_sales", taxable)], ref("sales", { keys: ["tax"] }), exempt);

  // SALIDAS
  const groups = [];
  const g = B.cogs;
  const cogsLines = (line) => g.lines.filter((l) => l.line === `cogs.${line}`);
  const cogsRows = [["frames", g.frames], ["lenses", g.lenses], ["treatments", g.treatments], ["per_order", g.per_order], ["per_sale", g.per_sale]].map(([k, v]) => {
    const r = mkRow(`out.cogs.${k}`, k, `fv.cogs.${k}`, null, c(v));
    const ops = cogsLines(k).map((l) => op(l.key, c(l.amount), l.label));
    put(r.id, "fv.f.cogs_part", [...ops, val("concepts", ops.length, "count")], ref("gross", { keys: cogsLines(k).map((l) => l.key) }), r.amount_cents);
    return r;
  });
  if (c(g.adjust) !== 0) {
    const r = mkRow("out.cogs.adjust", "adjust", "fv.cogs.adjust", null, c(g.adjust));
    put(r.id, "fv.f.cogs_adjust", [op("cogs_cascade", c(g.total)), op("cogs_parts", sum(cogsRows.map((x) => x.amount_cents))), val("sales_with_manual_cost", g.manual_cost_sales, "count")], ref("gross", { keys: ["adjust"] }), r.amount_cents);
    cogsRows.push(r);
  }
  const gCogs = mkGroup("out.cogs", "cogs", "fv.group.cogs", cogsRows, { tab: "gross" });
  put(gCogs.id, "fv.f.sum_rows", rowOps(cogsRows), ref("gross"), gCogs.subtotal_cents);
  groups.push(gCogs);

  const comRows = B.commissions.sellers.map((s) => {
    const r = mkRow(`out.commissions.${s.seller_code ?? "none"}`, s.seller_code ?? "none", s.seller_code ? null : "fv.commissions.no_seller", sellerCode(s.seller_code), c(s.commission), { pct: s.pct, base_cents: c(s.net_sales), base: d(c(s.net_sales)) });
    put(r.id, "fv.f.commission", [op("net_sales", c(s.net_sales)), val("pct", s.pct, "pct"), op("commission", r.amount_cents)], ref("margin", { keys: [s.seller_code ?? "none"] }), r.amount_cents);
    return r;
  });
  if (c(B.commissions.adjust) !== 0) { const r = mkRow("out.commissions.adjust", "adjust", "fv.commissions.adjust", null, c(B.commissions.adjust)); put(r.id, "fv.f.adjust", [op("cascade", c(B.commissions.total)), op("sellers", sum(comRows.map((x) => x.amount_cents)))], ref("margin"), r.amount_cents); comRows.push(r); }
  const gCom = mkGroup("out.commissions", "commissions", "fv.group.commissions", comRows, { tab: "margin" });
  put(gCom.id, "fv.f.sum_rows", rowOps(comRows), ref("margin"), gCom.subtotal_cents);
  groups.push(gCom);

  const feeRows = B.fees.by_method.map((x) => { const r = mkRow(`out.fees.${x.method_code}`, x.method_code, null, x.method_code, c(x.amount), { count: x.count }); put(r.id, "fv.f.fee_method", [val("payments", x.count, "count"), op("fees", r.amount_cents)], ref("margin", { keys: [x.method_code] }), r.amount_cents); return r; });
  if (c(B.fees.web) !== 0) { const r = mkRow("out.fees.web", "web", "fv.fees.web", null, c(B.fees.web), { count: null }); put(r.id, "fv.f.fee_web", [op("web_gross", split ? c(by.web.gross) + c(by.web.shipping) : 0), op("fees", r.amount_cents)], ref("margin", { keys: ["web"] }), r.amount_cents); feeRows.push(r); }
  const feeResidual = K.fee - sum(feeRows.map((x) => x.amount_cents));
  if (feeResidual !== 0) { const r = mkRow("out.fees.adjust", "adjust", "fv.fees.adjust", null, feeResidual); put(r.id, "fv.f.fee_adjust", [op("cascade", K.fee), op("by_payment_date", sum(feeRows.map((x) => x.amount_cents)))], ref("margin"), r.amount_cents); feeRows.push(r); }
  const gFee = mkGroup("out.fees", "fees", "fv.group.fees", feeRows, { tab: "margin" });
  put(gFee.id, "fv.f.sum_rows", rowOps(feeRows), ref("margin"), gFee.subtotal_cents);
  groups.push(gFee);

  const ruleRows = B.rules.map((r0) => { const r = mkRow(`out.rules.${r0.key}`, r0.key, null, r0.label, c(r0.amount), { pct: r0.pct, base_cents: c(r0.base), base: r0.base, rounding_cents: r0.rounding === null ? null : c(r0.rounding), provision: true, provision_key: "fv.rules.provision" }); put(r.id, "fv.f.rule", [op("base", c(r0.base)), val("pct", r0.pct, "pct"), ...(r0.rounding === null ? [] : [op("rounding", c(r0.rounding))]), op("amount", r.amount_cents)], ref("margin", { keys: [r0.key] }), r.amount_cents); return r; });
  const gRules = mkGroup("out.rules", "rules", "fv.group.rules", ruleRows, { tab: "margin", provision: true, note_key: "fv.rules.provision" });
  put(gRules.id, "fv.f.sum_rows", rowOps(ruleRows), ref("margin"), gRules.subtotal_cents);
  groups.push(gRules);

  const FACTOR = { weekly: "52/12", annual: "1/12", biweekly: "26/12", daily: "365/12", quarterly: "1/3" };
  const itemOps = (it) => [op("typed_amount", c(it.amount), it.description), val("frequency", it.frequency, "text"), ...(FACTOR[it.frequency] ? [val("factor", FACTOR[it.frequency], "ratio")] : []), ...(it.amortize_months ? [val("amortize_months", it.amortize_months, "months")] : []), val("months_charged", it.months_charged, "months"), ...(it.per_sale ? [val("sales", it.sales_count, "count")] : []), ...(it.share_pct !== null ? [op("item_total", c(it.month_total)), val("share_pct", it.share_pct, "pct")] : []), op("charged", c(it.charged))];
  const itemObj = (it) => ({ id: it.id, description: it.description, owner_store: it.owner_store, shared: it.owner_store === null, bucket: it.bucket, tax_category: it.tax_category, frequency: it.frequency, typed_amount: it.amount, share_pct: it.share_pct, months_charged: it.months_charged, ...mo(c(it.charged)) });
  const salItems = items.filter((x) => x.group === "salaries");
  const wagesItems = salItems.filter((x) => x.tax_category !== "payroll_taxes");
  const taxItems = salItems.filter((x) => x.tax_category === "payroll_taxes");
  const wagesCents = sum(wagesItems.map((x) => c(x.charged))), taxesCents = sum(taxItems.map((x) => c(x.charged)));
  const wagesRow = mkRow("out.salaries.wages", "wages", "fv.salaries.wages", null, wagesCents, { items: wagesItems.map(itemObj) });
  const taxesRow = mkRow("out.salaries.payroll_taxes", "payroll_taxes", "fv.salaries.payroll_taxes", null, taxesCents, { items: taxItems.map(itemObj) });
  for (const [r, list] of [[wagesRow, wagesItems], [taxesRow, taxItems]]) {
    put(r.id, "fv.f.sum_items", [...list.map((it) => op(it.id, c(it.charged), it.description)), val("items", list.length, "count")], ref("costs", { ids: list.map((x) => x.id) }), r.amount_cents);
    for (const it of list) put(`out.salaries.item.${it.id}`, "fv.f.cost_item", itemOps(it), ref("costs", { ids: [it.id] }), c(it.charged));
  }
  const registered = !noSal && !partialSal && salItems.length > 0;
  const missing = registered || partialSal ? [] : months.slice();
  const gSal = mkGroup("out.salaries", "salaries", "fv.group.salaries", [wagesRow, taxesRow], { tab: "costs", registered, missing_months: missing, warning_key: registered ? null : "fv.salaries.not_registered" });
  put(gSal.id, "fv.f.sum_rows", [...rowOps([wagesRow, taxesRow]), val("registered", registered, "text"), val("missing_months", missing.join(","), "text")], ref("costs", { ids: salItems.map((x) => x.id) }), gSal.subtotal_cents);

  const manualItems = items.filter((x) => x.group !== "salaries" && x.bucket === "variable" && !x.per_sale);
  const manualRows = manualItems.map((it) => { const r = mkRow(`out.manual.item.${it.id}`, it.id, null, it.description, c(it.charged), { items: [itemObj(it)], tax_category: it.tax_category }); put(r.id, "fv.f.cost_item", itemOps(it), ref("costs", { ids: [it.id] }), r.amount_cents); return r; });
  const gMan = mkGroup("out.manual", "manual", "fv.group.manual", manualRows, { tab: "costs" });
  put(gMan.id, "fv.f.sum_rows", rowOps(manualRows), ref("costs", { ids: manualItems.map((x) => x.id) }), gMan.subtotal_cents);

  const fixedItems = items.filter((x) => x.group !== "salaries" && x.bucket !== "variable");
  const byCat = new Map();
  for (const it of fixedItems) { const k = it.tax_category; if (!byCat.has(k)) byCat.set(k, []); byCat.get(k).push(it); }
  const fixedRows = [...byCat.entries()].map(([cat, list]) => {
    const own = sum(list.filter((x) => x.bucket === "fixed").map((x) => c(x.charged)));
    const shared = sum(list.filter((x) => x.bucket === "shared").map((x) => c(x.charged)));
    const r = mkRow(`out.fixed.${cat}`, cat, `fv.tax.${cat}`, null, own + shared, { tax_category: cat, own_cents: own, shared_cents: shared, own: d(own), shared: d(shared), items: list.map(itemObj) });
    put(r.id, "fv.f.sum_items", [...list.map((it) => op(it.id, c(it.charged), it.description)), op("own", own), op("shared", shared)], ref("costs", { ids: list.map((x) => x.id) }), r.amount_cents);
    for (const it of list) put(`out.fixed.item.${it.id}`, "fv.f.cost_item", itemOps(it), ref("costs", { ids: [it.id] }), c(it.charged));
    return r;
  }).sort((a, z) => z.amount_cents - a.amount_cents || a.key.localeCompare(z.key));
  const gFix = mkGroup("out.fixed", "fixed", "fv.group.fixed", fixedRows, { tab: "costs", own_cents: sum(fixedRows.map((r) => r.own_cents)), shared_cents: sum(fixedRows.map((r) => r.shared_cents)) });
  put(gFix.id, "fv.f.sum_rows", rowOps(fixedRows), ref("costs", { ids: fixedItems.map((x) => x.id) }), gFix.subtotal_cents);
  groups.push(gMan, gSal, gFix);
  const outTotal = sum(groups.map((x) => x.subtotal_cents));
  put("out.total", "fv.f.sum_groups", groups.map((x) => op(x.id, x.subtotal_cents, null, x.label_key)), ref("result"), outTotal);

  // SALDO
  const balance = inTotal - K.tax - outTotal;
  put("balance", "fv.f.balance", [op("inflows", inTotal), op("sales_tax", K.tax), op("outflows", outTotal), op("balance", balance)], ref("result"), balance);
  const marginPct = pct1(balance, K.net);
  put("balance.margin", "fv.f.margin", [op("balance", balance), op("net_sales", K.net), val("margin_pct", marginPct, "pct")], ref("margin"), null);
  const fraction = K.net ? K.contribution / K.net : null;
  const beValue = fraction && fraction > 0 ? Math.round(K.fixed / fraction) : null;
  const be = { fixed: wf.fixed, contribution: wf.contribution, revenue: wf.net, fraction, value: beValue === null ? null : d(beValue), value_cents: beValue, result: wf.result, gap: beValue === null ? null : d(K.net - beValue), gap_cents: beValue === null ? null : K.net - beValue, per_day_left: null };
  put("balance.break_even", "fv.f.break_even", [op("fixed", K.fixed), op("contribution", K.contribution), op("revenue", K.net), val("fraction", fraction, "ratio"), ...(beValue === null ? [] : [op("break_even", beValue)]), ...(be.gap === null ? [] : [op("gap", be.gap_cents)])], ref("breakeven"), beValue);

  // Salarios
  const salByStore = (B.stores.length ? B.stores : STORES).map((s) => { const id = s.id; const tot = noSal ? 0 : salOfStore(id); const lack = (partialSal && /^est_01$/.test(id)) || noSal || tot === 0; return { id, code: codeOf(id), total: d(tot), wages: d(tot), payroll_taxes: 0, registered: !lack, missing_months: lack ? months.slice() : [] }; }).filter((s) => !store || s.id === store);
  const salaries = { key: "salaries", total: d(wagesCents + taxesCents), total_cents: wagesCents + taxesCents, wages: d(wagesCents), wages_cents: wagesCents, payroll_taxes: d(taxesCents), payroll_taxes_cents: taxesCents, wages_in_variable: 0, registered, missing_months: missing, warning_key: registered ? null : "fv.salaries.not_registered", by_store: salByStore.map((s) => ({ ...s, total_cents: c(s.total) })) };
  put("salaries.total", "fv.f.sum_rows", rowOps([wagesRow, taxesRow]), ref("costs", { ids: salItems.map((x) => x.id) }), wagesCents + taxesCents);

  // POR COBRAR (fabricado, coherente): una fracción de lo vendido por tienda y mes, por antigüedad del mes
  let receivables;
  const view = B.stores.length ? B.stores : STORES.map((s) => ({ id: s.id, code: s.code, name: s.name }));
  let recPeriodCents = 0;
  let recInfo = null;
  if (m.recUnavailable) {
    receivables = { available: false, reason: m.recUnavailable };
  } else {
    const RATE = { est_01: 0.06, est_02: 0.09 };
    const stRows = view.filter((s) => !store || s.id === store).map((s) => {
      const bk = Object.fromEntries(BK.map((k) => [k, { cents: 0, count: 0 }]));
      for (const mon of months) { const bb = breakdownOf({ month: mon, store: s.id }); const g2 = c(bb.waterfall.gross); const rc = Math.round(g2 * (RATE[s.id] || 0.07)); if (rc) { const k = BUCKET_OF(AGE(mon)); bk[k].cents += rc; bk[k].count += Math.max(1, Math.round(rc / 9000)); } }
      return { store_id: s.id, code: codeOf(s.id), name: nameOf(s.id), buckets: bk };
    });
    const extra = { est_01: { k: "d90_plus", cents: 18000, count: 2 }, est_02: { k: "d61_90", cents: 9500, count: 1 } };
    const streetRows = stRows.map((r) => { const bk = Object.fromEntries(BK.map((k) => [k, { ...r.buckets[k] }])); const e = extra[r.store_id]; if (e) { bk[e.k].cents += e.cents; bk[e.k].count += e.count; } return { ...r, buckets: bk }; });
    const period = agingAgg(stRows), street = agingAgg(streetRows);
    recPeriodCents = period.total_cents;
    const webCents = split ? c(by.web.gross) + c(by.web.shipping) : null;
    const posPaid = m.cashFail ? null : K.gross - recPeriodCents - (webCents || 0) + (m.relationOff ? 1234 : 0);
    const cashOk = posPaid !== null && webCents !== null;
    const collectedCents = cashOk ? posPaid + webCents : null;
    const collected = { available: cashOk, reason: cashOk ? null : posPaid === null ? "cash_not_read" : "channel_split_unavailable", amount: collectedCents === null ? null : d(collectedCents), amount_cents: collectedCents, pos_cents: posPaid, web_cents: webCents, sales: B.sales.count };
    const recOps = (a) => [...a.buckets.map((x) => op(x.key, x.cents)), val("sales", a.count, "count")];
    const asof = "2026-12-14";
    put("rec.period", "fv.f.receivable_period", [...recOps(period), val("asof", asof, "date")], ref("sales", { keys: ["receivable"] }), period.total_cents);
    put("rec.street", "fv.f.receivable_street", [...recOps(street), val("asof", asof, "date")], ref("sales", { keys: ["receivable"] }), street.total_cents);
    for (const bk of period.buckets) put(`rec.period.${bk.key}`, "fv.f.receivable_bucket", [op("balance", bk.cents), val("sales", bk.count, "count"), val("from_days", bk.from, "days"), val("to_days", bk.to, "days")], ref("sales", { keys: ["receivable", bk.key] }), bk.cents);
    for (const s of period.by_store) put(`rec.store.${s.store_id}`, "fv.f.receivable_store", [op("balance", s.total_cents), val("sales", s.count, "count"), ...s.buckets.map((x) => op(x.key, x.cents))], { ...ref("sales", { keys: ["receivable"] }), store: s.store_id }, s.total_cents);
    put("rec.collected", "fv.f.collected", collectedCents === null ? [val("reason", collected.reason, "text")] : [op("pos_paid", posPaid), op("web_charged", webCents), val("sales", B.sales.count, "count")], ref("sales", { keys: ["collected"] }), collectedCents);
    const relation = { available: collectedCents !== null, sales_gross_cents: inTotal, net_sales_cents: K.net, collected_cents: collectedCents, receivable_cents: recPeriodCents, collected_pct: collectedCents === null ? null : pct1(collectedCents, inTotal), receivable_pct: pct1(recPeriodCents, inTotal), diff_cents: collectedCents === null ? null : inTotal - (collectedCents + recPeriodCents), ok: collectedCents === null ? null : inTotal === collectedCents + recPeriodCents };
    put("rec.relation", "fv.f.receivable_relation", [op("sales_gross", inTotal), op("net_sales", K.net), ...(collectedCents === null ? [] : [op("collected", collectedCents)]), op("receivable", recPeriodCents), val("receivable_pct", relation.receivable_pct, "pct")], ref("sales", { keys: ["receivable", "collected"] }), recPeriodCents);
    let insurers;
    if (m.noInsurers) insurers = { available: false, reason: "role" };
    else {
      const insRows = stRows.slice(0, 1).map((r) => ({ store_id: r.store_id, code: r.code, name: r.name, buckets: Object.fromEntries(BK.map((k) => [k, { cents: k === "d31_60" ? 42000 : 0, count: k === "d31_60" ? 3 : 0 }])) }));
      const ip = agingAgg(insRows);
      insurers = { available: true, period: ip, street: ip, rows: [{ key: "ins_a", payer: "Aseguradora Modelo", total: ip.total, total_cents: ip.total_cents, count: ip.count, oldest_days: 47 }] };
      put("rec.insurers", "fv.f.insurers_owed", [...recOps(ip), val("claims", ip.count, "count")], ref("sales", { keys: ["insurers"] }), ip.total_cents);
    }
    const people = m.people ? { printable: false, truncated: false, rows: [["p1", "Paciente Prueba Uno", 9400, 2, 12], ["p2", "Paciente Prueba Dos", 6200, 1, 40], ["p3", "Paciente Prueba Tres", 3300, 1, 75]].map(([key, name, cents, count, days]) => ({ key, name, total: d(cents), total_cents: cents, count, oldest_days: days, numbers: [], buckets: BK.map((k) => ({ key: k, cents: k === BUCKET_OF(Math.floor(days / 30)) ? cents : 0, count: k === BUCKET_OF(Math.floor(days / 30)) ? count : 0 })) })) } : null;
    const chk = (cents, ok = true) => ({ on_street_cents: street.total_cents, on_street_ok: ok, executive_cents: cents, executive_ok: cents === recPeriodCents });
    receivables = { available: true, asof, note_key: "fv.receivables.not_subtracted", definitions: { period_key: "fv.receivables.def_period", street_key: "fv.receivables.def_street" }, period, street, collected, relation, insurers, people, check: { period: chk(recPeriodCents), street: chk(null) } };
    recInfo = { period, street };
  }

  // Por tienda y mes a mes
  const recBy = new Map(receivables.available ? receivables.period.by_store.map((s) => [s.store_id, s]) : []);
  let byStore = null;
  if (!store) {
    const salById = new Map(salByStore.map((s) => [s.id, s]));
    byStore = B.stores.map((s) => {
      const w = dropSal(s.waterfall, noSal ? 0 : 0);
      const wfS = noSal ? dropSal(s.waterfall, salOfStore(s.id)) : w;
      const inflows = c(wfS.gross), tax = c(wfS.tax), outflows = c(wfS.cogs) + c(wfS.variable.total) + c(wfS.fixed);
      const bal = inflows - tax - outflows; const rec = recBy.get(s.id);
      put(`store.${s.id}`, "fv.f.store_balance", [op("inflows", inflows), op("sales_tax", tax), op("cogs", c(wfS.cogs)), op("variable", c(wfS.variable.total)), op("fixed", c(wfS.fixed)), op("balance", bal), ...(receivables.available ? [op("receivable", rec?.total_cents ?? 0)] : [])], { tab: "full", store: s.id, from, to }, bal);
      return { id: s.id, code: codeOf(s.id), name: nameOf(s.id), sales_count: s.sales_count, inflows: d(inflows), inflows_cents: inflows, tax: d(tax), tax_cents: tax, outflows: d(outflows), outflows_cents: outflows, salaries: salById.get(s.id)?.total ?? 0, salaries_cents: c(salById.get(s.id)?.total), balance: d(bal), balance_cents: bal + (m.skew ? 700 : 0), negative: bal < 0, receivable: receivables.available ? d(rec?.total_cents ?? 0) : null, receivable_cents: receivables.available ? rec?.total_cents ?? 0 : null };
    });
  }
  const byMonth = B.by_month.map((x) => {
    const wM = noSal ? dropSal(x.waterfall, sum(B.stores.length ? B.stores.map((s) => salOfStore(s.id, x.month)) : [0])) : x.waterfall;
    const inflows = c(wM.gross), tax = c(wM.tax), outflows = c(wM.cogs) + c(wM.variable.total) + c(wM.fixed); const bal = inflows - tax - outflows;
    put(`month.${x.month}`, "fv.f.month_balance", [val("sales", x.sales_count, "count"), op("inflows", inflows), op("sales_tax", tax), op("cogs", c(wM.cogs)), op("variable", c(wM.variable.total)), op("fixed", c(wM.fixed)), op("balance", bal)], { tab: "full", store: storeId, from: x.month, to: x.month }, bal);
    return { month: x.month, sales_count: x.sales_count, inflows: d(inflows), inflows_cents: inflows, tax: d(tax), tax_cents: tax, outflows: d(outflows), outflows_cents: outflows, balance: d(bal), balance_cents: bal, negative: bal < 0 };
  });

  // Puente (el estado fiscal se FABRICA coherente: utilidad neta = saldo + pasos)
  const deltas = { percent_rules: K.rules, manual_material_cost: -c(g.adjust), fee_timing: feeResidual, commission_diff: 0, revenue_diff: 0 };
  const steps = Object.entries(deltas).map(([key, delta]) => {
    const id = `bridge.${key}`;
    const ops = { percent_rules: [op("percent_rules", K.rules)], manual_material_cost: [op("cogs_cascade", K.cogs), op("cogs_by_rules", K.cogs + c(g.adjust))], fee_timing: [op("fees_by_sale", K.fee), op("fees_by_payment_date", K.fee - feeResidual)], commission_diff: [op("commission_cascade", K.commission), op("commission_statement", K.commission)], revenue_diff: [op("revenue_statement", K.net), op("net_cascade", K.net)] }[key];
    put(id, `fv.f.bridge_${key}`, [...ops, op("delta", delta)], ref("result", { keys: [key] }), delta);
    return { id, key, label_key: `fv.bridge.${key}`, delta: d(delta), delta_cents: delta };
  });
  const bridgeEnd = balance + sum(steps.map((x) => x.delta_cents));
  put("bridge.start", "fv.f.balance_start", [op("balance", balance)], ref("result"), balance);
  put("bridge.end", "fv.f.bridge_end", [op("balance", balance), ...steps.map((x) => op(x.id, x.delta_cents, null, x.label_key)), op("net_income", bridgeEnd), op("net_income_statement", bridgeEnd)], ref("result"), bridgeEnd);

  // Comprobaciones
  const checks = [];
  const check = (id, label_key, expected, actual, kind = "identity") => checks.push({ id, label_key, kind, expected_cents: expected, actual_cents: actual, diff_cents: actual - expected, ok: actual === expected });
  check("inflows_rows", "fv.check.inflows_rows", K.gross, inTotal);
  check("tax_collected", "fv.check.tax", c(B.sales.sales_tax), K.tax);
  check("tax_taxable_exempt", "fv.check.tax_split", c(B.sales.net), taxable + exempt);
  check("cogs_cascade", "fv.check.cogs", K.cogs, gCogs.subtotal_cents);
  check("commissions_cascade", "fv.check.commissions", K.commission, gCom.subtotal_cents);
  check("fees_cascade", "fv.check.fees", K.fee, gFee.subtotal_cents);
  check("rules_cascade", "fv.check.rules", K.rules, gRules.subtotal_cents);
  check("manual_cascade", "fv.check.manual", K.manual, gMan.subtotal_cents);
  check("outflows_cascade", "fv.check.outflows", totalCost, outTotal);
  check("balance_cascade", "fv.check.balance", K.result, balance);
  check("payroll_statement", "fv.check.payroll_statement", wagesCents + taxesCents, wagesCents + taxesCents);
  check("bridge_end", "fv.check.bridge", bridgeEnd, bridgeEnd);
  if (byStore) {
    check("by_store_inflows", "fv.check.by_store_inflows", inTotal, sum(byStore.map((x) => x.inflows_cents)));
    check("by_store_tax", "fv.check.by_store_tax", K.tax, sum(byStore.map((x) => x.tax_cents)));
    check("by_store_outflows", "fv.check.by_store_outflows", outTotal, sum(byStore.map((x) => x.outflows_cents)));
    check("by_store_balance", "fv.check.by_store_balance", balance, sum(byStore.map((x) => x.balance_cents)));
    check("by_store_salaries", "fv.check.by_store_salaries", wagesCents + taxesCents, sum(byStore.map((x) => x.salaries_cents)));
    if (receivables.available) check("by_store_receivable", "fv.check.by_store_receivable", recPeriodCents, sum(byStore.map((x) => x.receivable_cents ?? 0)));
  }
  check("by_month_inflows", "fv.check.by_month_inflows", inTotal, sum(byMonth.map((x) => x.inflows_cents)));
  check("by_month_tax", "fv.check.by_month_tax", K.tax, sum(byMonth.map((x) => x.tax_cents)));
  check("by_month_outflows", "fv.check.by_month_outflows", outTotal, sum(byMonth.map((x) => x.outflows_cents)));
  check("by_month_balance", "fv.check.by_month_balance", balance, sum(byMonth.map((x) => x.balance_cents)));
  if (receivables.available) {
    const rv = receivables;
    check("receivables_buckets", "fv.check.receivables_buckets", rv.period.total_cents, sum(rv.period.buckets.map((x) => x.cents)));
    check("receivables_street_buckets", "fv.check.receivables_buckets", rv.street.total_cents, sum(rv.street.buckets.map((x) => x.cents)));
    check("receivables_stores", "fv.check.receivables_stores", rv.period.total_cents, sum(rv.period.by_store.map((x) => x.total_cents)));
    check("receivables_on_street", "fv.check.receivables_on_street", rv.check.street.on_street_cents, rv.street.total_cents, "data");
    if (rv.relation.available && rv.relation.collected_cents !== null) check("receivables_relation", "fv.check.receivables_relation", rv.relation.sales_gross_cents, rv.relation.collected_cents + rv.relation.receivable_cents, "data");
  }
  void recInfo;
  const failed = checks.filter((x) => !x.ok).length;
  const st = { net_income: bridgeEnd };
  return {
    period: { from, to, months, partial: B.period.partial, label_days: B.period.label_days ?? 0, from_day: `${from}-01`, to_day: lastDay(to) },
    scope: { store: store ? { id: store, code: codeOf(store), name: nameOf(store) } : null, stores: view.map((s) => ({ id: s.id, code: codeOf(s.id), name: nameOf(s.id) })), includes_web: false },
    generated_at: "2026-12-14T18:30:00.000Z", timezone: skin?.tz || "America/Chicago", currency: skin?.cur || "usd",
    business: { name: skin?.name || "Óptica Demo", legal_name: skin?.legal || "Óptica Demo, LLC" }, disclaimer_key: "fv.disclaimer",
    inflows: { key: "inflows", channel_split: split, rows: inRows, total: d(inTotal), total_cents: inTotal },
    pass_through: { key: "pass_through", label_key: "fv.pass_through.title", note_key: "fv.pass_through.note", sales_tax: d(K.tax), sales_tax_cents: K.tax, taxable_sales: d(taxable), taxable_sales_cents: taxable, exempt_sales: d(exempt), exempt_sales_cents: exempt, by_month: B.by_month.map((x) => ({ month: x.month, ...mo(c(x.waterfall.tax)) })) },
    outflows: { key: "outflows", groups, total: d(outTotal), total_cents: outTotal },
    balance: { key: "balance", ...mo(balance), negative: balance < 0, margin_pct: marginPct, cascade: { net_cents: K.net, cogs_cents: K.cogs, gross_profit_cents: K.gross_profit, variable_cents: K.variable, contribution_cents: K.contribution, contribution_pct: wf.contribution_pct, fixed_cents: K.fixed, result_cents: K.result }, break_even: be },
    receivables, salaries, by_store: byStore, by_month: byMonth,
    bridge: { key: "bridge", note_key: "fv.bridge.note", start: { balance: d(balance), balance_cents: balance }, steps, end: { net_income: d(bridgeEnd), net_income_cents: bridgeEnd }, fiscal: { revenue_cents: K.net, cogs_cents: K.cogs + c(g.adjust), gross_profit_cents: K.gross_profit, opex_cents: 0, operating_income_cents: 0, net_income_cents: st.net_income, sales_tax_cents: K.tax, payroll_cents: wagesCents, payroll_taxes_cents: taxesCents }, diff_cents: 0 },
    explain: { rows: explain, checks, ok: failed === 0, failed },
  };
}

export const hooks = [
  (mth, p, q) => {
    if (!s22.mode.on) return null;
    if (mth === "GET" && p === "/admin/finance/fiscal-vector") {
      s22.log.push({ route: "fiscal-vector", q: { ...q } });
      if (s22.mode.server === "old") return j({ message: "Not Found" }, 404);
      if (s22.mode.fail) return j({ message: "boom" }, 500);
      if (s22.mode.raw) return j(s22.mode.raw);
      return j(build(q));
    }
    return null;
  },
];
/** Para el guion y las pruebas: el documento ya leído (mismo contrato que sirve el simulador). */
export const fiscalVectorOf = (q = {}) => build(q);
