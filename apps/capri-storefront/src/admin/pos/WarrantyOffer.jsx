// ─────────────────────────────────────────────────────────────────────────────
// pos/WarrantyOffer.jsx — el interruptor de UNA garantía del catálogo en Nueva venta (F26).
//
// Dónde se usa: pos/StepPrice.jsx (las de montura, una por montura), pos/LensPicker.jsx (las de antirreflejo junto al antirreflejo elegido y
// las de lentes junto a los lentes). Va APAGADO por omisión: la decide el cliente. El importe cobrado sale de la cotización, no de aquí.
// ── Mapa del módulo (F26) ──
// Usa: i18n/LanguageContext.jsx, pos/warranty.js, f24-ticket-age-warranty.css
// Lo usan: pos/StepPrice.jsx, pos/LensPicker.jsx
// ─────────────────────────────────────────────────────────────────────────────
import { useId } from "react";
import { useLang } from "../../i18n/LanguageContext.jsx";
import { bilingual } from "./warranty.js";
import "../f24-ticket-age-warranty.css";

/** «1 mes» / «12 meses» (y en inglés) con la clave que se le pase: `base` y `base + "One"`. */
export const monthsText = (t, base, n) => t(n === 1 ? `${base}One` : base, { n });
/** «Nombre · 12 meses». */
export const warrantyTitle = (t, lang, w) => `${bilingual(w.name, lang)} · ${monthsText(t, "adm.f24.pos.warrantyMonths", w.months)}`;

const TEST_ID = { frame: "warranty-offer", ar: "ar-warranty-offer", lenses: "lens-warranty-offer" };

/** Props: warranty (entrada del catálogo), on, onChange(bool), money (formato), label (nombre de la montura, para el lector de pantalla). */
export default function WarrantyOffer({ warranty, on, onChange, money, label = "" }) {
  const { t, lang } = useLang();
  const id = useId();
  const price = money(warranty.price_cents / 100);
  const title = warrantyTitle(t, lang, warranty);
  return (
    <label className={`pos-warranty ${on ? "on" : ""}`} htmlFor={id} data-testid={TEST_ID[warranty.applies_to]} data-warranty-id={warranty.id}>
      <input id={id} type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} aria-describedby={`${id}-h`} aria-label={`${title}${label ? ` · ${label}` : ""} · +${price}`} />
      <span className="sw" aria-hidden="true" />
      <span className="tx">
        <b>{title}</b>
        <small id={`${id}-h`}>{t(warranty.taxable ? "adm.f24.pos.warrantyHintTax" : "adm.f24.pos.warrantyHint")}</small>
      </span>
      <span className="pr" aria-hidden="true">+ {price}</span>
    </label>
  );
}
