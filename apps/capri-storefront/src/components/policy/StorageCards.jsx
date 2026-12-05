// Cookies: una tarjeta por tipo de almacenamiento, con su nombre técnico real,
// para qué sirve, cuánto dura y un distintivo Necesaria / Preferencia / Otro.
// Filtro por tipo (botones con aria-pressed).
import { useState } from "react";
import { Badge, Glyph } from "../MaterialArt.jsx";
import { useLang } from "../../i18n/LanguageContext.jsx";
import Rich from "./Rich.jsx";

const ORDER = ["necessary", "preference", "other"];

export default function StorageCards({ v }) {
  const { t } = useLang();
  const [filter, setFilter] = useState("all");
  const counts = { all: v.items.length };
  for (const k of ORDER) counts[k] = v.items.filter((i) => i.badge === k).length;
  const shown = filter === "all" ? v.items : v.items.filter((i) => i.badge === filter);
  return (
    <>
      <div className="pol-filter" role="group" aria-label={v.filterAria}>
        {["all", ...ORDER].map((k) => (
          <button key={k} type="button" className={`pol-pill${filter === k ? " is-on" : ""}`}
                  aria-pressed={filter === k} onClick={() => setFilter(k)}>
            {k === "all" ? v.all : t(`pol.badge.${k}`)} <span className="pol-pill-n">{counts[k]}</span>
          </button>
        ))}
      </div>
      <ul className="pol-store">
        {shown.map((it) => (
          <li key={it.name} className={`pol-card pol-store-card is-${it.badge} pol-reveal`}>
            <div className="pol-store-top">
              <Badge name={it.icon} tone="navy" size={40} />
              <span className={`pol-tag is-${it.badge}`}>{t(`pol.badge.${it.badge}`)}</span>
            </div>
            <h3>{it.name}</h3>
            <p className="pol-store-why"><Rich text={it.why} /></p>
            <dl className="pol-store-meta">
              <div><dt>{v.whereLabel}</dt><dd>{it.where}</dd></div>
              <div><dt>{v.keysLabel}</dt><dd className="pol-keys">{it.keys.map((k) => <code key={k}>{k}</code>)}</dd></div>
              <div><dt>{v.keepsLabel}</dt><dd>{it.keeps}</dd></div>
            </dl>
            {it.tip ? <p className="pol-store-tip"><Glyph name="info" size={18} /><span><b>{v.tipLabel}:</b> {it.tip}</span></p> : null}
          </li>
        ))}
      </ul>
    </>
  );
}
