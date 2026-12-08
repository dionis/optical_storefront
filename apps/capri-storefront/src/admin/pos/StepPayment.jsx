// ─────────────────────────────────────────────────────────────────────────────
// pos/StepPayment.jsx — paso 6 «Pago» de Nueva venta.
//
// Dónde se usa: PosSale.jsx. Resumen de la venta, formas de pago (hasta 6, con su referencia y el efectivo
// entregado), saldo, entrega, fecha de la venta, foto con la montura y avisos al paciente por correo y SMS.
// El reparto sugerido y los saldos (`payRows`, `payState`) los calcula PosSale.jsx con posSaleRules.js.
// Movido TAL CUAL desde PosSale.jsx (F6, 6-dic-2026): el JSX es el mismo, y el estado, los efectos,
// las validaciones y las llamadas al servidor siguen en PosSale.jsx, que le pasa lo que necesita por props.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: HelpTip.jsx, PosSaleSummary.jsx, SaleDateCard.jsx, WearingPhoto.jsx, icons.jsx, pos/posSaleRules.js, posApi.js,
//      components/FieldError.jsx, data/fieldRules.js y 1 más
// Lo usan: PosSale.jsx
import { useLang } from "../../i18n/LanguageContext.jsx";
import Icon from "../icons.jsx";
import HelpTip from "../HelpTip.jsx";
import FieldError from "../../components/FieldError.jsx";
import PosSaleSummary from "../PosSaleSummary.jsx";
import SaleDateCard from "../SaleDateCard.jsx";
import { WearingCaptureCard } from "../WearingPhoto.jsx";
import { methodName } from "../posApi.js";
import { LIMITS } from "../../data/fieldRules.js";
import { EMPTY_PAYMENT, STEPS, centsText, toCents } from "./posSaleRules.js";

/**
 * Componente React `StepPayment`. Props: customer, customerId, q, lines, catalog, rxNew, noRx, pendingRx,
 * approval, delivery, setDelivery, notifyEmail, setNotifyEmail, hasEmail, notifySms, setNotifySms,
 * receiptDetail, setReceiptDetail, store, terminal, ctx, m, setStep, total, payRows, methods, payments,
 * setPayments, rowProblem, payState, soldOn, setSoldOn, busy, wear, setWear. El contexto, los datos y las
 * reglas están en la cabecera de este archivo.
 */
export default function StepPayment({ customer, customerId, q, lines, catalog, rxNew, noRx, pendingRx, rxUse = "full", approval, delivery, setDelivery, notifyEmail, setNotifyEmail, hasEmail, notifySms, setNotifySms, receiptDetail, setReceiptDetail, store, terminal, ctx, m, setStep, total, payRows, methods, payments, setPayments, rowProblem, payState, soldOn, setSoldOn, busy, wear, setWear }) {
  const { t, lang } = useLang();
  return (
    <>
      <PosSaleSummary customer={customer} customerId={customerId} quote={q.quote} lines={lines} catalog={catalog} rx={rxNew} noRx={noRx} rxPending={pendingRx} rxUse={rxUse} approval={approval} delivery={delivery} notifyEmail={notifyEmail && hasEmail} notifySms={notifySms} receiptDetail={receiptDetail} store={store} terminal={terminal} sellerCode={ctx.seller_code} money={m} onEdit={(s) => setStep(STEPS.indexOf(s))} />
      <dl className="pos-totals">
        <dt className="big">{t("adm.pos.price.total")}</dt><dd className="big">{m(total)}</dd>
      </dl>
      {payRows.map((p, i) => {
        const meth = methods.find((x) => x.code === p.method_code);
        const othersCents = payRows.reduce((sum, x, j) => sum + (j === i || x.suggested ? 0 : toCents(x.amount)), 0);
        const set = (patch) => setPayments((ps) => ps.map((x, j) => (j === i ? { ...x, ...patch } : x)));
        const tendered = Number(p.details.tendered) || 0;
        return (
          <div key={i} className="pos-pay">
            <select value={p.method_code} onChange={(e) => set({ method_code: e.target.value, details: {} })} aria-label={t("adm.pos.pay.method")} title={t("adm.pos.pay.method")}>
              <option value="">{t("adm.pos.pay.method")}</option>
              {methods.map((x) => <option key={x.code} value={x.code}>{methodName(x, t, lang)}</option>)}
            </select>
            <input inputMode="decimal" autoComplete="off" enterKeyHint="done" maxLength={LIMITS.amount} value={p.amount} onChange={(e) => set({ amount: e.target.value.replace(/[^\d.]/g, "") })} placeholder={t("adm.pos.pay.amount")} aria-label={t("adm.pos.pay.amount")} />
            <button type="button" className="btn-xs" onClick={() => set({ amount: centsText(toCents(total) - othersCents) })}>{t("adm.pos.pay.rest")}</button>
            {meth?.reference_fields?.map((f) => (
              <input key={f.key} maxLength={f.key === "last4" ? 4 : 80} inputMode={f.key === "last4" ? "numeric" : undefined} autoComplete="off" autoCorrect="off" spellCheck={false} value={p.details[f.key] || ""} onChange={(e) => set({ details: { ...p.details, [f.key]: f.key === "last4" ? e.target.value.replace(/\D/g, "") : e.target.value } })}
                placeholder={`${meth.builtin ? t(`adm.pos.ref.${f.key}`) : (lang === "en" && f.label_en) || f.label || f.key}${f.required ? " *" : ""}`}
                aria-label={meth.builtin ? t(`adm.pos.ref.${f.key}`) : f.label || f.key} />
            ))}
            {meth?.counts_as_cash && (
              <>
                <input inputMode="decimal" autoComplete="off" enterKeyHint="done" maxLength={LIMITS.amount} value={p.details.tendered || ""} onChange={(e) => set({ details: { ...p.details, tendered: e.target.value.replace(/[^\d.]/g, "") } })} placeholder={t("adm.pos.pay.tendered")} aria-label={t("adm.pos.pay.tendered")} />
                {tendered > 0 && <small className="pos-change-due">{t("adm.pos.pay.change", { v: m(Math.max(0, tendered - (Number(p.amount) || 0))) })}</small>}
              </>
            )}
            <FieldError error={rowProblem(p)} />
            {p.suggested && p.amount && <small className="muted pos-pay-note">{t("adm.pos.pay.suggested")}</small>}
            {payments.length > 1 && <button type="button" className="btn-xs warn" onClick={() => setPayments((ps) => ps.filter((_, j) => j !== i))} aria-label={t("adm.pos.remove")} title={t("adm.pos.remove")}><Icon name="trash" size={12} /></button>}
          </div>
        );
      })}
      {payments.length < 6 && <button type="button" className="btn-sm" onClick={() => setPayments((ps) => [...ps, EMPTY_PAYMENT])}><Icon name="plus" size={14} /> {t("adm.pos.pay.another")}</button>}
      <dl className="pos-totals">
        <dt>{t("adm.pos.pay.paid")}</dt><dd>{m(payState.paid)}</dd>
        {payState.ins > 0 && <><dt>{t("adm.pos.pay.insurance")}</dt><dd>{m(payState.ins)}</dd></>}
        <dt className="big">{t("adm.pos.pay.balance")}<HelpTip topic="pos.step.payment" /></dt><dd className={`big ${payState.balance < 0 ? "neg" : ""}`}>{m(payState.balance)}</dd>
      </dl>
      {payState.balance < 0 && <div className="adm-demo-banner">{t("adm.err.pos.overpaid")}</div>}
      <fieldset className="pos-wears">
        <legend>{t("adm.pos.pay.delivery")}</legend>
        <label><input type="radio" checked={delivery === "pickup"} onChange={() => setDelivery("pickup")} /> {t("adm.pos.pay.pickup")}</label>
        <label><input type="radio" checked={delivery === "ship"} onChange={() => setDelivery("ship")} /> {t("adm.pos.pay.ship")}</label>
      </fieldset>
      {delivery === "ship" && !(customer.address_1 && customer.city && customer.postal_code) && <div className="adm-demo-banner">{t("adm.err.pos.address_required_to_ship")}</div>}
      <SaleDateCard value={soldOn} onChange={setSoldOn} timeZone={ctx?.timezone} maxDays={ctx?.backdate_max_days ?? 366} disabled={busy} balance={payState.balance} />
      <WearingCaptureCard value={wear} onChange={setWear} busy={busy} />
      {/* Avisos al paciente: un interruptor por canal, para no saturar su correo ni su teléfono. */}
      <fieldset className="pos-notify">
        <legend>{t("adm.pos.pay.notifyTitle")}</legend>
        <label className={`pos-switch ${hasEmail ? "" : "is-off"}`}>
          <input type="checkbox" role="switch" checked={notifyEmail && hasEmail} disabled={!hasEmail} onChange={(e) => setNotifyEmail(e.target.checked)} />
          <span className="pos-switch-t"><b><Icon name="mail" size={15} /> {t("adm.pos.pay.notify")}</b><small>{hasEmail ? customer.email.trim() : t("adm.pos.pay.notifyNoEmail")}</small></span>
        </label>
        {notifyEmail && hasEmail && (
          <div className="pos-receipt-detail">
            <label className="pos-check"><input type="checkbox" checked={receiptDetail} onChange={(e) => setReceiptDetail(e.target.checked)} /> {t("adm.pos.pay.notifyDetail")}</label>
            <small className="muted">{t(receiptDetail ? "adm.pos.pay.notifyDetailOn" : "adm.pos.pay.notifySimple")}</small>
          </div>
        )}
        <label className="pos-switch">
          <input type="checkbox" role="switch" checked={notifySms} onChange={(e) => setNotifySms(e.target.checked)} />
          <span className="pos-switch-t"><b><Icon name="phone" size={15} /> {t("adm.pos.pay.notifySms")}</b><small>{customer.phone.trim() || "—"} · {t("adm.pos.pay.notifySmsHint")}</small></span>
        </label>
      </fieldset>
    </>
  );
}
