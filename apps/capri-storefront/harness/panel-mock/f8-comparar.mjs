// F8: compara dos grabaciones de f8-guion.mjs. Las ESCRITURAS (no GET) deben coincidir en orden y byte a byte; las lecturas (GET) se comparan
// como conjunto con su número de veces (el orden depende de la carga diferida). Uso: node f8-comparar.mjs antes.json despues.json
import fs from "node:fs";
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(fs.readFileSync(f, "utf8")).filter((c) => c.m));
const wr = (l) => l.filter((c) => c.m !== "GET").map((c) => `${c.m} ${c.url} ${c.body}`);
const rd = (l) => { const m = new Map(); for (const c of l.filter((x) => x.m === "GET" && /\/admin\//.test(x.url))) m.set(c.url, (m.get(c.url) || 0) + 1); return m; };
const wa = wr(a), wb = wr(b);
const sameW = wa.length === wb.length && wa.every((x, i) => x === wb[i]);
console.log(`escrituras: antes ${wa.length} · después ${wb.length} · ${sameW ? "IDÉNTICAS byte a byte (diff vacío)" : "DIFERENTES"}`);
if (!sameW) { const n = Math.max(wa.length, wb.length); for (let i = 0; i < n; i++) if (wa[i] !== wb[i]) console.log(`  [${i}] antes:   ${wa[i]}\n  [${i}] después: ${wb[i]}`); }
const ra = rd(a), rb = rd(b); const keys = new Set([...ra.keys(), ...rb.keys()]); let diffs = 0;
for (const k of [...keys].sort()) if ((ra.get(k) || 0) !== (rb.get(k) || 0)) { diffs++; console.log(`  GET ${k}: antes ${ra.get(k) || 0} · después ${rb.get(k) || 0}`); }
console.log(`lecturas /admin: ${[...ra.values()].reduce((x, y) => x + y, 0)} antes · ${[...rb.values()].reduce((x, y) => x + y, 0)} después · ${diffs ? diffs + " rutas con distinto número de lecturas (ver arriba)" : "mismo conjunto y mismo número"}`);
process.exit(sameW ? 0 : 1);
