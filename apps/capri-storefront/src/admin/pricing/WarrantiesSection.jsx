// ─────────────────────────────────────────────────────────────────────────────
// pricing/WarrantiesSection.jsx — pestaña «Garantías» de Productos y precios (F26 · P1): el catálogo de garantías.
//
// Qué hace: tabla (nombre, tipo Incluida/De pago, a qué aplica, precio, meses, impuesto, tiendas con su color, visible/oculta) con alta,
// edición en ventana, mostrar/ocultar al instante, orden y borrado con confirmación. La ventana edita nombre y letra pequeña en español
// e inglés (tope de 240 caracteres, contador y marcadores {months} {price} {expires}) y enseña EL MISMO bloque que sale impreso, en hoja
// y en rollo. Una «Incluida» no se cobra (precio bloqueado en $0) y la venta la adjunta sola.
// Ningún precio, texto ni nombre está escrito aquí: todo sale del servidor.
// Lee: GET /admin/pos/warranties?all=1, GET /admin/establishments · Escribe: POST /admin/pos/warranties, POST/DELETE /admin/pos/warranties/:id
// ── Mapa del módulo (F26) ──
// Usa: pricing/api.js, pos/warranty.js, SaleDocuments.jsx (documentPageHtml, warrantyZoneHtml), adminStores.js, useStoreTheme.js,
//      pricing/matrix/Modal.jsx, ui/index.js, components/Feedback.jsx
// Estilos: pricing/warranties.css, pricing/price-matrix.css (ventana)
// Lo usan: PricingPanel.jsx
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../../i18n/LanguageContext.jsx";
import { useFeedback } from "../../components/Feedback.jsx";
import Icon from "../icons.jsx";
import { money } from "../adminOrders.js";
import { fetchStores } from "../adminStores.js";
import { defaultColorForStore } from "../useStoreTheme.js";
import { Skeleton, Toggle } from "../ui/index.js";
import { documentPageHtml, warrantyZoneHtml } from "../SaleDocuments.jsx";
import { T } from "../../i18n/translations.js";
import Modal from "./matrix/Modal.jsx";
import { createWarranty, deleteWarranty, fetchWarranties, updateWarranty } from "./api.js";
import {
  APPLIES_TO, APPLIES_TO_INCLUDED, WARRANTY_MARKERS, WARRANTY_MONTHS_MAX, WARRANTY_MONTHS_MIN, WARRANTY_NAME_MAX, WARRANTY_PRICE_MAX_CENTS,
  WARRANTY_TEXT_MAX, bilingual, fillWarrantyText, warrantyDraftBody, warrantyDraftOf, warrantyDraftProblems,
} from "../pos/warranty.js";
import "./price-matrix.css";
import "./warranties.css";

const errParams = {
  "adm.f24.cfg.errMonths": { min: WARRANTY_MONTHS_MIN, max: WARRANTY_MONTHS_MAX },
  "adm.err.pos.warranty_text_too_long": { max: WARRANTY_TEXT_MAX },
  "adm.f26.err.name": { max: WARRANTY_NAME_MAX },
  "adm.f24.cfg.errPrice": { max: (WARRANTY_PRICE_MAX_CENTS / 100).toFixed(0) },
};
const errText = (t, key) => t(key, errParams[key]);

/** El vencimiento de muestra de la vista previa: hoy + los meses (no se guarda). */
function sampleExpiry(months) {
  const d = new Date();
  const total = d.getFullYear() * 12 + d.getMonth() + (Number(months) || 0);
  const y = Math.floor(total / 12), mo = total % 12;
  const day = Math.min(d.getDate(), new Date(y, mo + 1, 0).getDate());
  return `${y}-${String(mo + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** El pie de garantías tal como se imprime: el mismo HTML y el mismo CSS de los documentos, en un marco aislado. */
function FooterPreview({ draft, lang, roll }) {
  const ref = useRef(null);
  const [height, setHeight] = useState(90);
  const html = useMemo(() => {
    const t = (key, p) => {
      const s = T[lang]?.[key] ?? T.es[key] ?? key;
      return p ? s.replace(/\{(\w+)\}/g, (m, k) => (k in p ? String(p[k]) : m)) : s;
    };
    const price = draft.included ? 0 : Number(String(draft.price).replace(/[$,\s]/g, "")) || 0;
    const months = Number(draft.months) || 12;
    const expires = sampleExpiry(months);
    const name = { es: draft.name_es || t("adm.f26.tab.sampleName"), en: draft.name_en || t("adm.f26.tab.sampleName") };
    const text = fillWarrantyText(draft[lang], { months, price_cents: Math.round(price * 100), expires_on: expires }, lang);
    const lines = [{ warranties: [{ applies_to: draft.applies_to, name, months, price, expires_on: expires, included: draft.included }] }];
    const zone = warrantyZoneHtml({ warranty_offered: false, warranty_notes: text ? [{ name, text: { es: text, en: text } }] : [] }, lines, lang, t);
    const body = roll ? `<section class="rcpt" style="margin:0;padding:1mm">${zone}</section>` : `<section style="width:128mm;padding:1mm">${zone}</section>`;
    return documentPageHtml("preview", body);
  }, [draft, lang, roll]);
  const fit = () => {
    const first = ref.current?.contentDocument?.body?.firstElementChild;
    if (first) setHeight(Math.ceil(first.getBoundingClientRect().height) + 4);
  };
  const kind = roll ? "roll" : "sheet";
  return <iframe ref={ref} className={`wc-frame ${kind}`} title={`preview-${kind}`} data-testid={`warranty-preview-${kind}`} srcDoc={html} style={{ height }} onLoad={fit} />;
}

function StoreChips({ ids, stores, t }) {
  if (!ids) return <span className="wc-chip">{t("adm.f26.tab.allStores")}</span>;
  return ids.map((id) => {
    const s = stores.find((x) => x.id === id);
    return <span key={id} className="wc-chip" title={s?.name || id}><i style={{ background: s?.color || "var(--adm-muted)" }} />{s?.code || "?"}</span>;
  });
}

function WarrantyDialog({ row, stores, onClose, onSaved }) {
  const { t, lang } = useLang();
  const [draft, setDraft] = useState(() => warrantyDraftOf(row));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverErr, setServerErr] = useState(null);
  const [previewLang, setPreviewLang] = useState(lang === "en" ? "en" : "es");
  const areas = { es: useRef(null), en: useRef(null) };
  const lastArea = useRef("es");
  const problems = useMemo(() => warrantyDraftProblems(draft), [draft]);
  // «Activa a $0» se dice al momento; lo demás, al intentar guardar.
  const err = (k) => ((tried || problems[k] === "adm.err.pos.warranty_price_required") && problems[k] ? <small className="pm-f-err">{errText(t, problems[k])}</small> : null);
  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
  const setType = (included) => setDraft((d) => ({ ...d, included, price: included ? "0.00" : "", applies_to: !included && d.applies_to === "catalog_frame" ? "frame" : included && d.applies_to === "frame" ? "catalog_frame" : d.applies_to }));
  const toggleStore = (id, on) => setDraft((d) => ({ ...d, establishment_ids: on ? [...d.establishment_ids, id] : d.establishment_ids.filter((x) => x !== id) }));
  const insert = (marker) => {
    const lg = lastArea.current;
    const el = areas[lg].current;
    const text = draft[lg];
    const at = el ? el.selectionStart : text.length;
    const end = el ? el.selectionEnd : text.length;
    const next = text.slice(0, at) + marker + text.slice(end);
    if (next.length > WARRANTY_TEXT_MAX) return;
    set(lg, next);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + marker.length, at + marker.length); });
  };
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setTried(true);
    setServerErr(null);
    if (Object.keys(problems).length) return;
    setBusy(true);
    try {
      const body = warrantyDraftBody(draft);
      onSaved(row ? await updateWarranty(row.id, body) : await createWarranty(body));
    } catch (e2) {
      setServerErr(e2.message);
    } finally { setBusy(false); }
  };

  return (
    <Modal wide title={row ? t("adm.f26.dlg.editTitle") : t("adm.f26.dlg.newTitle")} sub={t("adm.f26.dlg.sub")} onClose={onClose}
      footer={<>
        {serverErr && <span className="pm-f-err grow" role="alert"><Icon name="alert" size={13} /> {t(serverErr, { max: WARRANTY_TEXT_MAX })}</span>}
        <button type="button" className="btn-sm" onClick={onClose}>{t("adm.pm.cancel")}</button>
        <button type="submit" form="wc-form" className="btn-sm primary" disabled={busy} data-testid="warranty-save"><Icon name="save" size={14} /> {busy ? t("adm.pm.saving") : t("adm.pm.save")}</button>
      </>}>
      <form id="wc-form" className="pm-form wc-form" onSubmit={submit} noValidate>
        <div className="pm-f">
          <span>{t("adm.f26.dlg.type")}</span>
          <span className="pp-seg">
            {[false, true].map((inc) => <button key={String(inc)} type="button" className={draft.included === inc ? "on" : ""} aria-pressed={draft.included === inc} onClick={() => draft.included !== inc && setType(inc)} data-testid={`warranty-type-${inc ? "included" : "paid"}`}>{t(inc ? "adm.f26.type.included" : "adm.f26.type.paid")}</button>)}
          </span>
          <small className="pm-f-hint">{t(draft.included ? "adm.f26.dlg.includedHint" : "adm.f26.dlg.paidHint")}</small>
          <small className="pm-f-hint" data-testid="warranty-one-lang">{t("adm.f28.dlg.oneLang")}</small>
        </div>
        <div className="pm-f-row">
          {["es", "en"].map((lg) => (
            <label key={lg} className="pm-f grow">
              <span>{t(`adm.f26.dlg.name.${lg}`)}</span>
              <input className="pp-input" maxLength={WARRANTY_NAME_MAX} value={draft[`name_${lg}`]} onChange={(e) => set(`name_${lg}`, e.target.value)} lang={lg} aria-invalid={Boolean(tried && problems[`name_${lg}`]) || undefined} data-testid={`warranty-name-${lg}`} />
              {err(`name_${lg}`)}
            </label>
          ))}
        </div>
        <div className="pm-f-row">
          <label className="pm-f grow">
            <span>{t("adm.f26.dlg.applies")}</span>
            <select className="pp-input" value={draft.applies_to} onChange={(e) => set("applies_to", e.target.value)} data-testid="warranty-applies">
              {(draft.included ? APPLIES_TO_INCLUDED : APPLIES_TO).map((a) => <option key={a} value={a}>{t(`adm.f26.applies.${a}`)}</option>)}
            </select>
          </label>
          <label className="pm-f mid">
            <span>{t("adm.f26.dlg.price")}</span>
            <input className="pp-input pm-num" inputMode="decimal" maxLength={9} disabled={draft.included} value={draft.included ? "0.00" : draft.price} placeholder="0.00" onChange={(e) => set("price", e.target.value.replace(/[^\d.]/g, ""))} aria-invalid={Boolean(tried && problems.price) || undefined} data-testid="warranty-price" />
            {err("price")}
          </label>
          <label className="pm-f num">
            <span>{t("adm.f26.dlg.months")}</span>
            <input className="pp-input pm-num" type="number" min={WARRANTY_MONTHS_MIN} max={WARRANTY_MONTHS_MAX} step="1" value={draft.months} onChange={(e) => set("months", e.target.value)} aria-invalid={Boolean(tried && problems.months) || undefined} data-testid="warranty-months" />
            {err("months")}
          </label>
        </div>
        {!draft.included && <label className="pos-check wc-check"><input type="checkbox" checked={draft.taxable} onChange={(e) => set("taxable", e.target.checked)} data-testid="warranty-taxable" /> <span>{t("adm.f26.dlg.taxable")} <small>{t("adm.f26.dlg.taxableHint")}</small></span></label>}
        <label className="pos-check wc-check"><input type="checkbox" checked={draft.is_active} onChange={(e) => set("is_active", e.target.checked)} data-testid="warranty-active" /> <span>{t("adm.f26.dlg.active")} <small>{t("adm.f26.dlg.activeHint")}</small></span></label>
        <fieldset className="wc-stores">
          <legend>{t("adm.f26.dlg.stores")}</legend>
          <label className="pos-check"><input type="checkbox" checked={draft.all_stores} onChange={(e) => set("all_stores", e.target.checked)} data-testid="warranty-all-stores" /> <span>{t("adm.f26.tab.allStores")}</span></label>
          {!draft.all_stores && stores.map((s) => (
            <label key={s.id} className="pos-check"><input type="checkbox" checked={draft.establishment_ids.includes(s.id)} onChange={(e) => toggleStore(s.id, e.target.checked)} data-testid={`warranty-store-${s.id}`} /> <span className="wc-chip"><i style={{ background: s.color }} />{[s.code, s.name].filter(Boolean).join(" · ")}</span></label>
          ))}
          {err("stores")}
        </fieldset>
        <p className="wc-markers">{t("adm.f26.dlg.markers")} {WARRANTY_MARKERS.map((m) => <button key={m} type="button" className="wc-marker" onClick={() => insert(m)}>{m}</button>)}</p>
        <div className="wc-texts">
          {["es", "en"].map((lg) => (
            <label key={lg} className="pm-f">
              <span>{t(`adm.f26.dlg.text.${lg}`)}</span>
              <textarea ref={areas[lg]} className="pp-input" maxLength={WARRANTY_TEXT_MAX} value={draft[lg]} lang={lg} onFocus={() => { lastArea.current = lg; setPreviewLang(lg); }} onChange={(e) => set(lg, e.target.value)} aria-invalid={Boolean(tried && problems[lg]) || undefined} data-testid={`warranty-text-${lg}`} />
              <small className={`wc-count ${draft[lg].length >= WARRANTY_TEXT_MAX ? "full" : ""}`} data-testid={`warranty-count-${lg}`}>{draft[lg].length}/{WARRANTY_TEXT_MAX}</small>
              {err(lg)}
            </label>
          ))}
        </div>
        <div className="wc-previews">
          <div className="wc-prev-h"><b>{t("adm.f26.dlg.preview")}</b>
            <span className="pp-seg">{["es", "en"].map((lg) => <button key={lg} type="button" className={previewLang === lg ? "on" : ""} aria-pressed={previewLang === lg} onClick={() => setPreviewLang(lg)}>{lg.toUpperCase()}</button>)}</span></div>
          <div className="wc-prev-row">
            <figure><figcaption>{t("adm.f26.dlg.previewSheet")}</figcaption><FooterPreview draft={draft} lang={previewLang} /></figure>
            <figure><figcaption>{t("adm.f26.dlg.previewRoll")}</figcaption><FooterPreview draft={draft} lang={previewLang} roll /></figure>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/** Componente React `WarrantiesSection` (pestaña «Garantías»). */
export default function WarrantiesSection() {
  const { t, lang } = useLang();
  const { toast, confirm } = useFeedback();
  const [rows, setRows] = useState(null);
  const [stores, setStores] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const [edit, setEdit] = useState(undefined); // undefined = cerrada · null = alta · fila = edición
  const [busy, setBusy] = useState("");

  const apply = useCallback((res) => {
    if (Array.isArray(res?.warranties)) setRows([...res.warranties].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)));
  }, []);
  const load = useCallback(() => {
    setLoadError(null);
    fetchWarranties().then(apply).catch((e) => setLoadError(e.message));
  }, [apply]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    fetchStores()
      .then((r) => setStores((r.establishments || []).filter((s) => s.is_active !== false).map((s) => ({ id: s.id, code: s.code, name: s.name, color: s.color || defaultColorForStore(s.name) }))))
      .catch(() => {});
  }, []);

  const run = async (key, fn, okKey) => {
    setBusy(key);
    try {
      apply(await fn());
      if (okKey) toast({ tone: "success", title: t(okKey) });
    } catch (e) {
      toast({ tone: "error", title: t(e.message, { max: WARRANTY_TEXT_MAX }) });
      load();
    } finally { setBusy(""); }
  };
  const toggle = (w, on) => run(w.id, () => updateWarranty(w.id, { is_active: on }), on ? "adm.f26.tab.shown" : "adm.f26.tab.hidden");
  const move = (i, by) => {
    const next = [...rows];
    const [w] = next.splice(i, 1);
    next.splice(i + by, 0, w);
    // El orden nuevo se numera entero: solo viajan las que cambian de número.
    const changed = next.map((x, n) => [x, n]).filter(([x, n]) => x.sort_order !== n);
    run(w.id, async () => { let res; for (const [x, n] of changed) res = await updateWarranty(x.id, { sort_order: n }); return res; });
  };
  const remove = async (w) => {
    if (!(await confirm({ tone: "danger", title: t("adm.f26.tab.deleteTitle", { name: bilingual(w.name, lang) }), message: t("adm.f26.tab.deleteMsg"), confirmLabel: t("adm.f26.tab.delete") }))) return;
    run(w.id, () => deleteWarranty(w.id), "adm.f26.tab.deleted");
  };

  return (
    <div className="wc" data-testid="warranties-tab">
      <div className="wc-bar">
        <button type="button" className="btn-sm primary" onClick={() => setEdit(null)} data-testid="warranty-add"><Icon name="plus" size={14} /> {t("adm.f26.tab.add")}</button>
      </div>
      {loadError && <p className="wc-empty" role="alert">{t(loadError)} <button type="button" className="btn-sm" onClick={load}>{t("adm.f26.tab.retry")}</button></p>}
      {!rows && !loadError && <Skeleton kind="row" rows={4} />}
      {rows && !rows.length && <p className="wc-empty" data-testid="warranties-empty">{t("adm.f26.tab.empty")}</p>}
      {rows && rows.length > 0 && (
        <table className="wc-table">
          <thead><tr>
            <th>{t("adm.f26.col.name")}</th><th>{t("adm.f26.col.type")}</th><th>{t("adm.f26.col.applies")}</th><th className="num">{t("adm.f26.col.price")}</th><th className="num">{t("adm.f26.col.months")}</th>
            <th>{t("adm.f26.col.tax")}</th><th>{t("adm.f26.col.stores")}</th><th>{t("adm.f26.col.visible")}</th><th><span className="wc-sr">{t("adm.f26.col.actions")}</span></th>
          </tr></thead>
          <tbody>
            {rows.map((w, i) => (
              <tr key={w.id} className={w.is_active ? "" : "off"} data-testid="warranty-row" data-warranty-id={w.id}>
                <td data-label={t("adm.f26.col.name")}><b>{bilingual(w.name, lang)}</b></td>
                <td data-label={t("adm.f26.col.type")}><span className={`wc-type ${w.included ? "inc" : ""}`}>{t(w.included ? "adm.f26.type.included" : "adm.f26.type.paid")}</span></td>
                <td data-label={t("adm.f26.col.applies")}>{t(`adm.f26.applies.${w.applies_to}`)}</td>
                <td data-label={t("adm.f26.col.price")} className="num">{money((w.included ? 0 : w.price_cents) / 100, "usd", lang)}</td>
                <td data-label={t("adm.f26.col.months")} className="num">{w.months}</td>
                <td data-label={t("adm.f26.col.tax")}>{w.included ? "—" : t(w.taxable ? "adm.f26.tab.taxYes" : "adm.f26.tab.taxNo")}</td>
                <td data-label={t("adm.f26.col.stores")}><span className="wc-chips"><StoreChips ids={w.establishment_ids} stores={stores} t={t} /></span></td>
                <td data-label={t("adm.f26.col.visible")}><span className="wc-state"><Toggle on={w.is_active} saving={busy === w.id} label={t("adm.f26.tab.toggle", { name: bilingual(w.name, lang) })} onChange={(v) => toggle(w, v)} testId="warranty-visible" /> <small>{t(w.is_active ? "adm.f26.tab.visible" : "adm.f26.tab.hiddenState")}</small></span></td>
                <td className="wc-actions">
                  <button type="button" className="btn-sm" disabled={i === 0 || Boolean(busy)} onClick={() => move(i, -1)} aria-label={t("adm.f26.tab.up")} title={t("adm.f26.tab.up")}><Icon name="chevronUp" size={14} /></button>
                  <button type="button" className="btn-sm" disabled={i === rows.length - 1 || Boolean(busy)} onClick={() => move(i, 1)} aria-label={t("adm.f26.tab.down")} title={t("adm.f26.tab.down")}><Icon name="chevronDown" size={14} /></button>
                  <button type="button" className="btn-sm" onClick={() => setEdit(w)} data-testid="warranty-edit"><Icon name="edit" size={14} /> {t("adm.f26.tab.edit")}</button>
                  <button type="button" className="btn-sm danger" disabled={Boolean(busy)} onClick={() => remove(w)} data-testid="warranty-delete"><Icon name="trash" size={14} /> {t("adm.f26.tab.delete")}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {edit !== undefined && <WarrantyDialog row={edit} stores={stores} onClose={() => setEdit(undefined)} onSaved={(res) => { apply(res); setEdit(undefined); toast({ tone: "success", title: t("adm.f26.tab.saved") }); }} />}
    </div>
  );
}
