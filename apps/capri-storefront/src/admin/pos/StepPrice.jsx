// ─────────────────────────────────────────────────────────────────────────────
// pos/StepPrice.jsx — paso 5 «Precio y descuento» de Nueva venta.
//
// Dónde se usa: PosSale.jsx. La cotización del servidor (POST /admin/pos/quote) línea por línea, la promoción
// de la tienda, el descuento manual, los totales, el cambio óptico y la petición de aprobación al dueño.
// Aquí no se suma ni se multiplica ningún precio: todo viene en `q`.
// Movido TAL CUAL desde PosSale.jsx (F6, 6-dic-2026): el JSX es el mismo, y el estado, los efectos,
// las validaciones y las llamadas al servidor siguen en PosSale.jsx, que le pasa lo que necesita por props.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: HelpTip.jsx, adminPromotions.js, icons.jsx, pos/OpticalChange.jsx, pricing/promo.js, i18n/LanguageContext.jsx
// Lo usan: PosSale.jsx
import { Fragment } from "react";
import { useLang } from "../../i18n/LanguageContext.jsx";
import Icon from "../icons.jsx";
import HelpTip from "../HelpTip.jsx";
import OpticalChange from "./OpticalChange.jsx";
import { promoOf } from "../pricing/promo.js";
import { promoEffect } from "../adminPromotions.js";
import WarrantyOffer, { monthsText, warrantyTitle } from "./WarrantyOffer.jsx";
import { bilingual, includedFor, offersFor, splitQuote } from "./warranty.js";

/**
 * Componente React `StepPrice`. Props: frameCards, q, qStatus, store, promoId, setPromoId, promoRef,
 * setPromoRef, promo, promoWaitsRef, custInfo, discount, setDiscount, ctx, m, busy, askApproval, approval,
 * reason, setReason. El contexto, los datos y las reglas están en la cabecera de este archivo.
 * F24: `lines` (las del asistente), `warranty` (el ajuste «Garantía de montura» o null) y `onWarranty(key, on)`: el interruptor de la garantía
 * y su renglón propio en la tabla y en los totales (la garantía no lleva descuento: la lista de la cotización la trae dentro y aquí se separa).
 */
export default function StepPrice({ lines = [], warranties = [], onWarranty = () => {}, frameCards, q, qStatus, store, promoId, setPromoId, promoRef, setPromoRef, promo, promoWaitsRef, custInfo, discount, setDiscount, ctx, m, busy, askApproval, approval, reason, setReason }) {
  const { t, lang } = useLang();
  const sp = q ? splitQuote(q.quote) : null;
  return (
    <>
      {frameCards}
      {!q && <div className={`adm-src-note ${qStatus === "error" ? "" : "loading"}`}>{t(qStatus === "error" ? "adm.pos.flow.pending" : "adm.ord.loading")}</div>}
      {q && qStatus === "error" && <div className="adm-demo-banner"><Icon name="alert" size={14} /> {t("adm.pos.flow.stale")}</div>}
      {q && (
        <>
          <table className="adm-table responsive pos-quote">
            <thead><tr><th>{t("adm.pos.price.item")}</th><th>{t("adm.pos.price.list")}</th><th>{t("adm.pos.price.tax")}</th><th>{t("adm.pos.price.total")}</th></tr></thead>
            <tbody>
              {q.quote.lines.map((l, i) => {
                const sl = sp.lines[i];
                return [
                  <tr key={i} className={l.below_minimum ? "warn" : ""}>
                    <td data-label={t("adm.pos.price.item")}>{l.kind === "own_frame" ? t("adm.pos.own.tag") : l.kind === "store_frame" ? `${t("adm.pos.store.tag")} · ${l.title}` : l.title}{l.variant_title ? ` · ${l.variant_title}` : ""}{l.below_minimum && <small className="pos-flag"> {t("adm.pos.price.belowMin")}</small>}{promoOf(l) && <small className="pos-sum-promo pos-promo-line">{t("adm.pm.promoBefore")} <s>{m(promoOf(l).before)}</s> · {t("adm.pm.promoTag", { pct: promoOf(l).pct })}</small>}</td>
                    <td data-label={t("adm.pos.price.list")}>{m(sl.listCents / 100)}</td>
                    <td data-label={t("adm.pos.price.tax")}>{sl.taxAmountCents ? m(sl.taxAmountCents / 100) : "—"}</td>
                    <td data-label={t("adm.pos.price.total")}><b>{m(sl.totalCents / 100)}</b></td>
                  </tr>,
                  ...sl.items.map((w, k) => (
                    <tr key={`${i}-w${k}`} className="pos-warr-row" data-testid="quote-warranty-row">
                      <td data-label={t("adm.pos.price.item")}>{warrantyTitle(t, lang, w)}</td>
                      <td data-label={t("adm.pos.price.list")}>{m(w.priceCents / 100)}</td>
                      <td data-label={t("adm.pos.price.tax")}>{w.taxCents ? m(w.taxCents / 100) : "—"}</td>
                      <td data-label={t("adm.pos.price.total")}><b>{m((w.priceCents + w.taxCents) / 100)}</b></td>
                    </tr>
                  )),
                ];
              })}
            </tbody>
          </table>
          {/* F26: las incluidas (gratis) no se ofrecen: se dicen. */}
          {lines.flatMap((l) => includedFor(warranties, l).map((w) => (
            <p key={`${l.key}-${w.id}`} className="pos-warranty-inc" data-testid="warranty-included">{t("adm.f26.pos.included", { name: bilingual(w.name, lang), months: monthsText(t, "adm.f24.pos.warrantyMonths", w.months) })}</p>
          )))}
          {lines.flatMap((l) => offersFor(warranties, l, "frame").map((w) => (
            <WarrantyOffer key={`${l.key}-${w.id}`} warranty={w} on={(l.warranty_ids || []).includes(w.id)} onChange={(v) => onWarranty(l.key, w.id, v)} money={m} label={l.title || ""} />
          )))}
          {(store?.promotions || []).length > 0 && (
            <div className="pos-promo">
              <label><span><Icon name="tag" size={12} /> {t("adm.promo.pos.label")}</span>
                <select value={promoId} onChange={(e) => { setPromoId(e.target.value); setPromoRef(""); }}>
                  <option value="">{t("adm.promo.pos.none")}</option>
                  {store.promotions.map((p) => {
                    // «Desde la N.ª compra»: esta venta sería la compra n.º (compras previas + 1).
                    const nth = (custInfo?.purchase_summary?.purchases || 0) + 1;
                    const short = p.min_purchases && nth < p.min_purchases;
                    return <option key={p.id} value={p.id} disabled={short}>{p.name}{p.min_purchases ? ` (${t("adm.promo.fromNth", { n: p.min_purchases })})` : ""}{short ? ` — ${t("adm.promo.pos.notYet")}` : ""}</option>;
                  })}
                </select>
              </label>
              {promo && <span className="pos-promo-note"><Icon name="info" size={12} />{promoEffect(promo, t, m)}{promo.min_total ? ` · ${t("adm.promo.minShort", { value: m(promo.min_total) })}` : ""}{promo.description ? ` — ${promo.description}` : ""}</span>}
              {promo?.kind === "bogo" && (
                <label><span>{t("adm.promo.pos.ref", { n: promo.buy_qty })}</span>
                  <input maxLength={120} value={promoRef} onChange={(e) => setPromoRef(e.target.value)} placeholder={t("adm.promo.pos.refPh")} autoComplete="off" />
                </label>
              )}
              {promoWaitsRef && <span className="pos-promo-note warn"><Icon name="alert" size={12} />{t("adm.promo.pos.refNeeded")}</span>}
              {promo && q?.promotion && !q.promotion.priced && q.promotion.pct ? <span className="pos-promo-note warn"><Icon name="alert" size={12} />{t("adm.promo.pos.discountWins", { d: q.quote.discount_pct, p: q.promotion.pct })}</span> : null}
            </div>
          )}
          <div className="pos-discount">
            <label><span>{t("adm.pos.price.discount")}<HelpTip topic="pos.step.price" /></span><input inputMode="decimal" enterKeyHint="done" autoComplete="off" maxLength={5} value={discount} onChange={(e) => setDiscount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0" /></label>
            <small className="muted">{ctx.discount_limit_pct == null ? t("adm.pos.price.noLimit") : t("adm.pos.price.limit", { n: ctx.discount_limit_pct })}</small>
          </div>
          <dl className="pos-totals">
            <dt>{t("adm.pos.price.listTotal")}</dt><dd>{m(sp.listWithoutCents / 100)}</dd>
            {q.quote.discount_cents > 0 && <><dt>{q.discount_source === "promotion" && q.promotion ? t("adm.promo.pos.line", { name: q.promotion.name, n: q.quote.discount_pct }) : t("adm.pos.price.discountAmt", { n: q.quote.discount_pct })}</dt><dd>−{m(q.quote.discount_cents / 100)}</dd></>}
            {q.promotion && !q.promotion.pct && <><dt>{t("adm.promo.pos.included", { name: q.promotion.name })}</dt><dd>{q.promotion.value_cents ? m(q.promotion.value_cents / 100) : "✓"}</dd></>}
            {sp.rows.map((r) => <Fragment key={r.id}><dt>{warrantyTitle(t, lang, r)}{r.count > 1 ? ` × ${r.count}` : ""}</dt><dd data-testid="quote-warranty-total">+{m(r.cents / 100)}</dd></Fragment>)}
            {q.quote.tax_cents > 0 && <><dt>{t("adm.pos.price.tax")}</dt><dd>{m(q.quote.tax_cents / 100)}</dd></>}
            <dt className="big">{t("adm.pos.price.total")}</dt><dd className="big">{m(q.quote.total)}</dd>
          </dl>
          {q.rx_check?.fulfillable === false && <div className="adm-demo-banner">{t("adm.err.pos.invalid_prescription")}</div>}
          <OpticalChange change={q.optical_change} />
          {q.needs_approval && (
            <div className="pos-approval">
              <b><Icon name="lock" size={14} /> {q.quote.below_minimum ? t("adm.pos.approval.belowMin") : t("adm.pos.approval.needed")}</b>
              {!approval && (
                <>
                  <input maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("adm.pos.approval.reason")} aria-label={t("adm.pos.approval.reason")} autoCapitalize="sentences" enterKeyHint="send" />
                  <button type="button" className="btn-sm primary" disabled={busy} onClick={askApproval}>{t("adm.pos.approval.ask")}</button>
                </>
              )}
              {approval && <span className={`pos-appr ${approval.status}`}>{t(`adm.pos.approval.status.${approval.status}`)}</span>}
            </div>
          )}
        </>
      )}
    </>
  );
}
