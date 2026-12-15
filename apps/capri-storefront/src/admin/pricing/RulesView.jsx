// Dónde se usa: «Productos y precios» → sub-vista «Reglas y comisiones» (PricingPanel.jsx la carga en diferido con React.lazy).
// F7 «Comercial» (6-dic-2026): este bloque SALIÓ de PricingPanel.jsx sin cambiar una línea de lógica, para que Monturas, Estuches, Lentes
// y Tratamientos no descarguen el estado de resultados, el informe fiscal, la guía contable ni el Excel de reglas.
// Lee: GET /admin/pricing/overview?store= y GET /admin/finance/rules?store=.
// Escribe (por los componentes hijos, sin cambios): POST /admin/pricing/frames/rule · /lens · /band · /commissions · /costs/toggle · /taxes,
// POST /admin/store-costs, PUT /admin/costing/rules, POST /admin/finance/rules/import.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// F11 · 0: tarjeta «Qué cuenta como costo en cada tienda» arriba (FrameCostCard) y cifras derivadas atenuadas (is-revalidating) mientras se relee en segundo plano.
// Lee: GET /admin/finance/rules, /admin/pricing/overview (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Usa: AccountingGuide.jsx, Costs.jsx, FinancialStatement.jsx, FiscalReport.jsx, GlobalFilterBar.jsx, HelpTip.jsx,
//      PriceImport.jsx, StoreFilter.jsx, adminAuth.js y 13 más
// Estilos: finance/finance.css
// Lo usan: PricingPanel.jsx
// Regla: «Se cobra» decide si un costo por venta se carga en esa tienda; «Costo de la montura» apagado = la montura deja
//        de ser costo allí; el costo del antirreflejo y del fotocromático sale de Tratamientos.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../../i18n/LanguageContext.jsx";
import { useFeedback } from "../../components/Feedback.jsx";
import { Profitability } from "../Costs.jsx";
import { useStoreFilter } from "../StoreFilter.jsx";
import { menuHandlers, useRegisterExport } from "../GlobalFilterBar.jsx";
import HelpTip from "../HelpTip.jsx";
import Icon from "../icons.jsx";
import { money } from "../adminOrders.js";
import { isDemoLogin } from "../adminAuth.js";
import { fetchPricingOverview } from "./api.js";
import { BandBlock, RuleRow } from "./FramesSection.jsx";
import { AdjustRow } from "./lensShared.jsx";
import CommissionsSection from "./CommissionsSection.jsx";
import CostsAccordions from "./CostsSection.jsx";
import { FrameCostCard } from "./FrameCostSwitch.jsx";
import { useFramesWithoutSales } from "./frameCost.js";
import AccountingGuide from "../AccountingGuide.jsx";
import FiscalReport from "../FiscalReport.jsx";
import FinAcc, { useOpenSet } from "../finance/Accordion.jsx";
import RulesIO from "../finance/RulesIO.jsx";
import { fetchFinanceRules } from "../finance/financeApi.js";
import { fetchBreakdown } from "../breakdownApi.js";
import { AccTotals } from "../finance/Accordion.jsx";
import FinancialStatement from "../FinancialStatement.jsx";
import { TENANT } from "../../config/tenant.js";
import PnlBreakdown from "../PnlBreakdown.jsx";
import PnlPeriodPicker from "../PnlPeriodPicker.jsx";
import { cents, accordionView, accountLine, fixedSplit, helpExample, operandsOf, salariesNotice, stripCards, supportsPeriod } from "../accountingModel.js";
import "../finance/finance.css";
import "../pnl-account.css";
import PriceImport from "../PriceImport.jsx";

const dollars = (cents) => (cents == null ? 0 : Math.round(Number(cents)) / 100);

/**
 * «Reglas y comisiones» (7-nov-2026): TODO en una vista, en acordeones —
 * costos fijos, variables, compartidos, por venta, impuestos, comisiones y el
 * ajuste general con la banda de precio — con una tira de indicadores del mes
 * (ventas netas, fijos, margen de contribución, punto de equilibrio,
 * resultado), Excel de ida y vuelta de todo el bloque (finance/RulesIO.jsx) y
 * el botón «Estado de resultados» (FinancialStatement.jsx). Costos y
 * comisiones leen GET /admin/finance/rules; el ajuste y la banda, como
 * siempre, `GET /admin/pricing/overview` (maestro o variación de la tienda
 * elegida arriba) con RuleRow/BandBlock/AdjustRow de siempre.
 */
export default function RulesView({ me, sellers, go, params = null }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const { store, establishmentId } = useStoreFilter(me);
  const scope = establishmentId || "all";
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading");
  // Costos, comisiones e impuestos: GET /admin/finance/rules (los acordeones).
  const [fin, setFin] = useState(null);
  const [finState, setFinState] = useState("loading");
  // F11: mientras se relee en segundo plano tras guardar, las cifras derivadas siguen con el valor viejo, atenuadas (nunca en cero).
  const [revalidating, setRevalidating] = useState(false);
  // ?sub=rules-statement abre directamente el estado de resultados (enlace del Ejecutivo).
  const [showStatement, setShowStatement] = useState(() => String(params?.sub || "") === "rules-statement");
  // «Informe fiscal»: período → PDF para el contador (FiscalReport.jsx).
  const [showFiscal, setShowFiscal] = useState(false);
  // «Guía contable»: cómo se cobra cada partida, con un ejemplo y su renglón fiscal (AccountingGuide.jsx).
  const [showGuide, setShowGuide] = useState(false);
  // F21: el período de la tira, de los acordeones y de la ventana (null = el mes en curso del servidor) y la ventana de contabilidad.
  const [range, setRange] = useState(null);
  const [brk, setBrk] = useState(null);
  const [open, toggleAcc] = useOpenSet(["fixed", "commissions"]);
  const ref = useRef(null);
  const demo = isDemoLogin();
  // Tarjeta «Qué cuenta como costo en cada tienda»: las tiendas activas que ya conoce la lectura de costos.
  const cardStores = useMemo(() => (fin?.stores ? fin.stores.filter((x) => x.active !== false) : null), [fin?.stores]);
  const noFrames = useFramesWithoutSales(useMemo(() => (cardStores || []).map((x) => x.id), [cardStores]), Boolean(cardStores));

  // Solo la última petición de cada lectura pinta: al cambiar de tienda deprisa
  // (o releer tras guardar y cambiar), la respuesta lenta de la anterior se descarta.
  const loadSeq = useRef(0);
  const finSeq = useRef(0);
  const load = useCallback(() => {
    const seq = ++loadSeq.current;
    setState("loading");
    fetchPricingOverview(scope)
      .then((d) => { if (seq !== loadSeq.current) return; setData(d); setState("ok"); })
      .catch((err) => { if (seq !== loadSeq.current) return; setState(err.message || "adm.err.pricing.load_failed"); });
  }, [scope]);
  useEffect(load, [load]);
  const loadFin = useCallback(() => {
    const seq = ++finSeq.current;
    setRevalidating(true);
    fetchFinanceRules(scope, range)
      .then((d) => { if (seq === finSeq.current) { setFin(d); setFinState("ok"); } })
      .catch((err) => { if (seq === finSeq.current) setFinState(err.message || "adm.err.fin.load_failed"); })
      .finally(() => { if (seq === finSeq.current) setRevalidating(false); });
  }, [scope, range?.from, range?.to]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadFin(); }, [loadFin]);
  // F21 · P3: lo CONFIGURADO y lo CARGADO de cada acordeón en el período, de la tienda en vista, los da el desglose del servidor (`accordions`); si no
  // los trae (servidor de hoy) los acordeones usan lo cargado de cada partida. Una lectura aparte que solo pinta si llega.
  const [accounts, setAccounts] = useState(null);
  const effFrom = range?.from || fin?.pnl?.month || null;
  const effTo = range?.to || fin?.pnl?.month || null;
  useEffect(() => {
    if (!fin || !effFrom || !effTo) return undefined;
    let on = true;
    fetchBreakdown({ store: scope === "all" ? null : scope, range: { from: effFrom, to: effTo } })
      .then((b) => on && setAccounts(b?.accordions ? b : null))
      .catch(() => on && setAccounts(null));
    return () => { on = false; };
  }, [fin, scope, effFrom, effTo]);
  // Una escritura de costos o comisiones: se relee la vista (los totales
  // mensuales, el reparto y el resultado del mes los calcula el servidor).
  // `quiet`: un autoguardado (la fila ya dice «Guardado»): sin aviso flotante en cada tecla.
  const onFinSaved = useCallback((opts) => { if (!opts?.quiet) toast({ tone: "success", title: t("adm.price.saved") }); loadFin(); }, [toast, t, loadFin]);

  // Cada escritura contesta la porción que cambió: se fusiona sin releer todo.
  const onSaved = useCallback((slice) => {
    if (!slice) return;
    setData((prev) => (prev ? { ...prev, ...slice } : prev));
    toast({ tone: "success", title: t("adm.price.saved") });
  }, [toast, t]);
  const onError = useCallback((key) => { toast({ tone: "error", title: t(key) }); }, [toast, t]);

  const scopeLabel = data?.store
    ? t("adm.price.storeScope", { store: [data.store.code, data.store.name].filter(Boolean).join(" · ") })
    : t("adm.price.master");

  /** El reporte formal: la lista que el personal imprime (PDF, Excel y CSV). */
  const report = useMemo(() => {
    if (!data) return null;
    return () => {
      const labelOf = (row) => String((lang === "en" ? row.label_en : row.label_es) || row.code);
      const designs = new Map(data.lenses.designs.map((d) => [d.code, d]));
      const materials = new Map(data.lenses.materials.map((m) => [m.code, m]));
      const priceOf = (cell) => dollars(data.store ? (cell.store_cents ?? cell.cents) : cell.cents);
      return {
        title: t("adm.price.reportTitle"),
        subtitle: scopeLabel,
        store: data.store ? { code: data.store.code, name: data.store.name, color: store?.color } : null,
        period: null,
        lang,
        t,
        landscape: true,
        filename: `precios-${data.store?.code || "maestro"}`,
        kpis: [
          { label: t("adm.price.frames.pills.frames"), value: data.frames.counts.frames },
          { label: t("adm.price.frames.pills.cases"), value: data.frames.counts.cases },
          { label: t("adm.price.comm.pills.sellers"), value: data.commissions.sellers.length },
          { label: t("adm.price.costs.tax"), value: `${data.costs.taxes.rate_pct} %` },
        ],
        summaries: [
          {
            title: t("adm.price.frames.title"),
            pills: [
              {
                label: t("adm.price.frames.ruleFrames"),
                value: data.frames.rule
                  ? data.frames.rule.mode === "percent"
                    ? `${data.frames.rule.value} %`
                    : money(data.frames.rule.value, "usd", lang)
                  : t("adm.price.none"),
                strong: true,
              },
              {
                label: t("adm.price.frames.ruleCases"),
                value: data.frames.case_rule
                  ? data.frames.case_rule.mode === "percent"
                    ? `${data.frames.case_rule.value} %`
                    : money(data.frames.case_rule.value, "usd", lang)
                  : t("adm.price.none"),
              },
              ...(data.lenses.store?.adjust_pct != null
                ? [{ label: t("adm.price.lenses.adjust"), value: `${data.lenses.store.adjust_pct} %` }]
                : []),
            ],
          },
        ],
        tables: [
          {
            title: t("adm.price.lenses.matrix"),
            main: true,
            cols: [
              { header: t("adm.price.lenses.design"), get: (r) => r.design, width: 26 },
              { header: t("adm.price.lenses.design"), get: (r) => r.tier, width: 14 },
              { header: t("adm.price.frames.col.kind"), get: (r) => r.material, width: 18 },
              { header: t("adm.price.frames.col.price"), get: (r) => r.price, type: "money", width: 12 },
            ],
            rows: data.lenses.base.map((cell) => ({
              design: labelOf(designs.get(cell.design_code) || { code: cell.design_code }),
              tier: designs.get(cell.design_code)?.tier || "",
              // El acabado se nombra donde el diseño admite los dos (stock / tallado digital).
              material: [
                labelOf(materials.get(cell.material_code) || { code: cell.material_code }),
                designs.get(cell.design_code)?.category !== "prog" && cell.finish ? t(`adm.price.lens.finish.${cell.finish}`) : "",
              ].filter(Boolean).join(" · "),
              price: priceOf(cell),
            })),
          },
          {
            title: t("adm.price.lenses.photo"),
            cols: [
              { header: t("adm.price.lenses.photo"), get: (r) => r.label, width: 30 },
              { header: t("adm.price.frames.col.kind"), get: (r) => r.cat, width: 18 },
              { header: t("adm.price.frames.col.price"), get: (r) => r.price, type: "money", width: 12 },
            ],
            rows: data.lenses.photo.flatMap((p) =>
              ["sv", "bifocal", "prog"]
                .filter((c) => p[c] != null)
                .map((c) => ({
                  label: labelOf(p),
                  cat: t(`adm.price.lenses.cat.${c}`),
                  price: dollars(data.store ? (p.store?.[c] ?? p[c]) : p[c]),
                }))
            ),
          },
          {
            title: t("adm.price.lenses.ar"),
            cols: [
              { header: t("adm.price.lenses.ar"), get: (r) => r.label, width: 30 },
              { header: t("adm.price.frames.col.kind"), get: (r) => r.group, width: 22 },
              { header: t("adm.price.frames.col.price"), get: (r) => r.price, type: "money", width: 12 },
            ],
            rows: data.lenses.ar.map((a) => ({
              label: labelOf(a),
              group: t(`adm.price.lenses.arGroup.${a.ar_group === "sv" || a.ar_group === "bifprog" ? a.ar_group : "all"}`),
              price: dollars(data.store ? (a.store_cents ?? a.cents) : a.cents),
            })),
          },
          {
            title: t("adm.price.frames.modified"),
            empty: t("adm.price.frames.empty"),
            cols: [
              { header: t("adm.price.frames.col.title"), get: (r) => r.title, width: 30 },
              { header: t("adm.price.frames.col.kind"), get: (r) => t(`adm.price.frames.kind.${r.kind}`), width: 12 },
              { header: t("adm.price.frames.col.sku"), get: (r) => r.sku, width: 18 },
              { header: t("adm.price.frames.col.base"), get: (r) => r.base, type: "money", width: 12 },
              { header: t("adm.price.frames.col.price"), get: (r) => r.price, type: "money", width: 12 },
            ],
            rows: data.frames.overrides,
          },
          {
            title: t("adm.price.comm.title"),
            cols: [
              { header: t("adm.price.comm.seller"), get: (r) => r.name, width: 26 },
              { header: t("adm.price.comm.code"), get: (r) => r.code, width: 12 },
              { header: t("adm.price.comm.pct"), get: (r) => r.pct, type: "pct", width: 10 },
            ],
            rows: data.commissions.sellers,
          },
          {
            title: t("adm.price.costs.title"),
            cols: [
              { header: t("adm.price.costs.col.label"), get: (r) => r.label, width: 32 },
              { header: t("adm.price.costs.col.value"), get: (r) => r.value, type: "money", width: 12 },
              { header: t("adm.price.costs.col.on"), get: (r) => (r.enabled ? t("adm.price.costs.on") : t("adm.price.costs.off")), width: 16 },
            ],
            rows: data.costs.rules,
          },
        ],
      };
    };
  }, [data, lang, t, scopeLabel, store]);

  useRegisterExport(
    data ? menuHandlers({ targetRef: ref, title: t("adm.price.reportTitle"), name: "precios", report }) : null
  );

  if (showStatement) {
    return <FinancialStatement initialStore={scope === "all" ? null : scope} onClose={() => setShowStatement(false)} />;
  }

  if (state === "loading") return <div className="adm-src-note loading">{t("adm.price.loading")}</div>;
  if (state !== "ok" || !data) {
    return (
      <div className="pp">
        <div className="adm-login-err">{t(state === "ok" ? "adm.price.loadFailed" : state)}</div>
        <button type="button" className="btn-xs" onClick={load}>{t("adm.price.retry")}</button>
      </div>
    );
  }

  const pnl = fin?.pnl;
  const focus = scope !== "all" ? pnl?.stores?.find((s) => s.establishment_id === scope) : pnl?.total;
  const mo = (v) => (v === null || v === undefined ? "—" : money(Number(v), "usd", lang));
  // F21 · P1: la tira habla UNA sola cuenta, la cascada (`focus.waterfall`); sin ella cada tarjeta dice «—» (nunca la cuenta vieja).
  const cur = pnl?.month || "";
  const shownRange = range || (cur ? { from: cur, to: cur } : null);
  const periodOk = fin ? supportsPeriod(fin) : null;
  const w = focus?.waterfall || null;
  const cards = stripCards(focus);
  const line = accountLine(w);
  const tx = { t, m: (v) => money(Number(v) || 0, "usd", lang), pct: (v) => `${Math.round(Number(v) * 10) / 10} %` };
  const storeRow = scope === "all" ? null : (fin?.stores || []).find((x) => x.id === scope);
  const storeText = storeRow ? [storeRow.code, storeRow.name].filter(Boolean).join(" · ") : t("adm.f21.allStores");
  const periodLabel = `${storeText}, ${shownRange ? (shownRange.from === shownRange.to ? shownRange.from : `${shownRange.from} → ${shownRange.to}`) : ""}`;
  /** La ayuda de una tarjeta: su fórmula y, debajo, «Con tus cifras — <tienda>, <período>»; sin cifras, el ejemplo genérico rotulado. */
  const helpOf = (topic) => {
    // El % exacto (2 decimales) y los operandos los da `explain` del desglose del MISMO período y tienda; sin él, la cascada de la tira.
    const ex = helpExample(topic, operandsOf(accounts?.explain && focus ? { ...focus, explain: accounts.explain } : focus), tx, periodLabel);
    if (ex.real) return { example: ex.example };
    const generic = t(`adm.help.${topic}.example`);
    return generic && generic !== `adm.help.${topic}.example` ? { example: `${t("adm.f21.help.illustrative")}\n${generic}` } : {};
  };
  const accountsView = (id) => {
    const v = accordionView(id, { accordions: accounts?.accordions || null, items: fin?.items || [], scopeStore: scope === "all" ? null : scope });
    // Sin el servidor nuevo, lo cargado en comisiones sale de la propia cascada (no se calcula aquí).
    if (v.source === "none" && id === "commissions" && w?.variable?.seller_commission != null) return { ...v, charged: Number(w.variable.seller_commission), line: "seller_commission", source: "cascade", reason: undefined };
    return v;
  };
  const periodName = shownRange ? (shownRange.from === shownRange.to ? shownRange.from : `${shownRange.from} → ${shownRange.to}`) : "";
  const commView = accountsView("commissions");
  // Cómo se abren los fijos (Salarios + demás + compartidos): solo con el desglose del MISMO período y tienda que la tira.
  const fsplit = accounts?.waterfall && w && cents(accounts.waterfall.fixed) === cents(w.fixed) ? fixedSplit(accounts) : null;
  const openFixed = () => { setBrk(null); if (!open.has("fixed")) toggleAcc("fixed"); setTimeout(() => document.getElementById("fin-acc-fixed")?.scrollIntoView?.({ block: "center" }), 80); };
  const openBrk = (tab, lineKey = null) => setBrk({ tab, line: lineKey });
  const cardValue = (c) => (c.value === null ? "—" : mo(c.value));
  const cardLabelKey = { net_sales: "adm.fin.kpi.net_sales", shipping_income: "adm.fin.kpi.shipping_income", gross_profit: "adm.wf.grossProfit", fixed_total: "adm.fin.kpi.fixed_total", contribution: "adm.wf.contribution", break_even: "adm.fin.kpi.break_even", result: "adm.fin.kpi.result" };

  return (
    <div className={`pp-rules fin-view ${revalidating ? "is-revalidating" : ""}`} ref={ref} aria-busy={revalidating || undefined}>
      <FrameCostCard stores={cardStores} noFrames={noFrames} canEdit={me?.is_admin !== false} onIdle={loadFin} />
      <div className="pp-meta fin-top">
        {/* El «maestro vs. variación de tienda» va en la pastilla de ámbito: se
            elige con el selector de tienda de arriba. */}
        <span className="pp-scope" title={t("adm.price.intro")}><Icon name="store" size={12} />{scopeLabel}</span>
        <span className="fin-top-act">
          <button type="button" className="btn-xs primary" onClick={() => setShowStatement(true)}><Icon name="receipt" size={13} /> {t("adm.fin.st.open")}</button>
          <button type="button" className="btn-xs" onClick={() => setShowFiscal(true)}><Icon name="clipboard" size={13} /> {t("adm.fin.fx.open")}</button>
          <button type="button" className="btn-xs" onClick={() => setShowGuide(true)}><Icon name="info" size={13} /> {t("adm.fin.g.open")}</button>
          {fin && <RulesIO data={fin} who={me?.display_name || me?.email || ""} business={TENANT.name} onApplied={onFinSaved} onError={onError} />}
        </span>
      </div>
      {showFiscal && <FiscalReport scope={scope} stores={fin?.stores || []} onClose={() => setShowFiscal(false)} />}
      {brk && (
        <PnlBreakdown month={shownRange?.to || cur} range={shownRange} cur={cur} storeId={scope === "all" ? null : scope} scopeLabel={scopeLabel} tab={brk.tab} focusLine={brk.line}
          stores={fin?.stores || null} me={me} onFixedAccordion={openFixed} onClose={() => setBrk(null)} onGoSales={go ? () => { setBrk(null); go("possales"); } : null} />
      )}
      {showGuide && <AccountingGuide pnl={focus || null} month={pnl?.month || ""} scopeLabel={scopeLabel} onClose={() => setShowGuide(false)} />}
      {pnl && (
        <section className="fin-kpis-f21" aria-label={t("adm.fin.kpi.title", { month: shownRange?.from === shownRange?.to ? shownRange?.from : `${shownRange?.from} → ${shownRange?.to}` })} data-testid="acc-strip-wrap">
          <div className="acc-bar">
            <span className="fin-kpi-m"><Icon name="calendar" size={12} /> {t("adm.fin.kpi.month", { month: shownRange?.from === shownRange?.to ? shownRange?.from : `${shownRange?.from} → ${shownRange?.to}` })}{pnl?.period?.partial && pnl.period.label_days ? ` · ${t("adm.f21.partial", { n: pnl.period.label_days })}` : ""}</span>
            {shownRange && <PnlPeriodPicker value={shownRange} onChange={setRange} supported={periodOk} cur={cur} />}
          </div>
          {cards.length > 0 ? (
            <ul className="acc-strip" data-testid="acc-strip">
              {cards.map((c) => (
                <li key={c.k} className="acc-cell">
                  <button type="button" className={`acc-card ${c.tone || ""}`} aria-haspopup="dialog" onClick={() => openBrk(c.tab, c.line || null)} data-testid={`acc-card-${c.k}`} data-tab={c.tab}>
                    <small>{t(cardLabelKey[c.k])}</small>
                    <b>{cardValue(c)}</b>
                    {c.pct != null ? <em>{`${Math.round(c.pct * 10) / 10} %`}</em> : null}
                    <span className="acc-open">{t("adm.brk.open")}</span>
                  </button>
                  <span className="acc-help"><HelpTip topic={c.help} {...helpOf(c.help)} full={helpOf(c.help).example && /Con tus cifras|With your figures/.test(helpOf(c.help).example) ? () => openBrk(c.tab, c.line || null) : undefined} /></span>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="acc-strip" data-testid="acc-strip">
              {["net_sales", "fixed_total", "contribution", "break_even", "result"].map((k) => (
                <li key={k} className="acc-cell"><div className="acc-card" data-testid={`acc-card-${k}`}><small>{t(cardLabelKey[k])}</small><b>—</b><span className="acc-open">{t("adm.f21.strip.nodata")}</span></div></li>
              ))}
            </ul>
          )}
          {fsplit && (
            <p className="acc-line" data-testid="acc-fixed-line">
              <b>{t("adm.f21.line.fixedOpen")}</b>{" "}
              {t("adm.f21.line.salaries")} <b>{mo(fsplit.salaries / 100)}</b> <span className="op">+</span> {t("adm.f21.line.others")} <b>{mo(fsplit.others / 100)}</b> <span className="op">+</span> {t("adm.f21.line.shared")} <b>{mo(fsplit.shared / 100)}</b> <span className="op">=</span> {t("adm.f21.line.fixed")} <b>{mo(fsplit.total / 100)}</b>
              {!fsplit.ok && <span className="acc-chip gap">{t("adm.f21.adjust")} {mo((cents(w.fixed) - fsplit.total) / 100)}</span>}
            </p>
          )}
          {fsplit && fsplit.registered === false && (
            <p className="acc-warn" role="note" data-testid="acc-salaries-warn">{salariesNotice(accounts?.salaries, null, { t, lang, period: periodName }) || t("adm.f21.salaries.none", { period: periodName })}<button type="button" className="acc-go" onClick={openFixed}>{t("adm.f21.salaries.register")}</button></p>
          )}
          {line && line.known && (
            <p className="acc-line" data-testid="acc-line">
              <b>{t("adm.f21.line.lead")}</b>{" "}
              {line.parts.map((p) => <span key={p.k}>{p.sign ? <span className="op">{p.sign}</span> : null}{t(`adm.f21.line.${p.k}`)} <b>{mo(p.value)}</b>{" "}</span>)}
              {line.gap !== 0 && <span className="acc-chip gap" data-testid="acc-line-gap">{t("adm.f21.adjust")} {mo(line.gap / 100)}</span>}
            </p>
          )}
        </section>
      )}
      {finState !== "ok" && finState !== "loading" && (
        <div className="adm-login-err">{t(finState)} <button type="button" className="btn-xs" onClick={loadFin}>{t("adm.price.retry")}</button></div>
      )}
      {!fin && finState === "loading" && <div className="adm-src-note loading">{t("adm.fin.loading")}</div>}
      {fin && (
        <div className="fin-accs">
          <CostsAccordions data={fin} scopeStore={scope === "all" ? null : scope} open={open} onToggle={toggleAcc} onSaved={onFinSaved} onError={onError} accounts={accounts} periodLabel={periodName} onLine={(l) => openBrk("costs", l)} />
          <FinAcc id="commissions" icon="sellers" title={t("adm.fin.acc.commissions")} help="fin.acc.commissions" count={fin.commissions.sellers.filter((x) => x.active).length}
            head={<AccTotals id="commissions" view={commView} periodLabel={periodName} onLine={(l) => openBrk("costs", l)} />} open={open.has("commissions")} onToggle={toggleAcc}>
            <CommissionsSection commissions={fin.commissions} stores={fin.stores} earned={pnl?.sellers || []} onSaved={onFinSaved} onError={onError} />
          </FinAcc>
          <FinAcc id="adjust" icon="percent" title={t("adm.fin.acc.adjust")} help="fin.acc.adjust" open={open.has("adjust")} onToggle={toggleAcc}>
            <div className="pp-two fin-adjust">
              <section className="pp-pane">
                <RuleRow scope="frame" rule={data.frames.rule} store={scope} onSaved={onSaved} onError={onError} t={t} lang={lang} />
                <RuleRow scope="case" rule={data.frames.case_rule} store={scope} onSaved={onSaved} onError={onError} t={t} lang={lang} />
                <AdjustRow lenses={data.lenses} store={scope} onSaved={onSaved} onError={onError} id="pp-rules-lens-adjust" />
                {!data.store && <p className="pp-intro">{t("adm.pm.rules.adjustHint")}</p>}
              </section>
              <section className="pp-pane">
                <BandBlock store={scope} onError={onError} />
              </section>
            </div>
          </FinAcc>
        </div>
      )}
      {/* PriceImport trae su propia tarjeta. */}
      {!demo && <PriceImport />}
      <details className="pp-pane">
        <summary><Icon name="receipt" size={14} /> {t("adm.price.tab.sheets")}</summary>
        <Profitability sellers={sellers} go={go} />
      </details>
    </div>
  );
}

