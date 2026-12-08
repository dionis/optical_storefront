// Dónde se usa: pestaña Tiendas de /admin — alta y edición de las tiendas
// (Op1, Op2, Op3…), cada una con su canal de venta. Backend: /admin/establishments.
// Una de ellas puede ser LA TIENDA ONLINE (Tipo «Tienda online»): la web vende
// a sus precios y los pedidos de la web son sus ventas (backend lib/online-store.ts).
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// F11 (parte 0 pendiente): activar/desactivar una tienda es optimista (ui/useOptimisticToggle: cambia en el mismo fotograma, vuelve atrás con «Reintentar»
//      si falla); la escritura y su cuerpo son los de siempre.
// Pantalla: pestaña `stores` (Tiendas) · grupo Tiendas · dueño y superadmin
// Lee: GET /admin/establishments (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Escribe: POST /admin/establishments, POST /admin/establishments/:id (toda escritura invalida la caché por prefijo)
// Usa: AddressInput.jsx, HelpTip.jsx, PriceImport.jsx, StoreAssortment.jsx, StoreHoursEditor.jsx, StorePricing.jsx,
//      StoreTerminals.jsx, WebShowcaseCard.jsx, WebStoreCard.jsx y 10 más
// Estilos: store-hours.css
// Lo usan: AdminDashboard.jsx
import { useEffect, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { isDemoLogin } from "./adminAuth.js";
import { shortDate } from "./adminOrders.js";
import { fetchStores, createStore, updateStore, freeStoreColor, storeInk, STORE_COLORS } from "./adminStores.js";
import { formatAddressLine } from "../data/addressAutocomplete.js";
import AddressInput from "./AddressInput.jsx";
import Icon from "./icons.jsx";
import WebStoreCard from "./WebStoreCard.jsx";
import WebShowcaseCard from "./WebShowcaseCard.jsx";
import HelpTip from "./HelpTip.jsx";
import StorePricing from "./StorePricing.jsx";
import StoreAssortment from "./StoreAssortment.jsx";
import PriceImport from "./PriceImport.jsx";
import StoreTerminals from "./StoreTerminals.jsx";
import StoreHoursEditor from "./StoreHoursEditor.jsx";
import { hoursStatus, weekLine, WEEKDAYS } from "./storeHours.js";
import "./store-hours.css";
import FieldError from "../components/FieldError.jsx";
import { ErrorState, Section, useToastRetry, useToggleQueue } from "./ui/index.js"; // F9: error con «Reintentar»; F11: activar/desactivar optimista
import { LIMITS, phoneProblem, typedPhone } from "../data/fieldRules.js";

const EMPTY = { name: "", address: "", phone: "" };
/** Icono de cada tipo de tienda: propia, familiar, de un socio o en consignación. */
const KIND_ICON = { own: "store", family: "team", partner: "share", consignment: "box", online: "globe" };
/** Tipos que elige el dueño. «online» = la tienda con la que se maneja la web (solo una). */
const KINDS = ["own", "family", "partner", "consignment", "online"];
/** Las tiendas que liquidan un % de sus ventas (ni la propia ni la online). */
const settles = (kind) => Boolean(kind) && kind !== "own" && kind !== "online";

/** «Abierta · cierra 18:00» / «Cerrada · abre lun 09:00» y la semana en una línea (el horario se edita con «Horario»). */
function HoursFact({ store, tz }) {
  const { t } = useLang();
  if (!store.hours) return <span className="adm-store-fact muted" title={t("adm.hours.button")}><Icon name="clock" size={12} />{t("adm.hours.none")}</span>;
  const st = hoursStatus(store.hours, new Date(), tz);
  const names = WEEKDAYS.map((d) => t(`adm.hours.short.${d}`));
  const next = st.next_open && (st.next_open.today ? st.next_open.time : `${t(`adm.hours.short.${WEEKDAYS[(new Date(`${st.next_open.date}T12:00:00Z`).getUTCDay() + 6) % 7]}`)} ${st.next_open.time}`);
  return (
    <span className="adm-store-fact sh-fact" title={weekLine(store.hours, names, t("adm.hours.closedWord"))}>
      <Icon name="clock" size={12} />
      <span className={`sh-dot ${st.open ? "on" : ""}`} aria-hidden="true" />
      {st.open ? t("adm.hours.openNow", { time: st.closes_at }) : next ? t("adm.hours.closedNow", { when: next }) : t("adm.hours.closedWord")}
      {st.special?.label ? ` · ${st.special.label}` : ""}
    </span>
  );
}

/** Muestras de la paleta y, al lado, cualquier otro color. */
function ColorPicker({ value, onChange, disabled }) {
  const { t } = useLang();
  const current = String(value || "").toUpperCase();
  return (
    <span className="adm-store-colors" role="group" aria-label={t("adm.stores.color")}>
      <small className="muted">{t("adm.stores.color")}<HelpTip topic="stores.color" /></small>
      {STORE_COLORS.map((c) => (
        <button key={c} type="button" disabled={disabled} className={`adm-store-swatch ${current === c ? "on" : ""}`} style={{ background: c }} aria-label={c} aria-pressed={current === c} title={c} onClick={() => onChange(c)} />
      ))}
      <input type="color" disabled={disabled} className="adm-store-swatch-custom" aria-label={t("adm.stores.colorCustom")} title={t("adm.stores.colorCustom")} value={value || STORE_COLORS[0]} onChange={(e) => onChange(e.target.value.toUpperCase())} />
      <small className="muted">{t("adm.stores.colorHint")}</small>
    </span>
  );
}

/**
 * TIENDAS.
 *  · El código (Op1, Op2…) lo pone el servidor al crearla y no cambia nunca:
 *    va impreso en recibos y fichas de laboratorio.
 *  · El recibo lleva los datos del negocio; solo el NOMBRE de la tienda varía
 *    (decisión del dueño). Dirección y teléfono son informativos.
 *  · No se borran: una tienda con ventas solo se desactiva.
 *  · Cada una nace con un color distinto, el de sus correos; se puede cambiar.
 */
export default function Stores({ go = null }) {
  const { t, lang } = useLang();
  const { toast, confirm } = useFeedback();
  const demo = isDemoLogin();
  const [stores, setStores] = useState([]);
  const [state, setState] = useState(demo ? "demo" : "loading");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState(null); // id en edición
  const [draft, setDraft] = useState(EMPTY);
  const [pricingId, setPricingId] = useState(null); // tienda con el panel de precios abierto
  const [assortId, setAssortId] = useState(null); // tienda con el panel de catálogo abierto
  const [hoursId, setHoursId] = useState(null); // tienda con el horario abierto
  const [tz, setTz] = useState(undefined); // zona horaria del negocio (el reloj de las tiendas)

  const load = () => {
    if (demo) return;
    setState("loading");
    fetchStores()
      .then((r) => { setStores(r.establishments || []); if (r.timezone) setTz(r.timezone); setState("ok"); })
      .catch(() => setState("error"));
  };
  useEffect(load, [demo]);

  const run = async (fn, okTitle) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fn();
      setStores(r.establishments || []);
      if (okTitle) toast({ tone: "success", title: okTitle });
      return true;
    } catch (err) {
      toast({ tone: "error", title: t(err.message) });
      return false;
    } finally { setBusy(false); }
  };

  // El color que se propone hasta que la persona elija otro; vuelve a calcularse tras cada alta.
  const newColor = form.color || freeStoreColor(stores);

  const create = async (e) => {
    e.preventDefault();
    if (phoneProblem(form.phone)) return;
    const ok = await run(() => createStore({ ...form, color: newColor }), t("adm.stores.created"));
    if (ok) setForm(EMPTY);
  };

  const save = async (s) => {
    if (phoneProblem(draft.phone)) return;
    const ok = await run(() => updateStore(s.id, draft), t("adm.stores.saved", { code: s.code }));
    if (ok) setEditing(null);
  };

  // F11 · 0.A (pendiente de la parte 0): activar/desactivar una tienda cambia en el mismo fotograma (tras la confirmación de siempre) y la
  // escritura de siempre (updateStore) va por detrás; la lista que devuelve el servidor la sustituye cuando no queda nada en camino.
  // Si falla, la tienda vuelve a su estado y el aviso trae «Reintentar».
  const failToast = useToastRetry();
  const latestList = useRef(null);
  const toggles = useToggleQueue({ onIdle: () => { if (latestList.current) { setStores(latestList.current); latestList.current = null; } } });
  const toggle = async (s) => {
    if (s.is_active) {
      const yes = await confirm({ tone: "danger", title: t("adm.stores.deactivateConfirm", { code: s.code, name: s.name }), message: t("adm.stores.deactivateBody") });
      if (!yes) return;
    }
    const put = (v) => setStores((l) => l.map((x) => (x.id === s.id ? { ...x, is_active: v } : x)));
    toggles.run(`store:${s.id}`, !s.is_active, {
      base: Boolean(s.is_active),
      apply: put,
      revert: put,
      send: async (v) => { const r = await updateStore(s.id, { is_active: v }); if (r?.establishments) latestList.current = r.establishments; },
      onSaved: (v) => toast({ tone: "success", title: t(v ? "adm.stores.activated" : "adm.stores.deactivated", { code: s.code }) }),
      onFail: (e, retry) => failToast(t(e.message), retry),
    });
  };

  return (
    <div className="adm-section">
      <div className="adm-head-row"><h2>{t("adm.stores.title")}</h2></div>
      <p className="adm-sub" style={{ marginTop: -8 }}>{t("adm.stores.intro")}</p>
      {demo && <div className="adm-demo-banner">{t("adm.stores.demoNote")}</div>}
      {state === "error" && <ErrorState title={t("adm.err.stores.loadFailed")} onRetry={load} />}

      <Section title={t("adm.stores.newTitle")} icon="plus" level={3} collapsible defaultOpen={false} rememberAs="stores.new">
      <form onSubmit={create}>
        <p className="adm-sub">{t("adm.stores.newSub")}</p>
        <div className="adm-form-grid">
          <label className="adm-field">{t("adm.stores.name")}<input className="adm-input" required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t("adm.stores.namePh")} /></label>
          <label className="adm-field">{t("adm.stores.address")}<AddressInput className="adm-input" maxLength={160} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} onPick={(p) => setForm((v) => ({ ...v, address: formatAddressLine(p) }))} /></label>
          <label className="adm-field">{t("adm.stores.phone")}<input className="adm-input" type="tel" maxLength={LIMITS.phone} aria-invalid={phoneProblem(form.phone) ? true : undefined} value={form.phone} onChange={(e) => setForm({ ...form, phone: typedPhone(e.target.value) })} /><FieldError error={phoneProblem(form.phone)} /></label>
        </div>
        <div style={{ marginTop: 12 }}><ColorPicker value={newColor} disabled={demo || busy} onChange={(color) => setForm({ ...form, color })} /></div>
        <div className="adm-actions" style={{ marginTop: 12 }}>
          <button className="btn-sm primary" disabled={demo || busy}><Icon name="plus" size={14} />{busy ? "…" : t("adm.stores.create")}</button>
        </div>
      </form>
      </Section>

      {/* La tienda online: la cuarta tienda del negocio, sin caja ni dirección. */}
      <WebStoreCard go={go} demo={demo} stores={stores} />
      {/* Qué marcas enseña primero la web como ejemplos (solo dueño y superadmin). */}
      <WebShowcaseCard demo={demo} />

      <div className="adm-card">
        <h3><Icon name="store" size={16} />{t("adm.stores.listTitle", { n: stores.length })}</h3>
        {state === "loading" && <div className="adm-src-note loading">{t("adm.ord.loading")}</div>}
        {state === "ok" && stores.length === 0 && <div className="adm-nodata">{t("adm.stores.empty")}</div>}
        <div className="adm-team-rows">
          {stores.map((s) => (
            <div key={s.id} className="adm-team-item">
            <div className="adm-team-row">
              {/* El código, en el color de la tienda: el mismo de sus correos. */}
              <span className="adm-team-avatar adm-store-code" title={`${s.code} · ${s.color || ""}`} style={s.color ? { background: s.color, color: storeInk(s.color) } : undefined}>{s.code}</span>
              {editing === s.id ? (
                <span className="adm-team-main adm-store-edit">
                  <input className="adm-input" aria-label={t("adm.stores.name")} maxLength={80} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                  <AddressInput className="adm-input" aria-label={t("adm.stores.address")} placeholder={t("adm.stores.address")} maxLength={160} value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} onPick={(p) => setDraft((v) => ({ ...v, address: formatAddressLine(p) }))} />
                  <input className="adm-input" type="tel" aria-label={t("adm.stores.phone")} placeholder={t("adm.stores.phone")} maxLength={LIMITS.phone} aria-invalid={phoneProblem(draft.phone) ? true : undefined} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: typedPhone(e.target.value) })} />
                  <FieldError error={phoneProblem(draft.phone)} />
                  <ColorPicker value={draft.color} onChange={(color) => setDraft({ ...draft, color })} />
                  <select className="adm-input" aria-label={t("adm.stores.kind")} title={t("adm.stores.kind")} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
                    {KINDS.map((k) => <option key={k} value={k}>{t(`adm.stores.kind.${k}`)}</option>)}
                  </select>
                  {draft.kind === "online" && <small className="muted adm-store-online-hint">{t("adm.stores.kind.onlineHint")}</small>}
                  {settles(draft.kind) && (
                    <input className="adm-input" type="number" min="0" max="100" step="0.5" aria-label={t("adm.stores.settlementPct")} placeholder={t("adm.stores.settlementPct")} value={draft.settlement_pct ?? ""} onChange={(e) => setDraft({ ...draft, settlement_pct: e.target.value === "" ? null : Number(e.target.value) })} />
                  )}
                  <textarea className="adm-input" rows={3} maxLength={600} aria-label={t("adm.stores.receiptNote")} placeholder={t("adm.stores.receiptNote")} value={draft.receipt_note} onChange={(e) => setDraft({ ...draft, receipt_note: e.target.value })} />
                </span>
              ) : (
                <span className="adm-team-main adm-store-info">
                  <b>{s.name}</b>
                  {/* Cada dato con su icono: tipo de tienda, dirección, teléfono, alta y, si no es propia, su % de liquidación. */}
                  <span className="adm-store-facts">
                    <span className="adm-store-fact kind" title={t("adm.stores.kind")}><Icon name={KIND_ICON[s.kind || "own"]} size={12} />{t(`adm.stores.kind.${s.kind || "own"}`)}</span>
                    {s.address && <span className="adm-store-fact" title={t("adm.stores.address")}><Icon name="mapPin" size={12} />{s.address}</span>}
                    {s.phone && <span className="adm-store-fact" title={t("adm.stores.phone")}><Icon name="phone" size={12} />{s.phone}</span>}
                    {s.created_at && <span className="adm-store-fact" title={t("adm.scr.store.created")}><Icon name="calendar" size={12} />{shortDate(s.created_at, lang)}</span>}
                    {settles(s.kind) && s.settlement_pct != null && <span className="adm-store-fact" title={t("adm.stores.settlementPct")}><Icon name="percent" size={12} />{s.settlement_pct} %</span>}
                    <HoursFact store={s} tz={tz} />
                  </span>
                </span>
              )}
              {!s.is_active && <span className="adm-chip bad"><Icon name="alert" size={12} />{t("adm.stores.inactive")}</span>}
              {editing === s.id ? (
                <>
                  <button className="btn-xs primary" disabled={busy} onClick={() => save(s)}><Icon name="save" size={12} />{t("adm.stores.save")}</button>
                  <button className="btn-xs" disabled={busy} onClick={() => setEditing(null)}><Icon name="close" size={12} />{t("adm.stores.cancel")}</button>
                </>
              ) : (
                <>
                  <button className={`btn-xs ${pricingId === s.id ? "primary on" : ""}`} disabled={demo} aria-pressed={pricingId === s.id} onClick={() => { setAssortId(null); setHoursId(null); setPricingId(pricingId === s.id ? null : s.id); }}><Icon name="prices" size={12} />{t("adm.stores.prices")}</button>
                  <button className={`btn-xs ${assortId === s.id ? "primary on" : ""}`} disabled={demo} aria-pressed={assortId === s.id} onClick={() => { setPricingId(null); setHoursId(null); setAssortId(assortId === s.id ? null : s.id); }}><Icon name="products" size={12} />{t("adm.stores.catalog")}</button>
                  <button className={`btn-xs ${hoursId === s.id ? "primary on" : ""}`} disabled={demo} aria-pressed={hoursId === s.id} onClick={() => { setPricingId(null); setAssortId(null); setHoursId(hoursId === s.id ? null : s.id); }}><Icon name="clock" size={12} />{t("adm.hours.button")}</button>
                  <button className="btn-xs" disabled={busy || demo} onClick={() => { setEditing(s.id); setDraft({ name: s.name, address: s.address || "", phone: s.phone || "", color: s.color || STORE_COLORS[0], kind: s.kind || "own", receipt_note: s.receipt_note || "", settlement_pct: s.settlement_pct ?? null }); }}><Icon name="edit" size={12} />{t("adm.stores.edit")}</button>
                  <button className={`btn-xs ${s.is_active ? "warn" : ""}`} disabled={demo} aria-busy={toggles.isPending(`store:${s.id}`) || undefined} onClick={() => toggle(s)}><Icon name={s.is_active ? "power" : "checkCircle"} size={12} />{t(s.is_active ? "adm.stores.deactivate" : "adm.stores.activate")}</button>
                </>
              )}
            </div>
            {hoursId === s.id && <StoreHoursEditor key={s.id} store={s} disabled={demo} onClose={() => setHoursId(null)} onSaved={(list) => { if (list) setStores(list); setHoursId(null); }} />}
            {/* Al editar la tienda se gestionan también sus puntos de venta. */}
            {editing === s.id && <StoreTerminals store={s} disabled={demo} />}
            </div>
          ))}
        </div>
        <p className="adm-sub adm-team-note">{t("adm.stores.codeNote")}</p>
      </div>

      {pricingId && stores.find((s) => s.id === pricingId) && (
        <StorePricing key={pricingId} store={stores.find((s) => s.id === pricingId)} onClose={() => setPricingId(null)} />
      )}

      {assortId && stores.find((s) => s.id === assortId) && (
        <StoreAssortment key={assortId} store={stores.find((s) => s.id === assortId)} onClose={() => setAssortId(null)} />
      )}

      {/* TODO: el bloque «PRECIOS DEL DUEÑO COMO PRECIO BASE» se muda al nuevo
          panel de precios (agente de precios); aquí queda tal cual hasta que ese
          panel lo sustituya. */}
      {!demo && <PriceImport />}
    </div>
  );
}
