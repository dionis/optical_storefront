// Dónde se usa: listas de personas del panel (Equipo). La foto del perfil
// (staff_profile.photo_url) si la hay; si no, o si no carga, las iniciales.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lo usan: Team.jsx
import { useState } from "react";

const initialsOf = (name) =>
  String(name || "?")
    .trim()
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("") || "?";

/**
 * Componente React `StaffAvatar`. Props: photo, name, className. El contexto, los datos y las reglas están en
 * la cabecera de este archivo.
 */
export default function StaffAvatar({ photo, name, className = "adm-team-avatar" }) {
  const [broken, setBroken] = useState(false);
  if (photo && !broken) {
    return <img className={`${className} adm-avatar-img`} src={photo} alt={name || ""} loading="lazy" onError={() => setBroken(true)} />;
  }
  return <span className={className} aria-hidden="true">{initialsOf(name)}</span>;
}
