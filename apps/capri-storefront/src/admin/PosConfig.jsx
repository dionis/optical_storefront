// Dónde se usa: pestaña «Punto de venta» de /admin. Cada bloque aparece solo a
// quien puede usarlo (matriz acordada); el servidor lo vuelve a comprobar:
//  · Puntos de venta (Op2-POS1…): dueño, superadmin, encargado de la tienda (HU-80).
//  · Formas de pago: dueño, superadmin o el privilegio «Gestionar formas de pago» (HU-111/112).
//  · Límites de descuento y umbrales del daño óptico: dueño y superadmin (HU-16, HU-123).
//  · Lo que deben las aseguradoras: dueño y encargados (HU-114).
// F7 «Comercial» (6-dic-2026): `PageHeader` + `Section` por bloque, `FormRow` con etiqueta VISIBLE en cada campo (antes solo placeholders «%» y «$»),
// y las acciones secundarias de cada fila en el menú «⋯» (`ActionMenu`). Mismas llamadas de posApi.js:
// GET /admin/pos/context · PATCH /admin/pos/terminals/:id · POST /admin/pos/terminals · GET/POST/PATCH /admin/pos/payment-methods ·
// GET/POST /admin/pos/settings · GET/POST /admin/pos/insurance-claims (y el estado de cada reclamo).
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Pantalla: pestaña `posconfig` (Punto de venta) · grupo Tiendas · dueño y superadmin; encargado o privilegio
//           payments.manage
// Lee: GET /admin/pos/context, /admin/pos/insurance-claims, /admin/pos/payment-methods, /admin/pos/settings (rutas
//      detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Escribe: POST /admin/pos/insurance-claims/:id, POST /admin/pos/payment-methods, POST /admin/pos/payment-methods/:id,
//          POST /admin/pos/settings, POST /admin/pos/terminals, POST /admin/pos/terminals/:id (toda escritura invalida
//          la caché por prefijo)
// F11 (menos desplazamiento): cuatro pestañas (Puntos de venta · Formas de pago · Límites y recargos · Aseguradoras) y «Guardar» de los límites
//      en una barra de acciones pegada abajo. Las lecturas de cada pestaña se aplazan hasta abrirla (INFORME-F11.md).
// F11 (parte 0 pendiente): «Activo» y las casillas de tienda de las formas de pago son `Toggle` optimistas (ui/useOptimisticToggle).
// Usa: HelpTip.jsx, LabSurcharges.jsx, adminOrders.js, icons.jsx, posApi.js, ui/index.js, components/Feedback.jsx,
//      i18n/LanguageContext.jsx
// Estilos: comercial-f7.css
// Lo usan: AdminDashboard.jsx
import LabSurcharges from "./LabSurcharges.jsx";
import { useEffect, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import HelpTip from "./HelpTip.jsx";
import "./comercial-f7.css";
import { ActionBar, ActionMenu, ErrorState, FormRow, PageHeader, Section, Skeleton, TabPanel, Tabs, Toggle, useToastRetry, useToggleQueue } from "./ui/index.js";
import { money } from "./adminOrders.js";
import {
  createMethod,
  createTerminal,
  fetchPosSettings,
  listClaims,
  listMethods,
  methodName,
  posContext,
  savePosSettings,
  setClaim,
  updateMethod,
  updateTerminal,
} from "./posApi.js";

const KINDS = ["cash", "debit", "credit", "zelle", "insurance", "other"];

function Terminals({ ctx, onChanged }) {
  const { t } = useLang();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const run = async (fn) => { setBusy(true); try { await fn(); onChanged(); } catch (e) { toast({ tone: "error", title: t(e.message) }); } finally { setBusy(false); } };
  const manageable = ctx.stores.filter(() => ctx.is_admin || ctx.role === "manager");
  return (
    <Section title={t("adm.pos.cfg.terminals")} subtitle={t("adm.pos.cfg.terminalsSub")}>
      {manageable.map((s) => (
        <div key={s.id} className="pos-cfg-store">
          <b>{s.code} · {s.name}</b>
          <ul className="pos-cfg-list">
            {s.terminals.map((x) => (
              <li key={x.id}>
                <code className="pos-cfg-code">{x.code}</code>
                <FormRow label={t("adm.pos.cfg.terminalName")} className="pos-cfg-f grow">
                  <input defaultValue={x.name || ""} placeholder={t("adm.pos.cfg.terminalName")}
                    onBlur={(e) => e.target.value !== (x.name || "") && run(() => updateTerminal(x.id, { name: e.target.value }))} />
                </FormRow>
                <FormRow label={t("adm.pos.cfg.receiptLang")} className="pos-cfg-f">
                  <select value={x.receipt_locale} disabled={busy} onChange={(e) => run(() => updateTerminal(x.id, { receipt_locale: e.target.value }))}>
                    <option value="es">ES</option><option value="en">EN</option>
                  </select>
                </FormRow>
                <FormRow label={t("adm.pos.cfg.ticketLang")} className="pos-cfg-f">
                  <select value={x.ticket_locale} disabled={busy} onChange={(e) => run(() => updateTerminal(x.id, { ticket_locale: e.target.value }))}>
                    <option value="en">EN</option><option value="es">ES</option>
                  </select>
                </FormRow>
                {s.terminals.length > 1 && <ActionMenu label={t("adm.f7.moreActions")} items={[{ key: "off", icon: "lock", label: t("adm.pos.cfg.deactivate"), tone: "danger", disabled: busy, onSelect: () => run(() => updateTerminal(x.id, { is_active: false })) }]} />}
              </li>
            ))}
          </ul>
          <button type="button" className="btn-xs" disabled={busy} onClick={() => run(() => createTerminal({ store: s.id }))}><Icon name="plus" size={12} /> {t("adm.pos.cfg.addTerminal")}</button>
        </div>
      ))}
    </Section>
  );
}

function Methods({ stores, canEditStores }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ label: "", label_en: "", kind: "other", fee_pct: "", fee_fixed: "", counts_as_cash: false, receivable: false, fields: [] });
  const load = () => listMethods().then((r) => { srv.current = r.payment_methods || []; setList(srv.current); }).catch((e) => toast({ tone: "error", title: t(e.message) }));
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const run = async (fn) => { setBusy(true); try { const r = await fn(); setList(r.payment_methods || []); toast({ tone: "success", title: t("adm.pos.cfg.saved") }); } catch (e) { toast({ tone: "error", title: t(e.message) }); } finally { setBusy(false); } };
  // F11 · 0.A (pendiente de la parte 0): «Activo» y las casillas de tienda de cada forma de pago cambian en el mismo fotograma y la
  // escritura de siempre (updateMethod, el mismo cuerpo) va por detrás. Las escrituras salen UNA tras otra (cadena `chain`): cada
  // cuerpo de tiendas se calcula con lo que el servidor tiene en ese momento, como cuando el control se bloqueaba mientras guardaba.
  // La lista del servidor sustituye a la local cuando no queda nada en camino. Si falla, el control vuelve y el aviso trae «Reintentar».
  const failToast = useToastRetry();
  const srv = useRef([]); // la lista tal como la tiene el servidor (última lectura o respuesta)
  const chain = useRef(Promise.resolve());
  const latest = useRef(null);
  const serial = (fn) => { const p = chain.current.then(fn, fn); chain.current = p.catch(() => {}); return p; };
  const toggles = useToggleQueue({ onIdle: () => { if (latest.current) { setList(latest.current); latest.current = null; } } });
  const patch = (id, change) => setList((l) => l.map((x) => (x.id === id ? { ...x, ...(typeof change === "function" ? change(x) : change) } : x)));
  const failure = (e, retry) => failToast(t(e.message), retry);
  const store2 = (m, id) => !m.establishment_ids || m.establishment_ids.includes(id);
  const flipActive = (m, v) => toggles.run(`pm:${m.id}:active`, v, {
    base: Boolean(m.is_active),
    apply: (x) => patch(m.id, { is_active: x }),
    revert: (x) => patch(m.id, { is_active: x }),
    send: async (x) => { const r = await serial(() => updateMethod(m.id, { is_active: x })); srv.current = r.payment_methods || []; latest.current = srv.current; },
    onSaved: () => toast({ tone: "success", title: t("adm.pos.cfg.saved") }),
    onFail: failure,
  });
  const toggleStore = (m, id, v) => {
    const toIds = (cur, on) => { const c = cur || stores.map((x) => x.id); const next = on ? (c.includes(id) ? c : [...c, id]) : c.filter((x) => x !== id); return next.length ? next : null; };
    toggles.run(`pm:${m.id}:s:${id}`, v, {
      base: store2(m, id),
      apply: (on) => patch(m.id, (x) => ({ establishment_ids: toIds(x.establishment_ids, on) })),
      revert: (on) => patch(m.id, (x) => ({ establishment_ids: toIds(x.establishment_ids, on) })),
      send: async (on) => {
        const r = await serial(() => updateMethod(m.id, { establishment_ids: toIds((srv.current.find((x) => x.id === m.id) || m).establishment_ids, on) }));
        srv.current = r.payment_methods || []; latest.current = srv.current;
      },
      onSaved: () => toast({ tone: "success", title: t("adm.pos.cfg.saved") }),
      onFail: failure,
    });
  };
  const add = (e) => {
    e.preventDefault();
    run(() => createMethod({
      label: form.label, label_en: form.label_en, kind: form.kind, fee_pct: form.fee_pct || 0, fee_fixed: form.fee_fixed || 0,
      counts_as_cash: form.counts_as_cash, receivable: form.receivable,
      reference_fields: form.fields.filter((f) => f.label.trim()),
    })).then(() => setForm({ label: "", label_en: "", kind: "other", fee_pct: "", fee_fixed: "", counts_as_cash: false, receivable: false, fields: [] }));
  };
  return (
    <Section title={<>{t("adm.pos.cfg.methods")}<HelpTip topic="posconfig.methods" /></>} subtitle={t("adm.pos.cfg.methodsSub")}>
      <table className="adm-table responsive">
        <thead><tr><th>{t("adm.pos.pay.method")}</th><th>{t("adm.pos.cfg.fee")}</th><th>{t("adm.pos.cfg.stores")}</th><th>{t("adm.pos.cfg.active")}</th></tr></thead>
        <tbody>
          {list.map((m) => (
            <tr key={m.id} className={m.is_active ? "" : "muted"}>
              <td data-label={t("adm.pos.pay.method")}><b>{methodName(m, t, lang)}</b>{m.counts_as_cash ? <small className="muted"> · {t("adm.pos.cfg.cash")}</small> : null}{m.kind === "insurance" || m.receivable ? <small className="muted"> · {t("adm.pos.cfg.receivable")}</small> : null}</td>
              <td data-label={t("adm.pos.cfg.fee")} className="pos-fee">
                <div className="pos-fee-in">
                <FormRow label={t("adm.pos.cfg.feePct")} className="pos-cfg-f">
                  <input inputMode="decimal" defaultValue={m.fee_pct || ""} placeholder="%" onBlur={(e) => Number(e.target.value || 0) !== m.fee_pct && run(() => updateMethod(m.id, { fee_pct: e.target.value || 0 }))} />
                </FormRow>
                <FormRow label={t("adm.pos.cfg.feeFixed")} className="pos-cfg-f">
                  <input inputMode="decimal" defaultValue={m.fee_fixed_cents ? m.fee_fixed_cents / 100 : ""} placeholder="$" onBlur={(e) => Math.round(Number(e.target.value || 0) * 100) !== m.fee_fixed_cents && run(() => updateMethod(m.id, { fee_fixed: e.target.value || 0 }))} />
                </FormRow>
                </div>
              </td>
              <td data-label={t("adm.pos.cfg.stores")} className="pos-cfg-stores">
                {stores.map((s) => (
                  <span key={s.id} className="pos-cfg-store-tog"><Toggle className="sq" on={store2(m, s.id)} saving={toggles.isPending(`pm:${m.id}:s:${s.id}`)} disabled={!canEditStores} label={`${s.code} · ${t("adm.pos.cfg.stores")}`} onChange={(v) => toggleStore(m, s.id, v)} /> {s.code}</span>
                ))}
              </td>
              <td data-label={t("adm.pos.cfg.active")}><Toggle on={m.is_active} saving={toggles.isPending(`pm:${m.id}:active`)} label={t("adm.pos.cfg.active")} onChange={(v) => flipActive(m, v)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="pos-cfg-add" onSubmit={add}>
        <h4>{t("adm.pos.cfg.addMethod")}</h4>
        <FormRow label={t("adm.pos.cfg.labelEs")} required><input required value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} placeholder={t("adm.pos.cfg.labelEs")} /></FormRow>
        <FormRow label={t("adm.pos.cfg.labelEn")}><input value={form.label_en} onChange={(e) => setForm((f) => ({ ...f, label_en: e.target.value }))} placeholder={t("adm.pos.cfg.labelEn")} /></FormRow>
        <FormRow label={t("adm.pos.cfg.kind")}>
          <select value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}>
            {KINDS.map((k) => <option key={k} value={k}>{t(`adm.pos.cfg.kind.${k}`)}</option>)}
          </select>
        </FormRow>
        <FormRow label={t("adm.pos.cfg.feePct")}><input inputMode="decimal" value={form.fee_pct} onChange={(e) => setForm((f) => ({ ...f, fee_pct: e.target.value }))} placeholder="%" /></FormRow>
        <FormRow label={t("adm.pos.cfg.feeFixed")}><input inputMode="decimal" value={form.fee_fixed} onChange={(e) => setForm((f) => ({ ...f, fee_fixed: e.target.value }))} placeholder="$" /></FormRow>
        <label className="pos-check"><input type="checkbox" checked={form.counts_as_cash} onChange={(e) => setForm((f) => ({ ...f, counts_as_cash: e.target.checked }))} /> {t("adm.pos.cfg.cash")}</label>
        <label className="pos-check"><input type="checkbox" checked={form.receivable} onChange={(e) => setForm((f) => ({ ...f, receivable: e.target.checked }))} /> {t("adm.pos.cfg.receivable")}</label>
        <div className="pos-cfg-fields">
          <small className="muted">{t("adm.pos.cfg.refFields")}</small>
          {form.fields.map((fl, i) => (
            <div key={i} className="pos-row">
              <input value={fl.label} onChange={(e) => setForm((f) => ({ ...f, fields: f.fields.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) }))} placeholder={t("adm.pos.cfg.labelEs")} aria-label={t("adm.pos.cfg.labelEs")} />
              <input value={fl.label_en} onChange={(e) => setForm((f) => ({ ...f, fields: f.fields.map((x, j) => (j === i ? { ...x, label_en: e.target.value } : x)) }))} placeholder={t("adm.pos.cfg.labelEn")} aria-label={t("adm.pos.cfg.labelEn")} />
              <label className="pos-check"><input type="checkbox" checked={fl.required} onChange={(e) => setForm((f) => ({ ...f, fields: f.fields.map((x, j) => (j === i ? { ...x, required: e.target.checked } : x)) }))} /> {t("adm.pos.cfg.required")}</label>
            </div>
          ))}
          {form.fields.length < 6 && <button type="button" className="btn-xs" onClick={() => setForm((f) => ({ ...f, fields: [...f.fields, { label: "", label_en: "", required: false }] }))}><Icon name="plus" size={12} /> {t("adm.pos.cfg.addField")}</button>}
        </div>
        <button className="btn-sm primary" disabled={busy}>{t("adm.pos.cfg.addMethod")}</button>
      </form>
    </Section>
  );
}

function Limits() {
  const { t } = useLang();
  const { toast } = useFeedback();
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { fetchPosSettings().then((r) => setS(r.settings)).catch((e) => toast({ tone: "error", title: t(e.message) })); }, [t, toast]);
  if (!s) return null;
  const save = async () => {
    setBusy(true);
    try { const r = await savePosSettings({ discount_limits: s.discount_limits, optical_thresholds: s.optical_thresholds, backdate_limits: s.backdate_limits }); setS(r.settings); toast({ tone: "success", title: t("adm.pos.cfg.saved") }); }
    catch (e) { toast({ tone: "error", title: t(e.message) }); } finally { setBusy(false); }
  };
  const setL = (k) => (e) => setS((x) => ({ ...x, discount_limits: { ...x.discount_limits, [k]: e.target.value } }));
  const setT = (k) => (e) => setS((x) => ({ ...x, optical_thresholds: { ...x.optical_thresholds, [k]: e.target.value } }));
  // Días hacia atrás que cada rol puede poner a una venta (lib/sale-date.ts); dueño y superadmin, siempre un año.
  const setB = (k) => (e) => setS((x) => ({ ...x, backdate_limits: { ...(x.backdate_limits || {}), [k]: e.target.value === "" ? "" : Math.round(Number(e.target.value)) } }));
  return (
    <>
      <Section title={t("adm.pos.cfg.limits")} subtitle={t("adm.pos.cfg.limitsSub")}>
        <div className="pos-form">
          {["seller", "manager", "supervisor"].map((r) => (
            <FormRow key={r} label={`${t(`adm.team.role.${r}`)} (%)`}><input type="number" min="0" max="50" step="0.5" value={s.discount_limits[r]} onChange={setL(r)} /></FormRow>
          ))}
        </div>
      </Section>
      <Section title={t("adm.pos.cfg.thresholds")} subtitle={t("adm.pos.cfg.thresholdsSub")}>
        <div className="pos-form">
          {["se", "cyl", "add", "axis", "axisMinCyl"].map((k) => (
            <FormRow key={k} label={t(`adm.pos.cfg.th.${k}`)}><input type="number" min="0" step={k === "axis" ? "1" : "0.25"} value={s.optical_thresholds[k]} onChange={setT(k)} /></FormRow>
          ))}
        </div>
      </Section>
      <Section title={t("adm.sdt.cfg.title")} subtitle={t("adm.sdt.cfg.sub")}>
        <div className="pos-form">
          {["seller", "manager", "supervisor"].map((r) => (
            <FormRow key={r} label={`${t(`adm.team.role.${r}`)} (${t("adm.sdt.cfg.days")})`}><input type="number" min="0" max="366" step="1" value={s.backdate_limits?.[r] ?? 366} onChange={setB(r)} /></FormRow>
          ))}
        </div>
      </Section>
      {/* F11: «Guardar» pegado abajo (una sola escritura para los tres bloques: límites, daño óptico y fecha retroactiva). */}
      <ActionBar summary={<span>{t("adm.f7.pos.saveAll")}</span>} label={t("adm.pos.cfg.limits")}>
        <button type="button" className="ux-btn primary" disabled={busy} onClick={save}><Icon name="save" size={14} /> {t("adm.pos.cfg.save")}</button>
      </ActionBar>
    </>
  );
}

/**
 * F17 · «Uso de la receta»: enciende o apaga el selector «Los lentes se hacen para…» del punto de venta y fija cuál
 * viene marcado. El interruptor sigue el patrón F10/F11 (cambia al instante, la escritura va por detrás y vuelve si
 * falla). Solo lo ve el administrador (la pestaña de límites).
 */
function RxUseConfig() {
  const { t } = useLang();
  const { toast } = useFeedback();
  const failToast = useToastRetry();
  const [cfg, setCfg] = useState(null);
  const toggles = useToggleQueue({});
  useEffect(() => { fetchPosSettings().then((r) => setCfg(r.settings?.rx_use || { enabled: true, default: "full" })).catch((e) => toast({ tone: "error", title: t(e.message) })); }, [t, toast]);
  if (!cfg) return null;
  const saved = () => toast({ tone: "success", title: t("adm.f17.cfg.saved") });
  const flip = (v) => toggles.run("rxuse:enabled", v, {
    base: Boolean(cfg.enabled),
    apply: (x) => setCfg((c) => ({ ...c, enabled: x })),
    revert: (x) => setCfg((c) => ({ ...c, enabled: x })),
    send: async (x) => { const r = await savePosSettings({ rx_use: { enabled: x } }); setCfg(r.settings?.rx_use || { enabled: x, default: cfg.default }); },
    onSaved: saved,
    onFail: (e, retry) => failToast(t(e.message), retry),
  });
  const setDefault = async (e) => {
    const next = e.target.value, prev = cfg.default;
    setCfg((c) => ({ ...c, default: next }));
    try { const r = await savePosSettings({ rx_use: { default: next } }); setCfg(r.settings?.rx_use || { ...cfg, default: next }); saved(); }
    catch (err) { setCfg((c) => ({ ...c, default: prev })); failToast(t(err.message), () => setDefault(e)); }
  };
  return (
    <Section title={t("adm.f17.cfg.title")} subtitle={t("adm.f17.cfg.sub")}>
      <div className="pos-form" data-testid="rx-use-config">
        <FormRow label={t("adm.f17.cfg.enabled")} hint={t("adm.f17.cfg.enabledHint")}>
          <Toggle on={Boolean(cfg.enabled)} saving={toggles.isPending("rxuse:enabled")} label={t("adm.f17.cfg.enabled")} onChange={flip} />
        </FormRow>
        <FormRow label={t("adm.f17.cfg.default")} hint={t("adm.f17.cfg.defaultHint")}>
          <select value={cfg.default} disabled={!cfg.enabled} onChange={setDefault}>
            {["full", "distance", "near"].map((u) => <option key={u} value={u}>{t(`adm.f17.use.${u}`)}</option>)}
          </select>
        </FormRow>
      </div>
    </Section>
  );
}

function Claims({ stores }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const [status, setStatus] = useState("pending");
  const [data, setData] = useState({ claims: [], owed: 0 });
  const load = () => listClaims({ status }).then(setData).catch((e) => toast({ tone: "error", title: t(e.message) }));
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [status]);
  const mark = async (c, st) => { try { await setClaim(c.id, st); load(); } catch (e) { toast({ tone: "error", title: t(e.message) }); } };
  const code = (id) => stores.find((s) => s.id === id)?.code || "…";
  return (
    <Section title={t("adm.pos.claims.title")} subtitle={t("adm.pos.claims.owed", { v: money(data.owed, "usd", lang) })}
      actions={<FormRow label={t("adm.pos.sales.status")} className="pos-cfg-f">
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          {["pending", "submitted", "paid", "rejected"].map((s) => <option key={s} value={s}>{t(`adm.pos.claims.status.${s}`)}</option>)}
        </select>
      </FormRow>}>
      <table className="adm-table responsive">
        <thead><tr><th>{t("adm.pos.store")}</th><th>{t("adm.pos.claims.payer")}</th><th>{t("adm.pos.claims.member")}</th><th>{t("adm.pos.claims.covered")}</th><th /></tr></thead>
        <tbody>
          {data.claims.map((c) => (
            <tr key={c.id}>
              <td data-label={t("adm.pos.store")}>{code(c.establishment_id)}</td>
              <td data-label={t("adm.pos.claims.payer")}>{c.payer_name}</td>
              <td data-label={t("adm.pos.claims.member")}>{c.member_id || "—"}{c.authorization_no ? ` · ${c.authorization_no}` : ""}</td>
              <td data-label={t("adm.pos.claims.covered")}>{money(c.covered, "usd", lang)}</td>
              <td>
                {(c.status === "pending" || c.status === "submitted") && (
                  <span className="pos-actions">
                    <button type="button" className="btn-xs primary" onClick={() => mark(c, "paid")}>{t("adm.pos.claims.paid")}</button>
                    <ActionMenu label={t("adm.f7.moreActions")} items={[
                      c.status === "pending" && { key: "submit", icon: "upload", label: t("adm.pos.claims.submit"), onSelect: () => mark(c, "submitted") },
                      { key: "reject", icon: "close", label: t("adm.pos.claims.reject"), tone: "danger", onSelect: () => mark(c, "rejected") },
                    ]} />
                  </span>
                )}
              </td>
            </tr>
          ))}
          {data.claims.length === 0 && <tr><td colSpan="5" className="full"><div className="adm-nodata">{t("adm.pos.claims.empty")}</div></td></tr>}
        </tbody>
      </table>
    </Section>
  );
}

/**
 * Pantalla de pestaña `posconfig` (Punto de venta). Sin props. El contexto, los datos y las reglas están en la
 * cabecera de este archivo.
 */
export default function PosConfig() {
  const { t } = useLang();
  const [ctx, setCtx] = useState(null);
  const [n, setN] = useState(0);
  const [tab, setTab] = useState(null);
  // F9: si el contexto no llega, se muestra el error con «Reintentar» (antes: «Cargando pedidos…» para siempre).
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); posContext().then(setCtx).catch(() => { setCtx(null); setFailed(true); }); }, [n]);
  if (!ctx) return <div className="adm-section">{failed ? <ErrorState onRetry={() => setN((k) => k + 1)} /> : <Skeleton kind="kpi" count={3} />}</div>;
  const admin = ctx.is_admin;
  const manager = ctx.role === "manager";
  const payments = admin || (ctx.privileges || []).includes("payments.manage");
  // F11 · menos desplazamiento: cuatro pestañas (antes siete bloques apilados, 2.7 ventanas). Cada una sale solo a quien ya veía ese bloque.
  // Las visitadas siguen montadas (no se pierde lo escrito) y las lecturas de una pestaña (formas de pago, límites, recargos, aseguradoras)
  // se piden al abrirla por primera vez.
  const items = [
    (admin || manager) && { key: "terminals", label: t("adm.pos.cfg.terminals") },
    payments && { key: "methods", label: t("adm.pos.cfg.methods") },
    admin && { key: "limits", label: t("adm.f11.sc.pos.limits") },
    (admin || manager) && { key: "claims", label: t("adm.pos.claims.title") },
  ].filter(Boolean);
  const cur = items.some((x) => x.key === tab) ? tab : items[0]?.key;
  return (
    <div className="adm-section pos">
      <PageHeader title={t("adm.tab.posconfig")} subtitle={t("adm.f7.pos.subtitle")} />
      {items.length > 1 && <Tabs idBase="posconfig" items={items} value={cur} onChange={setTab} ariaLabel={t("adm.tab.posconfig")} />}
      {(admin || manager) && <TabPanel idBase="posconfig" value="terminals" current={cur} keep><Terminals ctx={ctx} onChanged={() => setN((x) => x + 1)} /></TabPanel>}
      {/* Las tiendas donde se acepta solo las cambia quien las ve todas: con el
          privilegio solo se ven las propias y se quitaría sin querer de las demás. */}
      {payments && <TabPanel idBase="posconfig" value="methods" current={cur} keep><Methods stores={ctx.stores} canEditStores={admin} /></TabPanel>}
      {admin && <TabPanel idBase="posconfig" value="limits" current={cur} keep><Limits /><RxUseConfig /><LabSurcharges /></TabPanel>}
      {(admin || manager) && <TabPanel idBase="posconfig" value="claims" current={cur} keep><Claims stores={ctx.stores} /></TabPanel>}
    </div>
  );
}
