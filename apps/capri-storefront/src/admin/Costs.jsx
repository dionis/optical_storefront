// Dónde se usa: sección "Costos y precios" de /admin — Rentabilidad (por
// pedido y por concepto), Fichas de costo (importes fijos: montura, lentes,
// laboratorio, envío, comisión de pago), Distribución % (lo que se lleva cada
// partida de cada venta: atención al cliente, renta, webmaster, impuestos… y la
// ganancia objetivo) y Precios (lo que ve el cliente). Backend: /admin/costing/*.
//
// F4 (5-dic-2026): Rentabilidad lee el período y la tienda de la barra global (se quitaron los chips 30d/90d/año/todo
// propios). Sus cifras salen del `waterfall` de la respuesta (la ventana y cada pedido), con los nombres canónicos de la
// cascada: Venta bruta, Ingreso neto, Costo de lo vendido, Ganancia bruta (y su %), Margen de contribución. Debajo, la
// misma cascada que el Estado mensual y la banda «Cuadra ✔». Cada costo sigue abriendo su desglose. Lo que NO es
// cascada se queda con su propio nombre: el objetivo de ganancia del dueño y su brecha (`profit_gap`, `profit_target_*`)
// son del reparto % (campos viejos del servidor, pendientes de pasar a la cascada) y el precio sugerido.
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// Pantalla: pestaña `costs` (Rentabilidad) · grupo Comercial · dueño y superadmin
// Lee: GET /admin/costing/orders/:id, /admin/costing/rules, /admin/costing/summary (rutas detectadas en el código; las
//      de lectura pasan por useAdminQuery/adminCache)
// Escribe: DELETE /admin/costing/rules/:id, PUT /admin/costing/orders/:id, PUT /admin/costing/rules (toda escritura
//          invalida la caché por prefijo)
// Usa: CostBreakdown.jsx, ExecutiveCosts.jsx, Reconcile.jsx, StoreFilter.jsx, adminAuth.js, adminCosting.js,
//      adminOrders.js, exportUtils.js, icons.jsx y 5 más
// Lo usan: AdminDashboard.jsx, pricing/RulesView.jsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { isDemoLogin } from "./adminAuth.js";
import { money as fmtMoney, shortDate, stageErrorText } from "./adminOrders.js";
import { fetchCostRules, saveCostRules, deleteCostRule, fetchOrderCost, saveOrderCost, resetOrderCost, fetchCostSummary, RULE_GROUPS, marginTone, isAllocationRule, isProfitTarget, PROFIT_TARGET_KEY, ALLOCATION_SUGGESTIONS } from "./adminCosting.js";
import Icon from "./icons.jsx";
import { Card, SubTabs, ExportMenu, InfoTip } from "./ui.jsx";
import { printElement } from "./exportUtils.js";
import { AllocationBar } from "./ExecutiveCosts.jsx";
import CostBreakdown, { Cascade } from "./CostBreakdown.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { usePeriodFilter } from "./periodStore.js";
import { ReconcileBand } from "./Reconcile.jsx";
import DataTable from "./DataTable.jsx";
import { useSortable } from "./useSortable.js";
import { ErrorState, KpiRow, Money, Pct, Section, Skeleton, Waterfall, detailContext } from "./ui/index.js";
import { useDetail } from "./detail/DetailHost.jsx";
import { plainCard } from "./detail/StatKpi.jsx";
import { BODY } from "./detail/registry.jsx";
import { CogsBody } from "./CostBreakdown.jsx";

const pct = (v) => (v == null || Number.isNaN(v) ? "—" : `${Math.round(v * 10) / 10}%`);
const capriUrl = (sku) => `https://caprioptics.com/product/${String(sku || "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}/`;
const slug = (name) => String(name || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);

/** Cuerpo de la ventana «Costo de lo vendido»: el desglose de siempre (estricto: si no cuadra con la tarjeta, sin desglose). */

/** Etiqueta legible de una regla: la del servidor o, si falta, el catálogo. */
function ruleLabel(rule, catalog, t) {
  if (rule.label) return rule.label;
  const find = (list) => (list || []).find((x) => (x.slug || x.code) === rule.match_key);
  if (rule.kind === "frame_brand") return find(catalog.brands)?.name || rule.match_key;
  if (rule.kind === "lens_design") return find(catalog.designs)?.label || rule.match_key;
  if (rule.kind === "lens_material") return find(catalog.materials)?.label || rule.match_key;
  if (rule.kind === "lens_photo") return find(catalog.photo)?.label || rule.match_key;
  if (rule.kind === "lens_ar") return find(catalog.ar)?.label || rule.match_key;
  const k = `adm.cost.key.${rule.match_key}`;
  const s = t(k);
  return s === k ? rule.match_key : s;
}

function NumInput({ value, onCommit, placeholder = "0.00", step = "0.01", max }) {
  const [v, setV] = useState(value ?? "");
  useEffect(() => { setV(value ?? ""); }, [value]);
  return (
    <input className="adm-price-input" type="number" step={step} min="0" max={max} value={v} placeholder={placeholder}
      onChange={(e) => setV(e.target.value)} onBlur={() => onCommit(v)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
  );
}

/** Estado compartido de edición de reglas (fichas y distribución usan el mismo). */
function useRulesDraft(data, onSaved) {
  const { t } = useLang();
  const { toast, confirm } = useFeedback();
  const [rules, setRules] = useState(data.rules);
  const [dirty, setDirty] = useState(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => { setRules(data.rules); setDirty(new Set()); }, [data]);
  const catalog = data.catalog || {};
  const patch = (id, p) => { setRules((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r))); setDirty((d) => new Set(d).add(id)); };
  const add = (rule) => {
    const tmp = `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setRules((rs) => [...rs, { id: tmp, active: true, unit: "fixed", sort_order: 0, ...rule }]);
    setDirty((d) => new Set(d).add(tmp));
    return tmp;
  };
  const remove = async (rule) => {
    if (!(await confirm({ tone: "danger", title: t("adm.cost.removeRule"), message: ruleLabel(rule, catalog, t), confirmLabel: t("adm.cost.remove") }))) return;
    if (String(rule.id).startsWith("new-")) { setRules((rs) => rs.filter((r) => r.id !== rule.id)); return; }
    try { await deleteCostRule(rule.id); setRules((rs) => rs.filter((r) => r.id !== rule.id)); toast({ tone: "success", title: t("adm.cost.removed") }); onSaved(); }
    catch (e) { toast({ tone: "error", title: stageErrorText(t, e, "adm.err.cost.saveFailed") }); }
  };
  const save = async () => {
    const changed = rules.filter((r) => dirty.has(r.id)).map((r) => ({ ...r, id: String(r.id).startsWith("new-") ? undefined : r.id, amount: Number(r.amount) || 0 }));
    if (!changed.length) return;
    setBusy(true);
    try { await saveCostRules(changed); toast({ tone: "success", title: t("adm.cost.saved", { n: changed.length }) }); setDirty(new Set()); onSaved(); }
    catch (e) { toast({ tone: "error", title: stageErrorText(t, e, "adm.err.cost.saveFailed") }); }
    finally { setBusy(false); }
  };
  return { rules, catalog, dirty, busy, patch, add, remove, save };
}

/* ── Fichas de costo (importes) ─────────────────────────────────────────── */
function RulesEditor({ data, onSaved }) {
  const { t } = useLang();
  const { rules, catalog, dirty, busy, patch, add, remove, save } = useRulesDraft(data, onSaved);
  const [newSku, setNewSku] = useState("");
  const [newSkuAmt, setNewSkuAmt] = useState("");
  const [newFixed, setNewFixed] = useState("");
  const ref = useRef(null);
  const undefinedCount = rules.filter((r) => r.active && r.unit !== "percent" && !(Number(r.amount) > 0) && r.kind !== "shipping").length;

  return (
    <div ref={ref}>
      <div className="adm-head-row compact">
        <p className="muted" style={{ margin: 0, maxWidth: 760 }}>{t("adm.cost.rulesIntro")}</p>
        <div className="adm-actions adm-noprint">
          {undefinedCount > 0 && <span className="adm-chip warn"><Icon name="alert" size={13} />{t("adm.cost.undefinedN", { n: undefinedCount })}</span>}
          <ExportMenu targetRef={ref} title={t("adm.cost.tab.rules")} name="fichas-costo" compact={false} csv={{ cols: [[t("adm.cost.line"), (r) => ruleLabel(r, catalog, t)], [t("adm.cost.kind"), (r) => t(`adm.cost.kind.${r.kind}`)], [t("adm.cost.amount"), "amount"], [t("adm.cost.unit"), (r) => (r.unit === "percent" ? "%" : "USD")], [t("adm.cost.active"), (r) => (r.active ? "1" : "0")]], rows: rules }} />
          <button className="btn-sm primary" disabled={busy || !dirty.size} onClick={save}><Icon name="save" size={14} />{t("adm.cost.saveRules")}{dirty.size ? ` (${dirty.size})` : ""}</button>
        </div>
      </div>
      <div className="cost-accordions">
        {RULE_GROUPS.map((g) => {
          const list = rules.filter((r) => g.kinds.includes(r.kind) && (!g.only || r.kind !== "order_percent" || g.only.includes(r.match_key)))
            .sort((a, b) => (a.kind > b.kind ? 1 : a.kind < b.kind ? -1 : String(ruleLabel(a, catalog, t)).localeCompare(ruleLabel(b, catalog, t))));
          const undef = list.filter((r) => r.active && r.unit !== "percent" && !(Number(r.amount) > 0) && r.kind !== "shipping").length;
          return (
            <details key={g.key} className="cost-accordion" open>
              <summary className="cost-acc-head">
                <Icon name={g.icon} size={16} />
                <span className="cost-acc-title">{t(`adm.cost.g.${g.key}`)}</span>
                <small className="cost-acc-count">{list.length}</small>
                {undef > 0 && <span className="adm-chip warn" style={{ fontSize: 12, padding: "1px 7px" }}><Icon name="alert" size={11} />{undef}</span>}
                <Icon name="chevronDown" size={14} className="cost-acc-arrow" />
              </summary>
              <div className="cost-acc-body">
                <p className="muted" style={{ fontSize: 12, margin: "0 0 8px" }}>{t(`adm.cost.g.${g.key}.hint`)}</p>
                <div className="cost-rules">
                  {list.map((r) => {
                    const isActual = r.kind === "shipping" && r.match_key === "actual";
                    const undefinedAmt = r.active && r.unit !== "percent" && !(Number(r.amount) > 0) && !isActual;
                    return (
                      <div className={`cost-rule ${undefinedAmt ? "undefined" : ""} ${r.active ? "" : "off"}`} key={r.id}>
                        <div className="cost-rule-name">
                          <b>{ruleLabel(r, catalog, t)}</b>
                          <small>{t(isAllocationRule(r) ? "adm.cost.kind.order_percent_net" : `adm.cost.kind.${r.kind}`)}{r.kind === "frame_sku" ? <> · <a href={capriUrl(r.match_key)} target="_blank" rel="noopener noreferrer">{t("adm.cost.capriRef")}</a></> : null}</small>
                        </div>
                        {isActual ? <span className="cost-unit">{t("adm.cost.shippingActual")}</span> : (
                          <NumInput value={r.amount} onCommit={(v) => patch(r.id, { amount: Number(v) || 0 })} step={r.unit === "percent" ? "0.1" : "0.01"} />
                        )}
                        <span className="cost-unit">{r.unit === "percent" ? "%" : "$"}</span>
                        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                          <label className="adm-switch" title={t("adm.cost.active")}><input type="checkbox" checked={!!r.active} onChange={(e) => patch(r.id, { active: e.target.checked })} /></label>
                          {(r.kind === "frame_sku" || (r.kind === "order_fixed" && !["lab", "packaging", "case"].includes(r.match_key))) && (
                            <button type="button" className="btn-xs warn" onClick={() => remove(r)} title={t("adm.cost.remove")}><Icon name="trash" size={13} /></button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {list.length === 0 && <div className="adm-nodata">{t("adm.cost.noRules")}</div>}
                </div>
                {g.key === "frames" && (
                  <form className="ord-edit-row adm-noprint" onSubmit={(e) => { e.preventDefault(); if (!newSku.trim()) return; add({ kind: "frame_sku", match_key: newSku.trim().toUpperCase(), label: newSku.trim().toUpperCase(), amount: Number(newSkuAmt) || 0 }); setNewSku(""); setNewSkuAmt(""); }}>
                    <input value={newSku} placeholder={t("adm.cost.skuPh")} onChange={(e) => setNewSku(e.target.value)} />
                    <input type="number" step="0.01" min="0" value={newSkuAmt} placeholder="0.00" style={{ maxWidth: 110 }} onChange={(e) => setNewSkuAmt(e.target.value)} />
                    <button className="btn-sm"><Icon name="plus" size={14} />{t("adm.cost.addSku")}</button>
                  </form>
                )}
                {g.key === "order" && (
                  <form className="ord-edit-row adm-noprint" onSubmit={(e) => { e.preventDefault(); const name = newFixed.trim(); if (!name) return; add({ kind: "order_fixed", match_key: slug(name), label: name, amount: 0 }); setNewFixed(""); }}>
                    <input value={newFixed} placeholder={t("adm.cost.fixedPh")} onChange={(e) => setNewFixed(e.target.value)} />
                    <button className="btn-sm"><Icon name="plus" size={14} />{t("adm.cost.addFixed")}</button>
                  </form>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}

/* ── Distribución por porcentajes + ganancia objetivo ───────────────────── */
function AllocationEditor({ data, onSaved, lang, go }) {
  const { t } = useLang();
  const { rules, dirty, busy, patch, add, remove, save } = useRulesDraft(data, onSaved);
  const [newName, setNewName] = useState("");
  const [newPct, setNewPct] = useState("");
  const ref = useRef(null);
  const alloc = rules.filter(isAllocationRule);
  const target = rules.find(isProfitTarget);
  const sumAlloc = alloc.filter((r) => r.active).reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const targetPct = target && target.active ? Number(target.amount) || 0 : 0;
  // Ejemplo: 100 USD netos (ya descontados envío, impuestos y Stripe).
  const sampleRevenue = 100;
  const sample = alloc.filter((r) => r.active).map((r) => ({ key: r.id, label: r.label || r.match_key, amount: (sampleRevenue * (Number(r.amount) || 0)) / 100, group: "percent" }));
  const setTarget = (v) => {
    const n = Math.max(0, Math.min(100, Number(v) || 0));
    if (target) patch(target.id, { amount: n, active: true, unit: "percent" });
    else add({ kind: "order_percent", match_key: PROFIT_TARGET_KEY, label: t("adm.cost.profitTarget"), amount: n, unit: "percent", active: true });
  };
  const addAlloc = (name, p) => {
    const label = name.trim(); if (!label) return;
    add({ kind: "order_percent", match_key: slug(label), label, amount: Number(p) || 0, unit: "percent", active: true });
  };
  const free = 100 - sumAlloc - targetPct;

  return (
    <div ref={ref}>
      <div className="adm-head-row compact">
        <p className="muted" style={{ margin: 0, maxWidth: 820 }}>{t("adm.cost.allocIntro")}</p>
        <div className="adm-actions adm-noprint">
          <ExportMenu targetRef={ref} title={t("adm.cost.tab.allocation")} name="distribucion" compact={false} csv={{ cols: [[t("adm.cost.line"), (r) => r.label || r.match_key], ["%", "amount"], [t("adm.cost.active"), (r) => (r.active ? "1" : "0")]], rows: [...alloc, ...(target ? [target] : [])] }} />
          <button className="btn-sm primary" disabled={busy || !dirty.size} onClick={save}><Icon name="save" size={14} />{t("adm.cost.saveRules")}{dirty.size ? ` (${dirty.size})` : ""}</button>
        </div>
      </div>
      <div className="adm-grid-2 tight">
        <Card icon="percent" title={t("adm.cost.allocLines")} hint={t("adm.cost.allocLinesHint")} exportable={false} className="tight">
          <div className="cost-rules">
            {alloc.map((r) => (
              <div className={`cost-rule ${r.active ? "" : "off"}`} key={r.id}>
                <div className="cost-rule-name"><input className="adm-input" value={r.label || ""} onChange={(e) => patch(r.id, { label: e.target.value })} placeholder={t("adm.cost.linePh")} /></div>
                <NumInput value={r.amount} onCommit={(v) => patch(r.id, { amount: Number(v) || 0 })} step="0.1" max={100} />
                <span className="cost-unit">%</span>
                <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                  <label className="adm-switch" title={t("adm.cost.active")}><input type="checkbox" checked={!!r.active} onChange={(e) => patch(r.id, { active: e.target.checked })} /></label>
                  <button type="button" className="btn-xs warn" onClick={() => remove(r)} title={t("adm.cost.remove")}><Icon name="trash" size={13} /></button>
                </div>
              </div>
            ))}
            {alloc.length === 0 && <div className="adm-nodata">{t("adm.cost.noAlloc")}</div>}
          </div>
          <form className="ord-edit-row adm-noprint" onSubmit={(e) => { e.preventDefault(); addAlloc(newName, newPct); setNewName(""); setNewPct(""); }}>
            <input value={newName} placeholder={t("adm.cost.allocPh")} onChange={(e) => setNewName(e.target.value)} list="alloc-suggest" />
            <datalist id="alloc-suggest">{ALLOCATION_SUGGESTIONS.map((k) => <option key={k} value={t(`adm.cost.alloc.${k}`)} />)}</datalist>
            <input type="number" step="0.1" min="0" max="100" value={newPct} placeholder="%" style={{ maxWidth: 90 }} onChange={(e) => setNewPct(e.target.value)} />
            <button className="btn-sm"><Icon name="plus" size={14} />{t("adm.cost.addAlloc")}</button>
          </form>
          <div className="alloc-suggest adm-noprint">
            {ALLOCATION_SUGGESTIONS.filter((k) => !alloc.some((r) => r.match_key === slug(t(`adm.cost.alloc.${k}`)))).map((k) => (
              <button type="button" key={k} className="adm-chip neutral" onClick={() => addAlloc(t(`adm.cost.alloc.${k}`), 0)}><Icon name="plus" size={11} />{t(`adm.cost.alloc.${k}`)}</button>
            ))}
          </div>
        </Card>
        <div className="adm-stack">
          <Card icon="gauge" title={t("adm.cost.profitTarget")} hint={t("adm.cost.profitTargetHint")} exportable={false} className="tight">
            <div className="cost-rule" style={{ gridTemplateColumns: "1fr 110px 40px" }}>
              <div className="cost-rule-name"><b>{t("adm.cost.profitTargetLabel")}</b><small>{t("adm.cost.profitTargetSmall")}</small></div>
              <NumInput value={target ? target.amount : ""} onCommit={setTarget} step="0.5" max={100} placeholder="30" />
              <span className="cost-unit">%</span>
            </div>
            <div className={`alloc-sum ${free < 0 ? "bad" : ""}`}>
              <span>{t("adm.cost.allocSum", { alloc: pct(sumAlloc), target: pct(targetPct) })}</span>
              <b>{free < 0 ? t("adm.cost.allocOver", { pct: pct(-free) }) : t("adm.cost.allocFree", { pct: pct(free) })}</b>
            </div>
          </Card>
          <Card icon="layers" title={t("adm.cost.allocSample")} hint={t("adm.cost.allocSampleHint")} exportable={false} className="tight">
            <AllocationBar byKind={sample} revenue={sampleRevenue} targetAmount={targetPct ? sampleRevenue * targetPct / 100 : null} lang={lang} go={go || (() => {})} compact />
            <p className="muted" style={{ fontSize: 12, margin: "8px 0 0" }}>{t("adm.cost.allocSampleNote")}</p>
          </Card>
        </div>
      </div>
    </div>
  );
}

/**
 * Cascada del dinero de UN pedido: lo que pagó el cliente → se descuenta lo
 * que no es del dueño (envío, impuestos, Stripe) → ingreso neto → materiales,
 * partidas por porcentaje y comisión del vendedor → ganancia del dueño, frente
 * al objetivo (30 % del neto) y el precio que habría cubierto todo.
 */
function OrderWaterfall({ sheet, lines, dirty, cur, lang }) {
  const { t } = useLang();
  const sum = (g) => lines.filter((l) => (l.group || "manual") === g).reduce((a, l) => a + (Number(l.amount) || 0) * (Number(l.qty) || 1), 0);
  const gross = Number(sheet.gross ?? sheet.revenue) || 0;
  // Con cambios sin guardar se recalcula en vivo desde las líneas; guardado, manda el servidor.
  const ded = dirty ? sum("deduction") : Number(sheet.deductions_total) || sum("deduction");
  const mat = dirty ? sum("material") + sum("manual") : Number(sheet.materials_total) || 0;
  const per = dirty ? sum("percent") : Number(sheet.percent_total) || 0;
  const sel = dirty ? sum("seller") : Number(sheet.commission_total) || 0;
  const net = sheet.manual && !dirty ? Number(sheet.net_base) || gross - ded : gross - ded;
  const profit = gross - ded - mat - per - sel;
  const tp = sheet.profit_target_pct;
  const target = tp == null ? null : (net * tp) / 100;
  const gap = target == null ? null : profit - target;
  const row = (cls, icon, label, value, sub) => (
    <div className={`wf-row ${cls}`}><span className="wf-l"><Icon name={icon} size={14} />{label}{sub && <small className="muted"> · {sub}</small>}</span><b className="wf-v num">{value}</b></div>
  );
  return (
    <div className="wf">
      {!dirty && sheet.waterfall ? <Cascade w={sheet.waterfall} m={(v) => fmtMoney(v, cur, lang)} t={t} /> : (
        <>
      {row("gross", "dollar", t("adm.cost.wf.gross"), fmtMoney(gross, cur, lang))}
      {row("minus", "truck", t("adm.cost.wf.deductions"), `− ${fmtMoney(ded, cur, lang)}`, t("adm.cost.wf.deductionsSub"))}
      {row("net", "wallet", t("adm.cost.wf.net"), fmtMoney(net, cur, lang), t("adm.cost.wf.netSub"))}
      {row("minus", "glasses", t("adm.cost.wf.materials"), `− ${fmtMoney(mat, cur, lang)}`)}
      {row("minus", "percent", t("adm.cost.wf.percent"), `− ${fmtMoney(per, cur, lang)}`, net > 0 ? pct((per / net) * 100) + " " + t("adm.cost.ofNetShort") : undefined)}
      {sel > 0 && row("minus", "sellers", t("adm.cost.wf.seller"), `− ${fmtMoney(sel, cur, lang)}`, net > 0 ? pct((sel / net) * 100) + " " + t("adm.cost.ofNetShort") : undefined)}
      {row(`profit ${gap == null ? "" : gap >= 0 ? "good" : "bad"}`, "trendUp", t("adm.cost.wf.profit"), fmtMoney(profit, cur, lang), net > 0 ? pct((profit / net) * 100) + " " + t("adm.cost.ofNetShort") : undefined)}
        </>
      )}
      {target != null && (
        <div className={`alloc-sum ${gap >= 0 ? "good" : "bad"}`}>
          <span>{t("adm.cost.targetLine", { pct: tp })} = {fmtMoney(target, cur, lang)}</span>
          <b>{gap >= 0 ? t("adm.cost.aboveTarget", { v: fmtMoney(gap, cur, lang) }) : t("adm.cost.belowTargetBy", { v: fmtMoney(-gap, cur, lang) })}</b>
        </div>
      )}
      {sheet.suggested_price != null && !dirty && (
        <div className="wf-suggest">
          <span><Icon name="sparkles" size={14} />{t("adm.cost.suggestedFull", { pct: tp })}</span>
          <b>{fmtMoney(sheet.suggested_price, cur, lang)}</b>
          <small className={sheet.suggested_delta > 0 ? "bad" : "good"}>{sheet.suggested_delta > 0 ? "+" : ""}{fmtMoney(sheet.suggested_delta, cur, lang)} {t("adm.cost.vsPaid")}</small>
          <small className="muted">{t("adm.cost.suggestedNote")}</small>
        </div>
      )}
    </div>
  );
}

/* ── Ficha de un pedido (editable) ──────────────────────────────────────── */
export function OrderCostSheet({ orderId, onClose, onChanged, go }) {
  const { t, lang } = useLang();
  const { toast, confirm } = useFeedback();
  const [sheet, setSheet] = useState(null);
  const [lines, setLines] = useState([]);
  const [state, setState] = useState("loading");
  const [dirty, setDirty] = useState(false);
  const ref = useRef(null);
  const load = () => {
    setState("loading");
    fetchOrderCost(orderId).then((s) => { setSheet(s); setLines(s.lines || []); setDirty(false); setState("ok"); }).catch(() => setState("error"));
  };
  useEffect(load, [orderId]);

  const total = useMemo(() => lines.reduce((a, l) => a + (Number(l.amount) || 0) * (Number(l.qty) || 1), 0), [lines]);
  const cogsTotal = useMemo(() => lines.filter((l) => (l.group || "manual") === "material" || (l.group || "manual") === "manual").reduce((a, l) => a + (Number(l.amount) || 0) * (Number(l.qty) || 1), 0), [lines]);
  const revenue = Number(sheet?.gross ?? sheet?.revenue) || 0;
  const cur = sheet?.currency_code || "usd";
  const byKind = useMemo(() => lines.map((l, i) => ({ key: `${l.key}-${i}`, label: l.label, amount: (Number(l.amount) || 0) * (Number(l.qty) || 1), kind: l.kind, group: l.group })), [lines]);

  const setLine = (i, p) => { setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l))); setDirty(true); };
  const addLine = () => { setLines((ls) => [...ls, { key: `manual_${Date.now()}`, label: "", amount: 0, qty: 1, source: "manual", kind: "manual" }]); setDirty(true); };
  const removeLine = (i) => { setLines((ls) => ls.filter((_, j) => j !== i)); setDirty(true); };
  const save = async () => {
    try {
      const s = await saveOrderCost(orderId, lines.map((l) => ({ key: l.key, label: l.label, amount: Number(l.amount) || 0, qty: Number(l.qty) || 1 })));
      setSheet(s); setLines(s.lines || []); setDirty(false);
      toast({ tone: "success", title: t("adm.cost.sheetSaved") }); onChanged?.();
    } catch (e) { toast({ tone: "error", title: stageErrorText(t, e, "adm.err.cost.saveFailed") }); }
  };
  const reset = async () => {
    if (!(await confirm({ tone: "danger", title: t("adm.cost.resetTitle"), message: t("adm.cost.resetBody"), confirmLabel: t("adm.cost.resetConfirm") }))) return;
    try { const s = await resetOrderCost(orderId); setSheet(s); setLines(s.lines || []); setDirty(false); toast({ tone: "success", title: t("adm.cost.resetDone") }); onChanged?.(); }
    catch (e) { toast({ tone: "error", title: stageErrorText(t, e, "adm.err.cost.saveFailed") }); }
  };
  const title = t("adm.cost.sheetFor", { order: sheet?.display_id ? `#${sheet.display_id}` : "…" });

  return (
    <div className="adm-card cost-sheet" style={{ borderColor: "#c9dcf8" }} ref={ref}>
      <div className="adm-card-head">
        <h3 className={go ? "go" : ""} onClick={go ? () => go("orders", { order: orderId }) : undefined} title={go ? t("adm.exec.openOrder") : undefined}><Icon name="receipt" size={16} />{title}{sheet?.manual && <span className="adm-chip gold"><Icon name="edit" size={12} />{t("adm.cost.manual")}</span>}{go && <Icon name="arrowUpRight" size={14} className="adm-go-ico" />}</h3>
        <span className="adm-card-tools">
          <InfoTip text={t("adm.cost.sheetHint")} title={title} />
          <ExportMenu targetRef={ref} title={title} name={`ficha-${sheet?.display_id || "pedido"}`} csv={{ cols: [[t("adm.cost.line"), "label"], [t("adm.cost.amount"), "amount"], [t("adm.cost.qty"), "qty"], [t("adm.cost.subtotal"), (l) => ((Number(l.amount) || 0) * (Number(l.qty) || 1)).toFixed(2)]], rows: lines }} />
          {sheet?.manual && <button className="btn-xs adm-noprint" onClick={reset}><Icon name="rotate" size={13} />{t("adm.cost.resetToRules")}</button>}
          <button className="btn-xs primary adm-noprint" disabled={!dirty} onClick={save}><Icon name="save" size={13} />{t("adm.cost.saveSheet")}</button>
          {onClose && <button className="adm-mini adm-noprint" onClick={onClose} title={t("adm.nav.close")}><Icon name="close" size={14} /></button>}
        </span>
      </div>
      {state === "loading" && <div className="adm-skel-rows"><div className="adm-skel" /><div className="adm-skel" /><div className="adm-skel" /></div>}
      {state === "error" && <div className="adm-login-err">{t("adm.err.cost.loadFailed")}</div>}
      {state === "ok" && (
        <div className="cost-sheet-grid">
          <div>
            <div className="cost-line head"><span>{t("adm.cost.line")}</span><span>{t("adm.cost.amount")}</span><span>{t("adm.cost.qty")}</span><span className="r">{t("adm.cost.subtotal")}</span><span /></div>
            {lines.map((l, i) => (
              <div className={`cost-line ${l.source === "manual" ? "manual" : ""}`} key={l.key + i}>
                <span className="cost-line-name">
                  {l.source === "manual" ? <input className="adm-input" value={l.label} placeholder={t("adm.cost.linePh")} onChange={(e) => setLine(i, { label: e.target.value })} style={{ width: "100%" }} /> : <>{l.label}<small className="muted"> · {l.kind === "order_percent" && l.group === "percent" ? t("adm.cost.kind.order_percent_net") : t(`adm.cost.kind.${l.kind || "manual"}`) !== `adm.cost.kind.${l.kind || "manual"}` ? t(`adm.cost.kind.${l.kind || "manual"}`) : t(`adm.cost.src.${l.source}`)}</small></>}
                </span>
                <NumInput value={l.amount} onCommit={(v) => setLine(i, { amount: Number(v) || 0 })} />
                <NumInput value={l.qty ?? 1} onCommit={(v) => setLine(i, { qty: Number(v) || 1 })} step="1" placeholder="1" />
                <span className="r num">{fmtMoney((Number(l.amount) || 0) * (Number(l.qty) || 1), cur, lang)}</span>
                <button type="button" className="btn-xs warn adm-noprint" onClick={() => removeLine(i)} title={t("adm.cost.remove")}><Icon name="trash" size={13} /></button>
              </div>
            ))}
            <div className="ord-edit-row adm-noprint"><button type="button" className="btn-sm" onClick={addLine}><Icon name="plus" size={14} />{t("adm.cost.addLine")}</button></div>
            <div className="cost-line total"><span>{t("adm.cb.cogsTotal")}</span><span /><span /><span className="r num">{!dirty && sheet.waterfall ? <CostBreakdown orderId={sheet.order_id} expected={sheet.waterfall.cogs}>{fmtMoney(sheet.waterfall.cogs, cur, lang)}</CostBreakdown> : fmtMoney(cogsTotal, cur, lang)}</span><span /></div>
          </div>
          <div>
            <OrderWaterfall sheet={sheet} lines={lines} dirty={dirty} cur={cur} lang={lang} />
            <b style={{ display: "block", margin: "10px 0 6px", fontSize: 13 }}>{t("adm.cost.allocation")}</b>
            <AllocationBar byKind={byKind} revenue={revenue} targetAmount={sheet.profit_target_amount} lang={lang} go={go || (() => {})} />
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Rentabilidad del período ───────────────────────────────────────────── */
/**
 * Fichas de costo por pedido. Exportada porque «Precios y costos»
 * (PricingPanel.jsx) la enseña como acordeón «Fichas de costo por pedido»: el
 * panel de precios reagrupa lo del dueño, y esta pantalla es la misma.
 */
export function Profitability({ sellers, focusOrder, go }) {
  const { t, lang } = useLang();
  const dt = useDetail({ go });
  // F4: el período y la tienda son los de la barra global (antes había chips 30d/90d/año/todo propios que
  // contradecían a la barra). Solo el vendedor se elige aquí.
  const sf = useStoreFilter();
  const { from: pFrom, to: pTo } = usePeriodFilter();
  const store = sf.isAll ? "" : sf.storeId;
  const [seller, setSeller] = useState("");
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading");
  const [open, setOpen] = useState(focusOrder || "");
  const [q, setQ] = useState("");
  // F11b: la lista de pedidos es un DataTable (15 por página en escritorio, 12 en teléfono con fila de 2 líneas; la exportación CSV usa todas las filas).
  const tableRef = useRef(null);
  // Solo la última petición pinta: al cambiar de período o vendedor deprisa, la
  // respuesta lenta de la selección anterior se descarta (no se cuela como la nueva).
  const loadSeq = useRef(0);
  const load = () => {
    const seq = ++loadSeq.current;
    setState("loading");
    fetchCostSummary({ from: pFrom, to: pTo, seller, store })
      .then((d) => { if (seq === loadSeq.current) { setData(d); setState("ok"); } })
      .catch(() => { if (seq === loadSeq.current) { setData(null); setState("error"); } });
  };
  useEffect(load, [pFrom, pTo, seller, store]); // eslint-disable-line react-hooks/exhaustive-deps

  // Las cifras de cada pedido salen de SU `waterfall` (la cuenta única); los campos viejos (`gross`, `net_base`,
  // `margin`, `profit_pct_net`) solo se leen si el servidor no mandó la cuenta.
  const figs = (o) => {
    const w = o.waterfall;
    return {
      gross: w ? w.gross : o.gross ?? o.revenue,
      net: w ? w.net : o.net_base,
      cogs: w ? w.cogs : o.cogs ?? o.cost_total,
      profit: w ? w.gross_profit : o.margin,
      pct: w ? w.gross_profit_pct : o.profit_pct_net,
    };
  };
  const filtered = useMemo(() => (data?.orders || []).filter((o) => !q || `${o.display_id} ${o.customer_name || ""} ${o.seller_code || ""}`.toLowerCase().includes(q.toLowerCase())), [data, q]);
  // Orden: el mismo de antes (fecha, el más reciente primero) y las mismas columnas ordenables; las cifras salen de la cascada del pedido.
  const sorted = useSortable(filtered, { defaultKey: "created_at", defaultDir: "desc", getters: { gross: (o) => figs(o).gross, net: (o) => figs(o).net, cogs: (o) => figs(o).cogs, profit: (o) => figs(o).profit, pct: (o) => figs(o).pct }, deps: [data] });
  const rows = sorted.rows;
  const tot = data?.totals || {};
  const w = data?.waterfall || null;
  const cur = "usd";
  const undefinedOrders = (data?.orders || []).filter((o) => o.undefined_costs > 0).length;
  const csvCols = [[t("adm.col.order"), "display_id"], [t("adm.col.date"), (o) => shortDate(o.created_at, lang)], [t("adm.ord.colCustomer"), "customer_name"], [t("adm.ord.seller"), "seller_code"], [t("adm.wf.gross"), (o) => figs(o).gross], [t("adm.wf.net"), (o) => figs(o).net], [t("adm.wf.cogs"), (o) => figs(o).cogs], [t("adm.wf.grossProfit"), (o) => figs(o).profit], [t("adm.f4.rent.col.pct"), (o) => figs(o).pct], [t("adm.cost.suggested"), "suggested_price"]];
  const refreshing = state === "loading" && Boolean(data);
  const cascadeCols = useMemo(() => (w ? [{ key: "w", label: t("adm.cb.amount"), w }] : []), [w, t]);
  const renderCascadeCell = useCallback((row, col, text) => (row.key === "cogs"
    ? <CostBreakdown from={pFrom} to={pTo} store={store} seller={seller} expected={col.w.cogs} title={`${t("adm.cb.title")} · ${pFrom} → ${pTo}`}>{text}</CostBreakdown>
    : text), [pFrom, pTo, store, seller, t]);
  // F13b: las 5 cifras de la cascada abren la ventana común. Pedidos/venta bruta/ganancia bruta/margen: una fila por pedido de la
  // lista (el Total es la suma de esas filas; si la lista viene truncada o no cuadra, «sin desglose»). Costo de lo vendido: el
  // desglose por tipo y por pedido de siempre (CostBreakdownBody, estricto).
  const dCtx = detailContext(t, lang, { store: sf.isAll || !sf.store ? t("adm.ex.scope.all") : [sf.store.code, sf.store.name].filter(Boolean).join(" · "), label: t("adm.costs2.month"), from: pFrom, to: pTo });
  const dOrders = data?.orders || [];
  const dCols = (head, pick) => [
    { key: "o", label: t("adm.col.order"), cell: (o) => <b>#{o.display_id}</b> },
    { key: "d", label: t("adm.col.date"), cell: (o) => shortDate(o.created_at, lang) },
    { key: "c", label: t("adm.ord.colCustomer"), cell: (o) => o.customer_name || "—" },
    { key: "v", label: head, align: "r", cell: (o) => <Money v={pick(o)} /> },
  ];
  const dRows = (id, label, figure, pick, raw, extra = {}) => dt.card({
    id, lite: true, icon: "costs", title: label, figure, context: dCtx, how: t(`adm.d.how.rent.${id}`),
    full: extra.full, Body: BODY.rows,
    bodyProps: { cols: dCols(label, pick), rows: dOrders, figures: dOrders.map(pick), raw, count: extra.count, title: t("adm.d.rent.list"), emptyTitle: t("adm.cost.noOrders"), rowKey: (o) => o.id },
  });
  const dCogs = dt.card({
    id: "cogs", lite: true, icon: "costs", title: t("adm.wf.cogs"), figure: fmtMoney(w ? w.cogs : tot.cost, cur, lang), context: dCtx, how: t("adm.d.how.rent.cogs"),
    Body: CogsBody, bodyProps: { from: pFrom, to: pTo, store, seller, expected: w ? w.cogs : null },
  });
  // F15 · Margen de contribución: una fila por pedido con `contribution_margin` (contrato F16 §4). Servidor sin el campo → «sin desglose»; un pedido sin todos
  // sus costos (`contribution_partial`) → «sin desglose» con su porqué: nunca un margen aproximado.
  const ctHas = dOrders.length === 0 || dOrders.some((o) => "contribution_margin" in o);
  const ctRows = ctHas && !tot.contribution_partial && dOrders.every((o) => o.contribution_margin != null);
  const ctWhy = !ctHas ? t("adm.d.rent.ct.wait") : t("adm.d.rent.ct.partial");
  const kpiItems = data ? [
    { key: "orders", label: t("adm.kpi.orders"), value: <span className="ux-num">{tot.orders ?? 0}</span>, ...dRows("orders", t("adm.kpi.orders"), String(tot.orders ?? 0), () => 1, tot.orders ?? 0, { count: "adm.d.unit.orders", full: { tab: "orders", params: { preset: "all" } } }) },
    { key: "gross", label: t("adm.wf.gross"), value: <Money v={w ? w.gross : tot.gross ?? tot.revenue} dim={refreshing} />, hint: w ? `${t("adm.wf.net")}: ${fmtMoney(w.net, cur, lang)}` : null, ...dRows("gross", t("adm.wf.gross"), fmtMoney(w ? w.gross : tot.gross ?? tot.revenue, cur, lang), (o) => figs(o).gross, w ? w.gross : tot.gross ?? tot.revenue, { full: { tab: "exec", params: { sub: "sales" } } }) },
    { key: "cogs", label: t("adm.wf.cogs"), value: <Money v={w ? w.cogs : tot.cost} dim={refreshing} />, ...dCogs },
    { key: "gp", label: t("adm.wf.grossProfit"), value: <Money v={w ? w.gross_profit : tot.profit ?? tot.margin} dim={refreshing} />, hint: <Pct v={w ? w.gross_profit_pct : tot.profit_pct_net} />, ...dRows("gp", t("adm.wf.grossProfit"), fmtMoney(w ? w.gross_profit : tot.profit ?? tot.margin, cur, lang), (o) => figs(o).profit, w ? w.gross_profit : tot.profit ?? tot.margin, { full: { tab: "exec", params: { sub: "costs" } } }) },
    { key: "ct", label: t("adm.wf.contribution"), value: <Money v={w ? w.contribution : null} dim={refreshing} />, hint: w?.contribution_pct == null ? null : <Pct v={w.contribution_pct} />, ...(w ? (ctRows ? dRows("ct", t("adm.wf.contribution"), fmtMoney(w.contribution, cur, lang), (o) => o.contribution_margin, w.contribution) : plainCard(dt, { id: "ct", icon: "layers", title: t("adm.wf.contribution"), figure: fmtMoney(w.contribution, cur, lang), context: dCtx, how: t("adm.d.how.rent.ct"), why: ctWhy })) : {}) },
    { key: "target", label: t("adm.f4.rent.target"), value: tot.profit_target_pct == null ? "—" : <><Pct v={tot.profit_target_pct} /> · <Money v={tot.profit_target_amount} /></>, hint: tot.profit_target_pct == null ? t("adm.cost.noTargetShort") : `${t("adm.cost.gap", { v: fmtMoney(tot.profit_gap, cur, lang) })} · ${t("adm.f4.rent.ownerNote", { v: fmtMoney(tot.profit ?? tot.margin, cur, lang) })}`, tone: tot.profit_target_pct == null ? "none" : tot.profit_gap >= 0 ? "pos" : "neg", onClick: () => go?.("costs", { sub: "allocation" }) },
    { key: "incomplete", label: t("adm.cost.incomplete"), value: <span className="ux-num">{undefinedOrders}</span>, hint: t("adm.cost.incompleteHint"), tone: undefinedOrders ? "warn" : "none", onClick: () => go?.("costs", { sub: "rules" }) },
  ] : [];

  // Columnas de la lista de pedidos (DataTable). F11b: en teléfono cada pedido son 2 líneas (n.º de pedido e ingreso; cliente, vendedor y ganancia).
  const orderCols = useMemo(() => [
    { key: "display_id", header: t("adm.col.order"), level: 1, get: (o) => o.display_id, render: (o) => (<><b>#{o.display_id}</b>{o.manual && <span className="adm-chip gold" style={{ marginLeft: 6, fontSize: 12 }}><Icon name="edit" size={11} /></span>}{o.undefined_costs > 0 && <span className="adm-chip warn" style={{ marginLeft: 6, fontSize: 12 }} title={t("adm.cost.incompleteHint")}><Icon name="alert" size={11} />{o.undefined_costs}</span>}</>) },
    { key: "created_at", header: t("adm.col.date"), level: 3, phoneRank: 4, get: (o) => o.created_at, render: (o) => shortDate(o.created_at, lang) },
    { key: "customer_name", header: t("adm.ord.colCustomer"), level: 3, phoneRank: 1, get: (o) => o.customer_name || "", render: (o) => o.customer_name || "—" },
    { key: "seller_code", header: t("adm.ord.seller"), level: 3, phoneRank: 5, get: (o) => o.seller_code || "", render: (o) => o.seller_code || "—" },
    { key: "gross", header: t("adm.wf.gross"), level: 2, type: "money", get: (o) => figs(o).gross, render: (o) => <Money v={figs(o).gross} /> },
    { key: "net", header: t("adm.wf.net"), level: 3, phoneRank: 6, type: "money", get: (o) => figs(o).net, cls: () => "muted", render: (o) => <Money v={figs(o).net} /> },
    { key: "cogs", header: t("adm.wf.cogs"), level: 3, phoneRank: 3, type: "money", get: (o) => figs(o).cogs, render: (o) => (o.cogs != null ? <CostBreakdown orderId={o.id} expected={o.cogs}><Money v={figs(o).cogs} /></CostBreakdown> : <Money v={figs(o).cogs} />) },
    { key: "profit", header: t("adm.wf.grossProfit"), level: 3, phoneRank: 2, type: "money", get: (o) => figs(o).profit, render: (o) => <Money v={figs(o).profit} /> },
    { key: "pct", header: t("adm.f4.rent.col.pct"), level: 3, phoneRank: 7, align: "r", get: (o) => figs(o).pct, render: (o) => <span className={`margin-pct ${marginTone(figs(o).pct)}`}><Pct v={figs(o).pct} /></span> },
    { key: "suggested_price", header: t("adm.cost.suggested"), level: 3, phoneRank: 8, type: "money", get: (o) => o.suggested_price, render: (o) => (o.suggested_price == null ? "—" : <span title={t("adm.cost.suggestedHint")}>{fmtMoney(o.suggested_price, cur, lang)} <small className={o.suggested_delta > 0 ? "bad" : "good"}>({o.suggested_delta > 0 ? "+" : ""}{fmtMoney(o.suggested_delta, cur, lang)})</small></span>) },
  ], [t, lang, data]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {dt.render()}
      <div className="adm-head-row compact">
        <div className="adm-orders-tools">
          <span className="adm-chip neutral" title={t("adm.ux.period")}><Icon name="calendar" size={12} /> {t("adm.f4.rent.period", { from: pFrom, to: pTo })}</span>
          <select className="adm-sel" style={{ width: "auto" }} value={seller} onChange={(e) => setSeller(e.target.value)} aria-label={t("adm.ord.seller")}>
            <option value="">{t("adm.cost.allSellers")}</option>
            <option value="none">{t("adm.ord.noSeller")}</option>
            {sellers.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
          </select>
          <label className="adm-find compact"><Icon name="search" size={15} /><input placeholder={t("adm.cost.searchPh")} value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <button className="btn-sm ghost" onClick={load} title={t("adm.sec.refresh")} aria-label={t("adm.sec.refresh")}><Icon name="refresh" size={15} /></button>
        </div>
      </div>
      {state === "loading" && !data && <Skeleton kind="kpi" count={5} />}
      {state === "error" && <ErrorState onRetry={load} title={t("adm.err.cost.loadFailed")} />}
      {data && (
        <div className={refreshing ? "adm-revalidating" : undefined} aria-busy={refreshing || undefined}>
          <KpiRow items={kpiItems} dim={refreshing} label={t("adm.cost.tab.profit")} className="cost-kpis-f4" />
          {data.truncated && <div className="adm-find-note muted">{t("adm.ord.truncated", { n: 300 })}</div>}
          <ReconcileBand go={go} over={{ from: pFrom, to: pTo, store }} />
          {w && (
            <Section title={t("adm.f4.rent.cascade")} subtitle={t("adm.f4.rent.cascadeSub")} icon="layers" collapsible defaultOpen={false} rememberAs="costs.cascade"
              summary={<span className="ux-num">{t("adm.wf.contribution")}: {fmtMoney(w.contribution, cur, lang)}</span>}>
              <Waterfall columns={cascadeCols} renderCell={renderCascadeCell} caption={t("adm.f4.rent.cascade")} testid="rent-cascade" />
            </Section>
          )}
          {open && <div style={{ marginBottom: 14 }}><OrderCostSheet orderId={open} onClose={() => setOpen("")} onChanged={load} go={go} /></div>}
          <Card icon="sales" title={t("adm.cost.byOrder")} hint={t("adm.cost.byOrderHint")} name="rentabilidad" csv={{ cols: csvCols, rows }} className="tight">
            <div ref={tableRef}>
              <DataTable
                id="profit-orders" bar={false} cols={orderCols} rows={filtered} sort={sorted} rowKey="id" cards dense
                onRowClick={(o) => setOpen(open === o.id ? "" : o.id)} rowTitle={t("adm.cost.byOrderHint")} activeKey={open}
                emptyText={t("adm.cost.noOrders")} emptyIcon="costs"
              />
            </div>
          </Card>
          <Section title={`${t("adm.cost.byKind")} · ${t("adm.cost.allocation")}`} icon="layers" level={3} collapsible defaultOpen={false} rememberAs="costs.dist" className="cost-dist">
          <div className="adm-grid-2 tight">
            <Card icon="layers" title={t("adm.cost.byKind")} hint={t("adm.cost.h.topConcepts")} name="conceptos" csv={{ cols: [[t("adm.cost.line"), "label"], [t("adm.cost.amount"), "amount"]], rows: data.by_kind || [] }} className="tight">
              {(data.by_kind || []).length === 0 ? <div className="adm-nodata">{t("adm.chart.noData")}</div> : (
                <div className="adm-thumbbars tight">
                  {data.by_kind.slice().sort((a, b) => b.amount - a.amount).map((k) => {
                    const max = Math.max(...data.by_kind.map((x) => x.amount), 1);
                    return (
                      <div className="adm-tb-row clickable" key={k.key || k.kind} onClick={() => go?.("costs", { sub: k.kind === "order_percent" ? "allocation" : "rules" })}>
                        <div className="adm-tb-main">
                          <div className="adm-tb-top"><span className="adm-tb-name">{k.label || k.kind}</span><b>{fmtMoney(k.amount, cur, lang)}</b></div>
                          <div className="adm-tb-track"><div className="adm-tb-fill" style={{ width: `${(k.amount / max) * 100}%` }} /></div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
            <Card icon="layers" title={t("adm.cost.allocation")} hint={t("adm.cost.allocationHint")} name="reparto" className="tight" onGo={() => go?.("costs", { sub: "allocation" })} goLabel={t("adm.cost.tab.allocation")}>
              <AllocationBar byKind={data.by_kind} revenue={tot.gross ?? tot.revenue} targetAmount={tot.profit_target_amount} lang={lang} go={go || (() => {})} />
              <details className="cost-how"><summary>{t("adm.f11b.cost.how")}</summary><p className="muted" style={{ fontSize: 12.5, lineHeight: 1.5, margin: "6px 0 0" }}>{t("adm.cost.howBody")}</p></details>
            </Card>
          </div>
          </Section>
        </div>
      )}
    </>
  );
}

const SUBS = ["profit", "rules", "allocation"];

/**
 * La parte de PRECIOS de esta pantalla se fue a «Precios y costos»
 * (PricingPanel.jsx, pestaña `pricing`): allí está la regla de monturas y
 * estuches, la matriz de lentes, las comisiones, los costos con su interruptor
 * por tienda y el impuesto, todo junto, como pidió el dueño. Aquí quedan la
 * rentabilidad por pedido, las fichas de costo y la distribución por %.
 */
export default function Costs({ params = {}, sellers = [], go, onSub }) {
  const { t, lang } = useLang();
  const demo = isDemoLogin();
  const [view, setView] = useState(SUBS.includes(params.sub) ? params.sub : "profit");
  const [rulesData, setRulesData] = useState(null);
  const [rulesState, setRulesState] = useState("loading");
  const ref = useRef(null);
  const loadRules = () => { if (demo) return; setRulesState("loading"); fetchCostRules().then((d) => { setRulesData(d); setRulesState("ok"); }).catch(() => setRulesState("error")); };
  useEffect(loadRules, [demo]);
  useEffect(() => { if (SUBS.includes(params.sub)) setView(params.sub); }, [params.sub]);
  const items = [
    { key: "profit", icon: "trendUp", label: t("adm.cost.tab.profit") },
    { key: "rules", icon: "clipboard", label: t("adm.cost.tab.rules") },
    { key: "allocation", icon: "percent", label: t("adm.cost.tab.allocation") },
  ];
  const rulesBody = rulesState === "loading" ? <div className="adm-src-note loading">{t("adm.real.loading")}</div> : rulesState === "error" ? <div className="adm-login-err">{t("adm.err.cost.loadFailed")}</div> : null;

  return (
    <div className="adm-section">
      <div className="adm-head-row compact">
        <h2>{t("adm.tab.costs")}</h2>
        <ExportMenu targetRef={ref} title={`${t("adm.tab.costs")} · ${items.find((i) => i.key === view)?.label || ""}`} name={`costos-${view}`} compact={false} />
      </div>
      <p className="adm-sub">{t("adm.cost.intro")}</p>
      {demo && <div className="adm-demo-banner">{t("adm.sec.demoNote")}</div>}
      <SubTabs items={items} value={view} onChange={(k) => { setView(k); onSub?.(k); }} />
      <div ref={ref}>
        {!demo && view === "profit" && <Profitability sellers={sellers} focusOrder={params.order} go={go} />}
        {!demo && view === "rules" && (rulesBody || <RulesEditor data={rulesData} onSaved={loadRules} />)}
        {!demo && view === "allocation" && (rulesBody || <AllocationEditor data={rulesData} onSaved={loadRules} lang={lang} go={go} />)}
      </div>
    </div>
  );
}
