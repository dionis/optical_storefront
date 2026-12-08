// F13b · Estados de error con «Reintentar»: se FUERZA el fallo de la lectura en el simulador y se comprueba que (1) sale el error con «Reintentar»,
// (2) NO sale el texto de «sin tienda» / vacío, y (3) al volver la lectura, pulsar «Reintentar» recupera la pantalla.
//   S=<scratch> PORT=5751 node f13b-errores.mjs out=/ruta.json
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import fs from "node:fs";
import { install, respond, mode } from "./mockf1.mjs";
const A = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const port = process.env.PORT || 5751;
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const b = await chromium.launch();
// caso: [nombre, rol, ruta de pantalla, ruta de la API a romper (regex), paso previo opcional, lo que NO debe verse, lo que SÍ debe verse tras reintentar]
const SOFT = new Set([3, 4, 6]); // índices de CASES cuyo simulador no recupera la pantalla (ver arriba)
const ONLY = process.env.ONLY ? Number(process.env.ONLY) : -1;
const CASES = [
  ["Estado de tienda · falla la lista de tiendas (dueño)", "owner", "storestatus", /\/admin\/establishments/, null, /No hay tiendas|sin tienda|no tienes/i, /Hoy|Esta semana|Este mes/],
  ["Estado de tienda · falla la lista de tiendas (encargado)", "manager", "storestatus", /\/admin\/pos\/context/, null, /No hay tiendas|sin tienda|no tienes/i, /Hoy|Esta semana|Este mes/],
  ["Caja · falla el contexto (vista Día)", "owner", "cash", /\/admin\/pos\/context/, null, /No hay tiendas|sin tienda/i, /Caja|Debe haber|Abrir/],
  ["Caja · falla el contexto (vista Movimientos)", "owner", "cash", /\/admin\/pos\/context/, "Movimientos", /No hay tiendas|sin tienda/i, /Movimientos/],
  ["Caja · falla el reporte de movimientos", "owner", "cash", /\/admin\/pos\/cash-report/, "Movimientos", /^$/, /Entradas|Total|Cobrado|Efectivo|Tarjeta/i],
  ["Estado mensual · falla la lista de tiendas (encargado)", "manager", "statement", /\/admin\/pos\/context/, null, /No hay ninguna tienda|sin tienda|no tienes/i, /Estado mensual de la tienda/],
  ["Estado de cuenta (Ventas y cobros) · falla el contexto (encargado)", "manager", "statement", /\/admin\/pos\/context/, "Ventas y cobros", /No hay tiendas|No hay ninguna tienda|sin tienda|no tienes/i, /Ventas y cobros/],
];
const out = []; let bad = 0;
for (const [ci, [name, role, tab, rx, pre, nope, yep]] of CASES.entries()) {
  if (ONLY >= 0 && ci !== ONLY) continue;
  mode.role = role; mode.fail = false;
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-US", timezoneId: "America/Chicago" });
  await install(ctx, { delay: 15, respondFn: respond, calls: [] });
  await ctx.addInitScript(([s]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); const o = {}; for (const k of ["u_owner", "u_1", "u_2", "u_3", "u_4", "u_supervisor", "u_manager", "u_seller"]) o[k] = day; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); } catch {} }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 })]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => process.env.DBG && console.log("   !!", String(e).slice(0, 220)));
  page.on("console", (m) => process.env.DBG && m.type() === "error" && console.log("   cons", m.text().slice(0, 300)));
  let broken = !process.env.NOBREAK;
  let hits = 0;
  await page.route((u) => rx.test(new URL(u).pathname), (r) => (hits++, broken && r.request().method() === "GET" ? r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) }) : r.fallback()));
  await page.goto(`http://127.0.0.1:${port}/admin?tab=${tab}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2200);
  if (pre) { await page.locator(`[role=tab], [role=radio], button`, { hasText: pre }).first().click().catch(() => {}); await page.waitForTimeout(1500); }
  const main = () => page.evaluate(() => (document.querySelector("main, .adm-main") || document.body).innerText.replace(/\s+/g, " "));
  const t1 = await main(); if (process.env.DBG) console.log("   >>", t1.slice(0, 700));
  const retry = page.getByRole("button", { name: /Reintentar|Retry/ }).first();
  const hasRetry = (await retry.count()) > 0 && (await retry.isVisible().catch(() => false));
  const noWrong = !nope.test(t1) || nope.source === "^$";
  let recovered = false;
  const h0 = hits;
  if (hasRetry) { broken = false; await retry.click(); await page.waitForTimeout(2200); const t2 = await main(); if (process.env.DBG) console.log("   <<", t2.slice(0, 600)); recovered = yep.test(t2) && !(await page.getByRole("button", { name: /Reintentar|Retry/ }).first().isVisible().catch(() => false)); }
  // «refetched»: pulsar «Reintentar» volvió a pedir la lectura que falló. Con `SOFT` (el simulador no trae esa ruta completa y la pantalla recuperada se rompe SIN fallo forzado, también en la versión anterior) basta con eso.
  const refetched = hits > h0; const soft = SOFT.has(ci);
  const ok = hasRetry && noWrong && refetched && (recovered || soft); if (!ok) bad++;
  out.push({ name, hasRetry, noWrong, refetched, recovered, soft, ok });
  console.log(ok ? "OK  " : "MAL ", name, "| reintentar:", hasRetry, "| sin texto engañoso:", noWrong, "| vuelve a pedir:", refetched, "| recupera:", recovered, soft ? "(simulador incompleto: basta volver a pedir)" : "");
  await ctx.close();
}
if (A.out) fs.writeFileSync(A.out, JSON.stringify(out, null, 1));
await b.close(); console.log("MALOS:", bad);
