// ─────────────────────────────────────────────────────────────────────────────
// ui/SaveButton.jsx — el botón «Guardar» de un bloque, con su estado a la vista (F8).
//
// Para qué sirve: que cada bloque de configuración diga si está guardando, guardó o falló, sin que quien edita tenga que fiarse de un aviso
// que se va. Un solo sitio: texto del botón (Guardar → Guardando… → Guardado ✓ → «No se pudo guardar · Reintentar») y una región
// `role="status"` para el lector de pantalla. NO guarda nada por sí mismo: la pantalla sigue llamando a SU función de siempre y solo avisa
// del resultado con `useSaveStatus()` (begin / done / fail).
// Cuándo usarlo: al pie de cada <Section> con campos editables (Configuración, Seguridad, Consumo IA, Mi perfil…).
// Ejemplo
//   const sv = useSaveStatus();
//   const save = async (e) => { e.preventDefault(); sv.begin(); try { await guardar(); sv.done(); } catch { sv.fail(); } };
//   <form onSubmit={save}> … <SaveButton status={sv.status}>{t("adm.setup.save")}</SaveButton> </form>
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: icons.jsx, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: CatalogSync.jsx, Setup.jsx, ui/index.js
import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "../icons.jsx";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

/**
 * Estado de un guardado: "idle" | "saving" | "saved" | "error". «Guardado» vuelve solo a "idle" tras `resetMs`.
 * @param {number} [resetMs=3500]
 * @returns {{ status: "idle"|"saving"|"saved"|"error", begin: () => void, done: () => void, fail: () => void, reset: () => void }}
 */
export function useSaveStatus(resetMs = 3500) {
  const [status, setStatus] = useState("idle");
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const reset = useCallback(() => { clearTimeout(timer.current); setStatus("idle"); }, []);
  const begin = useCallback(() => { clearTimeout(timer.current); setStatus("saving"); }, []);
  const done = useCallback(() => { clearTimeout(timer.current); setStatus("saved"); timer.current = setTimeout(() => setStatus("idle"), resetMs); }, [resetMs]);
  const fail = useCallback(() => { clearTimeout(timer.current); setStatus("error"); }, []);
  return { status, begin, done, fail, reset };
}

/**
 * @param {object} props
 * @param {"idle"|"saving"|"saved"|"error"} [props.status="idle"]
 * @param {React.ReactNode} props.children Texto en reposo (ya traducido), p. ej. «Guardar perfil».
 * @param {boolean} [props.disabled] Además de deshabilitarse mientras guarda.
 * @param {"submit"|"button"} [props.type="submit"]
 * @param {() => void} [props.onClick]
 * @param {string} [props.icon="save"]
 * @param {boolean} [props.primary=true]
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function SaveButton({ status = "idle", children, disabled = false, type = "submit", onClick, icon = "save", primary = true, className }) {
  const { t } = useUiLang();
  const saving = status === "saving";
  const label = saving ? t("adm.f8.save.saving") : status === "saved" ? t("adm.f8.save.saved") : status === "error" ? t("adm.f8.save.retry") : children;
  const ico = saving ? "refresh" : status === "saved" ? "check" : status === "error" ? "alert" : icon;
  return (
    <span className={cx("ux-save", `is-${status}`, className)}>
      <button type={type} className={cx("ux-btn", primary && "primary", status === "error" && "is-error")} disabled={disabled || saving} aria-busy={saving || undefined} onClick={onClick}>
        <Icon name={ico} size={14} className={saving ? "ux-spin" : undefined} />{label}
      </button>
      <span className="ux-save-msg" role="status" aria-live="polite">{status === "saved" ? t("adm.f8.save.savedMsg") : status === "error" ? t("adm.f8.save.failedMsg") : ""}</span>
    </span>
  );
}
