// ── Mapa del módulo (FD · 6-dic-2026) ──
// Qué es: Campos del destino de pago (banco, Zelle, PayPal, Venmo, CashApp; Stripe Connect y PayPal Payouts para
//         liquidaciones automáticas futuras), compartidos por el formulario de Referidos del panel y el portal del
//         promotor (`/promotor`).
// Usa: icons.jsx, i18n/LanguageContext.jsx
// Lo usan: ReferralDetailPanel.jsx, Referrals.jsx, pages/SellerDashboard.jsx
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";

/**
 * Reusable payout destination fields shared by Admin Referrals form and the
 * Promoter Self-Service portal (`/promotor`).
 * Captures manual bank/Zelle/PayPal/Venmo/CashApp details plus Stripe Connect
 * and PayPal Payouts identifiers for future automated settlements.
 */

/**
 * Métodos de cobro que se pueden elegir para un promotor (cuenta bancaria, Zelle, PayPal, Venmo, CashApp…),
 * con su clave de texto.
 */
export const PAYOUT_METHOD_OPTIONS = [
  "bank_transfer",
  "paypal",
  "stripe_connect",
  "zelle",
  "venmo",
  "cashapp",
  "other",
];

/**
 * Cuenta de cobro vacía: método sin elegir y todos los campos (banco, Zelle, PayPal, Venmo, CashApp, Stripe
 * Connect…) en blanco.
 */
export const EMPTY_PAYOUT_ACCOUNT = {
  method: "",
  holder_name: "",
  entity_type: "individual",
  country: "US",
  currency: "USD",
  payout_email: "",
  tax_id: "",
  stripe_account_id: "",
  stripe_account_type: "express",
  paypal_recipient_type: "EMAIL",
  paypal_recipient_value: "",
  bank_name: "",
  account_type: "checking",
  account_number: "",
  routing_or_swift: "",
  identifier: "",
  notes: "",
};

/**
 * Convierte la cuenta que guardó el servidor en el estado del formulario. Con `masked`, los datos sensibles
 * llegan enmascarados y el formulario no los puede reescribir sin teclearlos de nuevo.
 */
export function hydratePayoutAccount(source, masked) {
  const base = { ...EMPTY_PAYOUT_ACCOUNT };
  const s = source || masked || null;
  if (!s) return base;
  return {
    ...base,
    method: s.method || "",
    holder_name: s.holder_name || "",
    entity_type: s.entity_type || "individual",
    country: s.country || "US",
    currency: s.currency || "USD",
    payout_email: source?.payout_email || "",
    tax_id: source?.tax_id || "",
    stripe_account_id: s.stripe_account_id || "",
    stripe_account_type: s.stripe_account_type || "express",
    paypal_recipient_type: s.paypal_recipient_type || "EMAIL",
    paypal_recipient_value: source?.paypal_recipient_value || "",
    bank_name: s.bank_name || "",
    account_type: s.account_type || "checking",
    account_number: source?.account_number || "",
    routing_or_swift: source?.routing_or_swift || "",
    identifier: source?.identifier || "",
    notes: s.notes || "",
    _account_last4: s.account_last4 || null,
    _tax_id_last4: s.tax_id_last4 || null,
    _masked_summary: masked?.summary || null,
  };
}

/**
 * Convierte el formulario en el cuerpo que se envía al servidor (solo los campos del método elegido, sin
 * espacios). Devuelve null si no hay método.
 */
export function cleanPayoutPayload(form) {
  if (!form || !form.method) return null;
  const out = {
    method: form.method,
    holder_name: (form.holder_name || "").trim(),
    entity_type: form.entity_type || "individual",
    country: (form.country || "US").trim().toUpperCase(),
    currency: (form.currency || "USD").trim().toUpperCase(),
    payout_email: (form.payout_email || "").trim() || null,
    notes: (form.notes || "").trim() || null,
  };
  if (form.tax_id && form.tax_id.trim()) out.tax_id = form.tax_id.trim();
  if (form.method === "stripe_connect") {
    if (form.stripe_account_id?.trim()) out.stripe_account_id = form.stripe_account_id.trim();
    out.stripe_account_type = form.stripe_account_type || "express";
  } else if (form.method === "paypal") {
    out.paypal_recipient_type = form.paypal_recipient_type || "EMAIL";
    out.paypal_recipient_value = (form.paypal_recipient_value || form.payout_email || "").trim() || null;
  } else if (form.method === "bank_transfer") {
    out.bank_name = (form.bank_name || "").trim() || null;
    out.account_type = form.account_type || "checking";
    if (form.account_number?.trim()) out.account_number = form.account_number.trim();
    if (form.routing_or_swift?.trim()) out.routing_or_swift = form.routing_or_swift.trim();
  } else {
    out.identifier = (form.identifier || form.payout_email || "").trim() || null;
  }
  return out;
}

/**
 * Componente React `PayoutAccountFields`. Props: value, onChange, readOnly. El contexto, los datos y las
 * reglas están en la cabecera de este archivo.
 */
export default function PayoutAccountFields({ value, onChange, readOnly = false }) {
  const { t } = useLang();
  const v = value || EMPTY_PAYOUT_ACCOUNT;
  const set = (k, val) => onChange({ ...v, [k]: val });

  if (readOnly) {
    return (
      <div className="ref-payout-ro">
        <div className="ref-payout-ro-title"><Icon name="wallet" size={15} />{t("adm.ref.payoutTitle")}</div>
        <div className="muted" style={{ fontSize: 13 }}>
          {v._masked_summary || t("adm.ref.payoutEmpty")}
        </div>
        <small className="muted">{t("adm.ref.payoutRestricted")}</small>
      </div>
    );
  }

  return (
    <div className="ref-payout-box">
      <div className="ref-payout-head">
        <span className="ref-section-title"><Icon name="wallet" size={15} />{t("adm.ref.payoutTitle")}</span>
        <small className="muted">{t("adm.ref.payoutFutureHint")}</small>
      </div>
      <div className="ref-form-grid">
        <label className="adm-field">
          {t("adm.ref.payoutMethod")}
          <select className="adm-input" value={v.method} onChange={(e) => set("method", e.target.value)}>
            <option value="">{t("adm.ref.payoutNone")}</option>
            {PAYOUT_METHOD_OPTIONS.map((m) => (
              <option key={m} value={m}>{t(`adm.ref.method.${m}`)}</option>
            ))}
          </select>
        </label>

        {v.method && (
          <>
            <label className="adm-field">
              {t("adm.ref.payoutHolder")} *
              <input className="adm-input" value={v.holder_name} onChange={(e) => set("holder_name", e.target.value)} placeholder={t("adm.ref.payoutHolderPh")} />
            </label>
            <label className="adm-field">
              {t("adm.ref.payoutEntity")}
              <select className="adm-input" value={v.entity_type} onChange={(e) => set("entity_type", e.target.value)}>
                <option value="individual">{t("adm.ref.entity.individual")}</option>
                <option value="company">{t("adm.ref.entity.company")}</option>
              </select>
            </label>
            <label className="adm-field">
              {t("adm.ref.payoutCountry")}
              <input className="adm-input" maxLength={2} value={v.country} onChange={(e) => set("country", e.target.value.toUpperCase())} placeholder="US" />
            </label>
            <label className="adm-field">
              {t("adm.ref.payoutCurrency")}
              <input className="adm-input" maxLength={3} value={v.currency} onChange={(e) => set("currency", e.target.value.toUpperCase())} placeholder="USD" />
            </label>
            <label className="adm-field">
              {t("adm.ref.payoutEmail")}
              <input className="adm-input" type="email" value={v.payout_email} onChange={(e) => set("payout_email", e.target.value)} placeholder="pagos@ejemplo.com" />
            </label>

            {v.method === "stripe_connect" && (
              <>
                <label className="adm-field">
                  {t("adm.ref.stripeAccountId")}
                  <input className="adm-input" value={v.stripe_account_id} onChange={(e) => set("stripe_account_id", e.target.value)} placeholder="acct_..." />
                </label>
                <label className="adm-field">
                  {t("adm.ref.stripeType")}
                  <select className="adm-input" value={v.stripe_account_type} onChange={(e) => set("stripe_account_type", e.target.value)}>
                    <option value="express">Express</option>
                    <option value="standard">Standard</option>
                  </select>
                </label>
              </>
            )}

            {v.method === "paypal" && (
              <>
                <label className="adm-field">
                  {t("adm.ref.paypalType")}
                  <select className="adm-input" value={v.paypal_recipient_type} onChange={(e) => set("paypal_recipient_type", e.target.value)}>
                    <option value="EMAIL">EMAIL</option>
                    <option value="PHONE">PHONE</option>
                    <option value="PAYPAL_ID">PAYPAL_ID</option>
                  </select>
                </label>
                <label className="adm-field">
                  {t("adm.ref.paypalTarget")} *
                  <input className="adm-input" value={v.paypal_recipient_value} onChange={(e) => set("paypal_recipient_value", e.target.value)} placeholder="paypal@ejemplo.com" />
                </label>
              </>
            )}

            {v.method === "bank_transfer" && (
              <>
                <label className="adm-field">
                  {t("adm.ref.bankName")} *
                  <input className="adm-input" value={v.bank_name} onChange={(e) => set("bank_name", e.target.value)} />
                </label>
                <label className="adm-field">
                  {t("adm.ref.accountType")}
                  <select className="adm-input" value={v.account_type} onChange={(e) => set("account_type", e.target.value)}>
                    <option value="checking">{t("adm.ref.accType.checking")}</option>
                    <option value="savings">{t("adm.ref.accType.savings")}</option>
                    <option value="clabe">{t("adm.ref.accType.clabe")}</option>
                    <option value="iban">{t("adm.ref.accType.iban")}</option>
                    <option value="other">{t("adm.ref.accType.other")}</option>
                  </select>
                </label>
                <label className="adm-field">
                  {t("adm.ref.accountNumber")} {!v._account_last4 && "*"}
                  <input
                    className="adm-input"
                    value={v.account_number}
                    onChange={(e) => set("account_number", e.target.value)}
                    placeholder={v._account_last4 ? `••••${v._account_last4}` : t("adm.ref.accountNumberPh")}
                  />
                </label>
                <label className="adm-field">
                  {t("adm.ref.routingSwift")}
                  <input className="adm-input" value={v.routing_or_swift} onChange={(e) => set("routing_or_swift", e.target.value)} />
                </label>
              </>
            )}

            {["zelle", "venmo", "cashapp", "other"].includes(v.method) && (
              <label className="adm-field">
                {t("adm.ref.payoutIdentifier")} *
                <input className="adm-input" value={v.identifier} onChange={(e) => set("identifier", e.target.value)} placeholder={t("adm.ref.payoutIdentifierPh")} />
              </label>
            )}

            <label className="adm-field">
              {t("adm.ref.taxId")}
              <input
                className="adm-input"
                value={v.tax_id}
                onChange={(e) => set("tax_id", e.target.value)}
                placeholder={v._tax_id_last4 ? `••••${v._tax_id_last4}` : t("adm.ref.taxIdPh")}
              />
            </label>
            <label className="adm-field" style={{ gridColumn: "1 / -1" }}>
              {t("adm.ref.payoutNotes")}
              <input className="adm-input" value={v.notes} onChange={(e) => set("notes", e.target.value)} />
            </label>
          </>
        )}
      </div>
    </div>
  );
}
