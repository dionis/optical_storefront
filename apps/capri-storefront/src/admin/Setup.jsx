// Dónde se usa: /admin → Administración → «Configuración de la óptica» (tab=setup).
// «Primeros pasos» del dueño (lista que calcula el servidor, GET /admin/tenant/setup) y el perfil de la óptica (contacto, redes y recogida en
// tienda, POST /admin/tenant). docs/MULTI-TENANT-TECNICO.md §7.1 y §7.3.
//
// F8 (6-dic-2026): patrón común de configuración (docs-panel/ADMINISTRACION.md).
//   PageHeader (acción secundaria «Actualizar» en un menú «⋯») → Section «Primeros pasos» (cada paso con su insignia y su salto) →
//   Section «Perfil» (campos con etiqueta visible y ayuda corta, UN botón «Guardar perfil» con estado) → Marca (BrandEditor).
//   Por qué un solo botón de guardar en el perfil: contacto, redes y recogida son UNA sola escritura (`POST /admin/tenant` con el perfil entero);
//   partirla en botones por bloque cambiaría el cuerpo que viaja al servidor. Las llamadas, los cuerpos y la confirmación de «Dar por terminada
//   la puesta en marcha» son EXACTAMENTE los de antes.
// F11 (6-dic-2026): tres pestañas (Primeros pasos · Perfil · Marca) y «Guardar perfil» en una barra de acciones pegada abajo (`ActionBar`).
//   La Marca (BrandEditor) no pide sus datos hasta que se abre su pestaña (lectura aplazada, documentada en INFORME-F11.md).
// ── Mapa del módulo (FD · 6-dic-2026 · F11) ──
// Pantalla: pestaña `setup` (Configuración de la óptica) · grupo Administración · dueño y superadmin
// Lee: GET /admin/tenant, /admin/tenant/setup (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Escribe: POST /admin/tenant (toda escritura invalida la caché por prefijo)
// Usa: BrandEditor.jsx, adminAuth.js, adminOrders.js, adminTenant.js, ui/SaveButton.jsx, ui/index.js (ActionBar, Tabs),
//      components/Feedback.jsx, i18n/LanguageContext.jsx
// Estilos: admin-f8.css, setup.css
// Lo usan: AdminDashboard.jsx
import { useEffect, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { isDemoLogin } from "./adminAuth.js";
import { shortDate } from "./adminOrders.js";
import { fetchSetup, fetchTenantProfile, saveTenantProfile, SOCIAL_NETWORKS } from "./adminTenant.js";
import BrandEditor from "./BrandEditor.jsx";
import { ActionBar, ActionMenu, Badge, ErrorState, FormRow, PageHeader, Section, Skeleton, TabPanel, Tabs } from "./ui/index.js";
import SaveButton, { useSaveStatus } from "./ui/SaveButton.jsx";
import "./setup.css";
import "./admin-f8.css";

const PICKUP_LANGS = ["es", "en"];

const emptyForm = {
  display_name: "", legal_name: "", support_phone: "", whatsapp: "",
  social: {}, pickup_enabled: false, pickup_name: "", pickup_address: "", pickup_hours: {}, pickup_maps: "",
};

function formFrom(profile) {
  const p = profile || {};
  return {
    display_name: p.display_name || "",
    legal_name: p.legal_name || "",
    support_phone: p.support_phone || "",
    whatsapp: p.whatsapp || "",
    social: { ...(p.social || {}) },
    pickup_enabled: Boolean(p.pickup?.enabled),
    pickup_name: p.pickup?.name || "",
    pickup_address: p.pickup?.address || "",
    pickup_hours: { ...(p.pickup?.hours || {}) },
    pickup_maps: p.pickup?.maps_url || "",
  };
}

function patchFrom(f) {
  return {
    display_name: f.display_name,
    legal_name: f.legal_name,
    support_phone: f.support_phone,
    whatsapp: f.whatsapp,
    social: f.social,
    // Guardar el perfil decide la recogida: ofrecida (con dirección) o no.
    pickup: {
      enabled: f.pickup_enabled,
      name: f.pickup_name,
      address: f.pickup_address,
      hours: f.pickup_hours,
      maps_url: f.pickup_maps,
    },
  };
}

/**
 * Pantalla de pestaña `setup` (Configuración de la óptica). Props: go, onChanged. El contexto, los datos y las
 * reglas están en la cabecera de este archivo.
 */
export default function Setup({ go, onChanged }) {
  const { t, lang } = useLang();
  const { toast, confirm } = useFeedback();
  const demo = isDemoLogin();
  const [setup, setSetup] = useState(null);
  const [effective, setEffective] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [state, setState] = useState(demo ? "demo" : "loading");
  const [busy, setBusy] = useState(false);
  const [badField, setBadField] = useState(null);
  const sv = useSaveStatus();

  const load = () => {
    if (demo) return;
    setState((s) => (s === "ok" ? s : "loading"));
    Promise.all([fetchSetup(), fetchTenantProfile()])
      .then(([s, p]) => {
        setSetup(s);
        setEffective(p.effective || null);
        setForm(formFrom(p.profile));
        setState("ok");
        onChanged?.(s);
      })
      .catch(() => setState((s) => (s === "ok" ? s : "error")));
  };
  useEffect(load, [demo]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => { sv.reset(); setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value })); };
  const setSocial = (n) => (e) => { sv.reset(); setForm((f) => ({ ...f, social: { ...f.social, [n]: e.target.value } })); };
  const setHours = (l) => (e) => { sv.reset(); setForm((f) => ({ ...f, pickup_hours: { ...f.pickup_hours, [l]: e.target.value } })); };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setBadField(null); sv.begin();
    try {
      await saveTenantProfile(patchFrom(form));
      toast({ tone: "success", title: t("adm.setup.saved") });
      sv.done();
      load();
    } catch (err) {
      setBadField(err.field || null);
      sv.fail();
      toast({ tone: "error", title: t(err.message), message: err.field ? t("adm.setup.badField", { field: err.field }) : undefined });
    } finally {
      setBusy(false);
    }
  };

  const finish = async (done) => {
    if (done && setup?.pending) {
      const ok = await confirm({
        title: t("adm.setup.finishPendingTitle"),
        message: t("adm.setup.finishPendingBody", { n: setup.pending }),
        confirmLabel: t("adm.setup.finish"),
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await saveTenantProfile({ setup_completed: done });
      toast({ tone: "success", title: t(done ? "adm.setup.finished" : "adm.setup.reopened") });
      load();
    } catch (err) {
      toast({ tone: "error", title: t(err.message) });
    } finally {
      setBusy(false);
    }
  };

  // F11 · menos desplazamiento: tres pestañas (Primeros pasos · Perfil · Marca) en vez de tres bloques apilados (2.2 ventanas → 1). Empieza en
  // «Primeros pasos» mientras queden pasos y, si no, en el perfil; lo que la persona elige manda. Las pestañas visitadas siguen montadas
  // (no se pierde lo escrito) y la Marca no pide sus datos hasta que se abre.
  const [pickedTab, setPickedTab] = useState(null);
  const tabNow = pickedTab || (setup && setup.pending > 0 && !setup.completed_at ? "steps" : "profile");
  const tabItems = [
    { key: "steps", label: t("adm.setup.stepsTitle"), count: setup && setup.pending > 0 && !setup.completed_at ? setup.pending : undefined },
    { key: "profile", label: t("adm.setup.profileTitle") },
    { key: "brand", label: t("adm.brand.title") },
  ];

  // Un campo que el servidor rechazó: el mensaje va bajo ese campo (antes solo se pintaba el borde).
  const bad = (name) => (badField === name ? t("adm.setup.badField", { field: name }) : undefined);

  return (
    <div className="adm-section adm-setup f8-page">
      <PageHeader
        title={t("adm.tab.setup")}
        subtitle={t("adm.f8.setup.subtitle")}
        actions={state === "ok" ? <ActionMenu label={t("adm.f8.moreActions")} items={[{ key: "refresh", icon: "refresh", label: t("adm.sec.refresh"), onSelect: load }]} /> : null}
      />
      {demo && <div className="adm-demo-banner">{t("adm.setup.demoNote")}</div>}
      {state === "error" && <ErrorState error={t("adm.err.tenant.load_failed")} onRetry={load} />}
      {state === "loading" && <Skeleton kind="row" rows={5} />}

      {state === "ok" && <Tabs idBase="setup" items={tabItems} value={tabNow} onChange={setPickedTab} ariaLabel={t("adm.tab.setup")} />}

      {setup && (
        <TabPanel idBase="setup" value="steps" current={tabNow} keep>
        <Section
          title={t("adm.setup.stepsTitle")}
          subtitle={t("adm.setup.intro")}
          icon="checkCircle"
          summary={setup.completed_at
            ? <Badge tone="ok" icon="checkCircle">{t("adm.setup.completedOn", { date: shortDate(setup.completed_at, lang) })}</Badge>
            : <Badge tone={setup.pending ? "warn" : "ok"}>{setup.pending ? t("adm.setup.pending", { n: setup.pending }) : t("adm.setup.allDone")}</Badge>}
        >
          <ul className="f8-checks">
            {setup.steps.map((s) => (
              <li key={s.key} className={s.ok === true ? "ok" : s.ok === false ? "fail" : "unknown"}>
                <Badge tone={s.ok === true ? "ok" : s.ok === false ? "bad" : "neutral"} icon={s.ok === true ? "check" : s.ok === false ? "close" : "info"}>
                  {t(s.ok === true ? "adm.f8.status.ok" : s.ok === false ? "adm.f8.status.todo" : "adm.f8.status.unknown")}
                </Badge>
                <span className="f8-checks-main">
                  <b>{t(`adm.setup.step.${s.key}`)}</b>
                  {s.detail ? <small className="muted"> · {s.detail}</small> : null}
                  {s.ok === false && <small className="f8-hint">{t(`adm.setup.hint.${s.key}`)}</small>}
                  {s.ok === null && <small className="f8-hint">{t("adm.setup.unknown")}</small>}
                </span>
                {s.ok !== true && s.tab !== "setup" && (
                  <button type="button" className="ux-btn" onClick={() => go?.(s.tab)}>{t("adm.setup.go")}</button>
                )}
              </li>
            ))}
          </ul>
          <div className="f8-foot">
            {setup.completed_at
              ? <button type="button" className="ux-btn" disabled={busy} onClick={() => finish(false)}>{t("adm.setup.reopen")}</button>
              : <button type="button" className="ux-btn primary" disabled={busy} onClick={() => finish(true)}>{t("adm.setup.finish")}</button>}
          </div>
        </Section>
        </TabPanel>
      )}

      {state === "ok" && (
        <TabPanel idBase="setup" value="profile" current={tabNow} keep>
        <form onSubmit={save} noValidate={false}>
          <Section title={t("adm.setup.profileTitle")} subtitle={t("adm.setup.profileSub", { name: effective?.name || "" })} icon="store">
            <h4 className="f8-h4">{t("adm.f8.setup.g.contact")}</h4>
            <div className="ux-form-grid f8-grid">
              <FormRow label={t("adm.setup.f.display_name")} hint={t("adm.f8.setup.h.display_name")} error={bad("display_name")}>
                <input className="ux-input" value={form.display_name} maxLength={80} placeholder={effective?.name || ""} onChange={set("display_name")} />
              </FormRow>
              <FormRow label={t("adm.setup.f.legal_name")} hint={t("adm.f8.setup.h.legal_name")} error={bad("legal_name")}>
                <input className="ux-input" value={form.legal_name} maxLength={160} onChange={set("legal_name")} />
              </FormRow>
              <FormRow label={t("adm.setup.f.support_phone")} hint={t("adm.f8.setup.h.support_phone")} error={bad("support_phone")}>
                <input className="ux-input" type="tel" value={form.support_phone} placeholder="+1 713 555 0100" onChange={set("support_phone")} />
              </FormRow>
              <FormRow label={t("adm.setup.f.whatsapp")} hint={t("adm.f8.setup.h.whatsapp")} error={bad("whatsapp")}>
                <input className="ux-input" type="tel" value={form.whatsapp} placeholder="+1 713 555 0100" onChange={set("whatsapp")} />
              </FormRow>
            </div>

            <h4 className="f8-h4">{t("adm.setup.socialTitle")}</h4>
            <p className="f8-help">{t("adm.f8.setup.h.social")}</p>
            <div className="ux-form-grid f8-grid">
              {SOCIAL_NETWORKS.map((n) => (
                <FormRow key={n} label={t(`adm.setup.net.${n}`)} error={bad(`social.${n}`)}>
                  <input className="ux-input" type="url" value={form.social[n] || ""} placeholder="https://" onChange={setSocial(n)} />
                </FormRow>
              ))}
            </div>

            <h4 className="f8-h4">{t("adm.setup.pickupTitle")}</h4>
            <label className="f8-check">
              <input type="checkbox" checked={form.pickup_enabled} onChange={set("pickup_enabled")} /> {t("adm.setup.f.pickup_enabled")}
            </label>
            {form.pickup_enabled && (
              <div className="ux-form-grid f8-grid">
                <FormRow label={t("adm.setup.f.pickup_name")} error={bad("pickup.name")}>
                  <input className="ux-input" value={form.pickup_name} maxLength={80} onChange={set("pickup_name")} />
                </FormRow>
                <FormRow label={t("adm.setup.f.pickup_address")} hint={t("adm.f8.setup.h.pickup_address")} error={bad("pickup.address")} required>
                  <input className="ux-input" value={form.pickup_address} maxLength={200} onChange={set("pickup_address")} />
                </FormRow>
                {PICKUP_LANGS.map((l) => (
                  <FormRow key={l} label={t(`adm.setup.f.pickup_hours_${l}`)} error={bad(`pickup.hours.${l}`)}>
                    <input className="ux-input" value={form.pickup_hours[l] || ""} maxLength={120} onChange={setHours(l)} />
                  </FormRow>
                ))}
                <FormRow label={t("adm.setup.f.pickup_maps")} error={bad("pickup.maps_url")}>
                  <input className="ux-input" type="url" value={form.pickup_maps} placeholder="https://maps.google.com/…" onChange={set("pickup_maps")} />
                </FormRow>
              </div>
            )}

          </Section>
          {/* F11: «Guardar perfil» pegado abajo: siempre a la vista, sin bajar hasta el final del formulario. */}
          <ActionBar label={t("adm.setup.profileTitle")}>
            <SaveButton status={sv.status} disabled={busy}>{t("adm.setup.save")}</SaveButton>
          </ActionBar>
        </form>
        </TabPanel>
      )}

      {state === "ok" && <TabPanel idBase="setup" value="brand" current={tabNow} keep><BrandEditor /></TabPanel>}
    </div>
  );
}
