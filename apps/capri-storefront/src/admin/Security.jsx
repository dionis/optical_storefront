// Dónde se usa: pestaña Seguridad de /admin — checklist de seguridad y configuración del backend (GET /admin/security-status).
//
// F8 (6-dic-2026): solo cambia la presentación (PageHeader, Section por bloque, Badge «En orden / Falta» en cada punto, «Volver a
// comprobar» en un menú «⋯»). NO cambia ninguna llamada: lectura GET /admin/security-status; la «Zona de peligro» conserva su informe previo,
// la frase exacta «BORRAR PEDIDOS» y el POST /admin/maintenance/purge-orders con el mismo cuerpo. Nunca se muestra un valor secreto: el
// servidor solo responde pasa/no pasa. docs-panel/ADMINISTRACION.md.
// F11 (6-dic-2026): cada grupo es una sección plegable (abierta solo si tiene puntos por resolver, recordada por persona; la cifra «En orden / Faltan n»
//      queda en la cabecera plegada) y la zona de peligro empieza cerrada: 2.6 ventanas → ≈1. Todos los puntos siguen a un clic.
// F11b (6-dic-2026): los grupos van en dos columnas desde 1200 px (`.f8-sec-cols`), las tres cifras de arriba en una fila baja y sin el aire doble
//      entre secciones (f9-pulido.css § F11b): a 1440 px de 2,07 a ≈1,2 ventanas con los mismos puntos y los mismos textos.
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// Pantalla: pestaña `security` (Seguridad) · grupo Administración · dueño y superadmin
// Lee: GET /admin/security-status (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Escribe: POST /admin/maintenance/purge-orders (toda escritura invalida la caché por prefijo)
// Usa: adminApi.js, adminAuth.js, adminOrders.js, icons.jsx, ui/index.js, components/Feedback.jsx,
//      i18n/LanguageContext.jsx
// Estilos: admin-f8.css
// Lo usan: AdminDashboard.jsx
// Regla: Nunca muestra un secreto: el servidor solo dice pasa/no pasa. La zona de peligro exige informe previo y la
//        frase exacta `BORRAR PEDIDOS`.
import { useEffect, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { isDemoLogin } from "./adminAuth.js";
import { adminFetch } from "./adminApi.js";
import { shortDate } from "./adminOrders.js";
import { ActionMenu, Badge, ErrorState, PageHeader, Section, Skeleton } from "./ui/index.js";
import "./admin-f8.css";

/** Frase exacta que exige el servidor (POST /admin/maintenance/purge-orders). */
const PURGE_PHRASE = "BORRAR PEDIDOS";

/**
 * ZONA DE PELIGRO — puesta a cero de pedidos (base de datos + bucket privado +
 * hoja de Google). Pensada para dejar atrás los pedidos de desarrollo justo
 * antes de la primera venta real. El servidor exige la frase exacta; aquí
 * además se enseña primero el informe (qué se va a borrar) y el botón solo se
 * activa con la frase escrita. Configuración, catálogo y clientes no se tocan.
 */
function DangerZone({ t, lang, demo }) {
  const { toast } = useFeedback();
  const [report, setReport] = useState(null);
  const [state, setState] = useState("idle"); // idle | loading | ready | running | done | error
  const [phrase, setPhrase] = useState("");
  const [result, setResult] = useState(null);

  const preview = () => {
    setState("loading");
    adminFetch("/admin/maintenance/purge-orders")
      .then((r) => { setReport(r); setState("ready"); })
      .catch(() => setState("error"));
  };
  const run = async () => {
    if (phrase.trim() !== PURGE_PHRASE || state === "running") return;
    setState("running");
    try {
      const r = await adminFetch("/admin/maintenance/purge-orders", { method: "POST", body: { confirm: PURGE_PHRASE } });
      setResult(r);
      setState("done");
      toast({ tone: "success", title: t("adm.sec.purge.done", { n: r.total_rows }) });
    } catch (err) {
      setState("error");
      toast({ tone: "error", title: t(err.message) });
    }
  };

  return (
    <Section title={t("adm.sec.purge.title")} subtitle={t("adm.sec.purge.intro")} icon="alert" className="adm-danger f8-danger" collapsible defaultOpen={false} rememberAs="security.danger">
      {state === "idle" && <button className="btn-sm" disabled={demo} onClick={preview}>{t("adm.sec.purge.preview")}</button>}
      {state === "loading" && <div className="adm-src-note loading">{t("adm.ord.loading")}</div>}
      {state === "error" && <div className="adm-demo-banner">{t("adm.err.security.purgeFailed")}</div>}
      {(state === "ready" || state === "running") && report && (
        <>
          <ul className="adm-sec-list">
            <li className="fail"><span className="adm-sec-mark" aria-hidden="true"><Icon name="alert" size={15} /></span><span className="adm-sec-main"><b>{t("adm.sec.purge.rows", { n: report.total_rows })}</b>
              <small className="muted">{report.tables.filter((x) => x.rows > 0).map((x) => `${x.table}: ${x.rows}`).join(" · ") || "—"}</small></span></li>
            <li className="fail"><span className="adm-sec-mark" aria-hidden="true"><Icon name="alert" size={15} /></span><span className="adm-sec-main"><b>{t("adm.sec.purge.files", { n: report.private_files })}</b></span></li>
            <li><span className="adm-sec-mark" aria-hidden="true"><Icon name="check" size={15} /></span><span className="adm-sec-main"><b>{t("adm.sec.purge.keeps")}</b></span></li>
          </ul>
          <label className="adm-sec-phrase">
            {t("adm.sec.purge.type", { phrase: PURGE_PHRASE })}
            <input value={phrase} onChange={(e) => setPhrase(e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
          <button className="btn-sm warn" disabled={phrase.trim() !== PURGE_PHRASE || state === "running"} onClick={run}>
            {state === "running" ? "…" : t("adm.sec.purge.run")}
          </button>
        </>
      )}
      {state === "done" && result && (
        <div className="adm-sec-done">
          <b>{t("adm.sec.purge.done", { n: result.total_rows })}</b>
          <small className="muted">
            {t("adm.sec.purge.doneDetail", { files: result.private_files_deleted ?? 0, sheet: result.sheet ? `${result.sheet.orders} / ${result.sheet.history}` : (result.sheet_error || "—") })}
            {" · "}{shortDate(new Date().toISOString(), lang)}
          </small>
        </div>
      )}
    </Section>
  );
}

/**
 * SEGURIDAD — lo que el dueño necesita saber sin leer logs.
 *
 * El backend evalúa cada punto (secretos fuertes, orígenes solo https, Stripe
 * en vivo o en pruebas, webhook, proveedores de correo/SMS, hoja, OCR…) y
 * responde pasa/no pasa. Nunca viaja un valor: solo si está en orden. La
 * pestaña pinta cada punto con su etiqueta y, si falla, cómo arreglarlo.
 *
 * Las claves de los puntos (`checks[].key`) son el contrato con el servidor;
 * la etiqueta y la ayuda salen del diccionario (`adm.sec.k.*` / `adm.sec.h.*`),
 * así que un punto nuevo sin traducción se ve como su clave, no como un fallo.
 */
const GROUPS = [
  ["secrets", (k) => k.startsWith("secret.") || k.startsWith("storage.")],
  // `db.` (migrations applied at boot) lives with the server's access checks:
  // without a matcher the row was silently dropped and a failed migration
  // never showed up here.
  ["access", (k) => k.startsWith("auth.") || k.startsWith("cors.") || k.startsWith("urls.") || k.startsWith("node_env.") || k.startsWith("security.") || k.startsWith("db.") || k.startsWith("owner.")],
  ["payments", (k) => k.startsWith("payments.")],
  ["services", (k) => k.startsWith("notifications.") || k.startsWith("sheet.") || k.startsWith("ocr.")],
  // Perfil, dueño explícito y puesta en marcha (multi-óptica): salen de la base de datos.
  ["tenant", (k) => k.startsWith("tenant.")],
  // La tienda online sobre este mismo backend (lib/web-channel.ts): dominios, marca, clave, cobro, envío y último pedido.
  ["web", (k) => k.startsWith("web.")],
];

/**
 * Pantalla de pestaña `security` (Seguridad). Sin props. El contexto, los datos y las reglas están en la
 * cabecera de este archivo.
 */
export default function Security() {
  const { t, lang } = useLang();
  const demo = isDemoLogin();
  const [audit, setAudit] = useState(null);
  const [state, setState] = useState(demo ? "demo" : "loading");

  const load = () => {
    if (demo) return;
    setState("loading");
    adminFetch("/admin/security-status")
      .then((r) => { setAudit(r); setState("ok"); })
      .catch(() => setState("error"));
  };
  useEffect(load, [demo]);

  const label = (key) => {
    const s = t(`adm.sec.k.${key}`);
    return s === `adm.sec.k.${key}` ? key : s;
  };
  const hint = (key) => {
    const s = t(`adm.sec.h.${key}`);
    return s === `adm.sec.h.${key}` ? "" : s;
  };

  return (
    <div className="adm-section f8-page">
      <PageHeader
        title={t("adm.sec.title")}
        subtitle={t("adm.sec.intro")}
        actions={state === "ok" ? <ActionMenu label={t("adm.f8.moreActions")} items={[{ key: "refresh", icon: "refresh", label: t("adm.sec.refresh"), onSelect: load }]} /> : null}
      />
      {demo && <div className="adm-demo-banner">{t("adm.sec.demoNote")}</div>}
      {state === "error" && <ErrorState error={t("adm.err.security.loadFailed")} onRetry={load} />}
      {state === "loading" && <Skeleton kind="row" rows={4} />}

      {audit && (
        <>
          <div className="adm-kpis">
            <div className={`adm-card adm-sec-kpi ${audit.failing ? "warn" : "ok"}`}>
              <small>{t("adm.sec.summary")}</small>
              <b>{audit.failing ? t("adm.sec.failing", { n: audit.failing }) : t("adm.sec.allOk")}</b>
            </div>
            <div className="adm-card adm-sec-kpi">
              <small>{t("adm.sec.checked")}</small>
              <b>{shortDate(audit.checked_at, lang)}</b>
            </div>
            <div className={`adm-card adm-sec-kpi ${audit.strict_mode ? "ok" : ""}`}>
              <small>{t("adm.sec.strict")}</small>
              <b>{audit.strict_mode ? t("adm.sec.on") : t("adm.sec.off")}</b>
            </div>
          </div>

          <div className="f8-sec-cols">
          {GROUPS.map(([group, match]) => {
            const items = audit.checks.filter((c) => match(c.key));
            if (!items.length) return null;
            const bad = items.filter((c) => !c.ok).length;
            return (
              <Section
                key={group}
                collapsible defaultOpen={bad > 0} rememberAs={`security.${group}`}
                title={t(`adm.sec.g.${group}`)}
                summary={<Badge tone={bad ? "bad" : "ok"} icon={bad ? "alert" : "check"}>{bad ? t("adm.sec.failing", { n: bad }) : t("adm.sec.allOk")}</Badge>}
              >
                <ul className="f8-checks">
                  {items.map((c) => (
                    <li key={c.key} className={c.ok ? "ok" : "fail"}>
                      <Badge tone={c.ok ? "ok" : "bad"} icon={c.ok ? "check" : "close"}>{t(c.ok ? "adm.f8.status.ok" : "adm.f8.status.todo")}</Badge>
                      <span className="f8-checks-main">
                        <b>{label(c.key)}</b>
                        {c.detail ? <small className="muted"> · {c.key === "web.last_order" && c.detail === "0" ? t("adm.sec.web.noOrders") : c.detail}</small> : null}
                        {!c.ok && hint(c.key) ? <details className="f8-fix"><summary>{t("adm.sec.fixHow")}</summary><small className="f8-hint">{hint(c.key)}</small></details> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </Section>
            );
          })}
          </div>

          <DangerZone t={t} lang={lang} demo={demo} />
        </>
      )}
    </div>
  );
}
