// ─────────────────────────────────────────────────────────────────────────────
// ui/blockSummary.js — el RESUMEN del encabezado de cada acordeón de las ventanas de detalle (F23b).
//
// Para qué sirve: cada `DetailBlock` enseña, aunque esté cerrado, «3 filas · Total $1,234.00 · la mayor: Efectivo 62 %». Es genérico: se arma de lo que el
// bloque YA muestra —su tabla (filas, la fila Total y la columna de importes)—, sin cálculo contable nuevo: se cuenta, se copia el Total tal cual está
// escrito y se señala la fila de mayor importe con su proporción del Total. Un bloque sin tabla de importes sólo dice cuántas filas tiene; sin filas, nada.
//
//   readBlock(rootElement)  → { rows: [{ label, text, value }], total: { text, value }|null }      (DOM; lo llama DetailBlock)
//   summarizeBlock(read, t) → [{ label, value, strong? }]                                           (puro; lo prueba node --test)
// ── Mapa del módulo (F23b) ──
// Lo usan: ui/DetailModal.jsx, ui/blockSummary.test.mjs
// ─────────────────────────────────────────────────────────────────────────────

/** El importe numérico de un texto de dinero («$1,234.50», «−$3.00», «($40.00)»); null si no es un importe. */
export function moneyValue(text) {
  const s = String(text ?? "").trim();
  if (!s || !/\d/.test(s)) return null;
  const neg = /^\(|^[−–-]|[−–-]\s*\$|\$\s*[−–-]/.test(s);
  const digits = s.replace(/[^\d.,]/g, "").replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(digits)) return null;
  return (neg ? -1 : 1) * Number(digits);
}

/** «62 %» de a sobre b; null si no es una proporción con sentido (b ≤ 0 o a fuera de [0, b]). */
export function shareOf(a, b) {
  if (!(b > 0) || !(a >= 0) || a > b * 1.0005) return null;
  return `${Math.round((a / b) * 100)} %`;
}

/**
 * @param {{ rows: Array<{label:string, text:string, value:number|null}>, total: {text:string, value:number|null}|null }|null} read
 * @param {(k:string, p?:object)=>string} t
 * @returns {Array<{label:string, value:string, strong?:boolean}>}
 */
export function summarizeBlock(read, t) {
  if (!read || !read.rows.length) return [];
  // Lista por páginas: el nº de filas es el de TODA la lista (lo dice el paginador), no el de la página a la vista.
  const paged = Number.isFinite(read.count) && read.count > read.rows.length;
  const n = paged ? read.count : read.rows.length;
  const out = [{ label: "", value: t(n === 1 ? "adm.f23.sum.rows.one" : "adm.f23.sum.rows.other", { n }) }];
  if (read.total && read.total.text) {
    out.push({ label: t("adm.ex.so.total"), value: read.total.text, strong: true });
    const priced = read.rows.filter((r) => r.value !== null && r.label);
    // «la mayor» sólo se afirma cuando es comprobable: la lista está entera a la vista y sus importes suman el Total al centavo (misma columna, nada fuera).
    const c = (v) => Math.round(v * 100);
    const whole = !paged && priced.length === read.rows.length && read.total.value !== null && priced.reduce((a, r) => a + c(r.value), 0) === c(read.total.value);
    if (whole && priced.length >= 2) {
      const big = priced.reduce((a, r) => (Math.abs(r.value) > Math.abs(a.value) ? r : a), priced[0]);
      const share = read.total.value !== null ? shareOf(Math.abs(big.value), Math.abs(read.total.value)) : null;
      out.push({ label: t("adm.f23b.sum.largest"), value: `${big.label}${share ? ` ${share}` : ` ${big.text}`}` });
    }
  }
  return out;
}

const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
/** Lee lo que un bloque ya muestra (su primera tabla con filas y la fila Total). */
export function readBlock(root) {
  if (!root || typeof root.querySelectorAll !== "function") return null;
  const table = [...root.querySelectorAll("table")].find((tb) => tb.querySelector("tbody tr:not(.ux-dlist-empty)"));
  if (!table) return null;
  const rows = [...table.querySelectorAll("tbody tr:not(.ux-dlist-empty)")].filter((tr) => tr.children.length > 0).map((tr) => {
    const cells = [...tr.children];
    const money = [...cells].reverse().map((c) => c.querySelector(".ux-money")).find(Boolean);
    return { label: clean(cells[0].textContent), text: money ? clean(money.textContent) : "", value: money ? moneyValue(money.textContent) : null };
  });
  const tot = root.querySelector('[data-testid="dm-total"]');
  let total = null;
  if (tot) {
    const m = [...tot.querySelectorAll(".ux-money")].pop();
    if (m) total = { text: clean(m.textContent), value: moneyValue(m.textContent) };
  }
  // El total de la lista lo dice su paginador: el de las ventanas (`dm-pager`) o el de la tabla de datos (`dt-pager-range`).
  const pager = root.querySelector('[data-testid="dm-pager"][data-total], .dt-pager-range[data-total]');
  const count = pager ? Number(pager.getAttribute("data-total")) : NaN;
  return Number.isFinite(count) ? { rows, total, count } : { rows, total };
}
