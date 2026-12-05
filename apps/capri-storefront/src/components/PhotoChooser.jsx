// Dónde se usa: paso 2 «Fotocromático» de la ventana de tratamientos del flujo de
// receta de la tienda online (pages/LensProcess.jsx, ZlxPop «zlx-pop-treat»,
// rama treatStep === "photo"). Es el hermano de MaterialChooser: mismo lenguaje
// (tarjetas blancas, azul marino y dorado, medallas, filas con precio).
//
// Petición del dueño (4-dic-2026): «si selecciona gris se ponga gris y si
// selecciona marrón se ponga el marrón, y multilingüe». Por eso la escena —una
// montura partida: a la izquierda en interiores con el lente transparente, a la
// derecha al sol con el lente oscuro— cambia de color con lo que el cliente toca.
//
// El arte (escenas gris y marrón, par de lentes, medallas de beneficios y bolas de
// color) está en public/ui/lens/photo-*.webp. Aquí solo se decide:
//  · qué color está «en vista» (estado local `color`): sigue al fotocromático
//    elegido y, si no hay ninguno, conserva el último que se miró;
//  · qué se elige al tocar una familia, un color o «Ninguno»;
//  · qué miembros no se pueden elegir (sin precio en este diseño de lente).
// Los precios, familias y colores llegan ya calculados desde LensProcess: aquí no
// se calcula nada. El botón «Listo» y el bloque de Transitions siguen en
// LensProcess.jsx, debajo de este componente.
import { useEffect, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { Badge } from "./MaterialArt.jsx";
import "../styles/photo-chooser.css";

// La escena solo existe en gris y marrón; cualquier otro color se ve en gris.
const SCENE = { grey: "/ui/lens/photo-scene-grey.webp", brown: "/ui/lens/photo-scene-brown.webp" };
const SWATCH = { grey: "/ui/lens/photo-swatch-grey.webp", brown: "/ui/lens/photo-swatch-brown.webp" };
// Medallas de los cuatro beneficios, en el orden de las claves b1…b4.
const BENEFITS = [
  { img: "photo-b-sunglasses", key: "lens.px.b1" },
  { img: "photo-b-uv", key: "lens.px.b2" },
  { img: "photo-b-eye", key: "lens.px.b3" },
  { img: "photo-b-shield", key: "lens.px.b4" },
];

const colorOf = (m) => m?.colors?.[0];

// Icono «i» del aviso (el mismo trazo que usa el resto del asistente).
const Icon = () => (
  <svg className="zlx-ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
);

// `blockedText`: T16 — en un bifocal fuera del rango de fábrica NO hay nada que elegir; en lugar de
// las opciones se muestra este aviso (mismo estilo que el aviso del asistente, zlx-rx-note).
export default function PhotoChooser({ groups = [], photoId, onSelect, priceOf, formatPrice, colors = {}, blockedText = null }) {
  const { t, lang } = useLang();
  const all = groups.flatMap((g) => g.members);
  const selected = all.find((m) => m.id === photoId) || null;
  const available = (m) => priceOf(m) != null;
  const colorName = (c) => colors[c]?.[lang] ?? c;

  // Color en vista: el del elegido; si no hay, el primer color disponible de la primera familia.
  const [color, setColor] = useState(() => {
    const first = groups[0]?.members.find(available) || groups[0]?.members[0];
    return colorOf(selected || first) || "grey";
  });
  // Si el fotocromático cambia desde fuera (caché, otro paso), la escena lo sigue.
  useEffect(() => {
    const c = colorOf(all.find((m) => m.id === photoId));
    if (c) setColor(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoId]);

  const sceneColor = SCENE[color] ? color : "grey";
  // Los colores que se ofrecen son los de la familia elegida (o de la primera).
  const activeGroup = groups.find((g) => g.members.some((m) => m.id === photoId)) || groups[0] || null;
  // Qué miembro de una familia elige tocar su fila: el del color en vista, o el primero disponible.
  const pickMember = (g) => g.members.find((m) => colorOf(m) === color && available(m)) || g.members.find(available) || null;

  const choose = (m) => {
    if (!m || !available(m)) return;
    setColor(colorOf(m) || color);
    onSelect(m.id);
  };

  if (blockedText) {
    return (
      <div className="px px-blocked">
        <header className="px-head">
          <img className="px-head-img" src="/ui/lens/photo-lens-pair.webp" alt="" aria-hidden="true" width="173" height="101" decoding="async" />
          <div className="px-head-txt">
            <h3>{t("lens.px.title")}</h3>
            <p>{t("lens.px.sub")}</p>
          </div>
        </header>
        <div className="zlx-rx-note px-blocked-note" role="status" data-testid="photo-blocked">
          <Icon />
          <span>{blockedText}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="px">
      {/* ── Cabecera ── */}
      <header className="px-head">
        <img className="px-head-img" src="/ui/lens/photo-lens-pair.webp" alt="" aria-hidden="true" width="173" height="101" decoding="async" />
        <div className="px-head-txt">
          <h3>{t("lens.px.title")}</h3>
          <p>{t("lens.px.sub")}</p>
        </div>
      </header>

      {/* ── Escena + beneficios ── */}
      <section className="px-stage">
        <div className="px-scene" aria-live="polite">
          {Object.keys(SCENE).map((c) => (
            <img key={c} className={`px-scene-img ${sceneColor === c ? "on" : ""}`} src={SCENE[c]}
                 alt={sceneColor === c ? t("lens.px.sceneAlt", { c: colorName(c).toLowerCase() }) : ""}
                 aria-hidden={sceneColor === c ? undefined : "true"} width="851" height="234" decoding="async" />
          ))}
          <span className="px-tag px-tag-in">{t("lens.px.indoor")}</span>
          <span className="px-tag px-tag-sun">{t("lens.px.sun")}</span>
        </div>
        <div className="px-ben">
          <h4 className="px-sec-title">{t("lens.px.benefits")}</h4>
          <ul className="px-ben-list">
            {BENEFITS.map((b) => (
              <li key={b.key}>
                <img src={`/ui/lens/${b.img}.webp`} alt="" aria-hidden="true" width="108" height="115" decoding="async" />
                <span>{t(b.key)}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ── Opciones y colores (columna derecha en pantalla apaisada) ── */}
      <div className="px-side">
        <section className="px-opts" aria-labelledby="px-opts-t">
          <h4 className="px-sec-title" id="px-opts-t">{t("lens.px.options")}</h4>
          <div className="px-list">
            <button type="button" className={`px-row ${!selected ? "on" : ""}`} aria-pressed={!selected} onClick={() => onSelect(null)}>
              <span className="px-row-radio" aria-hidden="true">{!selected && <Badge name="check" tone="gold" size={24} />}</span>
              <span className="px-row-txt"><b>{t("lens.px.none")}</b><small>{t("lens.px.noneDesc")}</small></span>
              <span className="px-row-price">{t("lens.px.included")}</span>
            </button>
            {groups.map((g) => {
              const m = pickMember(g);
              const on = g.members.some((x) => x.id === photoId);
              return (
                <button type="button" key={g.key} className={`px-row ${on ? "on" : ""}`} aria-pressed={on} disabled={!m}
                        onClick={() => choose(m)}>
                  <span className="px-row-radio" aria-hidden="true">{on && <Badge name="check" tone="gold" size={24} />}</span>
                  <span className="px-row-txt"><b>{g.label}</b><small>{t("lens.px.famDesc")}</small></span>
                  <span className="px-row-price">{m ? `+ ${formatPrice(priceOf(m))}` : "—"}</span>
                </button>
              );
            })}
          </div>
        </section>

        {activeGroup && (
          <section className="px-colors" aria-labelledby="px-colors-t">
            <h4 className="px-sec-title" id="px-colors-t">{t("lens.px.colors")}</h4>
            <div className="px-pills">
              {activeGroup.members.map((m) => {
                const c = colorOf(m);
                const na = !available(m);
                const on = m.id === photoId;
                return (
                  <button type="button" key={m.id} disabled={na} aria-pressed={on}
                          className={`px-pill ${on ? "on" : ""} ${!selected && c === color ? "view" : ""}`}
                          onClick={() => choose(m)}>
                    {SWATCH[c]
                      ? <img className="px-ball" src={SWATCH[c]} alt="" aria-hidden="true" width="107" height="110" decoding="async" />
                      : <i className="px-ball px-ball-dot" style={{ background: colors[c]?.hex }} aria-hidden="true" />}
                    <span className="px-pill-txt">
                      <b>{colorName(c)}</b>
                      {na && <small>{t("lens.px.na")}</small>}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
