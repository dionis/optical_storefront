// Cifras de F6 (Pedidos, Solicitudes, Pacientes, Pedidos de tienda): mismo mock, build antes/después. BASE=… node figs-f6.mjs → JSON.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { f3 } from "./routes4.mjs";
const BASE = process.env.BASE; const before = process.env.WHICH === "before"; mode.role = "owner"; f3.recon = "ok";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-US" });
await install(ctx, { delay: 30, respondFn: respond, calls: [] });
await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); localStorage.setItem("adm_briefing_seen", String(Date.now())); localStorage.setItem("oer_admin_briefing", "1"); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_supervisor: day, u_manager: day, u_seller: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), "es"]);
const page = await ctx.newPage(); const out = {};
const go = async (t) => { await page.goto(BASE + "/admin?tab=" + t, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2500); const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {}); };
await go("orders");
await page.screenshot({ path: process.env.SHOT || "/tmp/x.png" });
if (before) { await page.locator(".adm-range button", { hasText: /^Todo$/ }).first().click(); await page.waitForTimeout(4000); }
out.orders = await page.evaluate(() => {
  const rows = [...document.querySelectorAll("table tbody tr")].filter((r) => r.querySelector("td") && !r.classList.contains("ord-detail"));
  const money = (s) => Number(String(s).replace(/[^0-9.\-]/g, "")) || 0;
  const heads = [...document.querySelectorAll("table thead th")].map((h) => h.innerText.trim().toLowerCase());
  const ti = heads.findIndex((h) => h.startsWith("total"));
  const real = rows.filter((r) => r.querySelectorAll("td").length > 3 && !r.className.includes("total"));
  const tot = real.reduce((a, r) => a + money(r.querySelectorAll("td")[ti]?.innerText), 0);
  return { filas: real.length, suma_total: Math.round(tot * 100) / 100, primer: real[0]?.innerText.replace(/\s+/g, " ").slice(0, 80), ultimo: real.at(-1)?.innerText.replace(/\s+/g, " ").slice(0, 80), entregado: real.filter((r) => /Entregado/.test(r.innerText)).length, en_camino: real.filter((r) => /En camino/.test(r.innerText)).length, preparado: real.filter((r) => /Preparado/.test(r.innerText)).length, laboratorio: real.filter((r) => /En laboratorio/.test(r.innerText)).length, sin_cambios_texto: (document.body.innerText.match(/Sin cambios disponibles/g) || []).length };
});
await go("offreq");
out.offreq = await page.evaluate(() => ({ pestanas: [...document.querySelectorAll(".orq-tab")].map((x) => x.innerText.replace(/\s+/g, " ").trim()), filas: [...document.querySelectorAll("table tbody tr")].filter((r) => r.querySelectorAll("td").length > 3).length, nombres: [...document.querySelectorAll("table tbody tr td b")].map((x) => x.innerText).slice(0, 6) }));
await go("patients");
out.patients = await page.evaluate(() => ({ agregado: document.querySelector(".pt-agg")?.innerText, nombres: [...document.querySelectorAll(".pt-row-main b, .pt-cell-who b")].map((x) => x.innerText).slice(0, 8) }));
out.patients.filas = await page.evaluate(() => document.querySelectorAll(".pt-row, table tbody tr").length);
await go("storeorders");
out.storeorders = await page.evaluate(() => { const o = {}; document.querySelectorAll(".ex-kpi").forEach((k) => { o[k.querySelector("small")?.innerText.trim()] = k.querySelector("b")?.innerText.trim(); }); document.querySelectorAll(".ux-kpi").forEach((k) => { const l = k.querySelector(".ux-kpi-label")?.innerText.trim().replace(/\s*\?$/, ""); o[l] = k.querySelector(".ux-kpi-value")?.innerText.trim(); }); return o; });
console.log(JSON.stringify(out, null, 1)); await b.close();
