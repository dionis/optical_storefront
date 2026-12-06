// Cifras del Ejecutivo: mismo mock, build antes (BASE=…5312) y después (…5311). Salida: JSON {etiqueta: valor}.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { f3 } from "./routes4.mjs";
const BASE = process.env.BASE; const tab = process.env.TAB || "exec"; mode.role = "owner"; f3.recon = "ok";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-US" });
await install(ctx, { delay: 30, respondFn: respond, calls: [] });
await ctx.addInitScript(([s]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); localStorage.setItem("adm_briefing_seen", String(Date.now())); localStorage.setItem("oer_admin_briefing", "1"); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 })]);
const page = await ctx.newPage();
await page.goto(BASE + "/admin?tab=" + tab, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2500);
const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {});
const more = page.getByRole("button", { name: /Ver \d+ más/ }); if (await more.count()) { await more.click(); await page.waitForTimeout(400); }
const out = await page.evaluate(() => {
  const o = {};
  document.querySelectorAll(".ex-kpi").forEach((k) => { o[k.querySelector("small")?.innerText.trim()] = k.querySelector("b")?.innerText.trim(); });
  document.querySelectorAll(".ux-kpi").forEach((k) => { const l = k.querySelector(".ux-kpi-label")?.innerText.trim().replace(/\s*\?$/, ""); o[l] = k.querySelector(".ux-kpi-value")?.innerText.trim(); });
  return o;
});
console.log(JSON.stringify(out, null, 1)); await b.close();
