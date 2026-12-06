// F10: «Agregar ticket atrasado». Desde Estado mensual de noviembre → botón → venta mínima → el POST lleva sold_on.date de noviembre
// y al volver («Ver el estado de ese mes») el estado se pide de nuevo y trae la entrada nueva en «Entradas posteriores al mes».
//   BASE=http://127.0.0.1:5410 node f10-ticket.mjs w=1440 shots=/ruta/capturas out=/ruta/f10.json
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode, lateLog } from "./mockf1.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5410"; const W = Number(args.w || 1440); const SHOTS = args.shots || ""; const OUT = args.out || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
mode.role = args.role || "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 1000 : 844 }, locale: "es-US", timezoneId: "America/Chicago" });
const calls = []; await install(ctx, { delay: 30, respondFn: respond, calls: [] });
await ctx.addInitScript(([s]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-11-30", explicit: true })); localStorage.setItem("adm_briefing_seen", String(Date.now())); localStorage.setItem("oer_admin_briefing", "1"); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); } catch {} },
  [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 })]);
const page = await ctx.newPage(); const errs = []; const reqs = [];
page.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 300)));
page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|404|Failed to load resource/.test(m.text())) errs.push("console: " + m.text().slice(0, 200)); });
page.on("request", (r) => { const u = new URL(r.url()); if (!/\/medusa/.test(u.pathname)) return; reqs.push({ m: r.method(), url: u.pathname.replace(/^.*\/medusa(-staging)?/, "") + u.search, body: r.method() === "GET" ? "" : (r.postData() || "") }); });
const wait = (ms = 400) => page.waitForTimeout(ms);
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}-${W}.png` }); };
const checks = []; const ok = (name, cond, extra = "") => { checks.push({ name, ok: !!cond, extra }); console.log(cond ? "OK  " : "FALLA", name, extra); };
const nextBtn = () => page.locator(".pos-nav button").last();
async function advance() { await wait(500); await nextBtn().click(); await wait(500); for (let i = 0; i < 6; i++) { const d = page.locator(".dlg-backdrop").first(); if (!(await d.count())) break; await d.locator(".dlg-actions button").last().click(); await wait(500); } }
const stmtReads = () => reqs.filter((r) => r.m === "GET" && r.url.startsWith("/admin/store-costs/statement")).length;

// 1) Estado mensual de noviembre, con la tienda 2.
await page.goto(BASE + "/admin?tab=statement", { waitUntil: "domcontentloaded" }); await wait(2000);
const c0 = page.locator(".sm-close").first(); if (await c0.count()) await c0.click().catch(() => {});
await page.waitForSelector(".sms-root", { timeout: 10000 }).catch(() => {});
await wait(800);
const btn = page.locator("[data-testid=add-late-ticket]").first();
ok("Estado mensual: botón «Agregar ticket atrasado» visible", await btn.count() && await btn.isVisible());
ok("Estado mensual: insignia «Mes abierto»", await page.locator(".sms-open-badge").count() > 0);
const sec = page.locator("[data-testid=late-summary]");
ok("Estado mensual: sección «Entradas posteriores al mes» con resumen", await sec.count() > 0, (await sec.first().innerText().catch(() => "")).slice(0, 90));
await shot("1-estado");
// Con «Consolidado» no hay una tienda donde meter el ticket: avisa y no abre la venta.
await btn.click(); await wait(700);
ok("Consolidado: avisa que hay que elegir una tienda y no abre la venta", /Elige una tienda concreta/.test(await page.locator("body").innerText()) && page.url().includes("tab=statement"));
await page.getByText("Op2 · El Rancho 39", { exact: false }).first().click(); await wait(1500);
const before = stmtReads();

// 2) Botón → Nueva venta con la fecha del último día de noviembre.
await btn.click(); await wait(1800); 
await page.waitForSelector("[data-testid=sdt-strip]", { timeout: 8000 }).catch(() => {});
const strip = page.locator("[data-testid=sdt-strip]").first();
const st = (await strip.innerText().catch(() => "")).replace(/\s+/g, " ");
ok("Nueva venta: franja con la fecha del 30 de noviembre", /30/.test(st) && /nov/i.test(st), st.slice(0, 120));
ok("Nueva venta: franja con «hora de Texas», Cambiar y Quitar", /Texas/i.test(st) && /Cambiar/.test(st) && /Quitar/.test(st));
await shot("2-venta-franja");

// 3) Cambiar → tarjeta con selector de meses y la línea «Entra en el estado de …».
await page.locator("[data-testid=sdt-strip-change]").click(); await wait(600);
const card = await page.locator(".sdt-book").first().innerText().catch(() => "");
ok("Tarjeta de fecha: «Entra en el estado de noviembre de 2026»", /noviembre de 2026/i.test(card), card.replace(/\s+/g, " ").slice(0, 100));
ok("Tarjeta de fecha: selector de 12 meses", await page.locator(".sdt-month select, select.sdt-month").first().locator("option").count() >= 12);
await shot("3-tarjeta-fecha");
await page.keyboard.press("Escape"); await wait(500);
const st2 = (await page.locator("[data-testid=sdt-strip]").first().innerText().catch(() => "")).replace(/\s+/g, " ");
ok("La franja sigue tras cerrar la tarjeta, misma fecha", /30/.test(st2) && /nov/i.test(st2), st2.slice(0, 100));

// 4) Venta mínima (cliente nuevo, montura de catálogo, graduación pendiente, efectivo).
const fill = async (sel, v) => { const l = page.locator(sel).first(); await l.fill(v); await l.blur(); };
await fill("input[name=first_name]", "Pedro"); await fill("input[name=last_name]", "Atrasado"); await fill("input[name=phone]", "(305) 555-0123"); await wait(600);
await page.locator(".pos-wears input[type=radio]").nth(1).check().catch(() => {}); await advance();
await page.locator(".pos-ac input[role=combobox]").fill("DC25"); await wait(900); await page.locator(".pos-ac-row").first().click({ position: { x: 80, y: 20 } }); await wait(400); await page.locator(".pos-ac-variants button").first().click().catch(() => {}); await wait(400); await advance();
await page.locator(".pos-rx-pending input[type=checkbox]").check().catch(() => {}); await wait(300); await advance();
await advance(); await wait(500); await advance(); await wait(500);
const strip5 = await page.locator("[data-testid=sdt-strip]").count();
ok("La franja se ve también en el último paso", strip5 > 0);
await page.locator(".pos-pay select").first().selectOption("cash").catch(() => {}); await wait(300);
await page.locator(".pos-pay").first().getByRole("button", { name: /Todo lo pendiente/ }).click().catch(() => {}); await wait(300);
await shot("4-pago");
await nextBtn().click(); await wait(600);
for (let i = 0; i < 6; i++) { const d = page.locator(".dlg-backdrop").first(); if (!(await d.count())) break; await d.locator(".dlg-actions button").last().click(); await wait(600); }
await wait(1000);
const post = reqs.filter((r) => r.m === "POST" && r.url === "/admin/pos/sales");
let sold = null; try { sold = JSON.parse(post[0]?.body || "{}").sold_on; } catch {}
ok("El POST /admin/pos/sales lleva sold_on.date = 2026-11-30", sold?.date === "2026-11-30", JSON.stringify(sold));
ok("Solo hubo un POST de venta", post.length === 1, String(post.length));
const done = await page.locator("[data-testid=done-view-month]").count();
ok("Hecha: dice a qué mes entró y ofrece «Ver el estado de ese mes»", done > 0, (await page.locator(".pos-wear-status").allInnerTexts().catch(() => [])).join(" | ").replace(/\s+/g, " ").slice(0, 160));
await shot("5-hecha");

// 5) Volver al estado de ese mes: se pide de nuevo y trae la entrada nueva.
if (done) { await page.locator("[data-testid=done-view-month]").click(); await wait(2200); }
const after = stmtReads();
ok("Al volver, el estado se pide de nuevo", after > before, `${before} -> ${after}`);
await page.waitForSelector(".sms-root", { timeout: 8000 }).catch(() => {}); await wait(600);
const sum2 = await page.locator("[data-testid=late-summary]").first().innerText().catch(() => "");
ok("La sección «Entradas posteriores» muestra la venta nueva", /545/.test(sum2) && lateLog.posted.length === 1, sum2.replace(/\s+/g, " ").slice(0, 120));
await shot("6-estado-despues");
ok("Sin errores de página", errs.length === 0, errs.join(" / ").slice(0, 200));
if (OUT) fs.writeFileSync(OUT, JSON.stringify({ width: W, checks, errors: errs, writes: reqs.filter((r) => r.m !== "GET") }, null, 1));
console.log(`F10 ${W}: ${checks.filter((c) => c.ok).length}/${checks.length} comprobaciones`);
await b.close();
process.exit(checks.every((c) => c.ok) ? 0 : 1);
