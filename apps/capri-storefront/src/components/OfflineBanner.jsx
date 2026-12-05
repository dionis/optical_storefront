// Tienda sin conexión (T14): franja discreta bajo la cabecera, solo cuando el
// catálogo vivo de Medusa no respondió. No tapa nada (va en el flujo de la
// página) y se anuncia como estado a los lectores de pantalla.
import { useCatalog } from "../data/catalogStore.js";
import { useLang } from "../i18n/LanguageContext.jsx";

export default function OfflineBanner() {
  const { offline } = useCatalog();
  const { t } = useLang();
  if (!offline) return null;
  return (
    <div className="of-banner" role="status" data-testid="offline-banner">
      <span className="of-banner-dot" aria-hidden="true" />
      <span className="of-banner-tx">{t("offline.banner")}</span>
    </div>
  );
}
