// Dónde se usa: Ejecutivo → botón «Vector fiscal» (ExecutiveHub.jsx, solo quien ve costos). Una ventana amplia (la estándar, con el fondo difuminado de
// la ventana de contabilidad) con UNA hoja: ENTRADAS (verde) · IMPUESTO DE VENTA COBRADO · SALIDAS (rojo, por grupos y partidas; Salarios siempre a la
// vista) · SALDO (rojo si es negativo) · POR COBRAR EN LA CALLE (ámbar) · por tienda · mes a mes · puente a la presentación fiscal · comprobaciones.
// Pedido del dueño (14-dic-2026): «bien claro para imprimir en PDF… todos los elementos tienen que ser clicables para explicar, con los datos reales
// que se procesan, no genéricos».
//   · Cada fila, subtotal y total es un botón (teclado incluido) que abre su explicación: la fórmula con las cifras REALES (`explain.rows[id]`), los
//     operandos, las filas que la componen (con la comprobación de que suman) y el enlace a la ventana de contabilidad (F21) en esa pestaña/tienda/período.
//   · «Imprimir / guardar PDF» arma el documento aislado de fiscalVectorPrint.js (Letter, colores exactos y legible en blanco y negro) con el anexo
//     «Cómo se calcula cada cifra» (notas numeradas con enlaces internos) y «Página n de N». Excel/CSV por el menú estándar de la ventana.
//   · Sin servidor F22 (404): la ventana lo explica y no muestra cifras. Sin dato (cobros, salarios): «sin datos» con su motivo.
// Aquí no se calcula contabilidad: las cifras son del servidor; fiscalVectorModel.js las ordena y comprueba que las filas sumen.
// ── Mapa del módulo (F22) ──
// Lee: GET /admin/finance/fiscal-vector (fiscalVectorApi.js)
// Usa: fiscalVectorModel.js, fiscalVectorPrint.js, PnlBreakdown.jsx (ventana F21), PnlPeriodPicker.jsx, accountingModel.js, exportUtils.js, ui/index.js
// Estilos: fiscal-vector.css
// Lo usan: ExecutiveHub.jsx
import { useEffect, useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { TENANT } from "../config/tenant.js";
import { getSession } from "./adminApi.js";
import { money } from "./adminOrders.js";
import { validateRange, presetRange, isMonth } from "./accountingModel.js";
import { fetchFiscalVector } from "./fiscalVectorApi.js";
import { amountText, buildView, buildSummaries, checkLabel, explainOf, accountingTarget, flatRows, partsOf, whyNegative, BUCKETS } from "./fiscalVectorModel.js";
import Accordion from "./Accordion.jsx";
import { buildLetterhead, cityOf, issuerName } from "./print/letterhead.js";
import { fiscalVectorHtml } from "./fiscalVectorPrint.js";
import { printHtml } from "./exportUtils.js";
import { methodName, posContext } from "./posApi.js";
import Icon from "./icons.jsx";
import PnlBreakdown from "./PnlBreakdown.jsx";
import PnlPeriodPicker from "./PnlPeriodPicker.jsx";
import { DetailModal, ErrorState, ExplainBody, ExplainFigure, Modal, Skeleton } from "./ui/index.js";
import { getStoreTimeZone } from "./ui/dates.js";
import { fmtDay } from "./ui/format.js";
import "./fiscal-vector.css";

const monthEnd = (ym) => { const [y, mo] = String(ym).split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`; };
const issuerOf = issuerName;

/** (F23) Estado de los acordeones de la ventana: se recuerda por SESIÓN, en memoria (cerrar y volver a abrir la ventana lo conserva). */
const ACC_MEM = {};
const SEC_IDS = ["inflows", "tax", "outflows", "receivables", "stores", "months", "bridge", "checks"];

/**
 * @param {object} props
 * @param {{from:string,to:string}} props.range Período con el que abre (el del Ejecutivo).
 * @param {string|null} props.storeId Tienda con la que abre (null = todas).
 * @param {Array<{id:string,code?:string,name?:string}>} [props.stores] Tiendas para el selector.
 * @param {string} [props.cur] Mes en curso «YYYY-MM» para los atajos.
 * @param {object} [props.me] Quien emite el documento.
 * @param {() => void} props.onClose
 * @param {(() => void)|null} [props.onFixedAccordion] «Registrarlos en costos fijos» (aviso de salarios).
 */
export default function FiscalVector({ range: rangeIn, storeId = null, stores: storesIn = null, cur = null, me = null, onClose, onFixedAccordion = null }) {
  const { t, lang } = useLang();
  const [store, setStore] = useState(storeId || null);
  const [range, setRange] = useState(rangeIn);
  const [state, setState] = useState({ s: "loading" });
  const [tick, setTick] = useState(0);
  const [ctx, setCtx] = useState(null);
  const [explainId, setExplainId] = useState(null);
  const [, bump] = useState(0);
  const [annex, setAnnex] = useState(true); // «Incluir anexo de cálculo»
  const [withPeople, setWithPeople] = useState(false);
  const [acct, setAcct] = useState(null);

  useEffect(() => { let on = true; posContext().then((c) => on && setCtx(c)).catch(() => on && setCtx({})); return () => { on = false; }; }, []);
  const bad = validateRange(range);
  useEffect(() => {
    if (bad) return undefined;
    let on = true;
    setState((p) => (p.fv ? { ...p, s: "stale" } : { s: "loading" }));
    fetchFiscalVector({ store, range })
      .then((r) => on && setState(r.noServer ? { s: "noserver" } : { s: "ok", fv: r.fv }))
      .catch((e) => on && setState({ s: "error", e }));
    return () => { on = false; };
  }, [store, range.from, range.to, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const fv = state.fv;
  const cur2 = fv?.currency ? String(fv.currency).toLowerCase() : "usd";
  const m = (v) => money(Number(v) || 0, cur2, lang);
  const stores = storesIn || fv?.scope?.stores || ctx?.stores || [];
  const methods = ctx?.payment_methods || [];
  const methodLabel = (code) => methodName(methods.find((x) => x.code === code) || { code, builtin: true }, t, lang);
  const tx = useMemo(() => ({ t, m, methodLabel }), [t, lang, methods.length, cur2]); // eslint-disable-line react-hooks/exhaustive-deps
  const view = useMemo(() => (fv ? buildView(fv, tx) : null), [fv, tx]);
  const sums = useMemo(() => (fv && view ? buildSummaries(fv, view, tx) : null), [fv, view, tx]);

  const storeLabel = (s) => (s ? [s.code, s.name].filter(Boolean).join(" · ") : "");
  const scope = store ? storeLabel(stores.find((x) => x.id === store)) || fv?.scope?.store && storeLabel(fv.scope.store) || store : t("adm.f22.allStores");
  const shown = fv ? { from: fv.period.from, to: fv.period.to } : range;
  const periodName = shown.from === shown.to ? shown.from : `${shown.from} → ${shown.to}`;
  const tz = fv?.timezone || ctx?.timezone || getStoreTimeZone();
  const dates = `${fmtDay(`${shown.from}-01`, { lang })} – ${fmtDay(monthEnd(shown.to), { lang })}`;
  const partial = Boolean(fv?.period?.partial);
  const partialTxt = partial && fv?.period?.label_days ? ` · ${t("adm.f21.partial", { n: fv.period.label_days })}` : "";
  const context = `${scope} · ${dates}${partialTxt} (${t("adm.f21.tzLabel", { city: cityOf(tz) })})`;
  const business = fv?.business?.legal_name || fv?.business?.name || TENANT.name;
  const issued = (() => { try { return new Intl.DateTimeFormat(lang === "en" ? "en-US" : "es-US", { dateStyle: "long", timeStyle: "short", timeZone: tz }).format(fv?.generated_at ? new Date(fv.generated_at) : new Date()); } catch { return new Date().toLocaleString(); } })();
  const header = { business, scope, period: `${periodName}${partialTxt}`, tz, issued };

  const print = async () => {
    if (!fv || !view) return;
    try {
      const lh = await buildLetterhead({
        t, lang, title: t("adm.f22.print.title"), subtitle: `${scope} · ${periodName}${partialTxt}`, storeId: store, fv, me, tz,
        items: [[t("adm.f22.print.period"), `${periodName} (${dates})${partialTxt}`]],
      });
      printHtml({ ...fiscalVectorHtml({ fv, view, tx, header, lh, withPeople: withPeople && Boolean(view.receivables.available && view.receivables.people), annex, range: shown }), lang });
    } catch { /* sin impresora: nada que hacer */ }
  };

  const exportReport = fv && view ? (kind) => ({
    title: `${t("adm.f22.title")}`, subtitle: `${scope} · ${periodName}`, store: null, period: { from: `${shown.from}-01`, to: monthEnd(shown.to) }, lang, t,
    filename: `vector-fiscal-${store ? (stores.find((x) => x.id === store)?.code || "tienda") : "todas"}-${shown.from}${shown.from === shown.to ? "" : `_${shown.to}`}`,
    kpis: [{ label: view.balance.label, value: amountText(view.balance, m), tone: view.balance.negative ? "bad" : "good" }],
    tables: [{ title: t("adm.f22.title"), main: true, cols: [{ header: t("adm.f22.col.concept"), key: "section" }, { header: "", key: "sign", width: 4 }, { header: t("adm.f22.col.concept"), key: "label" }, { header: t("adm.f22.col.amount"), key: "value", type: "money", align: "r", text: (r) => (r.value === null || r.value === undefined ? "—" : m(r.value)) }], rows: flatRows(view, tx).map((r) => ({ section: r.section, sign: r.sign, label: r.label, value: r.value })) }],
    kind,
  }) : undefined;

  const explain = (id) => setExplainId(id);
  const isOpen = (id) => Boolean(ACC_MEM[id]);
  const setOne = (id, v) => { ACC_MEM[id] = v; bump((n) => n + 1); };
  const allIds = view ? [...SEC_IDS.filter((k) => (k !== "stores" || view.stores)), ...view.outflows.groups.map((g) => g.id)] : SEC_IDS;
  const setAll = (v) => { allIds.forEach((id) => { ACC_MEM[id] = v; }); bump((n) => n + 1); };

  const body = () => {
    if (bad) return <p className="fv-msg bad" role="alert">{t("adm.f22.badPeriod")}</p>;
    if (state.s === "loading") return <Skeleton kind="row" rows={6} />;
    if (state.s === "error") return <ErrorState error={state.e} onRetry={() => setTick((n) => n + 1)} title={t("adm.f22.error")} compact />;
    if (state.s === "noserver") return <div className="fv-noserver" data-testid="fv-noserver" role="note"><Icon name="info" size={18} /><div><b>{t("adm.f22.noServer.title")}</b><p>{t("adm.f22.noServer.body")}</p></div></div>;
    if (!view) return null;
    return <Doc fv={fv} view={view} m={m} t={t} explain={explain} isOpen={isOpen} setOne={setOne} onFixed={onFixedAccordion} withPeople={withPeople} summaries={sums} openAcct={setAcct} range={shown} store={store} tx={tx} />;
  };

  const acctTarget = acct;
  const canPeople = Boolean(view?.receivables?.available && view.receivables.people);

  return (
    <>
      <DetailModal
        open onClose={onClose} icon="receipt" title={t("adm.f22.title")} context={context} dim={state.s === "stale"}
        figure={view ? <span className={`fv-fig ${view.balance.negative ? "neg" : "pos"}`} data-testid="fv-fig"><span aria-hidden="true">= </span>{amountText(view.balance, m)}</span> : undefined}
        tone={view?.balance.negative ? "neg" : "pos"}
        exportReport={exportReport}
        onPrint={view ? print : false}
      >
        <div className="fv-wrap" data-testid="fv-window">
          <div className="acc-pickers fv-pickers" data-testid="fv-controls">
            <label>
              {t("adm.f22.store")}
              <select value={store || ""} onChange={(e) => setStore(e.target.value || null)} data-testid="fv-store">
                <option value="">{t("adm.f22.allStores")}</option>
                {stores.map((s) => <option key={s.id} value={s.id}>{storeLabel(s)}</option>)}
              </select>
            </label>
            <PnlPeriodPicker value={bad ? range : shown} onChange={setRange} supported cur={cur || (isMonth(range.to) ? range.to : presetRange("month", "2026-01").to)} />
            <span className="fv-allbtns"><button type="button" className="ux-btn" onClick={() => setAll(true)} data-testid="fv-open-all" disabled={!view}>{t("adm.f23.openAll")}</button><button type="button" className="ux-btn" onClick={() => setAll(false)} data-testid="fv-close-all" disabled={!view}>{t("adm.f23.closeAll")}</button></span>
            <label className="fv-annex-opt" data-testid="fv-annex-opt"><input type="checkbox" checked={annex} onChange={(e) => setAnnex(e.target.checked)} /><span>{t("adm.f23.annexOpt")}</span></label>
          </div>
          {canPeople && (
            <label className="fv-people-opt" data-testid="fv-people-opt">
              <input type="checkbox" checked={withPeople} onChange={(e) => setWithPeople(e.target.checked)} />
              <span>{t("adm.f22.people.opt")}<small>{t("adm.f22.people.optHint")}</small></span>
            </label>
          )}
          <div data-testid="fv-body" aria-busy={state.s === "stale" || undefined}>{body()}</div>
        </div>
      </DetailModal>
      {explainId && fv && view && (
        <ExplainModal fv={fv} view={view} id={explainId} tx={tx} m={m} t={t} onClose={() => setExplainId(null)} onNavigate={setExplainId}
          onAccounting={(tg) => { setExplainId(null); setAcct(tg); }} range={shown} scope={scope} />
      )}
      {acctTarget && (
        <PnlBreakdown month={acctTarget.range.to} range={acctTarget.range} storeId={acctTarget.store} tab={acctTarget.tab} stores={stores} paymentMethods={methods} cur={cur} me={me} onClose={() => setAcct(null)} />
      )}
    </>
  );
}

/** El botón de una fila: abre su explicación. `aria-label` dice qué cifra es. */
function RowBtn({ r, m, t, explain, children }) {
  return (
    <button type="button" className="fv-btn" aria-haspopup="dialog" data-explain={r.id} aria-label={t("adm.f22.ex.openAria", { label: r.label, v: amountText(r, m) })} onClick={() => explain(r.id)}>
      {children ?? r.label}
    </button>
  );
}

function Row({ r, m, t, explain, cls = "" }) {
  return (
    <tr className={`fv-r tone-${r.tone || "none"} k-${r.kind} l${r.lvl || 0} ${cls}`} data-row={r.id} data-tone={r.tone} data-testid="fv-row">
      <td className="fv-sg" aria-hidden="true">{r.sign}</td>
      <th scope="row" className="fv-lbl">
        <RowBtn r={r} m={m} t={t} explain={explain} />
        {r.meta ? <small>{r.meta}</small> : null}
      </th>
      <td className="fv-amt" data-cents={r.cents ?? undefined}>{amountText(r, m)}</td>
    </tr>
  );
}

/** Una sección del documento: un acordeón del sistema con su RESUMEN en la cabecera (total con signo y color, filas y una frase). */
function Sec({ id, icon, title, sum, isOpen, setOne, tone = "", children, testid }) {
  return (
    <Accordion id={`fv-${id}`} icon={icon} title={title} summary={sum?.pills || []} open={isOpen(id)} onToggle={(v) => setOne(id, v)} className={`fv-acc tone-${tone}`} bodyClassName="fv-acc-body" >
      <div data-testid={testid}>{children}</div>
    </Accordion>
  );
}

/** La tira de resumen: Entradas · Impuesto de venta · Salidas · Saldo · Por cobrar; cada tarjeta es un botón que explica su cifra. */
function Strip({ view, m, t, explain }) {
  const rec = view.receivables;
  const cards = [
    { id: "inflow.total", tone: "in", label: t("adm.f22.sec.inflows"), r: view.inflows.total, sign: "+" },
    { id: "tax.total", tone: "out", label: t("adm.f22.sec.tax"), r: view.tax.total, sign: "−" },
    { id: "out.total", tone: "out", label: t("adm.f22.sec.outflows"), r: view.outflows.total, sign: "−" },
    { id: "balance", tone: view.balance.negative ? "neg" : "pos", label: view.balance.label, r: view.balance, sign: "=" },
    ...(rec.available ? [{ id: "rec.period", tone: "rec", label: t("adm.f22.sec.receivables"), r: rec.period, sign: "○" }] : []),
  ];
  return (
    <ul className="fv-strip" data-testid="fv-strip">
      {cards.map((c) => (
        <li key={c.id}>
          <button type="button" className={`fv-card tone-${c.tone}`} aria-haspopup="dialog" data-explain={c.id} data-testid="fv-card" aria-label={t("adm.f22.ex.openAria", { label: c.label, v: amountText(c.r, m) })} onClick={() => explain(c.id)}>
            <small>{c.label}</small>
            <b data-cents={c.r.cents}><span aria-hidden="true">{c.sign} </span>{amountText(c.r, m)}</b>
          </button>
        </li>
      ))}
      {!rec.available && <li><div className="fv-card tone-rec" data-testid="fv-card-nodata"><small>{t("adm.f22.sec.receivables")}</small><b>{t("adm.f22.noData")}</b></div></li>}
    </ul>
  );
}

/** Una cifra de las tablas «Por tienda» y «Mes a mes»: un botón que se justifica (ExplainFigure) con las cifras reales de su fila. */
function CellFig({ fv, view, rowId, who, col, cents, sign, children, openAcct, range, store, tx, total, labelKey }) {
  const { t, m } = tx;
  const e = fv.explain?.rows?.[rowId] ? explainOf(fv, rowId, tx) : null;
  const target = accountingTarget(e?.ref || { tab: "full", store: rowId.startsWith("store.") ? rowId.slice(6) : store, from: rowId.startsWith("month.") ? rowId.slice(6) : range.from, to: rowId.startsWith("month.") ? rowId.slice(6) : range.to }, range);
  const build = () => {
    const pct = total ? `${Math.round((Math.abs(cents) / Math.abs(total)) * 1000) / 10} %` : null;
    const w = whyNegative(fv, view, rowId, tx);
    const value = sign === "=" ? amountText({ sign: "=", cents }, m) : m(cents / 100);
    return {
      title: `${who} — ${t(`adm.f22.col.${col}`)}`, figure: value, tone: cents < 0 ? "neg" : col === "receivable" ? "warn" : "none",
      sentence: t(`adm.f23.cell.${col}`, { who, v: value, pct: pct || "—", total: total !== undefined && total !== null ? m(total / 100) : "—" }),
      formula: e?.sentence || null, operands: (e?.operands || []).map((o) => ({ label: o.label, value: o.value ?? "—" })),
      why: cents < 0 && w ? whyBlock(w, t, m) : null,
      full: { label: t("adm.f22.ex.open"), onOpen: () => openAcct(target) },
      note: e ? null : t("adm.f23.cell.noExplain"),
    };
  };
  return <ExplainFigure explain={build} label={`${who}, ${t(`adm.f22.col.${col}`)}: ${children}`} className={`fv-cell ${cents < 0 ? "neg" : ""}`} data-cell={`${rowId}:${col}`}>{children}</ExplainFigure>;
}

/** El bloque «Por qué es negativo» a partir de `whyNegative` (las salidas que más pesan, de mayor a menor, y lo que falta para el equilibrio). */
export function whyBlock(w, t, m) {
  return {
    title: t("adm.f23.why.title"),
    base: w.base ? t("adm.f23.why.base", { v: m(w.base / 100) }) : null,
    reasons: w.reasons.map((r) => ({ label: r.label, value: m(r.cents / 100), pct: r.pct })),
    gap: w.gap ? t("adm.f23.why.gap", { v: m(w.gap.cents / 100), be: w.gap.breakEven !== null && w.gap.breakEven !== undefined ? m(w.gap.breakEven / 100) : "—" }) : null,
  };
}

/** El documento en pantalla: tira de resumen y acordeones (cerrados por omisión; el saldo siempre a la vista). */
function Doc({ fv, view, m, t, explain, isOpen, setOne, onFixed, withPeople, summaries: S, openAcct, range, store, tx }) {
  const rec = view.receivables;
  const bal = view.balance;
  const be = bal.breakEven;
  const T = (k) => t(`adm.f22.sec.${k}`);
  const ck = view.checks;
  const sal = view.outflows.groups.find((g) => g.key === "salaries");
  const sp = { isOpen, setOne };
  const cellProps = { fv, view, openAcct, range, store, tx };
  return (
    <div className="fv-doc" data-testid="fv-doc">
      <Strip view={view} m={m} t={t} explain={explain} />
      {sal && !sal.registered && (
        <div className="fv-warn" data-testid="fv-salaries-warn"><Icon name="alert" size={15} /> <span>{t("adm.f22.salaries.not_registered", { months: sal.missingMonths.join(", ") })}</span>{onFixed ? <button type="button" className="fv-link" onClick={onFixed}>{t("adm.f22.salaries.register")}</button> : null}</div>
      )}

      <Sec id="inflows" icon="trendUp" title={`+ ${T("inflows")}`} sum={S.inflows} tone="in" testid="fv-sec-in" {...sp}>
        <p className="fv-note">{t("adm.f22.sec.inflows.note")}</p>
        <table className="fv-tbl"><tbody>
          {view.inflows.rows.map((r) => <Row key={r.id} r={r} m={m} t={t} explain={explain} />)}
          <Row r={view.inflows.total} m={m} t={t} explain={explain} />
        </tbody></table>
      </Sec>

      <Sec id="tax" icon="receipt" title={`− ${T("tax")}`} sum={S.tax} tone="out" testid="fv-sec-tax" {...sp}>
        <p className="fv-note">{t("adm.f22.sec.tax.note")}</p>
        <table className="fv-tbl"><tbody>
          <Row r={view.tax.total} m={m} t={t} explain={explain} />
          <Row r={view.tax.taxable} m={m} t={t} explain={explain} />
          <Row r={view.tax.exempt} m={m} t={t} explain={explain} />
        </tbody></table>
      </Sec>

      <Sec id="outflows" icon="costs" title={`− ${T("outflows")}`} sum={S.outflows} tone="out" testid="fv-sec-out" {...sp}>
        <p className="fv-note">{t("adm.f22.sec.outflows.note")}</p>
        <div className="fv-groups">
          {view.outflows.groups.map((g) => (
            <Accordion key={g.id} id={`fv-${g.id}`} title={`− ${g.label}`} summary={S.groups[g.id]?.pills || []} open={isOpen(g.id)} onToggle={(v) => setOne(g.id, v)} className="fv-acc fv-sub tone-out" bodyClassName="fv-acc-body" >
              <div data-testid="fv-group" data-group={g.key} data-row={g.id}>
                <table className="fv-tbl"><tbody>
                  {g.provision && <tr className="fv-prov"><td /><td colSpan={2}>{t("adm.f22.rules.provision")}</td></tr>}
                  {!g.rows.length && <tr className="fv-prov"><td /><td colSpan={2}>{t("adm.f22.noMovement")}</td></tr>}
                  {g.rows.map((r) => <RowWithItems key={r.id} r={r} m={m} t={t} explain={explain} />)}
                  <Row r={{ ...g.subtotal, label: `${t("adm.f22.subtotal")} ${g.label}`, kind: "group" }} m={m} t={t} explain={explain} />
                </tbody></table>
              </div>
            </Accordion>
          ))}
        </div>
        <table className="fv-tbl"><tbody><Row r={view.outflows.total} m={m} t={t} explain={explain} /></tbody></table>
      </Sec>

      <section aria-labelledby="fv-bal" data-testid="fv-sec-bal" className="fv-balsec">
        <div className={`fv-bal ${bal.negative ? "neg" : "pos"}`} data-testid="fv-balance" data-negative={bal.negative ? "1" : "0"}>
          <button type="button" className="fv-btn fv-bal-btn" id="fv-bal" aria-haspopup="dialog" data-explain={bal.id} aria-label={t("adm.f22.ex.openAria", { label: bal.label, v: amountText(bal, m) })} onClick={() => explain(bal.id)}>
            <span className="fv-bal-k"><span aria-hidden="true">= </span>{bal.label}</span>
            <span className="fv-bal-v" data-testid="fv-balance-v" data-cents={bal.cents}>{amountText(bal, m)}</span>
          </button>
          <p className="fv-eq">{t("adm.f22.balance.eq", { a: amountText(view.inflows.total, m), b: amountText(view.tax.total, m), c: amountText(view.outflows.total, m), d: amountText(bal, m) })}</p>
          <p className="fv-verdict"><Icon name={bal.negative ? "alert" : "checkCircle"} size={15} /> {bal.negative ? t("adm.f22.balance.negBanner") : t("adm.f22.balance.posBanner")}
            {bal.marginPct !== null && bal.marginPct !== undefined ? <button type="button" className={`fv-link ${bal.marginPct < 0 ? "neg" : ""}`} data-explain="balance.margin" aria-haspopup="dialog" onClick={() => explain("balance.margin")}>{t("adm.f22.balance.margin")}: {bal.marginPct} %</button> : null}
            {be && be.value !== null && be.value !== undefined
              ? <button type="button" className="fv-link" data-explain="balance.break_even" aria-haspopup="dialog" onClick={() => explain("balance.break_even")}>{t("adm.f22.balance.breakEven")}: {m(be.value)}</button>
              : <span className="fv-note">{t("adm.f22.balance.breakEven.none")}</span>}
          </p>
        </div>
      </section>

      <Sec id="receivables" icon="hand" title={`○ ${T("receivables")}`} sum={S.receivables} tone="rec" testid="fv-sec-rec" {...sp}>
        <p className="fv-note">{t("adm.f22.receivables.not_subtracted")}</p>
        {!rec.available ? (
          <p className="fv-nodata" data-testid="fv-rec-nodata"><b>{t("adm.f22.rec.noDataTitle")}</b> — {(() => { const k = `adm.f22.reason.${rec.reason}`; const x = t(k); return x === k ? rec.reason : x; })()}</p>
        ) : (
          <>
            <p className="fv-note">{t("adm.f22.rec.asof", { d: rec.asof })} · {t("adm.f22.receivables.def_period")}</p>
            <table className="fv-tbl"><tbody>
              <Row r={rec.period} m={m} t={t} explain={explain} />
              {rec.buckets.map((r) => <Row key={r.id} r={r} m={m} t={t} explain={explain} />)}
              {rec.stores.length > 1 && rec.stores.map((r) => <Row key={r.id} r={r} m={m} t={t} explain={explain} />)}
              <Row r={rec.collected} m={m} t={t} explain={explain} />
              <Row r={rec.street} m={m} t={t} explain={explain} />
              <Row r={rec.relationRow} m={m} t={t} explain={explain} />
              {rec.insurers.available && rec.insurers.rows.map((r) => <Row key={r.id} r={r} m={m} t={t} explain={explain} />)}
              {rec.insurers.available && <Row r={rec.insurers.total} m={m} t={t} explain={explain} />}
            </tbody></table>
            <p className="fv-relation" data-testid="fv-relation">
              {rec.relation.available
                ? t("adm.f22.rec.relationText", { gross: m(rec.relation.sales_gross_cents / 100), collected: m(rec.relation.collected_cents / 100), receivable: m(rec.relation.receivable_cents / 100) })
                : t("adm.f22.rec.relationNoCollected", { gross: m(rec.relation.sales_gross_cents / 100), receivable: m(rec.relation.receivable_cents / 100), reason: (() => { const k = `adm.f22.reason.${rec.collectedReason}`; const x = t(k); return x === k ? String(rec.collectedReason) : x; })() })}
              {" "}{t("adm.f22.notSubtracted")}
            </p>
            {rec.insurers.available === false && rec.insurers.reason && <p className="fv-note">{t("adm.f22.rec.insurers")}: {(() => { const k = `adm.f22.reason.${rec.insurers.reason}`; const x = t(k); return x === k ? rec.insurers.reason : x; })()}</p>}
            {withPeople && rec.people && <People rec={rec} m={m} t={t} />}
          </>
        )}
      </Sec>

      {view.stores && (
        <Sec id="stores" icon="store" title={T("stores")} sum={S.stores} tone="neutral" testid="fv-sec-stores" {...sp}>
          <div className="acc-scroll"><table className="fv-tbl cols" data-testid="fv-stores">
            <thead><tr><th scope="col">{t("adm.f22.col.store")}</th><th scope="col">{t("adm.f22.col.inflows")}</th><th scope="col">{t("adm.f22.col.tax")}</th><th scope="col">{t("adm.f22.col.outflows")}</th><th scope="col">{t("adm.f22.col.salaries")}</th><th scope="col">{t("adm.f22.col.balance")}</th><th scope="col">{t("adm.f22.col.receivable")}</th></tr></thead>
            <tbody>
              {view.stores.map((s) => {
                const id = `store.${s.id}`;
                const C = (col, cents, text, sign) => <CellFig {...cellProps} rowId={id} who={s.name} col={col} cents={cents} sign={sign} total={{ inflows: view.inflows.total.cents, tax: view.tax.total.cents, outflows: view.outflows.total.cents, salaries: fv.salaries.total_cents, balance: view.balance.cents, receivable: rec.available ? rec.period.cents : null }[col]}>{text}</CellFig>;
                return (
                  <tr key={s.id} data-store={s.id} data-testid="fv-store-row">
                    <th scope="row"><button type="button" className="fv-btn" aria-haspopup="dialog" data-explain={id} onClick={() => explain(id)}>{s.name}</button><small>{t("adm.f22.salesN", { n: s.sales_count })}</small></th>
                    <td className="num in" data-cents={s.inflows_cents}>{C("inflows", s.inflows_cents, m(s.inflows_cents / 100))}</td>
                    <td className="num out" data-cents={s.tax_cents}>{C("tax", s.tax_cents, m(s.tax_cents / 100))}</td>
                    <td className="num out" data-cents={s.outflows_cents}>{C("outflows", s.outflows_cents, m(s.outflows_cents / 100))}</td>
                    <td className="num" data-cents={s.salaries_cents}>{C("salaries", s.salaries_cents, m(s.salaries_cents / 100))}</td>
                    <td className={`num ${s.negative ? "neg" : "pos"}`} data-cents={s.balance_cents}>{C("balance", s.balance_cents, <>{s.negative ? <span aria-hidden="true">− </span> : null}{m(Math.abs(s.balance_cents) / 100)}{s.negative ? <span className="sr-only">{t("adm.f22.balance.neg")}</span> : null}</>, "=")}</td>
                    <td className="num rec" data-cents={s.receivable_cents ?? undefined}>{s.receivable_cents === null ? "—" : C("receivable", s.receivable_cents, m(s.receivable_cents / 100))}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr data-testid="fv-stores-total"><th scope="row">{t("adm.f22.total")}</th><td className="num" data-cents={view.inflows.total.cents}>{m(view.inflows.total.cents / 100)}</td><td className="num" data-cents={view.tax.total.cents}>{m(view.tax.total.cents / 100)}</td><td className="num" data-cents={view.outflows.total.cents}>{m(view.outflows.total.cents / 100)}</td><td className="num" data-cents={fv.salaries.total_cents}>{m(fv.salaries.total_cents / 100)}</td><td className={`num ${bal.negative ? "neg" : "pos"}`} data-cents={bal.cents}>{amountText(bal, m)}</td><td className="num" data-cents={rec.available ? rec.period.cents : undefined}>{rec.available ? m(rec.period.cents / 100) : "—"}</td></tr></tfoot>
          </table></div>
        </Sec>
      )}

      <Sec id="months" icon="calendar" title={T("months")} sum={S.months} tone="neutral" testid="fv-sec-months" {...sp}>
        <div className="acc-scroll"><table className="fv-tbl cols" data-testid="fv-months">
          <thead><tr><th scope="col">{t("adm.f22.col.month")}</th><th scope="col">{t("adm.f22.col.sales")}</th><th scope="col">{t("adm.f22.col.inflows")}</th><th scope="col">{t("adm.f22.col.tax")}</th><th scope="col">{t("adm.f22.col.outflows")}</th><th scope="col">{t("adm.f22.col.balance")}</th></tr></thead>
          <tbody>
            {view.months.map((x) => {
              const id = `month.${x.month}`;
              const C = (col, cents, text, sign) => <CellFig {...cellProps} rowId={id} who={x.month} col={col} cents={cents} sign={sign} total={{ inflows: view.inflows.total.cents, tax: view.tax.total.cents, outflows: view.outflows.total.cents, balance: view.balance.cents }[col]}>{text}</CellFig>;
              return (
                <tr key={x.month} data-month={x.month}>
                  <th scope="row"><button type="button" className="fv-btn" aria-haspopup="dialog" data-explain={id} onClick={() => explain(id)}>{x.month}</button></th>
                  <td className="num">{x.sales_count}</td>
                  <td className="num in" data-cents={x.inflows_cents}>{C("inflows", x.inflows_cents, m(x.inflows_cents / 100))}</td>
                  <td className="num out" data-cents={x.tax_cents}>{C("tax", x.tax_cents, m(x.tax_cents / 100))}</td>
                  <td className="num out" data-cents={x.outflows_cents}>{C("outflows", x.outflows_cents, m(x.outflows_cents / 100))}</td>
                  <td className={`num ${x.negative ? "neg" : "pos"}`} data-cents={x.balance_cents}>{C("balance", x.balance_cents, <>{x.negative ? <span aria-hidden="true">− </span> : null}{m(Math.abs(x.balance_cents) / 100)}{x.negative ? <span className="sr-only">{t("adm.f22.balance.neg")}</span> : null}</>, "=")}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr data-testid="fv-months-total"><th scope="row">{t("adm.f22.total")}</th><td className="num">{view.months.reduce((a, x) => a + (x.sales_count || 0), 0)}</td><td className="num" data-cents={view.inflows.total.cents}>{m(view.inflows.total.cents / 100)}</td><td className="num" data-cents={view.tax.total.cents}>{m(view.tax.total.cents / 100)}</td><td className="num" data-cents={view.outflows.total.cents}>{m(view.outflows.total.cents / 100)}</td><td className={`num ${bal.negative ? "neg" : "pos"}`} data-cents={bal.cents}>{amountText(bal, m)}</td></tr></tfoot>
        </table></div>
      </Sec>

      <Sec id="bridge" icon="link" title={T("bridge")} sum={S.bridge} tone="neutral" testid="fv-sec-bridge" {...sp}>
        <p className="fv-note">{t("adm.f22.bridge.note")}</p>
        <table className="fv-tbl"><tbody>
          <Row r={view.bridge.start} m={m} t={t} explain={explain} />
          {view.bridge.steps.map((r) => <Row key={r.id} r={r} m={m} t={t} explain={explain} />)}
          <Row r={view.bridge.end} m={m} t={t} explain={explain} />
        </tbody></table>
        <p className="fv-note" data-testid="fv-bridge-fiscal">{t("adm.f22.bridge.fiscal")}: <b>{m(view.bridge.fiscal.net_income_cents / 100)}</b> · {view.bridge.diff === 0 ? t("adm.f22.bridge.diffOk") : t("adm.f22.bridge.diffBad", { v: m(view.bridge.diff / 100) })}</p>
      </Sec>

      <Sec id="checks" icon="checkCircle" title={T("checks")} sum={S.checks} tone="neutral" testid="fv-sec-checks" {...sp}>
        <p className={`fv-check-sum ${ck.ok ? "ok" : "bad"}`} data-testid="fv-checks-sum" role="status">
          <Icon name={ck.ok ? "checkCircle" : "alert"} size={15} /> {ck.ok ? t("adm.f22.check.ok", { n: ck.count }) : t("adm.f22.check.bad", { n: ck.failed.length, total: ck.count })}
        </p>
        {ck.warnings.length > 0 && <p className="fv-check-warn" data-testid="fv-checks-warn"><Icon name="info" size={15} /> {t("adm.f22.check.warn", { n: ck.warnings.length })}</p>}
        <ul className="fv-checks-list" data-testid="fv-checks">
          {ck.list.map((c) => (
            <li key={c.id} className={c.ok ? "ok" : c.kind === "data" ? "warn" : "bad"} data-check={c.id}>
              <b>{c.ok ? t("adm.f22.check.good") : c.kind === "data" ? t("adm.f22.check.warnTag") : t("adm.f22.check.fail")}</b> {checkLabel(c, t)}
              <small>{t(`adm.f22.check.kind.${c.kind}`)} · {t("adm.f22.check.detail", { e: m(c.expected_cents / 100), a: m(c.actual_cents / 100), d: m(c.diff_cents / 100) })}</small>
            </li>
          ))}
        </ul>
      </Sec>
      <p className="fv-disclaimer" data-testid="fv-disclaimer">{t("adm.f22.how")} {view.disclaimer}</p>
    </div>
  );
}

function RowWithItems({ r, m, t, explain }) {
  return (
    <>
      <Row r={r} m={m} t={t} explain={explain} />
      {(r.items || []).map((i) => <Row key={i.id} r={i} m={m} t={t} explain={explain} />)}
    </>
  );
}

function People({ rec, m, t }) {
  return (
    <div className="fv-people" data-testid="fv-people">
      <h4>{t("adm.f22.people.title")}</h4>
      <p className="fv-conf">{t("adm.f22.people.confidential")}</p>
      <div className="acc-scroll"><table className="fv-tbl cols">
        <thead><tr><th scope="col">{t("adm.f22.people.name")}</th><th scope="col">{t("adm.f22.people.sales")}</th><th scope="col">{t("adm.f22.people.oldest")}</th>{BUCKETS.map((b) => <th key={b} scope="col">{t(`adm.f4.ag.b.${b}`)}</th>)}<th scope="col">{t("adm.f22.total")}</th></tr></thead>
        <tbody>{rec.people.rows.map((p) => <tr key={p.key}><th scope="row">{p.name || p.key}</th><td className="num">{p.count}</td><td className="num">{p.oldest_days}</td>{p.buckets.map((b) => <td key={b.key} className="num">{m(b.cents / 100)}</td>)}<td className="num">{m(p.total_cents / 100)}</td></tr>)}</tbody>
      </table></div>
      {rec.people.truncated && <p className="fv-note">{t("adm.f22.people.truncated")}</p>}
    </div>
  );
}

/** La explicación de una cifra: ventana encima, con foco atrapado, Esc y el foco de vuelta a la fila que la abrió. */
function ExplainModal({ fv, view, id, tx, m, t, onClose, onNavigate, onAccounting, range, scope }) {
  const e = useMemo(() => explainOf(fv, id, tx), [fv, id, tx]);
  const parts = useMemo(() => partsOf(view, id), [view, id]);
  const row = useMemo(() => findRow(view, id), [view, id]);
  const target = accountingTarget(e.ref, range);
  const why = useMemo(() => whyNegative(fv, view, id, tx), [fv, view, id, tx]);
  const sumOk = (() => {
    if (!parts.length || id === "balance") return null;
    const total = parts.reduce((a, p) => a + (p.cents || 0), 0);
    const ref = e.resultCents ?? row?.cents ?? null;
    return ref === null ? null : { sum: total, diff: total - ref };
  })();
  const title = row?.label || id;
  const signed = id === "balance.margin" ? `${view.balance.marginPct} %` : id === "balance.break_even" ? m(view.balance.breakEven.value) : row ? amountText(row, m) : e.resultCents !== null ? m(e.resultCents / 100) : "—";
  const tab = target ? t(`adm.f22.ex.tab.${target.tab}`) : "";
  const period = target ? (target.range.from === target.range.to ? target.range.from : `${target.range.from} → ${target.range.to}`) : "";
  return (
    <Modal open onClose={onClose} size="lg" title={title} footer={<button type="button" className="ux-btn primary" onClick={onClose} data-autofocus>{t("adm.f22.ex.close")}</button>}>
      <div className="fv-ex" data-testid="fv-explain" data-id={id}>
        <p className={`fv-ex-fig tone-${row?.tone || "none"}`} data-testid="fv-explain-fig"><span aria-hidden="true">{row?.sign ? `${row.sign} ` : ""}</span>{signed}</p>
        <h4>{t("adm.f22.ex.how")}</h4>
        {e.missing
          ? <p data-testid="fv-explain-missing">{t("adm.f22.ex.missing")}</p>
          : <p className="fv-ex-sentence" data-testid="fv-explain-sentence">{e.sentence || t("adm.f22.ex.noSentence")}</p>}
        {!e.missing && e.operands.length > 0 && (
          <>
            <h4>{t("adm.f22.ex.operands")}</h4>
            <table className="fv-tbl cols" data-testid="fv-explain-operands"><tbody>
              {e.operands.map((o, i) => <tr key={`${o.key}-${i}`}><th scope="row">{o.label}</th><td className="num" data-cents={o.cents ?? undefined}>{o.value ?? "—"}</td></tr>)}
            </tbody></table>
          </>
        )}
        {parts.length > 0 && (
          <>
            <h4>{t("adm.f22.ex.parts")}</h4>
            <ul className="fv-parts" data-testid="fv-explain-parts">
              {parts.map((p) => (
                <li key={p.id}>
                  <button type="button" className="fv-btn" data-explain={p.id} onClick={() => onNavigate(p.id)}>{p.label}</button>
                  <span className="num">{amountText(p, m)}</span>
                </li>
              ))}
            </ul>
            {sumOk && <p className={`fv-note ${sumOk.diff === 0 ? "ok" : "bad"}`} data-testid="fv-explain-sum">{t("adm.f22.ex.partsSum", { v: m(sumOk.sum / 100) })} · {sumOk.diff === 0 ? t("adm.f22.ex.partsOk") : t("adm.f22.ex.partsBad", { v: m(sumOk.diff / 100) })}</p>}
          </>
        )}
        {why && <ExplainBody x={{ why: whyBlock(why, t, m) }} />}
        {target && (
          <p><button type="button" className="ux-btn" data-testid="fv-explain-open" onClick={() => onAccounting(target)}><Icon name="costs" size={14} /> {t("adm.f22.ex.open")}</button>
            <small className="fv-ex-where"> {t("adm.f22.ex.openTab", { tab, store: target.store ? (fv.scope.stores.find((s) => s.id === target.store)?.code || target.store) : scope, period })}</small></p>
        )}
      </div>
    </Modal>
  );
}

/** La fila (con su etiqueta, signo y cifra) que tiene ese id en el documento. */
function findRow(view, id) {
  const all = [
    ...view.inflows.rows, view.inflows.total, view.tax.total, view.tax.taxable, view.tax.exempt,
    ...view.outflows.groups.flatMap((g) => [g.subtotal, ...g.rows, ...g.rows.flatMap((r) => r.items || [])]), view.outflows.total,
    view.balance, view.balance.margin, view.bridge.start, view.bridge.end, ...view.bridge.steps,
  ];
  if (view.receivables.available) {
    const r = view.receivables;
    all.push(r.period, r.street, r.collected, r.relationRow, ...r.buckets, ...r.stores, ...(r.insurers.available ? [r.insurers.total] : []));
  }
  const hit = all.find((x) => x && x.id === id);
  if (hit) return hit;
  const s = (view.stores || []).find((x) => `store.${x.id}` === id);
  if (s) return { id, label: s.name, cents: s.balance_cents, sign: "=", tone: s.negative ? "neg" : "pos" };
  const mo = view.months.find((x) => `month.${x.month}` === id);
  if (mo) return { id, label: mo.month, cents: mo.balance_cents, sign: "=", tone: mo.negative ? "neg" : "pos" };
  if (id === "balance.break_even") return { id, label: view.balance.label, cents: null, sign: "", tone: "none" };
  return null;
}
