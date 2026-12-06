// ─────────────────────────────────────────────────────────────────────────────
// ui/Toggle.jsx — el interruptor del panel (pastilla «activo» o casilla cuadrada «se cobra»).
//
// Para qué sirve: cualquier control de un clic que enciende o apaga algo (activo, se cobra, visible…). Antes vivía
// dentro de pricing/CostsSection.jsx; ahora es compartido y sabe mostrar «guardando».
// Cuándo usarlo: con `useOptimisticToggle` (ui/useOptimisticToggle.js), que mueve el control en el mismo fotograma
// del clic y guarda por detrás: `<Toggle on={sw.checked} saving={sw.saving} onChange={sw.set} label="…" />`.
// Con `saving` el control se atenúa y late (`aria-busy`); NUNCA se pone `disabled` por guardar.
// `variant="sq"` (o `className="sq"`) lo dibuja como casilla cuadrada.
// Ejemplo
//   <Toggle on={row.active} label={t("adm.fin.col.active")} saving={pending} onChange={(v) => save(v)} />
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F11 · 6-dic-2026) ──
// Estilos: ui/toggle.css
// Lo usan: ui/index.js, pricing/CostsSection.jsx, pricing/FrameCostSwitch.jsx
import "./toggle.css";

/**
 * @param {object} props
 * @param {boolean} props.on Estado mostrado.
 * @param {string} props.label Texto accesible (y globo).
 * @param {(next: boolean) => void} props.onChange Recibe el estado nuevo.
 * @param {boolean} [props.disabled] Solo para «no se puede» (permiso, dato ausente); no para «guardando».
 * @param {boolean} [props.saving] Hay una escritura en camino: atenuado y `aria-busy`.
 * @param {string} [props.className] Clases extra (`sq` = casilla cuadrada).
 * @param {string} [props.testId] `data-testid` del contenedor.
 * @returns {JSX.Element}
 */
export default function Toggle({ on, label, disabled, saving, onChange, className = "", testId }) {
  return (
    <label className={`ux-tog ${on ? "on" : ""} ${saving ? "saving" : ""} ${className}`} title={label} data-testid={testId}>
      <input type="checkbox" checked={Boolean(on)} disabled={disabled} aria-busy={saving ? true : undefined} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span aria-hidden="true" />
    </label>
  );
}
