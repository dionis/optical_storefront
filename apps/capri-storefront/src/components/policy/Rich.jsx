// Marcado ligero de los textos de las políticas, para que el contenido sea solo
// datos: **negrita**, [texto](/ruta) = enlace interno, [texto](#contact) = abre
// la ventana de contacto de la tienda. Nada de HTML en los textos.
import { Link } from "react-router-dom";
import { TENANT } from "../../config/tenant.js";
import { usePolicyCtx } from "./ctx.js";

/** {brand} y {site} → nombre y sitio de la tienda (el repo sirve a varias ópticas). */
export const fmt = (s) =>
  String(s == null ? "" : s).replace(/\{brand\}/g, TENANT.name).replace(/\{site\}/g, TENANT.site || TENANT.name);

const TOKEN = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g;
const LINK = /^\[([^\]]+)\]\(([^)]+)\)$/;

export default function Rich({ text }) {
  const { openContact } = usePolicyCtx();
  const parts = fmt(text).split(TOKEN).filter(Boolean);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    const m = LINK.exec(part);
    if (m) {
      const [, label, href] = m;
      if (href === "#contact") {
        return <button key={i} type="button" className="pol-inline-btn" onClick={openContact}>{label}</button>;
      }
      return <Link key={i} to={href} className="pol-inline-link">{label}</Link>;
    }
    return part;
  });
}
