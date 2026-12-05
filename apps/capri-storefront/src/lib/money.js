// Formato de dinero de la tienda: UNA sola función para todo precio que ve el
// cliente (tarjeta, ficha, asistente de lentes, carrito, checkout, pedidos).
//
// Reglas:
//  - Los importes llegan en dólares decimales (Medusa v2), nunca en centavos.
//  - Siempre dos decimales ("$109.99", "$90.00"): así el total coincide con la
//    suma de las líneas que se ven. Sin separador de miles (como hasta ahora).
//  - Sin dato (null / undefined / "" / NaN) NO se inventa "$0.00": se devuelve
//    `empty` ("—", el mismo vacío que ya usa la tienda para «sin precio»).
//    Un 0 real (envío gratis, descuento nulo) sí se escribe "$0.00".

/** ¿Hay un importe numérico utilizable? (0 cuenta: es un valor real). */
export const hasMoney = (n) => n != null && n !== "" && Number.isFinite(Number(n));

/** "$109.99". Sin dato → `empty`. */
export function formatMoney(n, empty = "—") {
  return hasMoney(n) ? "$" + Number(n).toFixed(2) : empty;
}

/**
 * Igual que formatMoney, pero un importe entero se escribe sin decimales
 * ("$90") y uno con centavos los conserva ("$89.50"). Es el formato compacto de
 * las listas de lentes; nunca redondea a dólares (antes toFixed(0) convertía
 * $89.50 en "$90").
 */
export function formatMoneyCompact(n, empty = "—") {
  if (!hasMoney(n)) return empty;
  const v = Number(n);
  return Number.isInteger(Math.round(v * 100) / 100) ? "$" + Math.round(v * 100) / 100 : "$" + v.toFixed(2);
}

/**
 * Precio de LISTA de un producto: un número > 0, o null cuando el catálogo no
 * trae precio (medusaCatalog.priceOf devuelve 0 si ninguna variante tiene
 * precio calculado). Pasar el resultado a formatMoney muestra "—" en vez de
 * "$0.00".
 */
export const listPrice = (n) => (hasMoney(n) && Number(n) > 0 ? Number(n) : null);
