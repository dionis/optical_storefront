// ─────────────────────────────────────────────────────────────────────────────
// pos/StepDone.jsx — «Venta registrada» (fin de Nueva venta).
//
// Dónde se usa: PosSale.jsx. Número de venta, totales, bandeja, receta, estado de la foto con la montura, lo que
// quedó pendiente de completar, los documentos para imprimir o enviar y el botón «Nueva venta».
// Movido TAL CUAL desde PosSale.jsx (F6, 6-dic-2026): el JSX es el mismo, y el estado, los efectos,
// las validaciones y las llamadas al servidor siguen en PosSale.jsx, que le pasa lo que necesita por props.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: MissingData.jsx, SaleDocuments.jsx, icons.jsx, pos/OpticalChange.jsx, i18n/LanguageContext.jsx
// Lo usan: PosSale.jsx
import { useLang } from "../../i18n/LanguageContext.jsx";
import Icon from "../icons.jsx";
import MissingData from "../MissingData.jsx";
import SaleDocuments from "../SaleDocuments.jsx";
import OpticalChange from "./OpticalChange.jsx";

/**
 * Componente React `StepDone`. Props: result, wearSaved, terminal, salePanel, m, reset. El contexto, los datos
 * y las reglas están en la cabecera de este archivo.
 */
export default function StepDone({ result, wearSaved, terminal, salePanel, m, reset }) {
  const { t } = useLang();
  return (
    <div className="pos-done">
      <Icon name="checkCircle" size={40} />
      <h3>{t("adm.pos.done.title", { n: result.number })}</h3>
      {result.sold_on && <p className="pos-wear-status"><Icon name="calendar" size={14} /> {t("adm.sdt.doneAs", { date: result.sold_on })}{result.delivered_at ? ` · ${t("adm.sdt.doneDelivered")}` : ""}</p>}
      <dl className="pos-totals">
        <dt>{t("adm.pos.price.total")}</dt><dd>{m(result.total)}</dd>
        <dt>{t("adm.pos.pay.paid")}</dt><dd>{m(result.paid)}</dd>
        {result.insurance > 0 && <><dt>{t("adm.pos.pay.insurance")}</dt><dd>{m(result.insurance)}</dd></>}
        <dt className="big">{t("adm.pos.pay.balance")}</dt><dd className="big">{m(result.balance)}</dd>
        {result.tray && <><dt>{t("adm.pos.done.tray")}</dt><dd><b>{result.tray}</b></dd></>}
        {result.rx_number && <><dt>{t("adm.pos.done.rx")}</dt><dd>{result.rx_number}</dd></>}
        {result.promised_on && <><dt>{t("adm.pos.done.promised")}</dt><dd>{result.promised_on}</dd></>}
      </dl>
      {wearSaved && (
        <p className={`pos-wear-status ${wearSaved}`}>
          <Icon name={wearSaved === "failed" ? "alert" : wearSaved === "saved" ? "camera" : "clock"} size={14} />{" "}
          {t(wearSaved === "failed" ? "adm.wear.saleNoPhoto" : wearSaved === "saved" ? "adm.wear.saved" : "adm.wear.saving")}
        </p>
      )}
      {result.frame_photo_failed && (
        <p className="pos-wear-status failed">
          <Icon name="alert" size={14} /> {t("adm.pos.own.photoNotSaved")}
        </p>
      )}
      {/* Registrada con datos pendientes: qué falta, cómo completarlo, y el botón para hacerlo ya. */}
      <MissingData missing={result.missing} onComplete={() => salePanel.open(result.id)} />
      <OpticalChange change={result.optical_change} />
      <SaleDocuments saleId={result.id} printer={terminal?.printer} localPhotos={result.frame_photos} rxPending={result.rx_pending === true} />
      <button type="button" className="btn-sm primary" onClick={reset}><Icon name="plus" size={14} /> {t("adm.pos.done.new")}</button>
    </div>
  );
}
