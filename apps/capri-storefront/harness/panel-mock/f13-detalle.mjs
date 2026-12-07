// F13 · Barrido de tarjetas de cifra: abre cada tarjeta con ventana de detalle de una pantalla
// y compara cifra de la tarjeta = cifra de la ventana = Total del desglose (o «sin desglose»).
// Uso: S=<scratch> PORT=5742 node f13-detalle.mjs <tab> [rol] [tienda] [periodo] [capturar]
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
const [tab = "storestatus", role = "owner", store = "all", period = "month", shot = ""] = process.argv.slice(2);
const port = process.env.PORT || 5742;
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
const num = (s) => { const m = String(s || "").replace(/[^0-9.,-]/g, ""); return m ? Number(m.replace(/,/g, "")) : NaN; };
const browser = await chromium.launch();
mode.role = role; mode.cascade = process.env.CASCADE === "1";
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-US", timezoneId: "America/Chicago" });
await install(ctx, { delay: 15, respondFn: respond, calls: [] });
const EXTRA_LS = (process.env.LS || "").split(";").filter(Boolean).map((x) => x.split("="));
await ctx.addInitScript(([s, st, p, extra]) => { for (const [k, v] of extra) localStorage.setItem(k, v); sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_period", JSON.stringify({ period: p, explicit: true })); if (st !== "all") localStorage.setItem("adm_active_store", st); const o = {}; for (const k of ["u_owner", "u_1", "u_manager", "u_seller", "u_supervisor"]) o[k] = "2026-12-05"; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 }), store, period, EXTRA_LS]);
const page = await ctx.newPage(); const errs = [];
page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
await page.clock.setFixedTime(new Date("2026-12-05T18:00:00-06:00"));
await page.goto(`http://127.0.0.1:${port}/admin?tab=${tab}`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2600);
for (const b of await page.$$(".ux-kpis-more button[aria-expanded=false]")) if (await b.isVisible()) await b.click(); await page.waitForTimeout(300);
const cards = await page.$$eval("button[data-open-key]", (bs) => bs.filter((b) => b.getClientRects().length > 0).map((b, i) => { b.setAttribute("data-sweep", i); return { i, text: (b.innerText || "").replace(/\s+/g, " ").trim().slice(0, 90) }; }));
console.log(`${tab} ${role} ${store} ${period}: ${cards.length} tarjetas`);
let bad = 0;
for (const c of cards) {
  await page.click(`[data-sweep="${c.i}"]`, { timeout: 5000 }); await page.waitForTimeout(Number(process.env.WAIT||1800));
  const r = await page.evaluate(() => { const q = (s) => document.querySelector(s); return { fig: q("[data-testid=dm-figure]")?.innerText, cells: [...document.querySelectorAll("[data-testid=detail-modal] table td, [data-testid=detail-modal] table th, [data-testid=detail-modal] .num, [data-testid=detail-modal] [data-testid=dm-formula]")].map((x) => x.innerText.replace(/\s+/g, " ").trim()), tots: [...document.querySelectorAll("tr[data-testid=dm-total]")].map((x) => x.innerText.replace(/\s+/g, " ")), no: !!q(".ux-dnoexact"), rows: document.querySelectorAll("table.ux-dlist tbody tr:not(.ux-dlist-empty)").length, title: q("[role=dialog] h2, [role=dialog] .ux-dm-title")?.innerText, ctx: q("[data-testid=dm-context]")?.innerText }; });
  const f = num(r.fig); const nums = (x) => (String(x).match(/-?\$?[0-9][0-9,]*(\.[0-9]+)?/g) || []).map((y) => Number(y.replace(/[$,]/g, ""))); r.tot = r.tots.join(" ‖ "); const hit = r.tots.length === 0 ? null : r.tots.every((x) => nums(x).some((v) => Math.abs(v - f) < 0.005));
  let verdict = "ok";
  if (!r.fig) verdict = "SIN VENTANA";
  else if (hit === false) verdict = "TOTAL≠CIFRA";
  else if (hit === null && !r.no) verdict = r.cells.some((x) => norm(x).startsWith(norm(r.fig))) ? "ok (cifra en el desglose)" : "sin total ni aviso";
  else if (r.no) verdict = "sin desglose";
  if (verdict === "SIN VENTANA" || verdict === "TOTAL≠CIFRA" || verdict === "sin total ni aviso") bad++;
  console.log(`  [${c.i}] ${norm(c.text).padEnd(50)} | fig=${norm(r.fig)} tot=${norm(r.tot)} filas=${r.rows} → ${verdict}`);
  if (shot && c.i === Number(shot)) await page.screenshot({ path: `${process.env.S}/f13-${tab}-${role}-${c.i}.png` });
  await page.keyboard.press("Escape"); await page.waitForTimeout(250);
  const still = await page.$("[role=dialog]"); if (still) { console.log("   ! la ventana no cerró con Esc"); bad++; }
}
console.log("errores de página:", errs.length ? errs.join(" | ") : "ninguno", "| malos:", bad);
await browser.close();
