// ─────────────────────────────────────────────────────────────────────────────
// pos/StepCustomer.jsx — paso 1 «Paciente» de Nueva venta.
//
// Dónde se usa: PosSale.jsx. Buscar a un paciente ya registrado o escribir uno nuevo (nombre, apellido,
// correo, teléfono, nacimiento, dirección de envío), avisar si el teléfono o el correo ya existen y, si
// usa espejuelos, medir aquí la graduación que usa hoy para compararla con la receta nueva.
// Movido TAL CUAL desde PosSale.jsx (F6, 6-dic-2026): el JSX es el mismo, y el estado, los efectos,
// las validaciones y las llamadas al servidor siguen en PosSale.jsx, que le pasa lo que necesita por props.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: AddressInput.jsx, HelpTip.jsx, PosRx.jsx, icons.jsx, pos/posSaleRules.js, components/FieldError.jsx,
//      data/fieldRules.js, i18n/LanguageContext.jsx
// Lo usan: PosSale.jsx
import { useLang } from "../../i18n/LanguageContext.jsx";
import Icon from "../icons.jsx";
import AddressInput from "../AddressInput.jsx";
import FieldError from "../../components/FieldError.jsx";
import HelpTip from "../HelpTip.jsx";
import RxForm from "../PosRx.jsx";
import { birthMax, LIMITS, typedEmail, typedPhone, typedZip } from "../../data/fieldRules.js";
import { ageFrom, rxFilled } from "./posSaleRules.js";

/**
 * Componente React `StepCustomer`. Props: custQ, setCustQ, custHits, pickCustomer, customerId, dupNotices,
 * dup, dismissDup, customer, setCustomer, setC, custField, requireEmail, custInfo, m, newCustomer, addressRef,
 * wears, setWears, showCustErrors, rxWorn, setRxWorn, wornCheck, worn, setWorn, wornFrame, setWornFrame. El
 * contexto, los datos y las reglas están en la cabecera de este archivo.
 */
export default function StepCustomer({ custQ, setCustQ, custHits, pickCustomer, customerId, dupNotices, dup, dismissDup, customer, setCustomer, setC, custField, requireEmail, custInfo, m, newCustomer, addressRef, wears, setWears, showCustErrors, rxWorn, setRxWorn, wornCheck, worn, setWorn, wornFrame, setWornFrame }) {
  const { t } = useLang();
  return (
    <>
      <div className="pos-cust-grid">
      <div className="pos-cust-main">
      <label className="pos-search">
        <Icon name="search" size={16} />
        <input type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={80} value={custQ} onChange={(e) => setCustQ(e.target.value)} placeholder={t("adm.pos.cust.search")} aria-label={t("adm.pos.cust.search")} />
      </label>
      {custHits.length > 0 && (
        <ul className="pos-hits">
          {custHits.map((c) => (
            <li key={c.id}><button type="button" onClick={() => pickCustomer(c)}>
              <b>{[c.first_name, c.last_name].filter(Boolean).join(" ") || c.email}</b>
              <small className="muted">{[c.phone, c.email].filter(Boolean).join(" · ")}</small>
            </button></li>
          ))}
        </ul>
      )}
      {!customerId && dupNotices.map((k) => {
        const c = dup[k].hit;
        const name = [c.first_name, c.last_name].filter(Boolean).join(" ") || c.email || c.phone || "";
        return (
          <div key={k} className="pos-dup" role="status">
            <Icon name="info" size={15} />
            <span>{t(`adm.pos.dup.${k}`, { name })}<small className="muted">{[k === "phone" ? c.email : c.phone].filter(Boolean).join("")}</small></span>
            <span className="pos-dup-actions">
              <button type="button" className="btn-xs primary" onClick={() => pickCustomer(c)}><Icon name="user" size={12} /> {t("adm.pos.dup.use")}</button>
              <button type="button" className="btn-xs" onClick={() => dismissDup(k)}>{t("adm.pos.dup.other")}</button>
            </span>
          </div>
        );
      })}
      <div className="pos-form">
        <label>{t("adm.pos.cust.first")}<input maxLength={LIMITS.name} value={customer.first_name} onChange={setC("first_name")} autoComplete="off" autoCapitalize="words" autoCorrect="off" spellCheck={false} enterKeyHint="next" {...custField("first_name").props} /><FieldError error={custField("first_name").problem} /></label>
        <label>{t("adm.pos.cust.last")}<input maxLength={LIMITS.name} value={customer.last_name} onChange={setC("last_name")} autoComplete="off" autoCapitalize="words" autoCorrect="off" spellCheck={false} enterKeyHint="next" {...custField("last_name").props} /><FieldError error={custField("last_name").problem} /></label>
        <label><span>{t("adm.pos.cust.email")}{!requireEmail && <small className="pos-opt"> · {t("adm.pos.cust.optional")}</small>}</span><input type="email" inputMode="email" maxLength={LIMITS.email} value={customer.email} onChange={setC("email", typedEmail)} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" {...custField("email").props} /><FieldError error={custField("email").problem} /></label>
        <label>{t("adm.pos.cust.phone")}<input type="tel" inputMode="tel" maxLength={LIMITS.phone} value={customer.phone} onChange={setC("phone", typedPhone)} autoComplete="off" enterKeyHint="next" {...custField("phone").props} /><FieldError error={custField("phone").problem} /></label>
        <label>
          <span className="pos-birth-lbl">
            {t("adm.pos.cust.birth")}
            {/* La edad ya calculada, al lado: el dato con el que de verdad se trabaja. */}
            {ageFrom(customer.birth_date) !== null && <b className="pos-age">{t("adm.pos.cust.age", { n: ageFrom(customer.birth_date) })}</b>}
          </span>
          <input type="date" autoComplete="off" max={birthMax()} value={customer.birth_date} onChange={setC("birth_date")} {...custField("birth_date").props} />
          <FieldError error={custField("birth_date").problem} />
        </label>
      </div>
      </div>
      <div className="pos-cust-side">
        {customerId && (
          <div className="pos-picked">
            <Icon name="user" size={14} /> {t("adm.pos.cust.existing")}
            {/* Historial de compras (backend lib/patient-purchases.ts): todas las tiendas y la web. */}
            {custInfo?.purchase_summary?.purchases ? (
              <span className={`pos-repeat tier-${custInfo.purchase_summary.tier}`} title={t("adm.pos.repeat.hint")}>
                {t(`adm.pos.repeat.tier.${custInfo.purchase_summary.tier}`)} · {t("adm.pos.repeat.count", { n: custInfo.purchase_summary.purchases })}
                {custInfo.purchase_summary.last_at ? ` · ${t("adm.pos.repeat.last", { date: String(custInfo.purchase_summary.last_at).slice(0, 10) })}` : ""}
                {` · ${t("adm.pos.repeat.total", { v: m(custInfo.purchase_summary.total) })}`}
              </span>
            ) : custInfo?.sales?.length ? ` · ${t("adm.pos.cust.purchases", { n: custInfo.sales.length })}` : ` · ${t("adm.pos.repeat.first")}`}
            <button type="button" className="btn-xs" onClick={newCustomer}>{t("adm.pos.cust.new")}</button>
          </div>
        )}
      <details className="pos-address" ref={addressRef}>
        <summary>{t("adm.pos.cust.address")}</summary>
        <div className="pos-form">
          <label>{t("adm.pos.cust.address1")}<AddressInput maxLength={LIMITS.street} value={customer.address_1} onChange={setC("address_1")} {...custField("address_1").props} onPick={(p) => setCustomer((c) => ({ ...c, address_1: p.area ? "" : p.address_1 || c.address_1, city: p.city || c.city, province: p.state || c.province, postal_code: p.postal_code || c.postal_code }))} /><FieldError error={custField("address_1").problem} /></label>
          <label>{t("adm.pos.cust.city")}<input maxLength={LIMITS.city} value={customer.city} onChange={setC("city")} autoComplete="off" autoCapitalize="words" enterKeyHint="next" {...custField("city").props} /><FieldError error={custField("city").problem} /></label>
          <label>{t("adm.pos.cust.state")}<input maxLength={LIMITS.state} value={customer.province} onChange={setC("province")} autoComplete="off" autoCapitalize="characters" enterKeyHint="next" {...custField("province").props} /><FieldError error={custField("province").problem} /></label>
          <label>{t("adm.pos.cust.zip")}<AddressInput mode="zip" inputMode="numeric" maxLength={LIMITS.zip} value={customer.postal_code} onChange={setC("postal_code", typedZip)} {...custField("postal_code").props} onPick={(p) => setCustomer((c) => ({ ...c, city: p.city || c.city, province: p.state || c.province, postal_code: p.postal_code || c.postal_code }))} /><FieldError error={custField("postal_code").problem} /></label>
        </div>
      </details>
      <fieldset className="pos-wears">
        <legend>{t("adm.pos.cust.wears")}</legend>
        <label><input type="radio" checked={wears === true} onChange={() => setWears(true)} /> {t("adm.pos.yes")}</label>
        <label><input type="radio" checked={wears === false} onChange={() => setWears(false)} /> {t("adm.pos.no")}</label>
        <FieldError error={showCustErrors && wears === null ? "val.wears" : null} />
      </fieldset>
      </div>
      </div>
      {/* Usa espejuelos: se mide lo que usa hoy aquí mismo, para compararlo con la receta nueva
          y ver si la vista ha empeorado (aviso de cambio óptico en Precio y en el recibo). */}
      {wears && (
        <div className="pos-worn-now">
          <p className="adm-sub">{t("adm.pos.worn.hint")}</p>
          <h3>{t("adm.pos.rx.worn")}<HelpTip topic="pos.rx.worn" /></h3>
          {custInfo?.last_prescription && <small className="muted">{t("adm.pos.rx.proposed")}</small>}
          {/* Misma cuadrícula que la receta nueva; aquí la altura no es obligatoria (el lensómetro no la da). */}
          <RxForm mode="worn" idp="worn" value={rxWorn} onChange={setRxWorn} type={rxWorn.type} errors={wornCheck.errors} warnings={wornCheck.warnings}
            showErrors={showCustErrors || rxFilled(rxWorn)} showMissingDate={showCustErrors} worn={worn} onWornChange={setWorn} wornFrame={wornFrame} onWornFrameChange={setWornFrame} history={custInfo?.history || []} />
        </div>
      )}
    </>
  );
}
