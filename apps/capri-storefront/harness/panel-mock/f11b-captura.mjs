// F11b: captura de pantallas del panel (API simulada) a un tamaño; página entera (recortada a `max` px) o solo la primera ventana.
//   BASE=http://127.0.0.1:5701 node f11b-captura.mjs w=1440 h=900 tabs=orders,costs out=/ruta [role=owner] [lang=es] [mode=light] [full=1] [max=3000] [sub=x]
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const BASE = process.env.BASE || "http://127.0.0.1:5701"; const W = Number(args.w || 1440), H = Number(args.h || (W > 900 ? 900 : 844));
mode.role = args.role || "owner"; const out = args.out || "."; fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: H }, locale: args.lang === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago", hasTouch: W <= 768 });
await install(ctx, { delay: 15, respondFn: respond, calls: [] });
await ctx.addInitScript(([s, l, m]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_color_mode", m); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); const o = {}; for (const k of ["u_owner", "u_1", "u_2", "u_3", "u_4", "u_supervisor", "u_manager", "u_seller"]) o[k] = day; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); } catch {} }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 }), args.lang || "es", args.mode || "light"]);
const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
for (const t of (args.tabs || "exec").split(",")) {
  await page.goto(`${BASE}/admin?tab=${t}${args.sub ? "&sub=" + args.sub : ""}`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(Number(args.wait || 1300));
  const c = page.locator(".sm-close").first(); if (await c.count()) { await c.click().catch(() => {}); await page.waitForTimeout(250); }
  const sh = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
  if (args.full === "1") { const hh = Math.min(sh, Number(args.max || 3000)); await page.setViewportSize({ width: W, height: Math.max(H, hh) }); await page.waitForTimeout(250); }
  await page.screenshot({ path: `${out}/${t}-${W}.png` });
  console.log(t, W, "alto", sh, "win", (sh / H).toFixed(2)); await page.setViewportSize({ width: W, height: H });
}
console.log("errores:", JSON.stringify(errs)); await b.close();
