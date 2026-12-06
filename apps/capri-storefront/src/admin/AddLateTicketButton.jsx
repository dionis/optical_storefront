// ─────────────────────────────────────────────────────────────────────────────
// AddLateTicketButton.jsx — «Agregar ticket atrasado»: el botón de la cabecera de los informes del mes.
//
// Dónde se usa: Estado mensual de tienda (StoreMonthStatement.jsx, que cubre también «Por partida»), Contabilidad por categorías
// (FinanceReport.jsx) y Ventas de tienda (PosSales.jsx), en las acciones de la cabecera.
//
// F10 (6-dic-2026) · LOS MESES NO SE CONGELAN (dueño, 6-dic-2026: «hay veces que se pierden algunos comprobantes de venta y
// por eso hay que facilitar la inserción del ticket de venta en el mes que corresponde»). Al pulsarlo se abre Nueva venta con
// la fecha ya puesta: el último día del mes mostrado (hoy si ese mes es el actual: entonces no hay atraso y la venta es normal).
// La navegación lleva solo `{ date, store, month, from }` (nada de datos de personas) por el `go()` del panel.
//  · Solo lo ven los roles que hoy abren Nueva venta (lateTicketAccess.js).
//  · Hace falta una tienda concreta: con «Todas las tiendas» el botón explica que hay que elegirla en el selector de tienda que
//    ya tiene la pantalla; no hay otro selector.
//  · Si el rol no puede ir tan atrás (`backdate_max_days`), Nueva venta lo explica en la franja con el texto de siempre.
// ── Mapa del módulo (F10 · 6-dic-2026) ──
// Usa: lateTicket.js, lateTicketAccess.js, icons.jsx, components/Feedback.jsx, ui/dates.js
// Lo usan: StoreMonthStatement.jsx, FinanceReport.jsx, PosSales.jsx
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import { lateTicketNav } from "./lateTicket.js";
import { canAddLateTicket } from "./lateTicketAccess.js";
import { todayYmd } from "./ui/dates.js";

/**
 * Componente React `AddLateTicketButton`. Props: me, go, month («YYYY-MM» mostrado), storeId (vacío = todas), from
 * (`{tab, sub?}` de la pantalla de origen), className.
 */
export default function AddLateTicketButton({ me, go, month, storeId, from, className = "adm-btn" }) {
  const { t } = useLang();
  const { toast } = useFeedback();
  if (typeof go !== "function" || !canAddLateTicket(me)) return null;
  const click = () => {
    const nav = lateTicketNav({ month, today: todayYmd(), store: storeId, from });
    if (!nav) { toast({ tone: "info", title: t("adm.late.pickStore") }); return; }
    go("pos", { late: nav });
  };
  return (
    <button type="button" className={className} onClick={click} data-testid="add-late-ticket" title={t("adm.late.hint")}>
      <Icon name="plus" size={14} /> {t("adm.late.add")}
    </button>
  );
}
