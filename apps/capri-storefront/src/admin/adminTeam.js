// Equipo de administradores del panel (API real /admin/team). Módulo sin hook
// de idioma: los errores viajan como CLAVES adm.err.team.* y traduce quien pinta.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/team, /admin/team/me (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Escribe: DELETE /admin/team/:id, DELETE /admin/team/:id/sessions, DELETE /admin/team/me/sessions, POST /admin/team,
//          POST /admin/team/:id/owner, POST /admin/team/:id/password, POST /admin/team/:id/profile, POST
//          /admin/team/:id/role y 5 más (toda escritura invalida la caché por prefijo)
// Usa: adminApi.js
// Lo usan: AlertRules.jsx, AuditLog.jsx, PosApprovals.jsx, StaffProfile.jsx, Team.jsx, adminBoot.js, pages/AdminPage.jsx
import { adminFetch, getSession, login } from "./adminApi.js";

const reasonKey = (e, fallback) => {
  const r = (e && e.reason) || (e && e.payload && e.payload.reason);
  return r ? `adm.err.team.${r}` : fallback;
};

/** Llama a `GET /admin/team`. */
export async function fetchTeam() {
  return adminFetch("/admin/team");
}

// Quién soy: se guarda 5 min (adminApi.READ_TTL) para que recargar o volver al
// panel no espere otro viaje; `fresh` lo relee (tras un 403 «inactive»).
export async function fetchMe({ fresh = false } = {}) {
  return adminFetch("/admin/team/me", fresh ? { cache: false } : undefined);
}

// Roles que se pueden asignar desde el panel, de más a menos permisos. "owner"
// no está: el dueño no se asigna, se traspasa (transferOwner; lo decide el backend).
export const ASSIGNABLE_ROLES = ["superadmin", "supervisor", "manager", "seller"];

/** Clave de traducción del rol; null = sin acceso. */
export const roleKey = (role) => `adm.team.role.${role || "none"}`;

/** `seller`: obligatorio con rol vendedor — { seller_id } o { create: { establishment_id, terminal_id, commission_pct, code } }. */
export async function createAdmin({ email, password, firstName = "", lastName = "", role = "superadmin", seller, photo = null }) {
  try {
    return await adminFetch("/admin/team", {
      method: "POST",
      body: { email, password, first_name: firstName, last_name: lastName, role, ...(seller ? { seller } : {}), ...(photo ? { photo_url: photo } : {}) },
    });
  } catch (e) {
    throw new Error(reasonKey(e, ASSIGNABLE_ROLES.includes(role) ? `adm.err.team.createFailedFor.${role}` : "adm.err.team.createFailed"));
  }
}

/** Tiendas de una persona; [] = todas. Solo para roles que no son admin. */
export async function setStores(id, establishmentIds) {
  try {
    return await adminFetch(`/admin/team/${encodeURIComponent(id)}/stores`, {
      method: "POST",
      body: { establishment_ids: establishmentIds },
    });
  } catch (e) {
    throw new Error(reasonKey(e, "adm.err.team.storesFailed"));
  }
}

/** Pasar a vendedor (o cambiar de ficha) lleva `seller`, igual que createAdmin. */
export async function setRole(id, role, seller) {
  try {
    return await adminFetch(`/admin/team/${encodeURIComponent(id)}/role`, {
      method: "POST",
      body: { role, ...(seller ? { seller } : {}) },
    });
  } catch (e) {
    throw new Error(reasonKey(e, "adm.err.team.roleFailed"));
  }
}

/**
 * Llama a `DELETE /admin/team/:id`. Al ser una escritura, quien la llama debe invalidar la caché de lo que
 * cambia.
 */
export async function deleteAdmin(id) {
  try {
    return await adminFetch(`/admin/team/${encodeURIComponent(id)}`, { method: "DELETE" });
  } catch (e) {
    throw new Error(reasonKey(e, "adm.err.team.deleteFailed"));
  }
}

/**
 * Desactivar (active=false) o reactivar a una persona sin borrarla: conserva
 * usuario, rol e historial; sus sesiones abiertas dejan de servir en la siguiente
 * petición. Mismos vetos y códigos que deleteAdmin (super_admin, self, owner_only).
 */
export async function setActive(id, active) {
  try {
    return await adminFetch(`/admin/team/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body: { active: Boolean(active) },
    });
  } catch (e) {
    throw new Error(reasonKey(e, "adm.err.team.statusFailed"));
  }
}

/**
 * Llama a `POST /admin/team/password`. Al ser una escritura, quien la llama debe invalidar la caché de lo que
 * cambia.
 */
export async function changeOwnPassword({ currentPassword, newPassword }) {
  let result;
  try {
    result = await adminFetch("/admin/team/password", {
      method: "POST",
      body: { current_password: currentPassword, new_password: newPassword },
    });
  } catch (e) {
    throw new Error(reasonKey(e, "adm.err.team.passwordFailed"));
  }
  // The server signs every device out (tokens older than the change are
  // refused with 401 session_revoked); this tab signs in again with the new
  // password so the person does not land on the login screen. If that fails,
  // the next request's 401 sends them there anyway — nothing is lost.
  const email = getSession()?.user;
  if (result?.sessions_revoked && email) await login(email, newPassword).catch(() => null);
  return result;
}

/** Dueño o superadmin: cierra la sesión de otra persona en todos sus equipos (DELETE /admin/team/:id/sessions). */
export async function signOutEverywhere(id) {
  try {
    return await adminFetch(`/admin/team/${encodeURIComponent(id)}/sessions`, { method: "DELETE" });
  } catch (e) {
    throw new Error(reasonKey(e, "adm.err.team.sessionsFailed"));
  }
}

/** La propia: «cerrar sesión en todos mis equipos». Esta pestaña también sale. */
export async function signMeOutEverywhere() {
  try {
    return await adminFetch("/admin/team/me/sessions", { method: "DELETE" });
  } catch (e) {
    throw new Error(reasonKey(e, "adm.err.team.sessionsFailed"));
  }
}

/** Dueño o superadmin: contraseña temporal para otra persona, que deberá cambiarla al entrar. */
export async function resetPassword(id, newPassword) {
  try {
    return await adminFetch(`/admin/team/${encodeURIComponent(id)}/password`, {
      method: "POST",
      body: { new_password: newPassword },
    });
  } catch (e) {
    throw new Error(reasonKey(e, "adm.err.team.passwordFailed"));
  }
}

// ── Perfil del vendedor ─────────────────────────────────────────────────────
// Errores como claves adm.err.profile.<reason>; el campo culpable viaja aparte.
const profileErr = (e, fallback) => {
  const r = (e && e.reason) || (e && e.payload && e.payload.reason);
  const err = new Error(r ? `adm.err.profile.${r}` : fallback);
  err.field = (e && e.payload && e.payload.field) || null;
  err.reason = r || null;
  err.other = (e && e.payload && e.payload.other) ?? null;
  return err;
};

/** Privilegios que el dueño concede persona a persona (aprobar descuentos no se delega). */
export const PRIVILEGES = ["costs.manage", "costs.view", "payments.manage", "sale.void", "catalog.edit", "referrals.manage"];

/**
 * Llama a `POST /admin/team/:id/profile`. Al ser una escritura, quien la llama debe invalidar la caché de lo
 * que cambia.
 */
export async function fetchProfile(id) {
  return adminFetch(`/admin/team/${encodeURIComponent(id)}/profile`);
}

/**
 * Llama a `POST /admin/team/:id/profile`. Al ser una escritura, quien la llama debe invalidar la caché de lo
 * que cambia.
 */
export async function saveProfile(id, patch) {
  try {
    return await adminFetch(`/admin/team/${encodeURIComponent(id)}/profile`, { method: "POST", body: patch });
  } catch (e) {
    throw profileErr(e, "adm.err.profile.saveFailed");
  }
}

/**
 * Llama a `POST /admin/team/me/profile`. Al ser una escritura, quien la llama debe invalidar la caché de lo
 * que cambia.
 */
export async function fetchMyProfile() {
  return adminFetch("/admin/team/me/profile");
}

/**
 * Llama a `POST /admin/team/me/profile`. Al ser una escritura, quien la llama debe invalidar la caché de lo
 * que cambia.
 */
export async function saveMyProfile(patch) {
  try {
    return await adminFetch("/admin/team/me/profile", { method: "POST", body: patch });
  } catch (e) {
    throw profileErr(e, "adm.err.profile.saveFailed");
  }
}

/**
 * Traspasa la propiedad de la tienda a otro superadmin (lo hace el dueño o un
 * superadmin, con su propia contraseña). Siempre hay un único dueño: el
 * anterior queda como superadmin. Devuelve el equipo ya actualizado.
 */
export async function transferOwner(id, password) {
  try {
    return await adminFetch(`/admin/team/${encodeURIComponent(id)}/owner`, {
      method: "POST",
      body: { password },
    });
  } catch (e) {
    throw new Error(reasonKey(e, "adm.err.team.ownerFailed"));
  }
}
