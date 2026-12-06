// ─────────────────────────────────────────────────────────────────────────────
// ui/useUiLang.js — el idioma y `t()` para los componentes compartidos.
//
// Para qué sirve: todos los componentes de ui/ necesitan `lang` y `t`. Con
// LanguageProvider (siempre, en el panel real) es lo mismo que `useLang()`; si
// un componente se monta sin provider (una prueba, una página suelta) devuelve
// español y la propia clave en lugar de romper con «cannot read lang of null».
// Cuándo usarlo: dentro de un componente nuevo de ui/. Las pantallas siguen
// usando `useLang()` directamente.
// Ejemplo:  const { t, lang } = useUiLang();
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: i18n/LanguageContext.jsx
// Lo usan: ui/ActionMenu.jsx, ui/Badge.jsx, ui/Chip.jsx, ui/Delta.jsx, ui/EmptyState.jsx, ui/ErrorState.jsx,
//          ui/ExportMenu.jsx, ui/FilterBar.jsx y 13 más
import { useLang } from "../../i18n/LanguageContext.jsx";

const FALLBACK = { lang: "es", t: (k) => k };

/**
 * @returns {{ lang: "es"|"en", t: (key: string, params?: Record<string, string|number>) => string }}
 */
export function useUiLang() {
  return useLang() || FALLBACK;
}

/** Une clases ignorando las vacías. @param {...(string|false|null|undefined)} parts @returns {string} */
export const cx = (...parts) => parts.filter(Boolean).join(" ");
