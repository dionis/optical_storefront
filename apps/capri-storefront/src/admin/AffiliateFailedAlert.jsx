// Dónde se usa: el aviso rojo «Pagos a afiliados sin realizar (n) · $» de Estado de tienda (tienda en línea y «todas») y del Ejecutivo, y la
// insignia del menú Referidos (AdminDashboard.jsx). F19 (7-dic-2026). Se abre en la ventana de detalle estándar (una fila por pago fallido; su suma es la
// cifra del aviso, al centavo) y lleva a Referidos → Pagos, donde se reintenta o se marca pagado a mano.
// Lee: GET /admin/referrals/payouts?status=failed (la misma lista de la pestaña «Pagos»; el servidor la une a las alertas del tablero, SPEC S6).
//      Decisión: no se lee `affiliate_payouts` de /admin/store-status porque esa ruta responde UNA tienda física por llamada y el aviso es de la
//      tienda en línea / «todas»; la lista es la misma verdad y alimenta Estado de tienda, Ejecutivo y el menú con UNA sola petición en caché.
// Escribe: nada
// Usa: adminPayouts.js, payoutParts.jsx, detail/DetailHost.jsx, ui/index.js
// Lo usan: StoreStatus.jsx, ExecutiveHub.jsx, AdminDashboard.jsx
// Estilos: f19-payouts.css
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";
import { Money } from "./ui/index.js";
import { useDetail } from "./detail/DetailHost.jsx";
import { useFailedPayouts } from "./useFailedPayouts.js";
import { failedSpec } from "./payoutParts.jsx";
import "./f19-payouts.css";

/**
 * @param {object} props
 * @param {object} props.me Persona con sesión (GET /admin/team/me).
 * @param {(tab: string, params?: object) => void} [props.go] Navegación del panel.
 * @param {boolean} props.enabled Verdadero solo si quien mira ve Referidos y está en la vista de la tienda en línea / «todas».
 * @param {"strip"|"chip"} [props.variant="strip"] «strip»: franja ancha (Estado de tienda). «chip»: píldora compacta para el encabezado del Ejecutivo.
 */
export default function AffiliateFailedAlert({ me, go, enabled, variant = "strip" }) {
  const { t, lang } = useLang();
  const { failed } = useFailedPayouts(enabled);
  const dt = useDetail({ me, go });
  if (!enabled || !failed || failed.n === 0) return null;
  const open = dt.card(failedSpec({ t, lang, id: "aff-failed", failed })).onOpen;
  const text = t("adm.f19.alert.title", { n: failed.n });
  const label = <>{text} · <Money v={failed.cents / 100} cents={false} /></>;
  if (variant === "chip") {
    return (
      <>
        <button type="button" className="f19-alert-chip" onClick={open} data-testid="aff-failed-chip" aria-haspopup="dialog">
          <Icon name="alert" size={13} />{label}
        </button>
        {dt.render()}
      </>
    );
  }
  return (
    <div className="f19-alert" role="alert" data-testid="aff-failed-alert">
      <Icon name="alert" size={16} />
      <b className="f19-alert-text">{label}</b>
      <span className="f19-alert-actions">
        <button type="button" className="btn-sm" onClick={open} data-testid="aff-failed-open">{t("adm.f19.alert.see")}</button>
        {go && <button type="button" className="btn-sm primary" onClick={() => go("referrals", { sub: "payouts" })} data-testid="aff-failed-go">{t("adm.f19.alert.go")}</button>}
      </span>
      {dt.render()}
    </div>
  );
}
