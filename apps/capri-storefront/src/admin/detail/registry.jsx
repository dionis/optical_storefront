// ─────────────────────────────────────────────────────────────────────────────
// detail/registry.jsx — el REGISTRO declarativo de las ventanas de detalle del Ejecutivo (F12).
//
// Qué es: una lista de definiciones —una por tarjeta— de la que salen LAS DOS cosas: la tarjeta (cifra, variación, tono, estado
// de carga) y su ventana (título, cifra grande, «Cómo se calcula», cuerpo, botón «Abrir en pantalla completa»). Así la cifra de
// la ventana es la de la tarjeta por construcción. Añadir una tarjeta = añadir UNA entrada aquí (y su cuerpo en ExecBodies.jsx o
// SectionBodies.jsx); el ExecutiveHub no cambia. Patrón y receta: docs-final/SISTEMA-DE-DISENO.md «Ventana de detalle».
//
// Tres familias:
//   · KPI  (KPI_DEFS)      las cifras del período: ventas, costo, ganancia… Cuerpo = desglose que suma la cifra.
//   · SEC  (SECTION_DEFS)  las seis tarjetas de sección (antes acordeones): su cuerpo es el del acordeón, leído al abrir.
//   · «Ahora mismo» y el cuadre: se arman aparte (`nowEntries`, `recEntry`) porque su cifra viene de otra lectura.
// Cada entrada se describe con `describe(entry, ex)` → { slug, icon, title, figure, delta, tone, how, full, Body, … } y el
// ExecutiveHub la pinta tal cual. `slug` es el valor del parámetro de la dirección `?d=` (ventas, costo, pedidos, ahora-inLab…).
//
// `ex` es el contexto del ExecutiveHub (tienda, período, lecturas, permisos, `go`). Reglas: ninguna cifra se calcula aquí;
// se pintan las del servidor tal como las leyó el Ejecutivo.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F13 · 6-dic-2026: antes exec/details.jsx; ahora registro COMÚN de todas las pantallas) ──
// Usa: BacklogStrip.jsx (nowCells), detail/bodies/ExecBodies.jsx, SectionBodies.jsx, NowBodies.jsx y ScreenBodies.jsx (perezosos), ui/index.js, i18n
// Lo usan: detail/useDetailContext.jsx y detail/DetailHost.jsx (ExecutiveHub, StoreStatus, SalesBoard, FinanceReport)
import { lazy } from "react";
import { nowCells } from "../BacklogStrip.jsx";
import { Delta, Money, Pct } from "../ui/index.js";

const B = (name) => lazy(() => import("./bodies/ExecBodies.jsx").then((m) => ({ default: m[name] })));
const S = (name) => lazy(() => import("./bodies/SectionBodies.jsx").then((m) => ({ default: m[name] })));
const R = (name) => lazy(() => import("./bodies/ScreenBodies.jsx").then((m) => ({ default: m[name] })));
const N = (name) => lazy(() => import("./bodies/NowBodies.jsx").then((m) => ({ default: m[name] })));
/** El cuerpo de cada casilla de «Ahora mismo» (lista exacta; bodies/NowBodies.jsx) y lo que reciben. */
const NOW_BODY = {
  inLab: [N("NowBoardBody"), { bucket: "inLab" }], toDeliver: [N("NowBoardBody"), { bucket: "toDeliver" }],
  overdue: [N("NowBalancesBody"), { overdue: true }], onStreet: [N("NowBalancesBody"), {}],
  toApprove: [N("NowApprovalsBody"), {}], openTills: [N("NowTillsBody"), {}],
};
const int = (n, lang) => (Number(n) || 0).toLocaleString(lang === "en" ? "en-US" : "es-US");

/**
 * La variación de una tarjeta con <Delta>: el porcentaje cuando hay con qué comparar y, si no, el cambio absoluto. `d` es el
 * objeto de kpiDelta() (null = todavía sin período anterior: «—», nunca un 0 inventado). `kind`: "money" | "count" | "pct".
 */
export function DeltaOf({ d, kind, inverse = false, dim = false }) {
  if (!d) return <span className="ux-delta flat" aria-hidden="true">—</span>;
  if (kind === "pct") return <Delta v={d.zero ? 0 : d.value} kind="pt" inverse={inverse} dim={dim} />;
  if (d.zero) return <Delta v={0} kind="int" dim={dim} />;
  return d.pct != null ? <Delta v={d.pct} kind="pct" inverse={inverse} dim={dim} /> : <Delta v={d.value} kind={kind === "money" ? "money" : "int"} inverse={inverse} dim={dim} />;
}

const money = (v) => (ex) => <Money v={v(ex)} dim={ex.dim} />;
const num = (v) => (ex) => <span className="ux-num">{int(v(ex), ex.lang)}</span>;
const neg = (v) => (ex) => (Number(v(ex)) < 0 ? "neg" : undefined);

/**
 * Las cifras del período. Campos: id, slug, icon, label (clave), how (clave), Body (+ bodyProps), value(ex), delta {k, kind, inverse},
 * help (tema de ayuda), tone(ex), loading(ex), needs(ex) (¿se pinta?), full {tab, params, admin} (pantalla completa; `admin`: solo dueño),
 * report (ex.report: lo que exporta la ventana).
 */
export const KPI_DEFS = [
  { id: "sales", slug: "ventas", icon: "sales", label: "adm.ex.kpi.sales", how: "adm.d.how.sales", Body: B("SalesBody"), raw: (e) => Number(e.tot.sales), value: money((e) => e.tot.sales), delta: { k: "sales" }, help: "exec.kpi.sales", full: { tab: "salesboard" } },
  { id: "net", slug: "ingreso-neto", icon: "receipt", label: "adm.cb.net", how: "adm.d.how.net", Body: B("CascadeBody"), bodyProps: { hl: "net" }, raw: (e) => Number(e.wf?.net ?? e.tot.net), value: money((e) => e.wf?.net ?? e.tot.net), delta: { k: "net" }, needs: (e) => e.showProfit && Boolean(e.wf), full: { tab: "products", params: { sub: "rules-statement" }, admin: true } },
  { id: "cost", slug: "costo", icon: "costs", label: "adm.ex.kpi.cost", how: "adm.d.how.cost", Body: B("CostBody"), raw: (e) => e.realCost, value: money((e) => e.realCost), delta: { k: "cost", inverse: true }, help: "exec.kpi.cost", needs: (e) => e.showProfit, full: { tab: "costs", admin: true }, warn: true },
  { id: "profit", slug: "ganancia", icon: "trendUp", label: "adm.ex.kpi.profit", how: "adm.d.how.profit", Body: B("CascadeBody"), bodyProps: { hl: "gross_profit" }, raw: (e) => e.grossProfit, value: money((e) => e.grossProfit), tone: neg((e) => e.grossProfit), delta: { k: "profit" }, help: "exec.kpi.profit", needs: (e) => e.showProfit, full: { tab: "costs", params: { sub: "profit" }, admin: true } },
  { id: "margin", slug: "margen", icon: "percent", label: "adm.ex.kpi.margin", how: "adm.d.how.margin", Body: B("CascadeBody"), bodyProps: { hl: "gross_profit", ratio: true }, raw: (e) => e.grossPct, value: (e) => <Pct v={e.grossPct} dim={e.dim} />, delta: { k: "margin", kind: "pct" }, help: "exec.kpi.margin", needs: (e) => e.showProfit, full: { tab: "costs", admin: true } },
  { id: "contribution", slug: "contribucion", icon: "layers", label: "adm.cb.contribution", how: "adm.d.how.contribution", Body: B("CascadeBody"), bodyProps: { hl: "contribution" }, raw: (e) => Number(e.wf?.contribution), value: money((e) => e.wf?.contribution), tone: neg((e) => e.wf?.contribution), delta: { k: "contribution" }, needs: (e) => e.showProfit && Boolean(e.wf), full: { tab: "products", params: { sub: "rules-statement" }, admin: true } },
  { id: "paid", slug: "cobrado", icon: "dollar", label: "adm.ex.kpi.paid", how: "adm.d.how.paid", Body: B("PaidBody"), raw: (e) => Number(e.sales.totals.paid), value: (e) => (e.salesFailed ? "—" : <Money v={e.sales.totals.paid} />), delta: { k: "paid" }, help: "exec.kpi.collected", loading: (e) => e.salesWait, full: { tab: "cash" } },
  { id: "balance", slug: "por-cobrar", icon: "hand", label: "adm.ex.kpi.balance", how: "adm.d.how.balance", Body: B("BalanceBody"), raw: (e) => Number(e.sales.totals.balance), value: (e) => (e.salesFailed ? "—" : <Money v={e.sales.totals.balance} />), tone: (e) => (Number(e.sales.totals.balance) > 0 ? "neg" : undefined), delta: { k: "balance", inverse: true }, help: "exec.kpi.balance", loading: (e) => e.salesWait, full: { tab: "pendingbalances" } },
  { id: "cashNet", slug: "caja", icon: "wallet", label: "adm.ex.kpi.cashNet", how: "adm.d.how.cashNet", Body: B("CashNetBody"), raw: (e) => (e.cashTot ? e.cashTot.cash_net_cents / 100 : null), value: (e) => <Money v={e.cashTot ? e.cashTot.cash_net_cents / 100 : null} dim={e.dim} />, tone: (e) => (e.cashTot && e.cashTot.cash_net_cents < 0 ? "neg" : undefined), delta: { k: "cashNet" }, help: "exec.cash", loading: (e) => e.cashQ.loading && !e.cashTot, needs: (e) => !e.sf.isWeb && !e.isSeller && Boolean(e.cashTot || e.cashQ.loading), full: { tab: "cash" } },
  { id: "count", slug: "n-ventas", icon: "receipt", label: "adm.ex.kpi.count", how: "adm.d.how.count", Body: B("CountBody"), raw: (e) => Number(e.tot.count), value: num((e) => e.tot.count), delta: { k: "count", kind: "count" }, full: { tab: "possales" } },
  { id: "units", slug: "unidades", icon: "glasses", label: "adm.ex.kpi.units", how: "adm.d.how.units", Body: B("UnitsBody"), raw: (e) => Number(e.tot.units), value: num((e) => e.tot.units), delta: { k: "units", kind: "count" }, full: { tab: "salesboard" } },
  { id: "ticket", slug: "ticket", icon: "tag", label: "adm.ex.kpi.ticket", how: "adm.d.how.ticket", Body: B("TicketBody"), raw: (e) => Number(e.tot.avg_ticket), value: money((e) => e.tot.avg_ticket), delta: { k: "ticket" }, full: { tab: "salesboard" } },
];

/**
 * Las seis tarjetas de sección. Campos: id, slug, icon, label (clave del título), how, Body, summary(ex) → [{label, value, hint}] (2–3
 * cifras que las tarjetas de arriba NO dicen), loading(ex), needs(ex), full, sellers (usa el reporte de vendedores).
 */
export const SECTION_DEFS = [
  { id: "stages", slug: "pedidos", icon: "receipt", label: "adm.ex.acc.stages", how: "adm.d.how.sec.stages", Body: S("StagesBody"), summary: (e) => e.summaries.stages.slice(0, 3), loading: (e) => e.salesWait, full: { tab: "storeorders" } },
  { id: "cash", slug: "cobros", icon: "wallet", label: "adm.ex.acc.cash", how: "adm.d.how.sec.cash", Body: S("CashBody"), summary: (e) => (e.cashTot ? e.summaries.cash.slice(0, 3) : [{ value: e.t("adm.ex.pill.noCash") }]), loading: (e) => e.cashQ.loading && !e.cashTot, needs: (e) => !e.sf.isWeb && !e.isSeller, full: { tab: "cash" } },
  { id: "sellers", slug: "vendedores", icon: "sellers", label: "adm.ex.acc.sellers", how: "adm.d.how.sec.sellers", Body: S("SellersBody"), summary: (e) => e.summaries.sellers, loading: (e) => e.loading, needs: (e) => e.isAdmin, full: { tab: "sellers" }, sellers: true },
  { id: "costs", slug: "costos", icon: "costs", label: "adm.ex.acc.costs", how: "adm.d.how.sec.costs", Body: S("CostsBody"), summary: (e) => (e.wf?.variable ? [{ label: e.t("adm.rec.f.commission"), value: e.m(e.wf.variable.seller_commission) }, { label: e.t("adm.rec.f.fee"), value: e.m(e.wf.variable.payment_fee) }] : [{ label: e.t("adm.ex.kpi.cost"), value: e.m(e.realCost) }]), loading: (e) => e.loading, needs: (e) => e.isAdmin && e.showProfit, full: { tab: "costs" } },
  { id: "trends", slug: "tendencias", icon: "trendUp", label: "adm.ex.acc.trends", how: "adm.d.how.sec.trends", Body: S("TrendsBody"), summary: (e) => e.summaries.trends, loading: (e) => e.salesWait, needs: (e) => e.isAdmin, full: { tab: "salesboard" } },
  { id: "catalog", slug: "catalogo", icon: "glasses", label: "adm.ex.acc.catalog", how: "adm.d.how.sec.catalog", Body: S("CatalogBody"), summary: (e) => e.summaries.catalog, needs: (e) => e.isAdmin, full: { tab: "products" } },
];

const NOW_DAY = B("NowDayBody");

/** Cuerpos sueltos que las pantallas piden por nombre en `dt.card({ Body: BODY.x })` (perezosos: no pesan hasta que se abre la ventana). */
export const BODY = { balances: N("NowBalancesBody"), approvals: N("NowApprovalsBody"), tills: N("NowTillsBody"), ready: R("ReadyBody"), lines: R("LinesBody"), rows: R("RowsBody"), formula: R("FormulaBody"), salesField: R("SalesFieldBody"), sellerSales: R("SellerSalesBody") };
/** Las ocho casillas de «Ahora mismo» como entradas (la cifra sale de nowCells, la misma de la franja). */
export function nowEntries(ex) {
  const { cells } = nowCells(ex.nowData, { t: ex.t, lang: ex.lang });
  const FULL = { inLab: { tab: ["storeorders", "possales"], params: { stage: "in_lab" } }, toDeliver: { tab: ["storeorders", "possales"], params: { stage: "ready" } }, overdue: { tab: ["pendingbalances", "possales"], params: { overdue: 1 } }, onStreet: { tab: ["pendingbalances", "possales"] }, toApprove: { tab: ["approvals", "pos"] }, openTills: { tab: "cash" }, yesterday: { tab: "salesboard" }, today: { tab: "salesboard" } };
  return cells.map((c) => ({
    id: `now:${c.key}`, slug: `ahora-${c.key}`, group: "now", icon: c.icon, title: c.label, cell: c, how: c.how, full: FULL[c.key],
    Body: c.ref ? NOW_DAY : NOW_BODY[c.key][0], bodyProps: c.ref ? { day: c.key === "today" ? ex.today : ex.yesterday } : NOW_BODY[c.key][1],
  }));
}

/** La ventana del cuadre (el distintivo «Cuadra ✔» de la cabecera). */
export const REC_DEF = { id: "rec", slug: "cuadre", group: "rec", icon: "checkCircle", label: "adm.d.rec.title", how: "adm.d.how.rec", Body: B("RecBody"), full: { tab: "reconcile" } };

/** Todas las entradas de ventana disponibles para este contexto, con su familia. */
export function allEntries(ex) {
  const ok = (d) => !d.needs || d.needs(ex);
  return [
    ...KPI_DEFS.filter(ok).map((d) => ({ ...d, group: "kpi" })),
    ...SECTION_DEFS.filter(ok).map((d) => ({ ...d, group: "sec" })),
    ...nowEntries(ex),
    ...(ex.canRec ? [REC_DEF] : []),
  ];
}

/**
 * Lo que necesitan la tarjeta y la ventana de una entrada, ya resuelto contra `ex` (misma cifra en las dos).
 * @returns {{slug, group, icon, title, figure, tone, delta, hint, how, full, loading, Body, bodyProps, summary, exportReport}}
 */
export function describe(def, ex) {
  const { t } = ex;
  const tab = def.full && (!def.full.admin || ex.isAdmin) ? [].concat(def.full.tab).find((k) => ex.canGo(k)) : null;
  const full = tab ? { label: t("adm.dm.full"), onOpen: () => ex.goFull(tab, def.full.params) } : undefined;
  if (def.group === "now") {
    const c = def.cell;
    return {
      slug: def.slug, group: "now", icon: def.icon, title: def.title, figure: c.failed ? "—" : c.value, tone: c.tone === "bad" ? "neg" : c.tone === "warn" ? "warn" : "none", hint: c.failed ? undefined : c.sub,
      how: t(def.how), full, Body: def.Body, bodyProps: def.bodyProps, context: `${ex.scopeText} · ${t("adm.d.nowCtx")}`,
    };
  }
  const base = { slug: def.slug, group: def.group, icon: def.icon, title: t(def.label), how: t(def.how), full, Body: def.Body, bodyProps: def.bodyProps, loading: def.loading ? def.loading(ex) : ex.loading, context: ex.context };
  if (def.group === "kpi") {
    const d = def.delta;
    return {
      ...base, figure: def.value(ex), tone: def.tone ? def.tone(ex) : undefined, help: def.help ? { topic: def.help } : undefined,
      delta: <DeltaOf d={ex.deltas[d.k]} kind={d.kind || "money"} inverse={d.inverse} dim={ex.dim} />,
      hint: def.warn && ex.missing ? ex.missingHint : ex.vsHint, exportReport: ex.report,
    };
  }
  if (def.group === "sec") return { ...base, summary: def.summary(ex), exportReport: def.sellers ? ex.sellersReport : ex.report };
  return { ...base, title: t(def.label), figure: ex.recBadge, exportReport: undefined };
}
