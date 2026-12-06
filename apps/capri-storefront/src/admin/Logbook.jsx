// Dónde se usa: /admin → Administración → «Bitácora» (tab=logbook; solo dueño y superadmin, como las dos pantallas que reúne).
// Una sola pantalla con dos vistas (pestañas, `?sub=`):
//   · «Cambios»      (sub=changes) = la antigua «Auditoría»: quién cambió precios, roles, privilegios, descuentos, anulaciones… (AuditLog.jsx).
//   · «Operaciones»  (sub=ops)     = el antiguo «Registro de operaciones»: cada escritura en la base de datos (OperationLog.jsx).
// Los enlaces y marcadores viejos siguen funcionando: `?tab=audit` → `?tab=logbook&sub=changes` y `?tab=oplog` → `?tab=logbook&sub=ops`
// (LEGACY_TABS en AdminDashboard.jsx; mapa en adminF8.js). Solo lectura: esta pantalla no escribe nada ni decide quién la ve (el menú y el
// servidor siguen exigiendo dueño o superadmin, igual que antes en /admin/audit y /admin/operation-log). docs-panel/ADMINISTRACION.md.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Pantalla: pestaña `logbook` (Bitácora) · grupo Administración · dueño y superadmin (`?tab=audit` y `?tab=oplog`
//           redirigen aquí)
// Datos: no llama a la API por su cuenta: recibe todo por props desde la pantalla que lo monta.
// Usa: AuditLog.jsx, OperationLog.jsx, adminF8.js, ui/index.js, i18n/LanguageContext.jsx
// Estilos: admin-f8.css
// Lo usan: AdminDashboard.jsx
// Regla: Solo lectura. `/admin/audit` y `/admin/operation-log` solo responden a dueño y superadmin.
import { useLang } from "../i18n/LanguageContext.jsx";
import { PageHeader, TabPanel, Tabs, useTabState } from "./ui/index.js";
import AuditLog from "./AuditLog.jsx";
import OperationLog from "./OperationLog.jsx";
import { logbookView } from "./adminF8.js";
import "./admin-f8.css";

/**
 * Pantalla de pestaña `logbook` (Bitácora). Props: me, sub. El contexto, los datos y las reglas están en la
 * cabecera de este archivo.
 */
export default function Logbook({ me, sub }) {
  const { t } = useLang();
  const items = [
    { key: "changes", label: t("adm.f8.log.tab.changes"), icon: "history" },
    { key: "ops", label: t("adm.f8.log.tab.ops"), icon: "database" },
  ];
  const tab = useTabState(items, { defaultValue: logbookView(sub) });
  return (
    <div className="adm-section f8-page">
      <PageHeader title={t("adm.tab.logbook")} subtitle={t("adm.f8.log.subtitle")} />
      <Tabs items={items} value={tab.value} onChange={tab.set} idBase="logbook" ariaLabel={t("adm.tab.logbook")} />
      <TabPanel idBase="logbook" value="changes" current={tab.value}><AuditLog me={me} embedded /></TabPanel>
      <TabPanel idBase="logbook" value="ops" current={tab.value}><OperationLog me={me} embedded /></TabPanel>
    </div>
  );
}
