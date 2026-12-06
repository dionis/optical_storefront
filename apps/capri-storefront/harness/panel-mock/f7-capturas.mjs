// F7: capturas de las pantallas de «Comercial» (Productos y precios con sus 5 vistas, Promociones, Vendedores, Referidos, Punto de venta)
// a 390 y 1440, con la API simulada y el puente de «Productos y precios». También abre los estados: formulario de promoción, ficha de
// referido (cajón) y menú «⋯».
//   BASE=http://127.0.0.1:5431 AYUDA=http://127.0.0.1:5420 node f7-capturas.mjs dir=/ruta w=1440,390
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { puente } from "./f7-puente.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5431"; const AYUDA = process.env.AYUDA || "http://127.0.0.1:5420";
const DIR = args.dir || "capturas"; fs.mkdirSync(DIR, { recursive: true });
const widths = (args.w || "1440,390").split(",").map(Number); const only = args.only ? args.only.split(",") : null;
mode.role = "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const report = {};
for (const W of widths) {
  const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 900 : 844 }, locale: "es-US", timezoneId: "America/Chicago" });
  await install(ctx, { delay: 30, respondFn: respond, calls: [] }); await puente(ctx, { ayuda: AYUDA });
  await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), "es"]);
  const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 200)));
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|404|Failed to load resource|key. prop/.test(m.text())) errs.push("console: " + m.text().slice(0, 160)); });
  const snap = async (name) => {
    const h = await page.evaluate(() => document.documentElement.scrollHeight); const H0 = W > 900 ? 900 : 844;
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, keys: (document.body.innerText.match(/\badm\.[a-z0-9_.]+/gi) || []).slice(0, 4), boundary: /Algo salió mal|Something went wrong/i.test(document.body.innerText) }));
    await page.setViewportSize({ width: W, height: Math.max(H0, Math.min(h, W > 900 ? 2400 : 3400)) }); await page.waitForTimeout(250);
    await page.screenshot({ path: `${DIR}/${name}-${W}.png` }); await page.setViewportSize({ width: W, height: H0 });
    report[`${name}-${W}`] = { h, overflowX: m.sw > m.iw + 1 ? m.sw : false, keys: m.keys, boundary: m.boundary, errs: errs.splice(0) };
    const r = report[`${name}-${W}`]; console.log(name.padEnd(26), W, "h", h, r.overflowX ? "OVERFLOW-X " + r.overflowX : "", r.boundary ? "BOUNDARY" : "", r.keys.length ? "KEYS:" + r.keys : "", r.errs.join("|"));
  };
  const go = async (q) => { await page.goto(`${BASE}/admin?${q}`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2600); const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {}); };
  const want = (n) => !only || only.includes(n);
  for (const sub of ["frames", "cases", "lenses", "treatments"]) if (want(sub)) { await go(`tab=products&sub=${sub}`); await snap(`products-${sub}`); }
  if (want("rules")) {
    await page.evaluate(() => localStorage.removeItem("adm_active_store")); await go("tab=products&sub=rules"); await snap("products-rules");
    await page.evaluate(() => localStorage.setItem("adm_active_store", "est_02")); await go("tab=products&sub=rules"); await page.getByText("Costos por venta", { exact: true }).first().click().catch(() => {}); await page.waitForTimeout(400); await snap("products-rules-Op2");
    await page.evaluate(() => localStorage.removeItem("adm_active_store"));
  }
  if (want("promotions")) { await go("tab=promotions"); await snap("promotions"); const nb = page.locator("button", { hasText: /Nueva promoci/i }).first(); if (await nb.count()) { await nb.click(); await page.waitForTimeout(500); await snap("promotions-form"); } }
  if (want("sellers")) { await go("tab=sellers"); await snap("sellers"); }
  if (want("referrals")) { await go("tab=referrals"); await snap("referrals"); const d = page.locator("tbody tr.sp-rowlink, .sel-stats, [data-ref-open]").first(); if (await d.count()) { await d.click().catch(() => {}); await page.waitForTimeout(900); await snap("referrals-detail"); } }
  if (want("posconfig")) { await go("tab=posconfig"); await snap("posconfig"); }
  await ctx.close();
}
fs.writeFileSync(`${DIR}/informe-capturas.json`, JSON.stringify(report, null, 1)); await b.close();
