// F7 «Comercial»: guion de edición de «Productos y precios» para comparar «antes / después» del rediseño.
// Registra TODAS las peticiones que la app REAL hace al servidor simulado (método, URL con consulta y cuerpo) y las guarda
// en orden. Las escrituras (POST/PUT/PATCH/DELETE) deben salir IDÉNTICAS byte a byte antes y después.
//   node serve.mjs <dist> 5431 &        (la app)         ·   Vite en 5420 sirviendo harness/finance.html (el simulador)
//   BASE=http://127.0.0.1:5431 AYUDA=http://127.0.0.1:5420 node f7-guion.mjs out=/ruta/peticiones.json [w=1440] [shots=/ruta]
// Guion (cada paso anota una marca en la lista):
//   1 Monturas   · precio de DC401 en Op2 = 72.50 · costo de DC401 = 26.10
//   2 Tratamientos · costo del fotocromático Grey (visión sencilla) = 19.00
//   3 Lentes     · precio de CR-39 stock en Op1 = 61.00
//   4 Reglas y comisiones, con la tienda Op2 elegida · «Se cobra» de una regla: apagar y encender · fila «Costo de la montura»: apagar y encender
//   5 Comisión de la primera vendedora = 6 %
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { puente } from "./f7-puente.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5431"; const AYUDA = process.env.AYUDA || "http://127.0.0.1:5420";
const W = Number(args.w || 1440); const OUT = args.out || "peticiones.json"; const SHOTS = args.shots || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
mode.role = "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 1000 : 844 }, locale: "es-US", timezoneId: "America/Chicago" });
await install(ctx, { delay: 30, respondFn: respond, calls: [] });
await puente(ctx, { ayuda: AYUDA });
await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), "es"]);
const page = await ctx.newPage(); const errs = [];
page.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 300)));
const calls = [];
page.on("request", (r) => { const u = new URL(r.url()); if (!/\/medusa/.test(u.pathname)) return; const p = u.pathname.replace(/^.*\/medusa(-staging)?/, ""); calls.push({ m: r.method(), url: p + u.search, body: r.method() === "GET" ? "" : r.postData() || "" }); });
const mark = (name) => calls.push({ mark: name });
const wait = (ms = 500) => page.waitForTimeout(ms);
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${W}.png` }); };
async function open(sub) {
  await page.goto(`${BASE}/admin?tab=products&sub=${sub}`, { waitUntil: "domcontentloaded" }); await wait(2500);
  const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {});
}
async function cell(label, value) {
  const inp = page.locator(`input[aria-label="${label}"]`).first();
  await inp.scrollIntoViewIfNeeded(); await inp.click(); await inp.fill(String(value)); await inp.press("Enter"); await wait(900);
}
// 1 Monturas
await open("frames"); mark("1 monturas");
await cell("Precio en Op2", "72.50"); mark("1a precio DC401 Op2 = 72.50");
await cell("Costo de DC401", "26.10"); mark("1b costo DC401 = 26.10");
await shot("g1-monturas");
// 2 Tratamientos
await open("treatments"); mark("2 tratamientos");
await cell("Costo de Fotocromático Grey · Visión sencilla", "19.00"); mark("2a costo fotocromático Grey = 19.00");
await shot("g2-tratamientos");
// 3 Lentes
await open("lenses"); mark("3 lentes");
await cell("Precio en Op1", "61.00"); mark("3a precio CR-39 stock Op1 = 61.00");
await shot("g3-lentes");
// 4 Reglas con la tienda Op2
await page.evaluate(() => { try { localStorage.setItem("adm_active_store", "est_02"); } catch {} });
await open("rules"); mark("4 reglas (tienda Op2)");
await page.getByText("Costos por venta", { exact: true }).first().click(); await wait(600);
await shot("g4-reglas");
const se = page.locator('input[aria-label="Se cobra en cada venta de esta tienda"]').first();
await se.scrollIntoViewIfNeeded();
await se.evaluate((el) => el.click()); await wait(900); mark("4a «Se cobra» de la regla: apagado");
await page.locator('input[aria-label="Se cobra en cada venta de esta tienda"]').first().evaluate((el) => el.click()); await wait(900); mark("4b «Se cobra» de la regla: encendido");
const fc = page.locator('[data-testid="frame-cost-toggle-est_02"] input[type=checkbox]').first();
await fc.evaluate((el) => el.click()); await wait(900); mark("4c «Costo de la montura»: apagado");
await page.locator('[data-testid="frame-cost-toggle-est_02"] input[type=checkbox]').first().evaluate((el) => el.click()); await wait(900); mark("4d «Costo de la montura»: encendido");
// 5 Comisión
const com = page.locator('input[aria-label^="Comisión % · Daniela Ruiz"]').first();
await com.scrollIntoViewIfNeeded(); await com.fill("6"); await com.blur(); await wait(2500); mark("5a comisión de Daniela Ruiz = 6 %");
await shot("g5-comisiones");
mark("errores de página: " + JSON.stringify(errs));
fs.writeFileSync(OUT, JSON.stringify(calls, null, 1));
const w = calls.filter((c) => c.m && c.m !== "GET");
console.log("peticiones", calls.filter((c) => c.m).length, "escrituras", w.length, "errores", errs.length);
for (const c of w) console.log(" ", c.m, c.url, c.body.slice(0, 140));
await b.close();
