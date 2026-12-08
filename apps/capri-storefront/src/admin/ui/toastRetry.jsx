// ─────────────────────────────────────────────────────────────────────────────
// ui/toastRetry.jsx — el aviso de error de un interruptor que no se pudo guardar, con «Reintentar».
//
// Para qué sirve: cuando una escritura optimista falla, el control ya volvió a su posición anterior
// (ui/useOptimisticToggle.js); esto avisa con el `toast` de error de siempre y deja un botón «Reintentar» dentro del
// aviso que repite el último intento (la misma escritura, el mismo cuerpo).
// Ejemplo
//   const failToast = useToastRetry();
//   useOptimisticToggle({ …, onFail: (err, retry) => failToast(t(err.message), retry) });
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F11 · 6-dic-2026) ──
// Usa: components/Feedback.jsx, i18n/LanguageContext.jsx
// Estilos: ui/toggle.css (`.ux-toast-retry`)
// Lo usan: ui/index.js, pricing/PriceMatrix.jsx, pricing/RulesView.jsx, pricing/FrameCostSwitch.jsx
import { useCallback } from "react";
import { useFeedback } from "../../components/Feedback.jsx";
import { useLang } from "../../i18n/LanguageContext.jsx";
import "./toggle.css";

/**
 * @returns {(title: string, retry?: () => void) => void} Muestra el aviso de error; con `retry`, trae «Reintentar».
 */
export function useToastRetry() {
  const { toast, dismissToast } = useFeedback();
  const { t } = useLang();
  return useCallback((title, retry) => {
    const id = toast({
      tone: "error",
      title,
      duration: 9000,
      message: retry ? (
        <button type="button" className="ux-toast-retry" onClick={() => { dismissToast(id); retry(); }}>{t("adm.f11.retry")}</button>
      ) : undefined,
    });
  }, [toast, dismissToast, t]);
}
