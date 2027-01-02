// Dónde se usa: pasos Montura y Lentes de Nueva venta, y resumen de la venta.
// La foto de la montura elegida, como referencia para quien vende y para el
// cliente: la del catálogo o la que se subió de la montura que trae el cliente.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: icons.jsx, data/imageUrl.js, i18n/LanguageContext.jsx
// Lo usan: PosSaleSummary.jsx, SaleDetailPanel.jsx, pos/StepFrame.jsx, pos/StepLenses.jsx
import { useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { resolveImageSized } from "../data/imageUrl.js";
import Icon from "./icons.jsx";

/** `line`: línea de la venta en PosSale.jsx. `size="md"` la reduce para acompañar a un formulario. */
export default function PosFramePhoto({ line, size = "", onZoom = null, zoomTitle = "" }) {
  const { t } = useLang();
  // La que se escribe a mano (del paciente o de la tienda fuera de catálogo) lleva la foto que se tomó.
  const own = line?.kind === "own_frame" || line?.kind === "store_frame";
  const src = own ? line.photo : line?.image && resolveImageSized(line.image, 640);
  // F25: si la foto falla se reintenta una vez; si tampoco, el icono con «Sin foto» (nunca la imagen rota).
  const [fail, setFail] = useState({ src: null, n: 0 });
  const tries = fail.src === src ? fail.n : 0;
  if (!src || tries > 1) return <div className={`pos-frame-photo noimg ${size}`}><Icon name={own ? "camera" : "glasses"} size={28} /><small>{t("adm.doc.rcpt.noPhoto")}</small></div>;
  const img = <img key={tries} className={`pos-frame-photo ${size}`} src={src} alt={own ? t("adm.pos.own.tag") : line.title} onError={() => setFail({ src, n: tries + 1 })} />;
  if (!onZoom) return img;
  // F32: la foto es un botón (clic, Enter o Espacio). `big` pide más resolución; `src` es el respaldo si esa falla.
  const open = (e) => { e.currentTarget.focus(); onZoom({ src: own ? src : resolveImageSized(line.image, 1600), fallback: src, title: zoomTitle || line.title }); };
  return <button type="button" className="sd-zoom" onClick={open} aria-haspopup="dialog" aria-label={t("adm.f32.zoom", { title: zoomTitle || line.title })}>{img}</button>;
}
