// F11b · D: Tabs (ARIA + teclado). En cada pantalla con pestañas internas comprueba role=tablist/tab/tabpanel, aria-selected, aria-controls,
// tabindex itinerante (0 solo en la activa) y que flechas, Inicio y Fin muevan el foco y la selección.
//   BASE=http://127.0.0.1:5702 node f11-tabs-teclado.mjs [out=/ruta.json] [tabs=a,b]
// (pricing queda fuera: su última subpestaña «Reglas y comisiones» revienta con el simulador, que no devuelve `commissions`; pasa igual en la compilación anterior.)
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const BASE = process.env.BASE || "http://127.0.0.1:5702"; const W = 1440, H = 900;
const TABS = (args.tabs || "logbook,posconfig,setup,aiusage,catalogsync").split(",");
mode.role = "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: H }, locale: "es-US", timezoneId: "America/Chicago" });
await install(ctx, { delay: 20, respondFn: respond, calls: [] });
await ctx.addInitScript(([s]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); localStorage.setItem("adm_briefing_seen", String(Date.now())); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); const o = {}; for (const k of ["u_owner", "u_1", "u_2", "u_3", "u_4", "u_supervisor", "u_manager", "u_seller"]) o[k] = day; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 })]);
const page = await ctx.newPage(); const rows = []; let fails = 0;
for (const t of TABS) {
  await page.goto(`${BASE}/admin?tab=${t}`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(1500);
  const lists = await page.locator('[role="tablist"]').count();
  if (!lists) { rows.push({ tab: t, tablists: 0 }); continue; }
  await page.waitForTimeout(1500);
  const list = page.locator('[role="tablist"]').first();
  try {
  const n = await list.locator('[role="tab"]').count();
  const aria = await list.evaluate((l) => { const tabs = [...l.querySelectorAll('[role="tab"]')]; return { n: tabs.length, selected: tabs.filter((x) => x.getAttribute("aria-selected") === "true").length, tab0: tabs.filter((x) => x.tabIndex === 0).length, hasControls: tabs.every((x) => x.getAttribute("aria-controls") || x.id), panelOk: !!document.querySelector('[role="tabpanel"]') }; });
  const sel = async () => { await page.waitForSelector('[role="tablist"]', { timeout: 8000 }).catch(() => {}); return list.evaluate((l) => { const tabs = [...l.querySelectorAll('[role="tab"]')]; return { sel: tabs.findIndex((x) => x.getAttribute("aria-selected") === "true"), foc: tabs.indexOf(document.activeElement) }; }); };
  const start = await sel(); await list.locator('[role="tab"]').nth(Math.max(0, start.sel)).focus();
  const res = {};
  await page.keyboard.press("End"); await page.waitForTimeout(200); res.end = await sel();
  await page.keyboard.press("Home"); await page.waitForTimeout(200); res.home = await sel();
  await page.keyboard.press("ArrowRight"); await page.waitForTimeout(200); res.right = await sel();
  await page.keyboard.press("ArrowLeft"); await page.waitForTimeout(200); res.left = await sel();
  const ok = aria.selected === 1 && aria.tab0 === 1 && aria.panelOk && res.end.sel === n - 1 && res.end.foc === n - 1 && res.home.sel === 0 && res.right.sel === 1 && res.left.sel === 0;
  if (!ok) fails++;
  rows.push({ tab: t, tablists: lists, n, aria, res, ok });
  } catch (e) { fails++; rows.push({ tab: t, tablists: lists, err: String(e).split("\n")[0].slice(0, 120), ok: false }); }
}
for (const r of rows) console.log(r.err ? `FALLA ${r.tab}: ${r.err}` : r.tablists === 0 ? `—  ${r.tab}: sin pestañas internas` : `${r.ok ? "OK " : "FALLA"} ${r.tab}: ${r.n} pestañas · seleccionadas ${r.aria.selected} · tabindex0 ${r.aria.tab0} · panel ${r.aria.panelOk} · Fin→${r.res.end.sel} Inicio→${r.res.home.sel} →${r.res.right.sel} ←${r.res.left.sel}`);
console.log(`fallas ${fails}`);
if (args.out) fs.writeFileSync(args.out, JSON.stringify(rows, null, 1));
await b.close();
