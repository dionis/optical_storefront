// Dónde se usa: paso 1 «Antirreflejo» de la ventana de tratamientos del flujo de
// receta de la tienda online (pages/LensProcess.jsx, ZlxPop «zlx-pop-treat»,
// rama treatStep === "ar"). Es la hermana de PhotoChooser (paso 2): mismo
// armazón, mismas proporciones, misma fila elegida en marino con aro dorado.
//
// Petición del dueño (4-dic-2026): cabecera con el lente del tratamiento activo,
// escena partida «sin / con antirreflejo», beneficios, opciones con precio y una
// franja de usos; full responsive, ES/EN y precios configurables desde el panel.
//
// El arte (escenas azul y verde, lentes, medallas) está en public/ui/lens/ar-*.webp.
// Aquí solo se decide:
//  · qué tratamiento está «en vista» (estado local `viewId`): sigue al elegido y,
//    tras «Ninguno», conserva el último que se miró;
//  · la familia visual del tratamiento en vista (azul / verde / transparente);
//  · qué beneficios y usos se muestran: salen de lo que arEdu() (data/
//    lensEducation.js) respalda para ese tratamiento, sin cifras inventadas.
// Nombres y precios llegan de LensProcess (catálogo del panel): aquí no se escribe
// ningún nombre de producto ni precio. El botón «Continuar a fotocromático» sigue
// en LensProcess.jsx, debajo de este componente.
import { useEffect, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { AR_EDU, arEdu } from "../data/lensEducation.js";
import { L } from "../data/lensPricing.js";
import { Badge } from "./MaterialArt.jsx";
import "../styles/ar-chooser.css";

const SCENE = { blue: "/ui/lens/ar-scene-blue.webp", green: "/ui/lens/ar-scene-green.webp" };
const LENS = { clear: "/ui/lens/ar-lens-clear.webp", blue: "/ui/lens/ar-lens-blue.webp", green: "/ui/lens/ar-lens-green.webp" };
const lensImg = (fam) => LENS[fam] || LENS.clear;

// Familia visual: azul (filtro de luz azul), verde, o transparente (cualquier otro).
const familyOf = (a, isBlue) => {
  if (!a) return "clear";
  if (isBlue(a.id)) return "blue";
  const s = `${a.id} ${a.label?.es || ""} ${a.label?.en || ""}`.toLowerCase();
  return /green|verde/.test(s) ? "green" : "clear";
};

// Nivel de texto: qué dice arEdu del tratamiento (los ids que comparten bloque
// educativo comparten nivel). Define qué beneficios y usos están respaldados.
const tierOf = (a) => {
  if (!a) return "generic";
  const e = AR_EDU[a.id];
  if (!e) return "generic";
  if (e === AR_EDU["ar-blue-protect"]) return /uv/i.test(`${a.id} ${a.label?.es || ""}`) ? "blueUv" : "blue";
  if (e === AR_EDU["ar-green-plus"]) return "premium";
  return "basic";
};
// [medalla, clave de texto]
const BENEFITS = {
  blue: [["laptop", "bBlue"], ["eye", "bFatigue"], ["phone", "bScreens"]],
  blueUv: [["laptop", "bBlue"], ["uv", "bUv"], ["phone", "bScreens"]],
  basic: [["sparkle", "bGlare"], ["eye", "bClear"], ["layers", "bDaily"]],
  premium: [["shield", "bScratch"], ["sparkle", "bRepel"], ["layers", "bLast"]],
  generic: [["eye", "bGen1"], ["sparkle", "bGen2"], ["shield", "bGen3"]],
};
const USES = {
  blue: [["laptop", "uComputer"], ["phone", "uScreens"], ["eye", "uFatigue"]],
  blueUv: [["laptop", "uComputer"], ["phone", "uScreens"], ["uv", "uUv"]],
  basic: [["layers", "uDaily"], ["eye", "uDriving"], ["sparkle", "uValue"]],
  premium: [["layers", "uDaily"], ["shield", "uClean"], ["sparkle", "uDurable"]],
  generic: [["layers", "uDaily"], ["eye", "uDriving"], ["shield", "uClean"]],
};

// Una línea que describe el tratamiento: la primera frase de arEdu().good.
const lineOf = (edu) => (edu?.good ? edu.good.split(";")[0].replace(/\.$/, "") + "." : "");
// Versión corta para las filas (hasta la primera coma): cabe en una o dos líneas sin cortarse.
const shortLine = (edu) => (edu?.good ? edu.good.split(/[;,]/)[0].replace(/\.$/, "") + "." : "");

function InfoIcon() {
  return (
    <>
      <img className="i3d-info" src="/ui/icons3d/ms-navyg-info.png" alt="" aria-hidden="true" width="20" height="20"
           onError={(e) => { e.currentTarget.parentElement.classList.add("no-i3d"); e.currentTarget.remove(); }} />
      <svg className="ax-info-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" />
      </svg>
    </>
  );
}

export default function ArChooser({ list = [], arId, onSelect, priceOf, formatPrice, onInfo, isBlue = () => false }) {
  const { t, lang } = useLang();
  const selected = list.find((a) => a.id === arId) || null;

  // Tratamiento en vista: el elegido; si no hay, el primero de la lista.
  const [viewId, setViewId] = useState(() => (selected || list[0])?.id ?? null);
  // Si el elegido cambia desde fuera (caché, otro paso), la vista lo sigue.
  useEffect(() => {
    if (arId && list.some((a) => a.id === arId)) setViewId(arId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arId]);
  // Si la lista cambia y lo que se veía ya no existe, vuelve al primero.
  useEffect(() => {
    if (viewId != null && !list.some((a) => a.id === viewId)) setViewId(list[0]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list]);

  const view = list.find((a) => a.id === viewId) || null;
  const fam = familyOf(view, isBlue);
  const tier = tierOf(view);
  const sceneKey = fam === "green" ? "green" : "blue";
  const edu = view ? arEdu(view.id, lang) : null;
  const name = view ? L(view.label, lang) : t("lens.ax.title");
  const sub = lineOf(edu) || t("lens.ax.sub");

  const choose = (a) => { setViewId(a.id); onSelect(a.id); };

  const benefits = BENEFITS[tier];
  const uses = USES[tier];

  return (
    <div className="ax">
      {/* ── Cabecera ── */}
      <header className="ax-head">
        <span className="ax-head-lens"><img src={lensImg(fam)} alt="" aria-hidden="true" width="224" height="144" decoding="async" /></span>
        <div className="ax-head-txt">
          <h3>{name}</h3>
          <p>{sub}</p>
        </div>
      </header>

      {/* ── Escena + beneficios ── */}
      <section className="ax-stage">
        <div className="ax-scene" aria-live="polite">
          {Object.keys(SCENE).map((c) => (
            <img key={c} className={`ax-scene-img ${sceneKey === c ? "on" : ""}`} src={SCENE[c]}
                 alt={sceneKey === c ? t("lens.ax.sceneAlt") : ""}
                 aria-hidden={sceneKey === c ? undefined : "true"} width="780" height="308" decoding="async" />
          ))}
          <span className="ax-tag ax-tag-without">{t("lens.ax.without")}</span>
          <span className="ax-tag ax-tag-with">{t("lens.ax.with")}</span>
        </div>
        <div className="ax-ben">
          <h4 className="ax-sec-title">{t("lens.ax.benefits")}</h4>
          <ul className="ax-ben-list">
            {benefits.map(([img, k]) => (
              <li key={k}>
                <img src={`/ui/lens/ar-b-${img}.webp`} alt="" aria-hidden="true" width="128" height="139" decoding="async" />
                <span>{t(`lens.ax.${k}`)}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ── Opciones ── */}
      <section className="ax-opts" aria-labelledby="ax-opts-t">
        <h4 className="ax-sec-title" id="ax-opts-t">{t("lens.ax.options")}</h4>
        <div className="ax-list">
          <div className="ax-rowwrap">
            <button type="button" className={`ax-row ${!selected ? "on" : ""}`} aria-pressed={!selected} onClick={() => onSelect(null)}>
              <span className="ax-row-radio" aria-hidden="true">{!selected && <Badge name="check" tone="gold" size={24} />}</span>
              <span className="ax-chip"><img src={LENS.clear} alt="" aria-hidden="true" width="224" height="144" decoding="async" /></span>
              <span className="ax-row-txt"><b>{t("lens.ax.none")}</b><small>{t("lens.ax.noneDesc")}</small></span>
              <span className="ax-row-price">{t("lens.ax.included")}</span>
            </button>
          </div>
          {list.map((a) => {
            const on = a.id === arId;
            const e = arEdu(a.id, lang);
            const p = priceOf(a);
            return (
              <div className="ax-rowwrap has-info" key={a.id}>
                <button type="button" className={`ax-row ${on ? "on" : ""}`} aria-pressed={on} onClick={() => choose(a)}>
                  <span className="ax-row-radio" aria-hidden="true">{on && <Badge name="check" tone="gold" size={24} />}</span>
                  <span className="ax-chip"><img src={lensImg(familyOf(a, isBlue))} alt="" aria-hidden="true" width="224" height="144" decoding="async" /></span>
                  <span className="ax-row-txt"><b>{L(a.label, lang)}</b>{e && <small>{shortLine(e)}</small>}</span>
                  <span className="ax-row-price">{p != null ? `+ ${formatPrice(p)}` : "—"}</span>
                </button>
                <button type="button" className="ax-info" aria-label={`${t("lens.help")}: ${L(a.label, lang)}`} onClick={() => onInfo(a)}>
                  <InfoIcon />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Franja de usos ── */}
      <ul className="ax-uses" aria-label={t("lens.ax.uses")}>
        {uses.map(([img, k]) => (
          <li key={k}>
            <img src={`/ui/lens/ar-b-${img}.webp`} alt="" aria-hidden="true" width="128" height="139" decoding="async" />
            <span>{t(`lens.ax.${k}`)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
