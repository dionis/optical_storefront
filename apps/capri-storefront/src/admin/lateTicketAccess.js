// ─────────────────────────────────────────────────────────────────────────────
// lateTicketAccess.js — quién ve «Agregar ticket atrasado» y qué pantallas puede abrir al volver (F10 · 6-dic-2026).
//
// Regla: solo los roles que hoy pueden abrir Nueva venta (la pestaña `pos` de su menú) ven el botón. Ocultar es comodidad:
// el servidor rechaza igualmente lo que no toca al rol (lib/staff-guard.ts). Los meses no se congelan (dueño, 6-dic-2026).
// ── Mapa del módulo (F10 · 6-dic-2026) ──
// Usa: AdminShell.jsx (navGroupsFor, tabsOf)
// Lo usan: AddLateTicketButton.jsx, PosSale.jsx
// ─────────────────────────────────────────────────────────────────────────────
import { navGroupsFor, tabsOf } from "./AdminShell.jsx";

/** ¿Esta persona tiene la pestaña `tab` en su menú? @param {object|null} me @param {string} tab */
export const canOpenTab = (me, tab) => tabsOf(navGroupsFor(me)).includes(tab);
/** ¿Puede abrir Nueva venta (y por tanto agregar un ticket atrasado)? */
export const canAddLateTicket = (me) => canOpenTab(me, "pos");
