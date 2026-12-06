// Dónde se usa: pestaña Equipo de /admin — alta de usuarios con contraseña temporal de un solo primer uso y su rol; el dueño no puede eliminarse ni cambiar de rol.
//
// F8 (6-dic-2026): rediseño de la presentación, sin tocar reglas ni llamadas.
//   · Lista = <DataTable> (en el teléfono, tarjetas): persona, rol (<Badge>), tiendas / ficha de vendedor, estado y «Editar».
//   · «Añadir persona» y «Editar» abren un <Drawer> (`ux-drawer`): el alta (mismos campos) o la ficha de esa persona (rol, tiendas, ficha de
//     vendedor, perfil) con sus acciones secundarias en un <ActionMenu> «⋯» (desactivar/reactivar, contraseña temporal, hacer dueño, cerrar
//     sesiones, eliminar).
//   · INTACTO: quién puede qué (`canEditRole`, `canRemove`, `canMakeOwner`, `grantable`), cada confirmación (eliminar, desactivar, cerrar
//     sesiones) y cada llamada a adminTeam.js con su mismo cuerpo. Rol y tiendas se siguen guardando al elegir (sin botón nuevo ni confirmación
//     nueva). Las contraseñas temporales siguen siendo campos de texto como antes (diseño previo: la persona la recibe del dueño), nunca se
//     precargan ni se muestran. docs-panel/ADMINISTRACION.md.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// F11 · 0: Desactivar/Reactivar cambia la fila al instante tras confirmar; si falla vuelve y ofrece «Reintentar».
// Pantalla: pestaña `team` (Equipo) · grupo Administración · dueño y superadmin
// Lee: GET /admin/establishments, /admin/pos/terminals, /admin/sellers, /admin/team (rutas detectadas en el código; las
//      de lectura pasan por useAdminQuery/adminCache)
// Escribe: DELETE /admin/team/:id, DELETE /admin/team/:id/sessions, POST /admin/team, POST /admin/team/:id/owner, POST
//          /admin/team/:id/password, POST /admin/team/:id/role, POST /admin/team/:id/status, POST /admin/team/:id/stores
//          (toda escritura invalida la caché por prefijo)
// Usa: DataTable.jsx, StaffAvatar.jsx, StaffProfile.jsx, adminAuth.js, adminOrders.js, adminSellers.js, adminStores.js,
//      adminTeam.js, finance/useDefaultCommission.js y 8 más
// Estilos: admin-f8.css
// Lo usan: AdminDashboard.jsx
// Regla: Reglas de roles intactas: canEditRole, canRemove, canMakeOwner y grantable (solo el dueño concede superadmin).
//        Eliminar, desactivar y cerrar sesiones piden confirmación.
import { useEffect, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { isDemoLogin } from "./adminAuth.js";
import { shortDate } from "./adminOrders.js";
import { fetchTeam, createAdmin, deleteAdmin, setActive, setRole, setStores, ASSIGNABLE_ROLES, roleKey, resetPassword, signOutEverywhere, transferOwner } from "./adminTeam.js";
import { fetchStores } from "./adminStores.js";
import { fetchSellers } from "./adminSellers.js";
import { listTerminals } from "./posApi.js";
import StaffProfile, { PhotoUpload } from "./StaffProfile.jsx";
import StaffAvatar from "./StaffAvatar.jsx";
import useDefaultCommission from "./finance/useDefaultCommission.js";
import FieldError from "../components/FieldError.jsx";
import { emailProblem, LIMITS, nameProblem, typedEmail } from "../data/fieldRules.js";
import PasswordInput from "../components/PasswordInput.jsx";
import DataTable from "./DataTable.jsx";
import { ActionMenu, Badge, Drawer, ErrorState, FormRow, PageHeader, Section, useToastRetry } from "./ui/index.js";
import "./admin-f8.css";

const isAdminRole = (role) => role === "owner" || role === "superadmin";

/**
 * Ficha de vendedor de un usuario con rol VENDEDOR: una existente (activa y
 * libre) o una nueva con tienda y su único punto de venta. El servidor aplica
 * la misma regla (lib/seller-link.ts); aquí solo se evita el viaje.
 */
// commission_pct "" = la comisión por defecto del dueño: el servidor la aplica (lib/seller-link.ts).
const EMPTY_LINK = { mode: "existing", seller_id: "", establishment_id: "", terminal_id: "", commission_pct: "" };
const linkMissing = (l) => (l.mode === "existing" ? !l.seller_id : !l.establishment_id || !l.terminal_id);
const linkPayload = (l) => (l.mode === "existing"
  ? { seller_id: l.seller_id }
  : { create: { establishment_id: l.establishment_id, terminal_id: l.terminal_id, ...(String(l.commission_pct).trim() === "" ? {} : { commission_pct: Number(l.commission_pct) || 0 }) } });

function SellerLinkFields({ value, onChange, userId = null, sellers, stores, terminals, disabled }) {
  const { t } = useLang();
  // Vacío = la comisión por defecto («Reglas y comisiones»); se enseña de marcador.
  const defaultPct = useDefaultCommission();
  const set = (patch) => onChange({ ...value, ...patch });
  const free = sellers.filter((s) => s.active && (!s.user_id || s.user_id === userId));
  const storeOf = (id) => stores.find((x) => x.id === id);
  const tillOf = (id) => terminals.find((x) => x.id === id);
  const activeStores = stores.filter((x) => x.is_active);
  const tills = terminals.filter((p) => p.establishment_id === value.establishment_id && p.is_active);
  const pickStore = (id) => {
    const own = terminals.filter((p) => p.establishment_id === id && p.is_active);
    set({ establishment_id: id, terminal_id: own.length === 1 ? own[0].id : "" });
  };
  return (
    <fieldset className="adm-team-seller" disabled={disabled}>
      <legend>{t("adm.team.seller.title")}</legend>
      <p className="adm-sub">{t("adm.team.seller.hint")}</p>
      <div className="adm-range">
        <button type="button" className={value.mode === "existing" ? "on" : ""} onClick={() => set({ mode: "existing" })}>{t("adm.team.seller.existing")}</button>
        <button type="button" className={value.mode === "new" ? "on" : ""} onClick={() => set({ mode: "new" })}>{t("adm.team.seller.new")}</button>
      </div>
      {value.mode === "existing" ? (
        <label className="adm-field">{t("adm.team.seller.pick")}
          <select className="adm-input" required value={value.seller_id} onChange={(e) => set({ seller_id: e.target.value })}>
            <option value="">{free.length ? t("adm.team.seller.pickPh") : t("adm.team.seller.noneFree")}</option>
            {free.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {s.name} — {storeOf(s.establishment_id)?.code || "?"} / {tillOf(s.terminal_id)?.code || "?"}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div className="adm-form-grid">
          <label className="adm-field">{t("adm.sel.store")} *
            <select className="adm-input" required value={value.establishment_id} onChange={(e) => pickStore(e.target.value)}>
              <option value="">{t("adm.sel.storeNone")}</option>
              {activeStores.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}
            </select>
          </label>
          <label className="adm-field">{t("adm.pos.terminal")} *
            <select className="adm-input" required disabled={!value.establishment_id} value={value.terminal_id} onChange={(e) => set({ terminal_id: e.target.value })}>
              <option value="">{value.establishment_id && !tills.length ? t("adm.sel.terminalNoneInStore") : t("adm.sel.terminalNone")}</option>
              {tills.map((p) => <option key={p.id} value={p.id}>{p.name ? `${p.code} · ${p.name}` : p.code}</option>)}
            </select>
          </label>
          <label className="adm-field">{t("adm.sel.commission")}
            <input className="adm-input" type="number" min="0" max="100" step="0.5" value={value.commission_pct} placeholder={defaultPct} onChange={(e) => set({ commission_pct: e.target.value })} />
          </label>
          <div className="adm-field">{t("adm.sel.code")}<span className="muted adm-code-ro">{t("adm.sel.codeAuto")}</span></div>
        </div>
      )}
    </fieldset>
  );
}

/** Lo que muestra la fila de un vendedor: su ficha (tienda / punto de venta) o el aviso de que no tiene. */
function SellerRecordTag({ member, stores, terminals }) {
  const { t } = useLang();
  const s = member.seller;
  if (!s) return <span className="adm-team-tag temp" title={t("adm.team.seller.missingHint")}><Icon name="alert" size={12} /> {t("adm.team.seller.missing")}</span>;
  const store = stores.find((x) => x.id === s.establishment_id);
  const till = terminals.find((x) => x.id === s.terminal_id);
  return (
    <span className={`adm-team-tag ${s.active ? "" : "temp"}`} title={t("adm.team.seller.recordTitle")}>
      <Icon name="store" size={12} /> {store?.code || "?"} / {till?.code || "?"}{s.active ? "" : ` · ${t("adm.sel.off")}`}
    </span>
  );
}

/**
 * Tiendas de una persona: "Todas" o una lista. Un desplegable con casillas; se
 * guarda al cerrar, no en cada clic, para no reescribir sus filas por casilla.
 */
function StorePicker({ member, stores, disabled, onSave }) {
  const { t } = useLang();
  const current = member.establishment_ids || [];
  const [picked, setPicked] = useState(current);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!open) setPicked(member.establishment_ids || []); }, [member.establishment_ids, open]);

  const active = stores.filter((s) => s.is_active || current.includes(s.id));
  const label = current.length === 0
    ? t("adm.team.storesAll")
    : current.map((id) => stores.find((s) => s.id === id)?.code || "?").join(", ");
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const close = () => {
    setOpen(false);
    const same = picked.length === current.length && picked.every((id) => current.includes(id));
    if (!same) onSave(picked);
  };

  return (
    <details className="adm-team-stores" open={open} onToggle={(e) => (e.currentTarget.open ? setOpen(true) : close())}>
      <summary className="adm-team-role" aria-label={t("adm.team.stores")} title={t("adm.team.stores")}>
        <Icon name="store" size={12} /> {label}
      </summary>
      <div className="adm-team-stores-menu">
        {active.length === 0 && <small className="muted">{t("adm.team.storesNone")}</small>}
        {active.map((s) => (
          <label key={s.id}>
            <input type="checkbox" disabled={disabled} checked={picked.includes(s.id)} onChange={() => toggle(s.id)} />
            <b>{s.code}</b> {s.name}
          </label>
        ))}
        <small className="muted">{t("adm.team.storesHint")}</small>
      </div>
    </details>
  );
}

/**
 * EQUIPO — personas que usan el panel y su rol.
 *  · El DUEÑO (el usuario más antiguo) lleva sello y NO tiene botón de borrar
 *    ni selector de rol: el sistema jamás se queda sin su administrador raíz.
 *  · Crear un usuario pide email + contraseña TEMPORAL abierta + rol: entra con
 *    ella UNA vez y el panel le exige poner la suya antes de ver nada (candado
 *    must_change_password, ver AdminPage).
 *  · Solo el dueño nombra o quita superadmins; nadie cambia su propio rol ni se
 *    borra a sí mismo. El panel solo ofrece lo que el backend aceptaría, pero la
 *    regla vive allí (lib/staff-roles.ts) y es la que manda.
 *  · DESACTIVAR (HU-04) es "eliminar sin perder el historial": la persona deja
 *    de entrar al instante (también con sesiones abiertas) y conserva rol y
 *    perfil hasta que se le reactive. Mismos vetos que Eliminar.
 */
export default function Team() {
  const { t, lang } = useLang();
  const { toast, confirm } = useFeedback();
  const failToast = useToastRetry();
  const demo = isDemoLogin();
  const [team, setTeam] = useState([]);
  const [meId, setMeId] = useState(null);
  const [state, setState] = useState(demo ? "demo" : "loading");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ email: "", password: "", firstName: "", lastName: "", role: "" });
  // Foto opcional del alta (data URL ya recortada a 256×256 por PhotoUpload).
  const [newPhoto, setNewPhoto] = useState(null);
  const [newLink, setNewLink] = useState(EMPTY_LINK);
  // Fila cuya ficha de vendedor se está eligiendo: { id, role, link }.
  const [linking, setLinking] = useState(null);
  const [sellers, setSellers] = useState([]);
  const [terminals, setTerminals] = useState([]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const myRole = team.find((m) => m.id === meId)?.role ?? null;
  const iAmOwner = myRole === "owner";
  const [pwFor, setPwFor] = useState(null);
  const [pwValue, setPwValue] = useState("");
  // Traspaso de la propiedad: fila abierta y la contraseña de quien lo hace.
  const [ownerFor, setOwnerFor] = useState(null);
  const [ownerPw, setOwnerPw] = useState("");
  // El dueño o un superadmin traspasa la propiedad, solo a otro superadmin activo (el servidor lo vuelve a comprobar).
  const canMakeOwner = (m) => (iAmOwner || myRole === "superadmin") && m.role === "superadmin" && !m.is_super && m.id !== meId && !m.is_disabled;
  // Roles que puedo dar: el superadmin solo puede darlo el dueño.
  const grantable = ASSIGNABLE_ROLES.filter((r) => iAmOwner || r !== "superadmin");
  const newRole = form.role || grantable[0];
  const canEditRole = (m) => !m.is_super && m.id !== meId && (iAmOwner || m.role !== "superadmin");

  const [stores, setStoreList] = useState([]);
  // Persona cuyo perfil está abierto bajo su fila.
  const [openProfile, setOpenProfile] = useState(null);
  // F8: cajón abierto: "new" (alta) · id de una persona (su ficha) · null.
  const [drawer, setDrawer] = useState(null);
  const closeDrawer = () => { setDrawer(null); setLinking(null); setPwFor(null); setPwValue(""); setOwnerFor(null); setOwnerPw(""); setOpenProfile(null); };

  const load = () => {
    if (demo) return;
    setState("loading");
    fetchTeam()
      .then((r) => { setTeam(r.team || []); setMeId(r.me || null); setState("ok"); })
      .catch(() => setState("error"));
    // Sin tiendas (o sin backend de tiendas aún) el selector simplemente no aparece.
    fetchStores().then((r) => setStoreList(r.establishments || [])).catch(() => setStoreList([]));
    fetchSellers().then((r) => setSellers(r.sellers || [])).catch(() => setSellers([]));
    listTerminals().then((r) => setTerminals(r.terminals || [])).catch(() => setTerminals([]));
  };
  useEffect(load, [demo]);

  const newProblems = { email: emailProblem(form.email, true), firstName: nameProblem(form.firstName), lastName: nameProblem(form.lastName) };
  const [showNew, setShowNew] = useState(false);
  const shownNew = (k) => (showNew || form[k] ? newProblems[k] : null);
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (Object.values(newProblems).some(Boolean)) { setShowNew(true); return; }
    setBusy(true);
    try {
      const r = await createAdmin({ ...form, role: newRole, seller: newRole === "seller" ? linkPayload(newLink) : undefined, photo: newPhoto });
      setTeam(r.team || []);
      setForm({ email: "", password: "", firstName: "", lastName: "", role: "" });
      setNewPhoto(null);
      setNewLink(EMPTY_LINK);
      setDrawer(null);
      fetchSellers().then((x) => setSellers(x.sellers || [])).catch(() => {});
      toast({ tone: "success", title: t(`adm.team.createdFor.${newRole}`), message: t("adm.team.createdSub") });
    } catch (err) {
      toast({ tone: "error", title: t(err.message) });
    } finally { setBusy(false); }
  };

  const remove = async (m) => {
    const ok = await confirm({
      tone: "danger",
      title: t("adm.team.deleteConfirm", { email: m.email, role: t(roleKey(m.role)) }),
      message: t("adm.team.deleteBody"),
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await deleteAdmin(m.id);
      setTeam(r.team || []);
      toast({ tone: "success", title: t("adm.team.deleted", { email: m.email }) });
    } catch (err) {
      toast({ tone: "error", title: t(err.message) });
    } finally { setBusy(false); }
  };

  // Quién puede eliminar o desactivar a una fila: nunca al dueño ni a uno mismo; a un superadmin solo el dueño.
  const canRemove = (m) => !m.is_super && m.id !== meId && (iAmOwner || m.role !== "superadmin");

  const toggleActive = async (m, again = false) => {
    const active = Boolean(m.is_disabled);
    if (!active && !again) {
      const ok = await confirm({
        tone: "danger",
        title: t("adm.team.deactivateConfirm", { email: m.email, role: t(roleKey(m.role)) }),
        message: t("adm.team.deactivateBody"),
        confirmLabel: t("adm.team.deactivate"),
      });
      if (!ok) return;
    }
    // F11 · 0.A: tras confirmar, la fila cambia en el mismo fotograma («Activo» / «Desactivado») y la escritura de
    // siempre va por detrás; si falla, la fila vuelve a como estaba y el aviso ofrece «Reintentar».
    const put = (disabled) => setTeam((list) => list.map((x) => (x.id === m.id ? { ...x, is_disabled: disabled } : x)));
    put(!active);
    setBusy(true);
    try {
      const r = await setActive(m.id, active);
      setTeam(r.team || []);
      toast({ tone: "success", title: t(active ? "adm.team.reactivated" : "adm.team.deactivated", { email: m.email }) });
    } catch (err) {
      put(Boolean(m.is_disabled));
      failToast(t(err.message), () => toggleActive(m, true));
    } finally { setBusy(false); }
  };

  // Cierre de sesión remoto: sus pestañas abiertas quedan fuera en la siguiente
  // petición; la cuenta sigue activa y vuelve a entrar con su contraseña.
  const kickSessions = async (m) => {
    const ok = await confirm({ title: t("adm.team.sessions.confirm", { email: m.email }), message: t("adm.team.sessions.body"), confirmLabel: t("adm.team.sessions.kick") });
    if (!ok) return;
    setBusy(true);
    try {
      await signOutEverywhere(m.id);
      toast({ tone: "success", title: t("adm.team.sessions.done", { email: m.email }) });
    } catch (err) {
      toast({ tone: "error", title: t(err.message) });
    } finally { setBusy(false); }
  };

  const changeStores = async (m, ids) => {
    setBusy(true);
    try {
      const r = await setStores(m.id, ids);
      setTeam(r.team || []);
      toast({ tone: "success", title: t("adm.team.storesSaved", { email: m.email }) });
    } catch (err) {
      toast({ tone: "error", title: t(err.message) });
    } finally { setBusy(false); }
  };

  const submitPassword = async (e, m) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await resetPassword(m.id, pwValue);
      setTeam((list) => list.map((x) => (x.id === m.id ? { ...x, must_change_password: true } : x)));
      setPwFor(null);
      setPwValue("");
      toast({ tone: "success", title: t("adm.team.pw.done", { email: m.email }) });
    } catch (err) {
      toast({ tone: "error", title: t(err.message) });
    } finally { setBusy(false); }
  };

  const submitOwner = async (e, m) => {
    e.preventDefault();
    if (busy || !ownerPw) return;
    setBusy(true);
    try {
      const r = await transferOwner(m.id, ownerPw);
      setTeam(r.team || []);
      setOwnerFor(null);
      setOwnerPw("");
      toast({ tone: "success", title: t("adm.team.owner.done", { email: m.email }) });
    } catch (err) {
      toast({ tone: "error", title: t(err.message) });
    } finally { setBusy(false); }
  };

  const changeRole = async (m, role, seller) => {
    if (role === m.role && !seller) return;
    // Pasar a vendedor necesita su ficha: se elige antes de llamar al servidor.
    if (role === "seller" && !seller) { setLinking({ id: m.id, role, link: EMPTY_LINK }); return; }
    setBusy(true);
    try {
      const r = await setRole(m.id, role, seller);
      setTeam(r.team || []);
      setLinking(null);
      if (seller || m.role === "seller") fetchSellers().then((x) => setSellers(x.sellers || [])).catch(() => {});
      toast({ tone: "success", title: seller && m.role === "seller" ? t("adm.team.seller.linked", { email: m.email }) : t("adm.team.roleChanged", { email: m.email, role: t(roleKey(role)) }) });
    } catch (err) {
      toast({ tone: "error", title: t(err.message) });
    } finally { setBusy(false); }
  };

  const fullName = (m) => [m.first_name, m.last_name].filter(Boolean).join(" ");
  const sel = drawer && drawer !== "new" ? team.find((m) => m.id === drawer) : null;

  const cols = [
    { key: "person", header: t("adm.f8.team.col.person"), level: 1, essential: true, get: (m) => fullName(m) || m.email,
      render: (m) => (
        <span className="f8-person">
          <StaffAvatar photo={m.photo_url} name={fullName(m) || m.display_name || m.email} />
          <span className="adm-team-main">
            <b>{fullName(m) || m.email}</b>
            <small className="muted">{m.email} · {shortDate(m.created_at, lang)}</small>
          </span>
        </span>
      ) },
    { key: "role", header: t("adm.team.role"), level: 2, essential: true, get: (m) => t(roleKey(m.role)),
      render: (m) => (
        <span className="f8-badges">
          <Badge tone={m.is_super ? "gold" : isAdminRole(m.role) ? "info" : "accent"} icon={m.is_super ? "sparkles" : undefined}>{m.is_super ? t("adm.team.super") : t(roleKey(m.role))}</Badge>
          {m.role_legacy && <Badge tone="neutral" title={t("adm.team.roleLegacy")}>{t("adm.team.roleLegacyTag")}</Badge>}
        </span>
      ) },
    { key: "scope", header: t("adm.f8.team.col.scope"), level: 3, sortable: false,
      render: (m) => (m.role === "seller"
        ? <SellerRecordTag member={m} stores={stores} terminals={terminals} />
        : (m.role && !isAdminRole(m.role)
          ? <span className="muted"><Icon name="store" size={12} /> {(m.establishment_ids || []).length ? m.establishment_ids.map((id) => stores.find((x) => x.id === id)?.code || "?").join(", ") : t("adm.team.storesAll")}</span>
          : <span className="muted">—</span>)) },
    { key: "state", header: t("adm.f8.team.col.state"), level: 3, sortable: false,
      render: (m) => (
        <span className="f8-badges">
          {m.is_disabled
            ? <Badge tone="neutral" icon="power" title={t("adm.team.inactiveSince", { date: shortDate(m.disabled_at, lang) })}>{t("adm.team.inactiveTag")}</Badge>
            : <Badge tone="ok" icon="check">{t("adm.f8.team.active")}</Badge>}
          {m.must_change_password && <Badge tone="warn">{t("adm.team.tempTag")}</Badge>}
          {m.id === meId && <Badge tone="info">{t("adm.team.you")}</Badge>}
          {m.seller_code && <Badge tone="neutral" title={t("adm.profile.f.seller_code")}>{m.seller_code}</Badge>}
        </span>
      ) },
    { key: "edit", header: "", type: "action", always: true, level: 0, export: false,
      render: (m) => (
        <button type="button" className="ux-btn" onClick={() => setDrawer(m.id)}><Icon name="edit" size={14} /> {t("adm.f8.edit")}</button>
      ) },
  ];

  const menuItems = (m) => [
    canRemove(m) && { key: "toggle", icon: "power", label: m.is_disabled ? t("adm.team.reactivate") : t("adm.team.deactivate"), disabled: busy || demo, onSelect: () => toggleActive(m) },
    !demo && m.id !== meId && { key: "pw", icon: "lock", label: t("adm.team.pw.open"), onSelect: () => { setPwValue(""); setPwFor((o) => (o === m.id ? null : m.id)); } },
    !demo && canMakeOwner(m) && { key: "owner", icon: "sparkles", label: t("adm.team.owner.open"), onSelect: () => { setOwnerPw(""); setOwnerFor((o) => (o === m.id ? null : m.id)); } },
    !demo && m.id !== meId && !m.is_disabled && { key: "kick", icon: "logout", label: t("adm.team.sessions.kick"), disabled: busy, onSelect: () => kickSessions(m) },
    canRemove(m) && { key: "del", icon: "trash", label: t("adm.team.delete"), tone: "danger", disabled: busy || demo, onSelect: () => remove(m) },
  ];

  return (
    <div className="adm-section f8-page">
      <PageHeader
        title={t("adm.team.title")}
        subtitle={t("adm.f8.team.subtitle")}
        help={{ topic: "team.roles" }}
        actions={<button type="button" className="ux-btn primary" disabled={demo} onClick={() => setDrawer("new")}><Icon name="plus" size={14} /> {t("adm.f8.team.add")}</button>}
      />
      {demo && <div className="adm-demo-banner">{t("adm.team.demoNote")}</div>}
      {state === "error" && <ErrorState title={t("adm.err.team.loadFailed")} onRetry={load} />}

      <Section title={t("adm.team.listTitle", { n: team.length })} icon="user" flush>
        <DataTable
          id="team-members"
          cols={cols}
          rows={team}
          rowKey="id"
          cards
          loading={state === "loading"}
          skeleton
          onRowClick={(m) => setDrawer(m.id)}
          rowTitle={t("adm.f8.edit")}
          rowClass={(m) => (m.is_disabled ? "f8-off" : "")}
          emptyText={t("adm.chart.noData")}
          defaultSort={{ key: "role", dir: "asc" }}
        />
      </Section>
      <p className="adm-sub adm-team-note">{t("adm.team.superNote")}</p>
      <p className="adm-sub">{t("adm.team.roleNote")}</p>

      {/* Alta de una persona nueva */}
      <Drawer
        open={drawer === "new"}
        onClose={closeDrawer}
        title={t("adm.team.newTitle")}
        subtitle={t("adm.team.newSub")}
        width={520}
        footer={(
          <>
            <button type="button" className="ux-btn" onClick={closeDrawer}>{t("adm.ord.cancel")}</button>
            <button type="submit" form="f8-team-new" className="ux-btn primary" disabled={demo || busy || (newRole === "seller" && linkMissing(newLink))}>{busy ? "…" : t(`adm.team.createFor.${newRole}`)}</button>
          </>
        )}
      >
        <form id="f8-team-new" className="f8-form" onSubmit={submit}>
          <FormRow label={t(`adm.team.emailFor.${newRole}`)} error={shownNew("email")} required>
            <input type="email" required maxLength={LIMITS.email} className="ux-input" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: typedEmail(e.target.value) }))} autoComplete="off" />
          </FormRow>
          <FormRow label={t("adm.team.tempPass")} hint={t("adm.f8.team.h.tempPass")} required>
            <input type="text" required minLength={8} className="ux-input" value={form.password} onChange={set("password")} autoComplete="off" />
          </FormRow>
          <div className="ux-form-grid">
            <FormRow label={t("adm.team.firstName")} error={shownNew("firstName")}>
              <input maxLength={LIMITS.name} className="ux-input" value={form.firstName} onChange={set("firstName")} />
            </FormRow>
            <FormRow label={t("adm.team.lastName")} error={shownNew("lastName")}>
              <input maxLength={LIMITS.name} className="ux-input" value={form.lastName} onChange={set("lastName")} />
            </FormRow>
          </div>
          <FormRow label={t("adm.team.role")} hint={t("adm.f8.team.h.role")}>
            <select className="ux-input" value={newRole} onChange={set("role")}>
              {grantable.map((r) => <option key={r} value={r}>{t(roleKey(r))}</option>)}
            </select>
          </FormRow>
        </form>
        {newRole === "seller" && (
          <SellerLinkFields value={newLink} onChange={setNewLink} sellers={sellers} stores={stores} terminals={terminals} disabled={demo || busy} />
        )}
        <div className="adm-team-newphoto">
          <PhotoUpload value={newPhoto} onChange={setNewPhoto} disabled={demo || busy} t={t} optional />
        </div>
      </Drawer>

      {/* Ficha de una persona */}
      <Drawer
        open={Boolean(sel)}
        onClose={closeDrawer}
        title={sel ? (fullName(sel) || sel.email) : ""}
        subtitle={sel ? sel.email : undefined}
        width={560}
        footer={sel ? (
          <>
            <ActionMenu label={t("adm.f8.moreActions")} items={menuItems(sel)} />
            <button type="button" className="ux-btn primary" onClick={closeDrawer}>{t("adm.f8.close")}</button>
          </>
        ) : null}
      >
        {sel && (() => {
          const m = sel;
          return (
            <div className="f8-form">
              <div className="f8-badges">
                {m.is_super && <Badge tone="gold" icon="sparkles">{t("adm.team.super")}</Badge>}
                {m.id === meId && <Badge tone="info">{t("adm.team.you")}</Badge>}
                {m.is_disabled && <Badge tone="neutral" icon="power" title={t("adm.team.inactiveSince", { date: shortDate(m.disabled_at, lang) })}>{t("adm.team.inactiveTag")}</Badge>}
                {m.must_change_password && <Badge tone="warn">{t("adm.team.tempTag")}</Badge>}
                {m.seller_code && <Badge tone="neutral" title={t("adm.profile.f.seller_code")}>{m.seller_code}</Badge>}
              </div>

              {canEditRole(m) ? (
                <FormRow label={t("adm.team.role")} hint={t("adm.f8.team.h.roleSaves")}>
                  <select className="ux-input" value={linking?.id === m.id ? linking.role : m.role ?? ""} disabled={busy || demo} onChange={(e) => (e.target.value === m.role ? setLinking(null) : changeRole(m, e.target.value))}>
                    {m.role == null && <option value="" disabled>{t(roleKey(null))}</option>}
                    {grantable.map((r) => <option key={r} value={r}>{t(roleKey(r))}</option>)}
                  </select>
                </FormRow>
              ) : (
                !m.is_super && <p className="f8-help"><b>{t("adm.team.role")}:</b> {t(roleKey(m.role))}</p>
              )}

              {m.role === "seller" ? (
                <div className="f8-row">
                  <SellerRecordTag member={m} stores={stores} terminals={terminals} />
                  {canEditRole(m) && (
                    <button type="button" className="ux-btn" disabled={busy || demo} onClick={() => setLinking((l) => (l?.id === m.id ? null : { id: m.id, role: "seller", link: EMPTY_LINK }))}>
                      <Icon name="link" size={14} /> {m.seller ? t("adm.team.seller.change") : t("adm.team.seller.link")}
                    </button>
                  )}
                </div>
              ) : m.role && !isAdminRole(m.role) && stores.length > 0 && (
                <div className="f8-row"><StorePicker member={m} stores={stores} disabled={busy || demo} onSave={(ids) => changeStores(m, ids)} /></div>
              )}

              {linking?.id === m.id && (
                <div className="adm-team-profile">
                  <SellerLinkFields value={linking.link} onChange={(link) => setLinking((l) => ({ ...l, link }))} userId={m.id} sellers={sellers} stores={stores} terminals={terminals} disabled={busy || demo} />
                  <div className="adm-actions" style={{ marginTop: 10 }}>
                    <button type="button" className="ux-btn primary" disabled={busy || demo || linkMissing(linking.link)} onClick={() => changeRole(m, "seller", linkPayload(linking.link))}>
                      <Icon name="save" size={14} /> {t("adm.team.seller.save")}
                    </button>
                    <button type="button" className="ux-btn" onClick={() => setLinking(null)}>{t("adm.ord.cancel")}</button>
                  </div>
                </div>
              )}
              {pwFor === m.id && (
                <form className="adm-team-profile adm-team-pw" onSubmit={(e) => submitPassword(e, m)}>
                  <input className="adm-input" type="text" required minLength={8} autoComplete="off" aria-label={t("adm.team.pw.new")} placeholder={t("adm.team.pw.new")} value={pwValue} onChange={(e) => setPwValue(e.target.value)} />
                  <button className="ux-btn primary" disabled={busy || pwValue.length < 8}>{t("adm.team.pw.save")}</button>
                  <button type="button" className="ux-btn" onClick={() => setPwFor(null)}>{t("adm.ord.cancel")}</button>
                  <small className="muted">{t("adm.team.pw.hint", { email: m.email })}</small>
                </form>
              )}
              {ownerFor === m.id && canMakeOwner(m) && (
                <form className="adm-team-profile adm-team-pw" onSubmit={(e) => submitOwner(e, m)}>
                  <PasswordInput className="adm-input" required autoComplete="current-password" aria-label={t("adm.team.owner.password")} placeholder={t("adm.team.owner.password")} value={ownerPw} onChange={(e) => setOwnerPw(e.target.value)} />
                  <button className="ux-btn primary" disabled={busy || !ownerPw}>{t("adm.team.owner.save")}</button>
                  <button type="button" className="ux-btn" onClick={() => setOwnerFor(null)}>{t("adm.ord.cancel")}</button>
                  <small className="muted">{t("adm.team.owner.hint", { email: m.email })}</small>
                </form>
              )}

              {!demo && (
                <div className="f8-row">
                  <button type="button" className="ux-btn" aria-expanded={openProfile === m.id} onClick={() => setOpenProfile((o) => (o === m.id ? null : m.id))}>
                    <Icon name="user" size={14} /> {t("adm.team.profile")}
                  </button>
                </div>
              )}
              {openProfile === m.id && (
                <div className="adm-team-profile">
                  <StaffProfile mode="admin" userId={m.id} onSaved={(p) => setTeam((list) => list.map((x) => (x.id === m.id ? { ...x, seller_code: p.seller_code ?? null } : x)))} />
                </div>
              )}
            </div>
          );
        })()}
      </Drawer>
    </div>
  );
}
