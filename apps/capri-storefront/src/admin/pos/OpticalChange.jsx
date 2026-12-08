// ─────────────────────────────────────────────────────────────────────────────
// pos/OpticalChange.jsx — «Cambio por ojo» (receta nueva frente a la que usa hoy).
//
// Dónde se ve: paso Precio (cotización) y pantalla «Venta registrada». Solo pantalla: nunca
// va en recibos, correos ni la hoja. Los números los calcula el servidor (`optical_change`).
// Movido tal cual desde PosSale.jsx (F6).
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: i18n/LanguageContext.jsx
// Lo usan: pos/StepDone.jsx, pos/StepPrice.jsx
import { useLang } from "../../i18n/LanguageContext.jsx";

/** Cambio por ojo (solo pantalla: nunca va en recibos, correos ni la hoja). */
export default function OpticalChange({ change }) {
  const { t } = useLang();
  if (!change) return null;
  const fmt = (v) => (v == null ? "—" : `${v > 0 ? "+" : ""}${Number(v).toFixed(2)}`);
  return (
    <div className={`pos-change ${change.significant ? "warn" : ""}`}>
      <b>{t("adm.pos.change.title")}</b>
      <table>
        <thead><tr><th />{["sph", "cyl", "axis", "add", "se"].map((k) => <th key={k}>{t(`adm.pos.change.${k}`)}</th>)}</tr></thead>
        <tbody>
          {["od", "os"].map((eye) => (
            <tr key={eye} className={change[eye].significant ? "sig" : ""}>
              <th scope="row">{t(`adm.pos.rx.${eye}`)}</th>
              <td>{fmt(change[eye].sph)}</td><td>{fmt(change[eye].cyl)}</td>
              <td>{change[eye].axis == null ? "—" : `${change[eye].axis}°`}</td>
              <td>{fmt(change[eye].add)}</td><td>{fmt(change[eye].se)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small>
        {change.months_since_worn == null ? t("adm.pos.change.noDate") : t("adm.pos.change.months", { n: change.months_since_worn })}
        {" · "}{change.significant ? t("adm.pos.change.significant") : t("adm.pos.change.small")}
      </small>
    </div>
  );
}
