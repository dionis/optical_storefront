// F11b · O2 «Primera ventana»: en cada informe, los filtros y la fila de cifras clave (KPI) deben quedar COMPLETOS dentro de la
// primera ventana (scrollY = 0) a 1440×900 y a 1280×720. Mide con getBoundingClientRect; no desplaza. Imprime la tabla y guarda JSON.
//   BASE=http://127.0.0.1:5702 node f11-primera-ventana.mjs w=1440 h=900 out=/ruta/pv.json [tabs=a,b]
// «Filtros» = la barra global ([role=search] de GlobalFilterBar / FilterBar) y el plegable de filtros de la pantalla (.ux-ff);
// «cifras clave» = la primera fila de KPI (.ux-kpis, .ex-kpis, .sc-kpis-f4, .sb-kpis; en Estado mensual .sms-cards; en Cuadre el veredicto .rc-verdict). Si el informe no tiene una de las dos, se anota «—».
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const BASE = process.env.BASE || "http://127.0.0.1:5702"; const W = Number(args.w || 1440), H = Number(args.h || 900);
const TABS = (args.tabs || "exec,storestatus,salesboard,reconcile,statement,storecosts,finreport,receivablesaging,discountsvoids,cash,pendingbalances").split(",");
mode.role = "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: H }, locale: "es-US", timezoneId: "America/Chicago" });
await install(ctx, { delay: 20, respondFn: respond, calls: [] });
await ctx.addInitScript(([s]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); localStorage.setItem("adm_briefing_seen", String(Date.now())); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); const o = {}; for (const k of ["u_owner", "u_1", "u_2", "u_3", "u_4", "u_supervisor", "u_manager", "u_seller"]) o[k] = day; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 })]);
const page = await ctx.newPage(); const errs = [];
page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
const rows = [];
for (const t of TABS) {
  await page.goto(`${BASE}/admin?tab=${t}`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== "hidden"; };
    const box = (sel) => { const els = [...document.querySelectorAll(sel)].filter(vis); if (!els.length) return null; const r0 = els.map((e) => e.getBoundingClientRect()); return { top: Math.min(...r0.map((r) => r.top)) + scrollY, bottom: Math.max(...r0.map((r) => r.bottom)) + scrollY, n: els.length }; };
    // Filtros: la barra global (siempre) y los de la pantalla; se toma el más bajo de los que están en el primer tercio de la página.
    const f = box('[role="search"], .ux-ff, .ord-filters, .sms-controls');
    const k = (() => { const el = [...document.querySelectorAll(".ux-kpis, .ex-kpis, .sc-kpis-f4, .sb-kpis, .sms-cards, .rc-verdict")].find(vis); if (!el) return null; const r = el.getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY }; })();
    return { ih: innerHeight, sh: document.documentElement.scrollHeight, f, k, boundary: /Algo salió mal|Something went wrong/i.test(document.body.innerText) };
  });
  const fOk = r.f ? r.f.bottom <= r.ih + 0.5 : null, kOk = r.k ? r.k.bottom <= r.ih + 0.5 : null;
  rows.push({ tab: t, ih: r.ih, filtrosBottom: r.f ? Math.round(r.f.bottom) : null, kpiBottom: r.k ? Math.round(r.k.bottom) : null, filtrosOk: fOk, kpiOk: kOk, ok: fOk !== false && kOk !== false && !r.boundary, boundary: r.boundary });
}
console.log(`${W}x${H}`);
for (const r of rows) console.log(`${r.ok ? "OK " : "FALLA"} ${r.tab.padEnd(18)} filtros hasta ${String(r.filtrosBottom ?? "—").padStart(5)}  cifras hasta ${String(r.kpiBottom ?? "—").padStart(5)}  (ventana ${r.ih})`);
console.log(`${rows.filter((r) => r.ok).length}/${rows.length} dentro de la primera ventana · errores de página ${errs.length}`);
if (args.out) fs.writeFileSync(args.out, JSON.stringify({ w: W, h: H, rows, errs }, null, 1));
await b.close();
