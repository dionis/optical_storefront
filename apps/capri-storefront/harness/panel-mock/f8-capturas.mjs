// F8 «Administración»: capturas de las 9 pantallas (Configuración, Equipo, Sincronización, Alertas, Auditoría/Operaciones o «Bitácora»,
// Seguridad, Consumo IA, Mi perfil) a 390 y 1440 con la API simulada de routes8.mjs. También abre los estados: cajón de un miembro del equipo,
// alta de miembro, formulario de alerta, detalle de operación, detalle de auditoría y sincronización con un estado raro.
//   BASE=http://127.0.0.1:5441 node f8-capturas.mjs dir=/ruta w=1440,390 [only=team,setup] [role=owner]
// Informe: informe-capturas.json (desbordamiento horizontal, claves sin traducir `adm.…`, límite de errores, errores de consola).
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5441";
const DIR = args.dir || "capturas"; fs.mkdirSync(DIR, { recursive: true });
const widths = (args.w || "1440,390").split(",").map(Number); const only = args.only ? args.only.split(",") : null;
const lang = args.lang || "es";
mode.role = args.role || "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const report = {};
for (const W of widths) {
  const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 900 : 844 }, locale: lang === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago" });
  await install(ctx, { delay: 30, respondFn: respond, calls: [] });
  await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_supervisor: day, u_manager: day, u_seller: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), lang]);
  const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 200)));
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|404|Failed to load resource|key. prop/.test(m.text())) errs.push("console: " + m.text().slice(0, 160)); });
  const H0 = W > 900 ? 900 : 844;
  const snap = async (name) => {
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, keys: (document.body.innerText.match(/\badm\.[a-z0-9_.]+/gi) || []).slice(0, 4), boundary: /Algo salió mal|Something went wrong/i.test(document.body.innerText) }));
    await page.setViewportSize({ width: W, height: Math.max(H0, Math.min(h, W > 900 ? 2600 : 3600)) }); await page.waitForTimeout(250);
    await page.screenshot({ path: `${DIR}/${name}-${W}.png` }); await page.setViewportSize({ width: W, height: H0 });
    const r = report[`${name}-${W}`] = { h, overflowX: m.sw > m.iw + 1 ? m.sw : false, keys: m.keys, boundary: m.boundary, errs: errs.splice(0) };
    console.log(name.padEnd(26), W, "h", h, r.overflowX ? "OVERFLOW-X " + r.overflowX : "", r.boundary ? "BOUNDARY" : "", r.keys.length ? "KEYS:" + r.keys : "", r.errs.join("|"));
  };
  const go = async (q) => { await page.goto(`${BASE}/admin?${q}`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2400); const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {}); };
  const want = (n) => !only || only.includes(n);
  const tryClick = async (loc, ms = 500) => { if (await loc.count()) { await loc.first().click().catch(() => {}); await page.waitForTimeout(ms); return true; } return false; };
  if (want("setup")) { await go("tab=setup"); await snap("setup"); }
  if (want("team")) {
    await go("tab=team"); await snap("team");
    // Detalle de un miembro (antes: botón «Perfil»/fila; después: cajón). Se intenta lo que exista.
    const row = page.locator("tr", { hasText: "Marilin" }).first();
    if (await row.count() && (await tryClick(row.getByRole("button", { name: /^Editar$|^Edit$/ }), 700))) await snap("team-detalle");
    else { await tryClick(page.locator(".adm-team-row", { hasText: "Marilin" }).getByRole("button", { name: /Perfil|Profile/ }), 800); await snap("team-detalle"); }
  }
  if (want("catalogsync")) { await go("tab=catalogsync"); await snap("catalogsync"); }
  if (want("alerts")) { await go("tab=alerts"); await snap("alerts"); await tryClick(page.getByRole("button", { name: /Nueva regla|New alert/ }), 600); await snap("alerts-form"); }
  if (want("audit")) { await go(args.after ? "tab=logbook&sub=changes" : "tab=audit"); await snap("bitacora-cambios"); await tryClick(page.locator("tbody tr").first(), 700); await snap("bitacora-cambios-detalle"); }
  if (want("oplog")) { await go(args.after ? "tab=logbook&sub=ops" : "tab=oplog"); await snap("bitacora-operaciones"); await tryClick(page.locator("tbody tr").first(), 800); await snap("bitacora-operaciones-detalle"); }
  if (want("security")) { await go("tab=security"); await snap("security"); }
  if (want("aiusage")) { await go("tab=aiusage"); await snap("aiusage"); }
  if (want("profile")) { await go("tab=profile"); await snap("profile"); }
  await ctx.close();
}
fs.writeFileSync(`${DIR}/informe-capturas.json`, JSON.stringify(report, null, 1)); await b.close();
