// F6: abre el detalle (Drawer) de Pedidos, Solicitudes y Pacientes y cambia un estado de solicitud. BASE=… w=1440|390 shots=dir
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { f3 } from "./routes4.mjs";
const BASE = process.env.BASE; const args = process.argv.slice(2); const w = Number((args.find(a=>a.startsWith("w="))||"w=1440").slice(2)); const dir=(args.find(a=>a.startsWith("shots="))||"shots=/tmp").slice(6);
mode.role = "owner"; f3.recon = "ok";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: w, height: w > 900 ? 900 : 844 }, locale: "es-US" });
const calls = []; await install(ctx, { delay: 30, respondFn: respond, calls });
await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); localStorage.setItem("adm_briefing_seen", String(Date.now())); localStorage.setItem("oer_admin_briefing", "1"); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_supervisor: day, u_manager: day, u_seller: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), "es"]);
const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(String(e).slice(0, 300))); page.on("console", (m) => { if (m.type() === "error") errs.push("C:" + m.text().slice(0, 400)); });
const go = async (t) => { await page.goto(BASE + "/admin?tab=" + t, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2500); };
const res = {};
// Pedidos: un pedido con etapa avanzable (En camino / Preparado) → Drawer
await go("orders");
const row = page.locator("table tbody tr", { hasText: /En camino/ }).first();
await row.click(); await page.waitForTimeout(3000);
res.orders_drawer = await page.locator("[role=dialog]").count();
res.orders_dialog_box = await page.locator("[role=dialog]").boundingBox(); res.host = await page.evaluate(() => { const h = document.querySelector(".adm-shell"); const cs = getComputedStyle(h); const sc = document.querySelector(".ux-scrim"); return { tag: h.tagName, cls: h.className, transform: cs.transform, overflow: cs.overflow, w: h.getBoundingClientRect().width, scrim: sc && (({position,left,right,top,width,transform,display,inset}) => ({position,left,right,top,width,transform,display,inset}))(getComputedStyle(sc)), anc: (() => { const a = []; let e = sc && sc.parentElement; while (e && e !== document.body) { const c = getComputedStyle(e); if (c.transform !== "none" || c.filter !== "none" || c.perspective !== "none" || c.contain !== "none" || c.willChange !== "auto") a.push(e.className + " t=" + c.transform + " f=" + c.filter + " c=" + c.contain + " w=" + c.willChange); e = e.parentElement; } return a; })(), parent: sc && sc.parentElement.className }; }); res.orders_timeline = await page.locator(".ord-tl").count();
res.orders_cost_labels = await page.locator(".ord-cost-mini").innerText().catch(() => "");
await page.screenshot({ path: `${dir}/orders-detalle-${w}.png` });
await page.keyboard.press("Escape"); await page.waitForTimeout(400);
res.orders_closed = await page.locator("[role=dialog]").count();
// botón avanzar visible solo con movimientos
res.orders_advance_buttons = await page.locator(".ord-move").count();
// Solicitudes
await go("offreq");
const r2 = page.locator("table tbody tr").first(); if (await r2.count()) { await r2.click(); await page.waitForTimeout(1000); res.offreq_drawer = await page.locator("[role=dialog]").count(); res.offreq_actions = await page.locator("[role=dialog] .ux-btn").allInnerTexts(); await page.screenshot({ path: `${dir}/offreq-detalle-${w}.png` }); await page.keyboard.press("Escape"); }
// Pacientes
await go("patients");
const r3 = page.locator("table tbody tr").first(); if (await r3.count()) { await r3.click(); await page.waitForTimeout(1500); res.patients_drawer = await page.locator("[role=dialog]").count(); await page.screenshot({ path: `${dir}/patients-detalle-${w}.png` }); }
// nada de pacientes en storage
res.storage_patient_keys = await page.evaluate(() => [...Object.keys(sessionStorage), ...Object.keys(localStorage)].filter((k) => /patient|paciente|customer|offline/i.test(k) && /@|555/.test((sessionStorage.getItem(k) || localStorage.getItem(k) || ""))));
res.storage_has_phone = await page.evaluate(() => [...Object.keys(sessionStorage).map((k) => ["s:" + k, sessionStorage.getItem(k)]), ...Object.keys(localStorage).map((k) => ["l:" + k, localStorage.getItem(k)])].filter(([, v]) => /\(305\) 555|Yamila|Luis Ortega|@example/.test(v || "")).map(([k, v]) => k + " " + v.length));
res.errs = errs;
console.log(JSON.stringify(res, null, 1)); await b.close();
