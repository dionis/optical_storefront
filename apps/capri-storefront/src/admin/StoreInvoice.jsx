// Dónde se usa: «Estado de tienda» → botón «Invoice» (F33). La ventana al frente (ui/Modal) con tienda, período, versión,
// vista previa y salida a PDF/impresora, Excel y CSV. Toda la cuenta vive en storeInvoice.js.
// ── Mapa del módulo (F33) ──
// Lee: GET /admin/pos/sales (ventas e importes) y GET /admin/sales-analytics/sales (impuesto, costo, ganancia y permiso)
// Usa: storeInvoice.js, print/letterhead.js (membrete y franja de la tienda), SaleDocuments.jsx (PRINT_PAPER), exportUtils.js,
//      exportXlsx.js, ui/index.js
// Estilos: store-invoice.css
// Lo usan: StoreStatus.jsx
import { useEffect, useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";
import { adminFetch } from "./adminApi.js";
import { posContext } from "./posApi.js";
import { downloadText, printHtml } from "./exportUtils.js";
import { downloadXlsx } from "./exportXlsx.js";
import { BASE_CSS, buildLetterhead, issuedText } from "./print/letterhead.js";
import { PRINT_PAPER } from "./SaleDocuments.jsx";
import { ErrorState, Modal, getStoreTimeZone } from "./ui/index.js";
import { fmtDay } from "./ui/format.js";
import { INVOICE_PERIODS, buildInvoice, fetchAllEconomics, fetchAllSales, invoiceBodyHtml, invoiceCsv, invoiceCss, invoiceNumber, invoiceRange, invoiceSheets } from "./storeInvoice.js";
import "./store-invoice.css";

const read = (path, query) => adminFetch(path, { query, cache: false });

/**
 * @param {object} p
 * @param {boolean} p.open
 * @param {() => void} p.onClose
 * @param {Array<{id:string,code:string,name:string,color?:string}>} p.stores Tiendas físicas entre las que se puede elegir.
 * @param {string} [p.storeId] La del selector de la pantalla; vacía con «Todas las tiendas».
 * @param {object} [p.me]
 */
export default function StoreInvoice({ open, onClose, stores, storeId = "", me }) {
  const { t, lang } = useLang();
  const [picked, setPicked] = useState("");
  const [kind, setKind] = useState("lastMonth");
  const [custom, setCustom] = useState(() => invoiceRange("lastMonth", {}, Date.now(), getStoreTimeZone()));
  const [withCost, setWithCost] = useState(false);
  const [withPatient, setWithPatient] = useState(false);
  const [tz, setTz] = useState("");
  const [data, setData] = useState({ key: "", sales: null, econ: null, error: null });
  const [tick, setTick] = useState(0);
  const [head, setHead] = useState({ key: "", html: "", css: "" });

  const id = storeId || picked;
  const store = stores.find((s) => s.id === id) || null;

  useEffect(() => {
    if (!open) return;
    posContext().then((c) => setTz(c?.timezone || getStoreTimeZone())).catch(() => setTz(getStoreTimeZone()));
  }, [open]);
  // Cada vez que se abre, vuelve a los valores de serie: la casilla del nombre nunca queda marcada de la vez anterior.
  useEffect(() => { if (!open) { setKind("lastMonth"); setWithPatient(false); setWithCost(false); setPicked(""); setData({ key: "", sales: null, econ: null, error: null }); } }, [open]);

  const range = useMemo(() => (tz ? invoiceRange(kind, custom, Date.now(), tz) : null), [kind, custom, tz]);
  const key = open && store && range ? `${store.id}|${range.from}|${range.to}|${tick}` : "";

  useEffect(() => {
    if (!key) return undefined;
    let on = true;
    const q = { store: store.id, from: range.from, to: range.to };
    Promise.all([fetchAllSales(read, q), fetchAllEconomics(read, q)])
      .then(([sales, econ]) => { if (on) setData({ key, sales, econ, error: null }); })
      .catch((error) => { if (on) setData({ key, sales: null, econ: null, error }); });
    return () => { on = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = Boolean(key) && data.key === key && !data.error;
  const canSeeCost = ready && data.econ.access?.profit === true;
  const model = useMemo(
    () => (ready ? buildInvoice({ sales: data.sales, econ: data.econ, withCost, withPatient, lang, t, tz }) : null),
    [ready, data, withCost, withPatient, lang, t, tz],
  );
  const number = store && range ? invoiceNumber(store.code, range) : "";
  const periodText = range ? `${fmtDay(range.from, { lang })} – ${fmtDay(range.to, { lang })}` : "";

  // El membrete (logo, negocio, franja de color de la tienda) es asíncrono.
  useEffect(() => {
    if (!ready) return undefined;
    let on = true;
    buildLetterhead({
      t, lang, title: "Invoice", subtitle: number, storeId: store.id, me, tz,
      items: [[t("adm.f33.meta.period"), periodText], [t("adm.f33.meta.number"), number]],
    }).then((lh) => { if (on) setHead({ key: `${key}|${lang}`, html: lh.html, css: lh.css }); });
    return () => { on = false; };
  }, [ready, key, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const doc = useMemo(() => {
    if (!model || head.key !== `${key}|${lang}`) return null;
    return { html: head.html + invoiceBodyHtml(model, { t, lang }), css: `${BASE_CSS}${head.css}${invoiceCss(PRINT_PAPER, t("adm.f33.page", { n: "{n}", total: "{total}" }))}` };
  }, [model, head, key, lang, t]);

  // La vista previa es el mismo documento que se imprime, aislado del CSS del panel.
  const preview = doc
    ? `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>${doc.css}
body{padding:12px;background:#fff;min-width:${model.withCost ? 740 : 660}px}</style></head><body>${doc.html}</body></html>`
    : "";

  const meta = () => [
    [t("adm.f33.meta.store"), `${store.code} · ${store.name}`],
    [t("adm.f33.meta.period"), `${range.from} – ${range.to}`],
    [t("adm.f33.meta.number"), number],
    [t("adm.f33.meta.issued"), issuedText(lang, tz)],
  ];
  const print = () => printHtml({ html: doc.html, css: doc.css, title: number, lang });
  const excel = () => downloadXlsx(`${number}.xlsx`, invoiceSheets(model, meta(), t, lang));
  const csv = () => downloadText(`${number}.csv`, invoiceCsv(model, meta(), t, lang));

  const chip = (on, label, onClick, testid) => (
    <button key={testid} type="button" className={`sinv-chip${on ? " on" : ""}`} aria-pressed={on} onClick={onClick} data-testid={testid}>{label}</button>
  );

  return (
    <Modal open={open} onClose={onClose} title={t("adm.f33.title")} subtitle={number} width="min(96vw, 980px)" className="sinv-modal"
      footer={
        <div className="sinv-foot">
          <button type="button" className="ux-btn primary" disabled={!doc} onClick={print} data-testid="inv-print"><Icon name="printer" size={14} /> {t("adm.f33.print")}</button>
          <button type="button" className="ux-btn" disabled={!doc} onClick={excel} data-testid="inv-xlsx"><Icon name="sheet" size={14} /> {t("adm.f33.excel")}</button>
          <button type="button" className="ux-btn" disabled={!doc} onClick={csv} data-testid="inv-csv"><Icon name="excel" size={14} /> {t("adm.f33.csv")}</button>
        </div>
      }>
      <div className="sinv" data-testid="store-invoice">
        <div className="sinv-field">
          <span className="sinv-label">{t("adm.f33.store")}</span>
          {storeId ? <b data-testid="inv-store">{store ? `${store.code} · ${store.name}` : "—"}</b> : (
            <select value={picked} onChange={(e) => setPicked(e.target.value)} aria-label={t("adm.f33.store")} data-testid="inv-store-pick">
              <option value="">{t("adm.f33.pickStore")}</option>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
            </select>
          )}
        </div>
        <div className="sinv-field">
          <span className="sinv-label">{t("adm.f33.period")}</span>
          <div className="sinv-chips" role="group" aria-label={t("adm.f33.period")}>
            {INVOICE_PERIODS.map((p) => chip(kind === p, t(`adm.f33.period.${p}`), () => setKind(p), `inv-period-${p}`))}
          </div>
          {kind === "range" && (
            <div className="sinv-range">
              <label>{t("adm.f33.from")} <input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} data-testid="inv-from" /></label>
              <label>{t("adm.f33.to")} <input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} data-testid="inv-to" /></label>
            </div>
          )}
        </div>
        {canSeeCost && (
          <div className="sinv-field">
            <span className="sinv-label">{t("adm.f33.version")}</span>
            <div className="sinv-chips" role="group" aria-label={t("adm.f33.version")}>
              {chip(!withCost, t("adm.f33.version.plain"), () => setWithCost(false), "inv-plain")}
              {chip(withCost, t("adm.f33.version.cost"), () => setWithCost(true), "inv-cost")}
            </div>
          </div>
        )}
        <label className="sinv-check"><input type="checkbox" checked={withPatient} onChange={(e) => setWithPatient(e.target.checked)} data-testid="inv-patient" /> {t("adm.f33.patient")}</label>

        {!store && <p className="sinv-note" data-testid="inv-need-store"><Icon name="info" size={13} /> {t("adm.f33.pickStoreHint")}</p>}
        {store && tz && !range && <p className="sinv-note bad" role="alert">{t("adm.f33.badRange")}</p>}
        {key && data.key === key && data.error && <ErrorState error={data.error.reason ? data.error : undefined} title={t("adm.f33.loadFailed")} onRetry={() => setTick((n) => n + 1)} />}
        {key && !doc && !(data.key === key && data.error) && <p className="sinv-note" role="status">{t("adm.f33.loading")}</p>}
        {model?.checks.taxComputed > 0 && <p className="sinv-note"><Icon name="info" size={13} /> {t("adm.f33.warn.taxComputed", { n: model.checks.taxComputed })}</p>}
        {model?.checks.taxAdjusted > 0 && <p className="sinv-note bad"><Icon name="alert" size={13} /> {t("adm.f33.warn.taxAdjusted", { n: model.checks.taxAdjusted })}</p>}
        {doc && (
          <div className="sinv-field">
            <span className="sinv-label">{t("adm.f33.preview")}</span>
            <iframe className="sinv-preview" title={t("adm.f33.preview")} srcDoc={preview} sandbox="allow-same-origin" data-testid="inv-preview" />
          </div>
        )}
      </div>
    </Modal>
  );
}
