// F32 · qué celdas cambiaron entre una receta y la anterior (ficha de venta, «Evolución de la receta»).
// Función pura (se prueba con node --test). Lo usan: RxHistory.jsx.
const num = (v) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
const cents = (v) => Math.round(v * 100);
/** Esfera, cilindro, adición y prisma: vacío y 0.00 son lo mismo (no hay esa corrección). */
const powerDiffers = (a, b) => cents(num(a) ?? 0) !== cents(num(b) ?? 0);
/** DP: solo se compara si las dos recetas la tienen (una sin anotar no es un cambio de la vista). */
const bothDiffer = (a, b) => num(a) !== null && num(b) !== null && cents(num(a)) !== cents(num(b));

/**
 * `cur` y `prev` con la forma del servidor ({ od, os, pd, pd_od, pd_os }).
 * Devuelve { od: { campo: valorAnterior }, os: {…}, pd?: valorAnterior }: solo lo que difiere.
 * Campos: sph, cyl, axis, add, prism ({ prism, base }), pd (por ojo). Sin `prev`, nada cambió.
 */
export function rxChanges(cur, prev) {
  const out = { od: {}, os: {} };
  if (!cur || !prev) return out;
  for (const eye of ["od", "os"]) {
    const a = cur[eye] || {};
    const b = prev[eye] || {};
    for (const k of ["sph", "cyl", "add"]) if (powerDiffers(a[k], b[k])) out[eye][k] = num(b[k]);
    if (num(a.axis) !== num(b.axis)) out[eye].axis = num(b.axis);
    // La base solo cuenta cuando hay prisma.
    if (powerDiffers(a.prism, b.prism) || ((num(a.prism) ?? 0) !== 0 && (a.base || null) !== (b.base || null))) out[eye].prism = { prism: num(b.prism), base: b.base || null };
    if (bothDiffer(cur[`pd_${eye}`], prev[`pd_${eye}`])) out[eye].pd = num(prev[`pd_${eye}`]);
  }
  if (bothDiffer(cur.pd, prev.pd)) out.pd = num(prev.pd);
  return out;
}
