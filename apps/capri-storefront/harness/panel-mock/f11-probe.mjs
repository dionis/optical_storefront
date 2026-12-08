// F11 (sonda): para cada pestaña dice dónde están los botones principales (y los de «guardar»), a un tamaño. Sirve para elegir
// selectores del guion f11-accion-visible.mjs.   BASE=http://127.0.0.1:5601 node f11-probe.mjs w=1440 h=900 tabs=setup,security
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const BASE = process.env.BASE || "http://127.0.0.1:5601"; const W = Number(args.w || 1440), H = Number(args.h || (W > 900 ? 900 : 844));
mode.role = args.role || "owner";
const tabs = (args.tabs || "setup").split(",");
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: H }, locale: "es-US", timezoneId: "America/Chicago", hasTouch: W <= 768 });
await install(ctx, { delay: 15, respondFn: respond, calls: [] });
await ctx.addInitScript(([s]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); const o = {}; for (const k of ["u_owner", "u_1", "u_2", "u_3", "u_4", "u_supervisor", "u_manager", "u_seller"]) o[k] = day; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); } catch {} }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 })]);
const page = await ctx.newPage();
for (const t of tabs) {
  await page.goto(`${BASE}/admin?tab=${t}`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(1800);
  const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {});
  const r = await page.evaluate(() => {
    const sh = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
    const els = [...document.querySelectorAll("button.primary, .btn-sm.primary, .ux-btn.primary, button[type=submit], .ux-save button")].map((e) => { const r = e.getBoundingClientRect(); return { cls: (e.className || "").toString().slice(0, 40), txt: e.textContent.trim().slice(0, 30), top: Math.round(r.top), bottom: Math.round(r.bottom), vis: r.width > 0, dis: e.disabled }; }).filter((x) => x.vis);
    return { sh, ih: innerHeight, els };
  });
  console.log(t, W + "x" + H, "alto", r.sh, "win", (r.sh / r.ih).toFixed(2)); for (const e of r.els.slice(0, 8)) console.log("   ", JSON.stringify(e));
}
await b.close();
