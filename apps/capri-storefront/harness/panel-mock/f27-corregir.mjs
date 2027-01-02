// F27 — recorrido de «Editar pedido» (routes27.mjs, forma del servidor): sube, baja, sin cambio, solo costo, bajo costo, en laboratorio,
// entregado sin permiso, rol sin permiso, quote_changed, aprobación, datos, pagos, historial y marca «Corregido el» en el ticket.
//   BASE=http://127.0.0.1:5925 node f27-corregir.mjs shots=/home/claude/f27/r
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { s27, reset27 } from "./routes27.mjs";
import { reset25 } from "./routes25.mjs";
import { reset22 } from "./routes22.mjs";
import { reset21 } from "./routes21.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5925"; const SHOTS = args.shots || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = []; const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? "OK   " : "FALLA"} ${name}${detail ? "  · " + String(detail).slice(0, 220) : ""}`); };
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const errs = [];
const RAW_KEY = /\badm\.[a-z0-9_.]+/;
const wait = (p, ms = 350) => p.waitForTimeout(ms);

async function session(W, lang = "es", role = "owner") {
  mode.role = role;
  const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 1000 : 844 }, locale: lang === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago" });
  await install(ctx, { delay: 20, respondFn: respond, calls: [] });
  await ctx.addInitScript(([s, l]) => { try { window.__printed = []; sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-31", explicit: true })); localStorage.setItem("adm_briefing_seen", String(Date.now())); localStorage.setItem("oer_admin_briefing", "1"); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), lang]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 300)));
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|404|409|422|Failed to load resource/.test(m.text())) errs.push("console: " + m.text().slice(0, 200)); });
  await page.goto(BASE + "/admin?tab=pendingbalances", { waitUntil: "domcontentloaded" }); await wait(page, 1800);
  const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {});
  return { ctx, page };
}
const openSale = async (page) => { await page.locator(".pb-num button, [data-testid=pb-open], td button").first().click(); await page.locator(".sd-panel .sd-card").first().waitFor({ timeout: 8000 }); await wait(page, 900); };
const win = (page) => page.locator("[data-testid=edit-sale]");
const tab = async (page, key) => { await page.locator(`#es-tab-${key}`).click(); await wait(page, 900); };
const openEdit = async (page) => { await page.locator("[data-testid=edit-sale-open]").click(); await win(page).waitFor({ timeout: 8000 }); await wait(page, 900); };
const txt = async (loc) => (await loc.first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
const kpi = (page, k) => txt(page.locator(`[data-testid=edit-sale-summary] [data-k=${k}]`));
const save = (page) => page.locator("[data-testid=edit-sale-save]");
const shot = async (page, name) => { await wait(page, 600); if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const confirmDlg = async (page) => { const d = page.locator(".dlg-backdrop").first(); if (await d.count()) { await d.locator("button").last().click(); await wait(page, 500); return true; } return false; };
const pageChecks = async (page, T) => {
  const t = await page.locator("body").innerText(); check(`${T} sin claves de traducción a la vista`, !RAW_KEY.test(t), (t.match(RAW_KEY) || [""])[0]);
  const over = await page.evaluate(() => { const e = document.querySelector(".es-modal .ux-panel-body"); return e ? e.scrollWidth - e.clientWidth : 0; }); check(`${T} la ventana no se desborda a lo ancho`, over <= 1, over);
};
const fresh = () => { reset27(true); reset25(true); reset21({ on: true }); reset22({ on: true }); };

async function costo(W, lang) {
  fresh(); const T = `[costo ${W} ${lang}]`; const { ctx, page } = await session(W, lang);
  await openSale(page);
  check(`${T} un solo botón «Editar pedido»`, (await page.locator("[data-testid=edit-sale-open]").count()) === 1);
  check(`${T} ya no hay botón suelto de corregir pagos ni de receta`, (await page.locator(".sd-payfix-open, .sd-rx-edit").count()) === 0);
  await openEdit(page);
  check(`${T} resumen: total 230.00, saldo 80.00, costo 85.00, ganancia 145.00`, /230\.00/.test(await kpi(page, "total")) && /80\.00/.test(await kpi(page, "balance")) && /85\.00/.test(await kpi(page, "cost")) && /145\.00/.test(await kpi(page, "profit")), [await kpi(page, "total"), await kpi(page, "balance"), await kpi(page, "cost"), await kpi(page, "profit")].join(" | "));
  await tab(page, "cost");
  check(`${T} dos campos precargados`, (await page.locator("[data-testid=edit-cost]").inputValue()) === "70" && (await page.locator("[data-testid=edit-price]").inputValue()) === "180");
  check(`${T} sin cambios no se puede guardar`, await save(page).isDisabled());
  await page.locator("[data-testid=edit-cost]").fill("90"); await wait(page, 1000);
  const pr = await txt(page.locator("[data-profit=gross_profit_cents]"));
  check(`${T} ganancia antes → después en vivo`, /145\.00/.test(pr) && /125\.00/.test(pr), pr);
  check(`${T} solo costo: no pide motivo`, (await page.locator(".es-reason").count()) === 0 && (await save(page).isEnabled()));
  await shot(page, `costo-antes-${lang}-${W}`); await pageChecks(page, T);
  await save(page).click(); await wait(page, 1800);
  const sent = s27.posts.at(-1) || {};
  check(`${T} manda solo el costo en centavos con cost_fix`, sent.reason === "cost_fix" && JSON.stringify(sent.lines) === JSON.stringify([{ line_item_id: "li_27", frame_cost_cents: 9000 }]) && sent.expected_total_cents === 23000, JSON.stringify(sent));
  check(`${T} la ventana sigue abierta con el resumen recalculado`, (await win(page).count()) === 1 && /105\.00/.test(await kpi(page, "cost")) && /125\.00/.test(await kpi(page, "profit")), [await kpi(page, "cost"), await kpi(page, "profit")].join(" | "));
  check(`${T} botones para reimprimir`, (await page.locator("[data-testid=edit-sale-reprint] button").count()) >= 1);
  await shot(page, `costo-guardado-${lang}-${W}`); await pageChecks(page, `${T} guardado`);
  // Por debajo del costo: aviso con confirmación.
  await page.locator("[data-testid=edit-price]").fill("10"); await wait(page, 1000);
  check(`${T} aviso de venta bajo el costo`, (await page.locator("[data-notice=below_cost]").count()) === 1);
  check(`${T} mensaje: saldo a favor del cliente`, /credit/.test(await page.locator("[data-testid=edit-sale-difference]").getAttribute("class")), await txt(page.locator("[data-testid=edit-sale-difference]")));
  await page.locator(".es-reason .sd-chip").nth(1).click();
  const n = s27.posts.length; await save(page).click(); await wait(page, 600);
  check(`${T} pide confirmar antes de vender bajo el costo`, (await page.locator(".dlg-backdrop").count()) === 1 && s27.posts.length === n);
  await shot(page, `bajo-costo-${lang}-${W}`);
  await page.keyboard.press("Escape"); await wait(page, 500);
  await ctx.close();
}

async function articulos(W, lang) {
  fresh(); const T = `[articulos ${W} ${lang}]`; const { ctx, page } = await session(W, lang);
  await openSale(page); await openEdit(page); await tab(page, "frame");
  const ar = page.locator(".es-line .pos-lens select").last();
  const arValue = await ar.locator("option").nth(1).getAttribute("value");
  await ar.selectOption(arValue); await wait(page, 1000);
  const msg = page.locator("[data-testid=edit-sale-difference]");
  check(`${T} sube: «debe pagar 40.00 más»`, /pays/.test(await msg.getAttribute("class")) && /40\.00/.test(await txt(msg)), await txt(msg));
  check(`${T} sin motivo no se guarda`, await save(page).isDisabled());
  await page.locator(".es-reason .sd-chip").first().click();
  await shot(page, `sube-${lang}-${W}`); await pageChecks(page, T);
  await save(page).click(); await wait(page, 1800);
  check(`${T} aplicado con lo que se vio`, s27.posts.at(-1)?.expected_total_cents === 27000 && s27.posts.at(-1)?.lines[0].selection.ar_code === arValue, JSON.stringify(s27.posts.at(-1)));
  check(`${T} resumen: total 270.00 y saldo 120.00`, /270\.00/.test(await kpi(page, "total")) && /120\.00/.test(await kpi(page, "balance")), await kpi(page, "total"));
  // Baja: se quita el antirreflejo.
  await page.locator(".es-line .pos-lens select").last().selectOption(""); await wait(page, 1000);
  check(`${T} baja: «el pedido baja 40.00»`, /less/.test(await msg.getAttribute("class")) && /40\.00/.test(await txt(msg)), await txt(msg));
  // Deshacer → sin cambios.
  await page.locator(".es-save button", { hasText: /Deshacer|Undo/ }).click(); await wait(page, 900);
  check(`${T} sin cambio: nada que guardar`, (await save(page).isDisabled()) && (await page.locator("[data-testid=edit-sale-compare]").count()) === 0);
  // Cambiar de montura: la del cliente.
  await page.locator("[data-testid=edit-change-frame]").click(); await wait(page, 400);
  await page.locator(".es-pick .pos-frame-mode button").nth(2).click(); await wait(page, 300);
  await page.locator(".es-pick .pos-own-grid input").first().fill("Oakley");
  await shot(page, `cambiar-montura-${lang}-${W}`);
  await page.locator(".es-pick .pos-own > button.primary").click(); await wait(page, 1000);
  check(`${T} montura del cliente: saldo a favor 60.00 (sin signo)`, /60\.00/.test(await txt(msg)) && !/-/.test(await txt(msg)) && /270\.00.*90\.00/.test(await txt(page.locator(".es-table"))), await txt(msg));
  await page.locator(".es-reason .sd-chip").first().click(); await save(page).click(); await wait(page, 1800);
  const l = s27.posts.at(-1)?.lines[0] || {};
  check(`${T} manda la montura nueva`, l.kind === "own_frame" && l.own_frame?.brand === "Oakley", JSON.stringify(l));
  await page.locator(".es-modal .ux-panel-x").click(); await wait(page, 600);
  check(`${T} la ficha muestra el historial de correcciones`, (await page.locator("[data-testid=sale-corrections] > li").count()) === 2, await txt(page.locator("[data-testid=sale-corrections]")));
  await page.locator("[data-testid=sale-corrections]").scrollIntoViewIfNeeded(); await shot(page, `historial-${lang}-${W}`);
  check(`${T} la ficha quedó detrás y sigue abierta`, (await page.locator(".sd-panel").count()) === 1);
  await ctx.close();
}

async function laboratorio(W, lang) {
  fresh(); s27.stage = "in_lab"; s27.quoteChanged = 1; const T = `[laboratorio ${W} ${lang}]`; const { ctx, page } = await session(W, lang);
  await openSale(page); await openEdit(page); await tab(page, "cost");
  await page.locator("[data-testid=edit-price]").fill("200"); await wait(page, 1000);
  await page.locator(".es-reason .sd-chip").nth(1).click();
  check(`${T} pide la casilla del laboratorio`, (await page.locator("[data-testid=edit-sale-ack]").count()) === 1 && (await save(page).isDisabled()));
  await page.locator("[data-testid=edit-sale-ack] input").check();
  await shot(page, `laboratorio-${lang}-${W}`);
  await save(page).click(); await wait(page, 1600);
  check(`${T} quote_changed: avisa y no guarda`, s27.corrections.length === 0 && /cambi|changed/i.test(await txt(page.locator(".toast-stack"))), await txt(page.locator(".toast-stack")));
  check(`${T} vuelve a comparar con el total nuevo`, /250\.00/.test(await txt(page.locator("[data-after=total]"))), await txt(page.locator("[data-after=total]")));
  check(`${T} la casilla se vuelve a pedir`, await save(page).isDisabled());
  await page.locator("[data-testid=edit-sale-ack] input").check(); await save(page).click(); await wait(page, 1600);
  check(`${T} guarda con ack_in_lab`, s27.corrections.length === 1 && s27.posts.at(-1).ack_in_lab === true);
  await ctx.close();
}

async function aprobacion(W, lang) {
  fresh(); s27.needsApproval = true; const T = `[aprobacion ${W} ${lang}]`; const { ctx, page } = await session(W, lang);
  await openSale(page); await openEdit(page); await tab(page, "cost");
  await page.locator("[data-testid=edit-price]").fill("100"); await wait(page, 1000);
  await page.locator(".es-reason .sd-chip").nth(1).click();
  check(`${T} sin aprobación no se guarda`, (await page.locator("[data-testid=edit-sale-approval]").count()) === 1 && (await save(page).isDisabled()));
  await page.locator("[data-testid=edit-sale-approval] button").click(); await wait(page, 5500);
  check(`${T} aprobada: se puede guardar`, await save(page).isEnabled());
  await save(page).click(); await wait(page, 1600);
  check(`${T} manda approval_id`, s27.posts.at(-1)?.approval_id === "ap_27");
  await ctx.close();
}

async function permisos(W, lang) {
  fresh(); s27.stage = "delivered"; s27.sees = false; const T = `[permisos ${W} ${lang}]`; const { ctx, page } = await session(W, lang, "manager");
  await openSale(page); await openEdit(page);
  check(`${T} sin permiso de costos no hay cifras de costo ni sección`, (await page.locator("[data-k=cost]").count()) === 0 && (await page.locator("#es-tab-cost").count()) === 0);
  await tab(page, "frame");
  check(`${T} entregado sin permiso: montura deshabilitada con el motivo`, /dueño|owner/i.test(await txt(page.locator("[data-testid=edit-sale-locked]"))) && (await save(page).count()) === 0, await txt(page.locator("[data-testid=edit-sale-locked]")));
  await shot(page, `permisos-${lang}-${W}`);
  await tab(page, "pay");
  check(`${T} pagos deshabilitados con el motivo`, (await page.locator("[data-testid=edit-sale-locked]").count()) === 1);
  check(`${T} no se pidió ninguna vista previa`, s27.previews.length === 0, s27.previews.length);
  await pageChecks(page, T); await ctx.close();
}

async function datosPagos(W, lang) {
  fresh(); const T = `[datos ${W} ${lang}]`; const { ctx, page } = await session(W, lang);
  await openSale(page); await openEdit(page);
  await page.locator(".es-body textarea").first().fill("Llamar antes de entregar");
  await shot(page, `datos-${lang}-${W}`); await pageChecks(page, T);
  await page.locator(".es-body .sd-void-row button.primary").click(); await wait(page, 1500);
  check(`${T} datos: se guarda y la ventana sigue abierta`, s27.updates.at(-1)?.internal_note === "Llamar antes de entregar" && (await page.locator(".es-summary.saved").count()) === 1, JSON.stringify(s27.updates.at(-1)));
  await tab(page, "rx"); await shot(page, `receta-${lang}-${W}`); await pageChecks(page, `${T} receta`);
  await tab(page, "pay");
  await page.locator(".es-body .sd-payfix-main input").first().fill("230");
  await page.locator(".es-body .sd-payfix-chips button").first().click(); await wait(page, 300);
  await shot(page, `pagos-${lang}-${W}`); await pageChecks(page, `${T} pagos`);
  await page.locator(".es-body .sd-void-row button.primary").click(); await wait(page, 500); await confirmDlg(page); await wait(page, 1500);
  check(`${T} pagos: saldo recalculado a 0.00`, /0\.00/.test(await kpi(page, "balance")) && /230\.00/.test(await kpi(page, "paid")), [await kpi(page, "paid"), await kpi(page, "balance")].join(" | "));
  await ctx.close();
}

for (const [W, lang] of [[1440, "es"], [390, "en"]]) { await costo(W, lang); await articulos(W, lang); await datosPagos(W, lang); }
await laboratorio(1440, "es"); await aprobacion(1440, "es"); await permisos(390, "es"); await permisos(1440, "en");

// El ticket reimpreso lleva «Corregido el» (los cuatro formatos).
{
  fresh(); s27.corrections = [{ at: "2026-12-26T18:00:00Z" }];
  const { ctx, page } = await session(1440, "es");
  await openSale(page);
  for (const [label, re] of [["recibo doble", /doble|2 copias/i], ["ficha", /laboratorio|trabajo/i], ["rollo", /rollo/i]]) {
    const btn = page.locator(".sd-panel button", { hasText: re }).first();
    if (!(await btn.count())) { check(`[ticket] botón ${label}`, false, "no está"); continue; }
    await page.evaluate(() => { window.__printed = []; });
    await btn.click(); await wait(page, 2500);
    const html = await page.evaluate(() => [...document.querySelectorAll("iframe")].map((f) => f.contentDocument?.body?.innerText || "").join(" "));
    check(`[ticket] ${label}: «Corregido el»`, /Corregido el/.test(html), html.slice(0, 120));
  }
  await ctx.close();
}
check("sin errores de consola ni de página", errs.length === 0, errs.slice(0, 3).join(" | "));
await b.close();
const bad = results.filter((r) => !r.ok).length;
if (SHOTS) fs.writeFileSync(`${SHOTS}/resultado.json`, JSON.stringify(results, null, 1));
console.log(`\nf27-corregir: ${results.length - bad}/${results.length} comprobaciones ok`);
process.exit(bad ? 1 : 0);
