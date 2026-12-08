// F6: guion de venta completo del punto de venta, para comparar «antes / después» del refactor de PosSale.jsx.
// Registra TODAS las peticiones que el panel hace al servidor simulado (método, URL con su consulta y cuerpo) y las
// guarda ordenadas tal como salieron. La clave de idempotencia (aleatoria por venta) se sustituye por «<IDEM>».
//   BASE=http://127.0.0.1:5391 node f6-venta.mjs out=/ruta/peticiones.json w=1440 shots=/ruta/capturas [lang=es]
// Cuatro ventas seguidas en la misma sesión (cada una empieza con «Nueva venta»):
//   A  montura de catálogo + lentes con receta + antirreflejo + descuento + cobro parcial en efectivo y tarjeta (paciente nuevo que usa espejuelos)
//   B  montura propia del paciente (paciente ya registrado)
//   C  montura de la tienda fuera de catálogo, con precio y costo
//   D  venta con seguro (forma de pago a cobrar a la aseguradora) y graduación pendiente
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5391"; const W = Number(args.w || 1440); const OUT = args.out || "peticiones.json"; const SHOTS = args.shots || ""; const LANG = args.lang || "es";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
mode.role = "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 1000 : 844 }, locale: "es-US", deviceScaleFactor: 1, timezoneId: "America/Chicago" });
const calls = []; await install(ctx, { delay: 30, respondFn: respond, calls: [] });
await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); localStorage.setItem("adm_briefing_seen", String(Date.now())); localStorage.setItem("oer_admin_briefing", "1"); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), LANG]);
const page = await ctx.newPage(); const errs = [];
page.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 300)));
page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|404|Failed to load resource/.test(m.text())) errs.push("console: " + m.text().slice(0, 200)); });
// Lo que el panel manda al servidor, en orden de salida. El cuerpo se normaliza (idempotencia).
const norm = (s) => (s || "").replace(/"idempotency_key":"[^"]*"/g, '"idempotency_key":"<IDEM>"');
page.on("request", (r) => { const u = new URL(r.url()); if (!/\/medusa/.test(u.pathname)) return; const p = u.pathname.replace(/^.*\/medusa(-staging)?/, ""); calls.push({ n: calls.length + 1, m: r.method(), url: p + u.search, body: r.method() === "GET" ? "" : norm(r.postData()) }); });
const mark = (name) => calls.push({ mark: name });
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${W}.png`, fullPage: false }); };
const wait = (ms = 350) => page.waitForTimeout(ms);
const nextBtn = () => page.locator(".pos-nav button").last();
// Pulsa Siguiente/Confirmar y resuelve las ventanas de aviso («Seguir sin estos datos», «Entendido», «Registrar con datos pendientes»).
async function advance(label) {
  await wait(500); // la cotización espera 400 ms antes de salir: que ya esté de vuelta
  await nextBtn().click(); await wait(500);
  const dlg = [];
  for (let i = 0; i < 6; i++) {
    const d = page.locator(".dlg-backdrop").first();
    if (!(await d.count())) break;
    dlg.push((await d.locator(".dlg-title").innerText()).slice(0, 70));
    await shot(`${label}-aviso${i}`);
    await d.locator(".dlg-actions button").last().click(); await wait(500);
  }
  mark(`${label}: avisos ${JSON.stringify(dlg)}`);
}
// Referencias de la forma de pago: «últimos 4» (4 caracteres) y los demás campos de texto (80).
async function refs(row, last4, text) {
  const l4 = row.locator("input[maxlength='4']"); if (await l4.count()) await l4.first().fill(last4);
  const tx = row.locator("input[maxlength='80']"); for (let i = 0; i < await tx.count(); i++) await tx.nth(i).fill(text + (i ? "-" + i : ""));
}
const stepOn = () => page.locator(".pos-steps li.on .pos-step-txt").innerText();
const fill = async (sel, v) => { const l = page.locator(sel).first(); await l.fill(v); await l.blur(); };

async function newSale() {
  await page.goto(BASE + "/admin?tab=pos", { waitUntil: "domcontentloaded" }); await wait(1800);
  const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {});
  await page.waitForSelector(".pos-steps", { timeout: 8000 });
}
async function resetSale(label) {
  await page.getByRole("button", { name: /Nueva venta/ }).last().click(); await wait(500); mark(`${label}: nueva venta`);
}
async function customerNew(label, c, wears) {
  await fill("input[name=first_name]", c.first); await fill("input[name=last_name]", c.last);
  await fill("input[name=email]", c.email); await fill("input[name=phone]", c.phone); await wait(800);
  await page.locator("input[type=date]").first().fill("1985-03-14"); await wait(200);
  await page.locator(".pos-wears input[type=radio]").nth(wears ? 0 : 1).check(); await wait(300);
  await shot(`${label}-1-cliente`);
}
async function frameCatalog(term, colorIdx) {
  await page.locator(".pos-ac input[role=combobox]").fill(term); await wait(900);
  await page.locator(".pos-ac-row").first().click(); await wait(300);
  if (colorIdx != null) { await page.locator(".pos-ac-variants button").nth(colorIdx).click(); await wait(400); }
}
async function rxFill(od, os) {
  const eye = async (e, v) => { for (const [i, k] of ["sph", "cyl", "axis"].entries()) if (v[i]) await page.locator(`#new-${e}-${k}`).fill(v[i]); };
  await eye("od", od); await eye("os", os);
  await page.locator("#new-pd").fill("63").catch(() => {});
  await wait(300);
}

// ───── Venta A ─────
await newSale(); mark("A: abre Nueva venta");
await customerNew("A", { first: "Carlos", last: "Mena", email: "carlos.mena@example.com", phone: "(305) 555-0188" }, true);
// Lo que usa hoy (se mide en el paso 1).
await page.locator("#worn-od-sph").fill("-1.50"); await page.locator("#worn-od-cyl").fill("-0.50"); await page.locator("#worn-od-axis").fill("180");
await page.locator("#worn-os-sph").fill("-1.25"); await page.locator("#worn-os-cyl").fill("-0.75"); await page.locator("#worn-os-axis").fill("175");
await page.locator(".pos-worn-now input[type=date]").first().fill("2025-06-15").catch(() => {}); await wait(300);
await shot("A-1b-usa-hoy");
await advance("A-1"); mark(`A: paso ${await stepOn()}`);
await frameCatalog("DC25", 1); await shot("A-2-montura");
await advance("A-2"); mark(`A: paso ${await stepOn()}`);
await rxFill(["-2.25", "-0.50", "180"], ["-2.00", "-0.75", "175"]); await shot("A-3-receta");
await advance("A-3"); mark(`A: paso ${await stepOn()}`);
await page.locator(".pos-lens select").nth(3).selectOption({ index: 1 }); await wait(500); await shot("A-4-lentes");
await advance("A-4"); mark(`A: paso ${await stepOn()}`);
await page.locator(".pos-discount input").fill("10"); await wait(900); await shot("A-5-precio");
await advance("A-5"); mark(`A: paso ${await stepOn()}`);
// Pago: efectivo 100 (entrega 120) + tarjeta con parte del resto, queda saldo.
await page.locator(".pos-pay select").first().selectOption("cash"); await wait(200);
await page.locator(".pos-pay").first().locator("input[inputmode=decimal]").first().fill("100");
await page.locator(".pos-pay").first().locator("input[inputmode=decimal]").nth(1).fill("120"); await wait(200);
await page.getByRole("button", { name: /Otra forma de pago/ }).click(); await wait(300);
await page.locator(".pos-pay").nth(1).locator("select").selectOption("credit"); await wait(200);
await page.locator(".pos-pay").nth(1).locator("input[inputmode=decimal]").first().fill("60");
await refs(page.locator(".pos-pay").nth(1), "4242", "AUTH01");
await wait(300); await shot("A-6-pago");
await nextBtn().click(); await wait(600);
for (let i = 0; i < 6; i++) { const d = page.locator(".dlg-backdrop").first(); if (!(await d.count())) break; await shot(`A-6-aviso${i}`); await d.locator(".dlg-actions button").last().click(); await wait(600); }
await wait(800); mark(`A: paso final ${await stepOn().catch(() => "done")}`); await shot("A-7-hecha");

// ───── Venta B: montura propia ─────
await resetSale("B");
await page.locator(".pos-search input[type=search]").first().fill("ana"); await wait(900);
await page.locator(".pos-hits button").first().click(); await wait(900); await shot("B-1-cliente");
await page.locator(".pos-wears input[type=radio]").nth(1).check(); await wait(200);
await advance("B-1");
await page.locator(".pos-frame-mode button").nth(2).click(); await wait(300);
await page.locator(".pos-own-grid input").nth(0).fill("Ray-Ban"); await page.locator(".pos-own-grid input").nth(1).fill("RB5154"); await page.locator(".pos-own-grid input").nth(2).fill("Negro");
await page.locator(".pos-own-size input").nth(0).fill("51"); await page.locator(".pos-own-size input").nth(1).fill("21"); await page.locator(".pos-own-size input").nth(2).fill("145");
await page.locator(".pos-own > label input").last().fill("Se deja con estuche"); await shot("B-2-montura-propia");
await page.getByRole("button", { name: /Añadir montura del paciente/ }).click(); await wait(500);
await advance("B-2");
await rxFill(["-1.00", "", ""], ["-1.25", "", ""]); await advance("B-3");
await page.locator(".pos-presets-row button").first().click().catch(() => {}); await wait(500); await shot("B-4-lentes");
await advance("B-4"); await wait(600); await shot("B-5-precio"); await advance("B-5");
await page.locator(".pos-pay select").first().selectOption("zelle"); await wait(300);
await refs(page.locator(".pos-pay").first(), "0000", "ZL-100");
await wait(300); await shot("B-6-pago");
await nextBtn().click(); await wait(600);
for (let i = 0; i < 6; i++) { const d = page.locator(".dlg-backdrop").first(); if (!(await d.count())) break; await d.locator(".dlg-actions button").last().click(); await wait(600); }
await wait(800); await shot("B-7-hecha");

// ───── Venta C: montura de la tienda fuera de catálogo, con costo ─────
await resetSale("C");
await customerNew("C", { first: "Lucía", last: "Vera", email: "", phone: "(305) 555-0199" }, false);
await advance("C-1");
await page.locator(".pos-frame-mode button").nth(1).click(); await wait(300);
await page.locator(".pos-own-grid input").nth(0).fill("Oakley"); await page.locator(".pos-own-grid input").nth(1).fill("OX8046");
await page.locator(".pos-store-price:not(.pos-store-cost) input").fill("120"); await page.locator(".pos-store-cost input").fill("35");
await page.locator(".pos-own > label").last().locator("input").fill("Liquidación"); await shot("C-2-montura-tienda");
await page.getByRole("button", { name: /Añadir montura de la tienda/ }).click(); await wait(500);
await advance("C-2");
await page.locator(".pos-rx-pending input[type=checkbox]").check().catch(() => {}); await wait(300); // sin receta: solo montura
await page.locator(".pos-check input[type=checkbox]").nth(1).check().catch(() => {}); await wait(300); await shot("C-3-sin-receta");
await advance("C-3"); await advance("C-4"); await wait(600); await shot("C-5-precio"); await advance("C-5");
await page.locator(".pos-pay select").first().selectOption("credit"); await wait(200);
await refs(page.locator(".pos-pay").first(), "1111", "AUTH02");
await wait(300); await shot("C-6-pago");
await nextBtn().click(); await wait(600);
for (let i = 0; i < 6; i++) { const d = page.locator(".dlg-backdrop").first(); if (!(await d.count())) break; await d.locator(".dlg-actions button").last().click(); await wait(600); }
await wait(800); await shot("C-7-hecha");

// ───── Venta D: con seguro y graduación pendiente ─────
await resetSale("D");
await customerNew("D", { first: "Mario", last: "Soto", email: "mario@example.com", phone: "(305) 555-0177" }, false);
await advance("D-1");
await frameCatalog("GR", null); await advance("D-2");
await page.locator(".pos-rx-pending input[type=checkbox]").check(); await wait(300); await shot("D-3-pendiente");
await advance("D-3");
await page.locator(".pos-lens select").nth(1).selectOption({ index: 1 }).catch(() => {}); await wait(400); await shot("D-4-lentes");
await advance("D-4"); await wait(600); await advance("D-5");
await page.locator(".pos-pay select").first().selectOption("insurance"); await wait(300);
await page.locator(".pos-pay").first().locator("input[inputmode=decimal]").first().fill("90");
await refs(page.locator(".pos-pay").first(), "0000", "VSP-778");
await page.getByRole("button", { name: /Otra forma de pago/ }).click(); await wait(300);
await page.locator(".pos-pay").nth(1).locator("select").selectOption("cash"); await wait(200);
await page.locator(".pos-pay").nth(1).getByRole("button", { name: /Todo lo pendiente/ }).click(); await wait(300); await shot("D-6-pago-seguro");
await nextBtn().click(); await wait(600);
for (let i = 0; i < 6; i++) { const d = page.locator(".dlg-backdrop").first(); if (!(await d.count())) break; await d.locator(".dlg-actions button").last().click(); await wait(600); }
await wait(800); await shot("D-7-hecha");

// ───── Venta E: avisos (datos que faltan), graduación pendiente, descuento que pide aprobación y registro con datos pendientes ─────
await resetSale("E");
await advance("E-1-vacio"); mark(`E: paso ${await stepOn()}`);
await fill("input[name=first_name]", "Pedro"); await advance("E-1"); mark(`E: paso ${await stepOn()}`);
await frameCatalog("DC25", 0); await advance("E-2"); mark(`E: paso ${await stepOn()}`);
await advance("E-3"); mark(`E: paso ${await stepOn()}`); await shot("E-4-lentes");
await advance("E-4"); mark(`E: paso ${await stepOn()}`);
await page.locator(".pos-discount input").fill("20"); await wait(900); await shot("E-5-aprobacion");
await page.locator(".pos-approval input").fill("Cliente de siempre"); await page.locator(".pos-approval button").click(); await wait(700);
await advance("E-5-bloqueado"); mark(`E: paso ${await stepOn()}`);
await page.locator(".pos-discount input").fill("5"); await wait(900); await advance("E-5"); mark(`E: paso ${await stepOn()}`);
await shot("E-6-pago");
await nextBtn().click(); await wait(600);
for (let i = 0; i < 6; i++) { const d = page.locator(".dlg-backdrop").first(); if (!(await d.count())) break; await shot(`E-6-aviso${i}`); await d.locator(".dlg-actions button").last().click(); await wait(600); }
await wait(800); await shot("E-7-hecha");

fs.writeFileSync(OUT, JSON.stringify({ width: W, errors: errs, calls }, null, 1));
console.log("peticiones:", calls.filter((c) => c.n).length, "errores de página:", errs.length); for (const e of errs) console.log(" ", e);
for (const c of calls.filter((c) => c.mark)) console.log(" ·", c.mark);
await b.close();
