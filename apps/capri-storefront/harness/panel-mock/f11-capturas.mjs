// F11 · parte 0: capturas de «Costo de la montura» donde el dueño lo busca (1440 y 390):
//   1 Monturas: cabecera de cada tienda con el interruptor «Costo de montura: se cuenta / no se cuenta»
//   2 Monturas: tras ocultar TODAS las marcas de Op1, el aviso de incoherencia (cabecera + franja) con «No contar»
//   3 Reglas y comisiones: la tarjeta «Qué cuenta como costo en cada tienda» (con «Todas las tiendas» elegido)
//   BASE=http://127.0.0.1:5462 AYUDA=http://127.0.0.1:5420 node f11-capturas.mjs shots=/ruta [w=1440]
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { puente } from "./f7-puente.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5462"; const AYUDA = process.env.AYUDA || "http://127.0.0.1:5420";
const W = Number(args.w || 1440); const SHOTS = args.shots || "capturas-p0"; fs.mkdirSync(SHOTS, { recursive: true });
mode.role = "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 900 : 844 }, locale: "es-US", timezoneId: "America/Chicago", hasTouch: W <= 768, deviceScaleFactor: 1 });
await install(ctx, { delay: 30, respondFn: respond, calls: [] });
await puente(ctx, { ayuda: AYUDA });
await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), "es"]);
const page = await ctx.newPage(); const errs = [];
page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
const wait = (ms = 500) => page.waitForTimeout(ms);
async function open(q) {
  await page.goto(`${BASE}/admin?${q}`, { waitUntil: "domcontentloaded" }); await wait(3000);
  const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {});
}
const clip = async (sel, name, pad = 8) => {
  const el = page.locator(sel).first(); await el.scrollIntoViewIfNeeded(); await wait(200);
  const bb = await el.boundingBox(); if (!bb) { console.log("sin caja", sel); return; }
  const x = Math.max(0, bb.x - pad), y = Math.max(0, bb.y - pad);
  await page.screenshot({ path: `${SHOTS}/${name}-${W}.png`, clip: { x, y, width: Math.min(W - x, bb.width + pad * 2), height: Math.min(page.viewportSize().height - y, bb.height + pad * 2) } });
};
// 1 Monturas · cabecera
await open("tab=products&sub=frames");
await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTo(0, 0));
await page.screenshot({ path: `${SHOTS}/1-monturas-pagina-${W}.png` });
await clip(".pm-table thead", "1-monturas-cabecera");
// 2 Ocultar todas las marcas de Op1 (cada interruptor de marca por tienda de la columna Op1) → aviso de incoherencia
const n = await page.evaluate(() => {
  const th = [...document.querySelectorAll("th.pm-store")].findIndex((x) => x.getAttribute("data-store") === "est_01");
  let k = 0;
  document.querySelectorAll("tr.pm-gh").forEach((tr) => { const sw = tr.querySelectorAll("label.pm-gh-sw input")[th]; if (sw && sw.checked && !sw.disabled) { sw.click(); k++; } });
  return k;
});
console.log("marcas ocultadas en Op1:", n); await wait(1800);
await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTo(0, 0));
await page.screenshot({ path: `${SHOTS}/2-monturas-aviso-pagina-${W}.png` });
await clip(".pm-table thead", "2-monturas-cabecera-aviso");
if (await page.locator(".fc-warns").count()) await clip(".fc-warns", "2-monturas-franja-aviso");
// 3 Reglas y comisiones · tarjeta (la matriz ya tiene Op1 sin monturas: el aviso también sale aquí)
await open("tab=products&sub=rules");
await page.screenshot({ path: `${SHOTS}/3-reglas-pagina-${W}.png` });
await clip('[data-testid="frame-cost-card"]', "3-reglas-tarjeta");
console.log("errores de página:", JSON.stringify(errs));
await b.close();
