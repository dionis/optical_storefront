import { useEffect, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { dismissReferralBanner, getReferralMeta, REFERRAL_EVENT } from "../data/referral.js";

/**
 * Subtle banner confirming an active referral link in the online store.
 * Shows the promoter's avatar + name once resolved by `/store/referrals/track`.
 * F18: si el enlace trae descuento (`discount_pct`, decidido por el servidor) el aviso lo anuncia.
 */
export default function ReferralBanner() {
  const { t } = useLang();
  const [meta, setMeta] = useState(() => getReferralMeta());

  useEffect(() => {
    const sync = () => setMeta(getReferralMeta());
    window.addEventListener(REFERRAL_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(REFERRAL_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  if (!meta || meta.dismissed || !meta.name) return null;

  return (
    <div
      role="status"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
        padding: "8px 14px",
        background: "linear-gradient(90deg, rgba(15,37,55,.06), rgba(196,154,69,.10))",
        borderBottom: "1px solid rgba(15,37,55,.08)",
        fontSize: 13,
        color: "#0f2537",
      }}
    >
      {meta.photo_url && (
        <img
          src={meta.photo_url}
          alt={meta.name}
          width={24}
          height={24}
          style={{ width: 24, height: 24, borderRadius: "50%", objectFit: "cover", border: "1px solid rgba(15,37,55,.15)" }}
        />
      )}
      <span>
        {Number(meta.discount_pct) > 0
          ? t("ref.bannerDiscount", { name: meta.name, pct: Number(meta.discount_pct) })
          : t("ref.banner", { name: meta.name })}
      </span>
      <button
        type="button"
        onClick={dismissReferralBanner}
        aria-label={t("ref.bannerClose")}
        style={{
          marginLeft: 6,
          border: "none",
          background: "transparent",
          color: "#64748b",
          cursor: "pointer",
          fontSize: 16,
          lineHeight: 1,
          padding: "2px 6px",
        }}
      >
        ×
      </button>
    </div>
  );
}
