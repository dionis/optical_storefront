// Dónde se usa: Vendedores (/admin), panel público del vendedor (/vendedor) y
// Ejecutivo — iconos por red social y el bloque "un enlace por red" compartido.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: adminSellers.js, icons.jsx, i18n/LanguageContext.jsx
// Lo usan: ExecutiveCosts.jsx, ReferralDetailPanel.jsx, Referrals.jsx, SellerPanel.jsx, Sellers.jsx,
//          pages/SellerDashboard.jsx
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";
import { shareLinks } from "./adminSellers.js";

/** Icono de cada red de origen de una venta atribuida. */
export const SOURCE_ICON = { instagram: "instagram", facebook: "facebook", tiktok: "tiktok", youtube: "youtube", whatsapp: "whatsapp", telegram: "message", x: "share", email: "mail", link: "link", other: "globe", counter: "store" };

/**
 * Un enlace por red social (`?ref=CODIGO&src=instagram`… o `/r/CODIGO?src=...`): al
 * compartirlo desde cada red, la venta queda atribuida al vendedor Y a la red
 * que la trajo. Cada fila: compartir + copiar solo el enlace + ventas.
 */
export const SOURCES = ["tiktok", "instagram", "facebook", "youtube", "whatsapp", "telegram", "x", "email"];
/**
 * Componente React `SocialLinks`. Props: seller, text, stat, onCopy, big. El contexto, los datos y las reglas
 * están en la cabecera de este archivo.
 */
export function SocialLinks({ seller, text, stat, onCopy, big = false }) {
  const { t } = useLang();
  const links = seller.social_links || {};
  const bySrc = Object.fromEntries((stat?.by_source || []).map((x) => [x.source, x]));
  const label = (k) => (t(`adm.src.${k}`) === `adm.src.${k}` ? k : t(`adm.src.${k}`));
  return (
    <div className={`sel-social ${big ? "big" : ""}`}>
      {SOURCES.map((k) => {
        const url = links[k] || seller.referral_url;
        const share = shareLinks(url, text);
        const direct = { whatsapp: share.whatsapp, facebook: share.facebook, telegram: share.telegram, x: share.x, email: share.mail }[k];
        const n = bySrc[k]?.orders || 0;
        return (
          <div className="sel-social-row" key={k}>
            {direct
              ? <a className="sel-social-main" href={direct} target="_blank" rel="noopener noreferrer" title={t("adm.sel.shareOn", { net: label(k) })}><Icon name={SOURCE_ICON[k]} size={15} /><span>{label(k)}</span></a>
              : <button type="button" className="sel-social-main" onClick={() => onCopy(`${text} ${url}`, t("adm.sel.copiedPost"))} title={t("adm.sel.copyPostFor", { net: label(k) })}><Icon name={SOURCE_ICON[k]} size={15} /><span>{label(k)}</span></button>}
            <code title={url}>{url.replace(/^https?:\/\//, "")}</code>
            <button type="button" className="adm-mini" onClick={() => onCopy(url, t("adm.sel.copied"))} title={t("adm.sel.copyLink")}><Icon name="copy" size={13} /></button>
            <span className={`adm-chip ${n ? "ok" : "neutral"}`} title={t("adm.sel.salesVia", { net: label(k) })}>{n}</span>
          </div>
        );
      })}
    </div>
  );
}

