// F21 · Parte P — comprobación de extremo a extremo de «Contabilidad a la vista»: la tira de Reglas, la ventana de contabilidad, los acordeones,
// las ayudas con cifras reales, la impresión (PDF) y el servidor viejo, contra el simulador routes21.mjs (contrato S2–S4 SUPUESTO).
// Uso: PORT=6020 SHOTS=/ruta/capturas OUT=/ruta/resultado.json node f21-contabilidad.mjs [only=new|old|mobile|print|keys]
//   (el servidor de archivos: node serve.mjs <carpeta de la compilación> 6020). Sin servidores reales: todo /medusa/ lo contesta el simulador.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { install, respond, mode } from "./mockf1.mjs";
import { s21, reset21, breakdownOf, rulesOf } from "./routes21.mjs";
const A = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const port = process.env.PORT || 6020, base = `http://127.0.0.1:${port}`;
const SHOTS = process.env.SHOTS || "/tmp/f21shots"; fs.mkdirSync(SHOTS, { recursive: true });
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const results = []; let bad = 0;
const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 400) }); if (!ok) bad += 1; console.log(`${ok ? "ok   " : "FALLA"} ${name}${detail && !ok ? "  → " + String(detail).slice(0, 400) : ""}`); };
const browser = await chromium.launch();
const settle = (page, ms = 900) => page.waitForTimeout(ms);
const overflow = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth - window.innerWidth, ...[...document.querySelectorAll(".ux-panel, .ux-dbody")].map((e) => e.scrollWidth - e.clientWidth)));
const $ = (n) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (s) => { const x = String(s).replace(/[−–]/g, "-").replace(/[^0-9.\-]/g, ""); return x === "" ? NaN : Number(x); };
const cents = (n) => Math.round(Number(n) * 100);
const NOW = "2026-12-14T12:00:00-06:00";
const ID = { op1: "est_01", op2: "est_02" };

async function open(w, h, { lang = "es", role = "owner", url = "/admin?tab=products&sub=rules" } = {}) {
  mode.role = role;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: lang === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago", hasTouch: w <= 768, acceptDownloads: true });
  const calls = [];
  await install(ctx, { delay: 10, respondFn: respond, calls });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  await ctx.addInitScript(([s, lg]) => {
    localStorage.setItem("oer_lang", lg); sessionStorage.setItem("oer_admin_session", s);
    localStorage.setItem("adm_period", JSON.stringify({ period: "month", explicit: true }));
    const o = {}; for (const k of ["u_owner", "u_seller", "u_1"]) o[k] = "2026-12-14"; localStorage.setItem("adm.welcome.seen", JSON.stringify(o));
    window.__printed = 0; window.print = () => { window.__printed += 1; };
  }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 }), lang]);
  const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 300)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|favicon|net::ERR/.test(m.text())) errs.push("console: " + m.text().slice(0, 200)); });
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto(`${base}${url}`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-testid="acc-strip"]').waitFor({ timeout: 20000 }).catch(() => {});
  await settle(page, 1200);
  return { ctx, page, calls, errs };
}
const cardTxt = (page, k) => page.locator(`[data-testid="acc-card-${k}"]`).innerText().catch(() => "");
const totalVal = async (page) => { const t = await page.locator('[data-testid="dm-total"]').allInnerTexts(); const cells = await page.locator('[data-testid="dm-total"] td.num').allInnerTexts(); return { n: t.length, v: cells.length ? num(cells[cells.length - 1]) : NaN, raw: t.join("|").replace(/\s+/g, " ") }; };
const dlg = (page) => page.locator('[data-testid="detail-modal"]');
const lastBreakdown = () => [...s21.log].reverse().find((l) => l.route === "breakdown");
const openCard = async (page, k) => { await page.locator(`[data-testid="acc-card-${k}"]`).click(); await page.locator('[data-testid="dm-figure"]').waitFor({ timeout: 8000 }); await settle(page, 600); };
const closeWin = async (page) => { await page.keyboard.press("Escape"); await settle(page, 300); };
const pickStore = async (page, label) => {
  await page.locator('[data-testid="acc-store"]').selectOption({ label }); await settle(page, 900);
};

// F23b: a ≤ 640 px las fechas sólo se ven con período = intervalo y dentro de «Más opciones».
const customDates = async (page) => { if ((page.viewportSize()?.width || 1440) > 640) return; await page.locator('[data-testid="acc-controls"] [data-testid="acc-preset"]').selectOption("custom"); const d = page.locator('[data-testid="acc-controls"] [data-testid="acc-more"]'); if ((await d.count()) && !(await d.evaluate((e) => e.open))) await d.locator("summary").click(); await settle(page, 200); };
async function newServer(w, h) {
  const tag = `nuevo${w}`;
  reset21({ on: true, server: "new" });
  const { ctx, page, errs } = await open(w, h);
  const R = rulesOf({ store: "all" });
  const W = R.pnl.total.waterfall;
  const strip = await page.locator('[data-testid="acc-strip"]').innerText();
  // P1 · la tira habla la cascada
  const cards = ["net_sales", "gross_profit", "fixed_total", "contribution", "break_even", "result"];
  const want = { net_sales: W.net, gross_profit: W.gross_profit, fixed_total: W.fixed, contribution: W.contribution, result: W.result, break_even: R.pnl.total.break_even };
  for (const k of cards) check(`${tag}: tarjeta ${k} = cascada ${$(want[k])}`, (await cardTxt(page, k)).includes($(want[k])), await cardTxt(page, k));
  check(`${tag}: el margen de contribución de la tarjeta es el de la cascada (${W.contribution_pct} %)`, (await cardTxt(page, "contribution")).includes(`${Math.round(W.contribution_pct * 10) / 10} %`));
  check(`${tag}: la cuenta vieja NO aparece (resultado/contribución sin reglas %)`, !strip.includes($(R.pnl.total.result)) || R.pnl.total.result === W.result, `${R.pnl.total.result} vs ${W.result}`);
  const line = await page.locator('[data-testid="acc-line"]').innerText();
  check(`${tag}: la línea de cuenta trae las cifras reales (ventas, costo, variables, contribución, fijos, resultado)`, [W.net, W.cogs, W.variable.total, W.contribution, W.fixed, W.result].every((v) => line.includes($(v))), line);
  check(`${tag}: cada tarjeta es un botón con aria-haspopup="dialog"`, (await page.locator('[data-testid="acc-strip"] button.acc-card[aria-haspopup="dialog"]').count()) === 6);
  check(`${tag}: acordeón Fijos: «Configurado» y «Cargado en 2026-12»`, /Configurado/i.test(await page.locator('[data-testid="acc-head-fixed"]').innerText()) && /Cargado en 2026-12/i.test(await page.locator('[data-testid="acc-head-fixed"]').innerText()), await page.locator('[data-testid="acc-head-fixed"]').innerText());
  const ps = await page.locator('[data-testid="acc-head-perSale"]').innerText();
  check(`${tag}: acordeón «Costos por venta» dice «por venta» y NO «mensual»`, /por venta/i.test(ps) && !/mensual|al mes/i.test(ps), ps);
  check(`${tag}: la cabecera de comisiones dice lo cargado en el período`, /Cargado en 2026-12/i.test(await page.locator('[data-testid="acc-head-commissions"]').innerText()));
  await page.screenshot({ path: `${SHOTS}/${tag}-1-reglas.png` });
  // P2 · cada tarjeta abre su pestaña y «Total = cifra»
  const TAB = { net_sales: "sales", gross_profit: "gross", fixed_total: "costs", contribution: "margin", break_even: "breakeven", result: "result" };
  for (const k of cards) {
    await openCard(page, k);
    const tab = await page.locator('.brk-tabs [aria-selected="true"]').getAttribute("data-tab");
    const fig = await page.locator('[data-testid="dm-figure"]').innerText();
    const tt = await totalVal(page);
    check(`${tag}: la tarjeta ${k} abre la pestaña ${TAB[k]}`, tab === TAB[k], tab);
    check(`${tag}: ${k}: un solo Total y es la cifra grande (${fig})`, tt.n === 1 && tt.v === num(fig), `${fig} vs ${tt.raw}`);
    if (k === "fixed_total") check(`${tag}: «Fijos» resalta su línea en Costos`, (await page.locator("tr.focus").count()) >= 1);
    if (k === "net_sales") await page.screenshot({ path: `${SHOTS}/${tag}-2-ventana-ingreso.png` });
    await closeWin(page);
    check(`${tag}: Esc cierra y el foco vuelve a la tarjeta ${k}`, (await page.evaluate(() => document.activeElement?.getAttribute("data-testid"))) === `acc-card-${k}`, await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
  }
  // Todas las pestañas: Total = cifra
  await openCard(page, "net_sales");
  for (const tab of ["sales", "gross", "costs", "margin", "result", "breakeven", "full"]) {
    await page.locator(`.brk-tabs [data-tab="${tab}"]`).click(); await settle(page, 300);
    const fig = await page.locator('[data-testid="dm-figure"]').innerText();
    const tt = await totalVal(page);
    check(`${tag}: pestaña ${tab}: Total = cifra (${fig})`, tt.n === 1 && tt.v === num(fig), `${fig} vs ${tt.raw}`);
    // Ninguna clave de texto sin traducir a la vista (p. ej. «adm.f21.out.catalog_cogs»): el servidor manda ids que el diccionario debe conocer.
    const rawKeys = ((await page.locator(".ux-scrim.modal").last().innerText()).match(/\badm\.[a-z0-9_]+(\.[A-Za-z0-9_]+)+/g) || []);
    check(`${tag}: pestaña ${tab}: sin claves de texto a la vista`, rawKeys.length === 0, rawKeys.slice(0, 3).join(", "));
    check(`${tag}: pestaña ${tab}: sin filas de ajuste con datos coherentes (salvo el ajuste real del servidor)`, (await page.locator('tr[data-kind="adjust"]:not([data-row="fee:adjust"]):not([data-row="cogs:adjust"]):not([data-row="seller:adjust"])').count()) === 0, await page.locator('tr[data-kind="adjust"]').allInnerTexts());
  }
  // Costos: relación con acordeones
  await page.locator('.brk-tabs [data-tab="costs"]').click(); await settle(page, 300);
  const rel = await page.locator('[data-testid="acc-relation"]').innerText();
  check(`${tag}: Costos trae «Cómo se relaciona con los acordeones» con lo que no está en ninguno`, /Cómo se relaciona con los acordeones/i.test(rel) && /Cargos de cobro/.test(rel) && /Reglas por porcentaje/.test(rel), rel.slice(0, 200));
  const costsFig = num(await page.locator('[data-testid="dm-figure"]').innerText());
  const relTot = num(await page.locator('[data-testid="acc-relation"] tfoot td.num').first().innerText());
  check(`${tag}: la suma de lo cargado en los acordeones + lo que no está en ninguno = Costos (${$(costsFig)})`, cents(relTot) === cents(costsFig), `${relTot} vs ${costsFig}`);
  // Salarios (todas las tiendas)
  check(`${tag}: «Salarios» aparece como grupo con subtotal`, (await page.locator('tr[data-row="salaries"]').count()) === 1);
  // Ventas una a una con paginación
  await page.locator('.brk-tabs [data-tab="sales"]').click(); await settle(page, 300);
  const ordN = await page.locator('[data-testid="acc-orders"] tbody tr').count();
  check(`${tag}: ventas una a una (≤ 50 por página) con subtotal`, ordN >= 1 && ordN <= 50 && (await page.locator('[data-testid="acc-orders-total"]').count()) === 1, ordN);
  // tienda y período
  await pickStore(page, "Op2 · El Rancho 39");
  const B2 = breakdownOf({ month: "2026-12", store: ID.op2 });
  check(`${tag}: elegir Op2 en la ventana pide store=est_02 y la cifra cambia a ${$(B2.waterfall.net)}`, lastBreakdown()?.q?.store === ID.op2 && num(await page.locator('[data-testid="dm-figure"]').innerText()) === B2.waterfall.net, `${lastBreakdown()?.q && JSON.stringify(lastBreakdown().q)} ${await page.locator('[data-testid="dm-figure"]').innerText()}`);
  check(`${tag}: Op2 diciembre = captura del dueño (4,215.50)`, B2.waterfall.net === 4215.5 && B2.waterfall.fixed === 2885.71);
  for (const tab of ["gross", "costs", "margin", "result", "breakeven", "full"]) {
    await page.locator(`.brk-tabs [data-tab="${tab}"]`).click(); await settle(page, 250);
    const fig = await page.locator('[data-testid="dm-figure"]').innerText(); const tt = await totalVal(page);
    check(`${tag}: Op2 · ${tab}: Total = cifra`, tt.n === 1 && tt.v === num(fig), `${fig} vs ${tt.raw}`);
  }
  await page.locator('.brk-tabs [data-tab="breakeven"]').click(); await settle(page, 300);
  check(`${tag}: Op2 punto de equilibrio = 4,528.98 y «Cómo se calcula» trae la fórmula con cifras reales`, (await page.locator('[data-testid="dm-figure"]').innerText()) === "$4,528.98" && /Fijos \$2,885\.71 ÷ \(contribución \$2,685\.97 ÷ ventas netas \$4,215\.50 = 63\.72 %\) = \$4,528\.98/.test(await page.locator('[data-testid="acc-real"]').innerText()), await page.locator('[data-testid="acc-real"]').innerText().catch(() => ""));
  await page.screenshot({ path: `${SHOTS}/${tag}-3-ventana-equilibrio-op2.png` });
  await page.locator('.brk-tabs [data-tab="result"]').click(); await settle(page, 300);
  check(`${tag}: Op2 resultado = −199.74`, num(await page.locator('[data-testid="dm-figure"]').innerText()) === -199.74);
  // período: mes pasado
  await page.locator('[data-testid="acc-controls"] [data-testid="acc-preset"]').selectOption("last"); await settle(page, 900);
  const B3 = breakdownOf({ month: "2026-11", store: ID.op2 });
  check(`${tag}: «Mes pasado» pide month=2026-11 y cambia la cifra a ${$(B3.waterfall.result)}`, lastBreakdown()?.q?.month === "2026-11" && num(await page.locator('[data-testid="dm-figure"]').innerText()) === B3.waterfall.result, JSON.stringify(lastBreakdown()?.q));
  // intervalo: trimestre
  await page.locator('[data-testid="acc-controls"] [data-testid="acc-preset"]').selectOption("quarter"); await settle(page, 1000);
  const B4 = breakdownOf({ from: "2026-10", to: "2026-12", store: ID.op2 });
  check(`${tag}: «Este trimestre» pide from=2026-10&to=2026-12`, lastBreakdown()?.q?.from === "2026-10" && lastBreakdown()?.q?.to === "2026-12", JSON.stringify(lastBreakdown()?.q));
  await page.locator('.brk-tabs [data-tab="full"]').click(); await settle(page, 400);
  check(`${tag}: intervalo: Estado completo termina en el resultado del período ${$(B4.waterfall.result)}`, num(await page.locator('[data-testid="dm-figure"]').innerText()) === B4.waterfall.result);
  const mrows = await page.locator('[data-testid="acc-months"] tbody tr').count();
  check(`${tag}: intervalo: tabla mes a mes con 3 meses`, mrows === 3, mrows);
  const colSum = async (idx) => (await page.locator(`[data-testid="acc-months"] tbody tr td:nth-child(${idx})`).allInnerTexts()).reduce((a, s) => a + cents(num(s)), 0);
  const colTot = async (idx) => cents(num(await page.locator(`[data-testid="acc-months-total"] td:nth-child(${idx})`).innerText()));
  let sumsOk = true; let det = "";
  for (const idx of [2, 3, 4, 5, 6, 7]) { const a = await colSum(idx), b = await colTot(idx); if (a !== b) { sumsOk = false; det += ` col${idx}:${a}≠${b}`; } }
  check(`${tag}: intervalo: los meses suman el total en cada columna (al centavo)`, sumsOk, det);
  check(`${tag}: intervalo: el equilibrio del período es el del servidor (${$(B4.explain.break_even.value)}), no un promedio`, (await page.locator('[data-testid="acc-months-total"] td').last().innerText()) === $(B4.explain.break_even.value));
  await page.screenshot({ path: `${SHOTS}/${tag}-4-intervalo.png` });
  // período inválido
  await customDates(page);
  await page.locator('[data-testid="acc-controls"] [data-testid="acc-from"]').fill("2026-12"); await page.locator('[data-testid="acc-controls"] [data-testid="acc-to"]').fill("2026-03"); await settle(page, 300);
  check(`${tag}: un intervalo al revés avisa y no consulta`, (await page.locator('[data-testid="acc-controls"] .acc-err').count()) === 1);
  await closeWin(page);
  check(`${tag}: sin errores de página`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}

async function keys(w, h) {
  const tag = `teclado${w}`;
  reset21({ on: true, server: "new" });
  const { ctx, page, errs } = await open(w, h);
  await page.locator('[data-testid="acc-card-result"]').focus();
  await page.keyboard.press("Enter"); await page.locator('[data-testid="dm-figure"]').waitFor({ timeout: 8000 }).catch(() => {}); await settle(page, 500);
  check(`${tag}: Enter sobre la tarjeta abre el diálogo`, (await page.locator('[role="dialog"]').count()) >= 1);
  let inside = true;
  for (let i = 0; i < 14; i += 1) { await page.keyboard.press("Tab"); if (!(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')))) inside = false; }
  check(`${tag}: Tab no sale del diálogo (foco atrapado)`, inside);
  await page.keyboard.press("Escape"); await settle(page, 400);
  check(`${tag}: Esc cierra y devuelve el foco a la tarjeta`, (await page.locator('[role="dialog"]').count()) === 0 && (await page.evaluate(() => document.activeElement?.getAttribute("data-testid"))) === "acc-card-result");
  check(`${tag}: foco visible en la tarjeta (anillo)`, await page.evaluate(() => { const e = document.activeElement; const c = getComputedStyle(e); return e.matches(":focus-visible") || c.outlineStyle !== "none"; }));
  check(`${tag}: sin errores`, errs.length === 0, errs.join("|"));
  await ctx.close();
}

async function helps(w, h) {
  const tag = `ayudas${w}`;
  reset21({ on: true, server: "new" });
  const { ctx, page, errs } = await open(w, h);
  // la tienda de arriba: Op2
  await page.getByRole("button", { name: /Todas las tiendas/ }).first().click().catch(() => {}); await settle(page, 400);
  await page.getByRole("option", { name: /Op2/ }).first().click().catch(async () => { await page.getByText(/Op2/).first().click().catch(() => {}); });
  await settle(page, 1800);
  const net = await cardTxt(page, "net_sales");
  check(`${tag}: con Op2 en vista la tira dice 4,215.50`, net.includes("$4,215.50"), net);
  const T = {
    break_even: /Con tus cifras — .*Op2.*2026-12/s, net_sales: /Ventas brutas .* − impuesto de venta .* = \$4,215\.50 de ventas netas/, gross_profit: /Ventas netas \$4,215\.50 − costo de lo vendido \$843\.10 = \$3,372\.40/,
    contribution: /Contribución \$2,685\.97 ÷ ventas netas \$4,215\.50 = 63\.72 %/, result: /Contribución \$2,685\.97 − fijos \$2,885\.71 = −\$199\.74/, fixed_total: /Fijos propios \$2,456\.23 \+ .* = \$2,885\.71/,
  };
  for (const [k, re] of Object.entries(T)) {
    await page.locator(`[data-testid="acc-card-${k}"]`).locator("xpath=..").locator(".acc-help button").click(); await settle(page, 350);
    const txt = await page.locator('[role="dialog"], .adm-help-pop, .adm-help').last().innerText().catch(() => "");
    check(`${tag}: la ayuda de ${k} trae el ejemplo con tus cifras`, re.test(txt), (txt.split(/EJEMPLO|EXAMPLE/)[1] || txt).replace(/\s+/g, " ").slice(0, 380));
    if (k === "break_even") check(`${tag}: ayuda break_even: «Fijos $2,885.71 ÷ (contribución $2,685.97 ÷ ventas netas $4,215.50 = 63.72 %) = $4,528.98»`, /Fijos \$2,885\.71 ÷ \(contribución \$2,685\.97 ÷ ventas netas \$4,215\.50 = 63\.72 %\) = \$4,528\.98/.test(txt), (txt.split(/EJEMPLO|EXAMPLE/)[1] || txt).replace(/\s+/g, " ").slice(0, 380));
    if (k === "break_even") await page.screenshot({ path: `${SHOTS}/${tag}-1-ayuda-equilibrio.png` });
    if (k === "net_sales") {
      const full = page.locator('[data-testid="help-full"]');
      check(`${tag}: F23 la ayuda «Con tus cifras» termina en «Ver el desglose completo»`, (await full.count()) === 1 && /desglose completo/i.test(await full.innerText()), "");
      await full.click(); await settle(page, 700);
      const wt = await page.locator('[data-testid="detail-modal"]').first().innerText().catch(() => "");
      check(`${tag}: F23 el botón abre la ventana de esa cifra con su desglose (Total = cifra)`, /4,215\.50/.test(wt) && (await page.locator('[data-testid="dm-total"]').count()) >= 1, wt.slice(0, 120));
      await page.keyboard.press("Escape"); await settle(page, 300);
      continue;
    }
    await page.keyboard.press("Escape"); await settle(page, 250);
  }
  check(`${tag}: sin errores`, errs.length === 0, errs.join("|"));
  await ctx.close();
}

async function oldServer(w, h) {
  const tag = `viejo${w}`;
  reset21({ on: true, server: "old" });
  const { ctx, page, errs } = await open(w, h);
  const R = rulesOf({ store: "all" });
  const W = R.pnl.total.waterfall;
  check(`${tag}: la tira abre con el servidor de hoy y usa la cascada (${$(W.contribution)})`, (await cardTxt(page, "contribution")).includes($(W.contribution)) && (await cardTxt(page, "result")).includes($(W.result)), await cardTxt(page, "result"));
  check(`${tag}: NO usa la cuenta vieja (${R.pnl.total.result})`, W.result === R.pnl.total.result || !(await cardTxt(page, "result")).includes($(R.pnl.total.result)));
  check(`${tag}: el selector de período dice que solo hay un mes y está apagado`, (await page.locator('[data-testid="acc-single"]').count()) >= 1 && (await page.locator('[data-testid="acc-preset"]').first().isDisabled()));
  const ps = await page.locator('[data-testid="acc-head-perSale"]').innerText();
  check(`${tag}: «Costos por venta» no suma importes unitarios como «mensual»`, !/mensual|al mes/i.test(ps), ps);
  for (const [k, tab] of [["net_sales", "sales"], ["result", "result"], ["break_even", "breakeven"]]) {
    await openCard(page, k);
    const fig = await page.locator('[data-testid="dm-figure"]').innerText(); const tt = await totalVal(page);
    check(`${tag}: la ventana abre en ${tab} con el desglose de hoy; Total = cifra`, tt.n === 1 && tt.v === num(fig), `${fig} ${tt.raw}`);
    await closeWin(page);
  }
  await openCard(page, "net_sales");
  for (const tab of ["gross", "costs", "margin", "result", "breakeven", "full"]) {
    await page.locator(`.brk-tabs [data-tab="${tab}"]`).click(); await settle(page, 250);
    const fig = await page.locator('[data-testid="dm-figure"]').innerText(); const tt = await totalVal(page);
    check(`${tag}: pestaña ${tab}: Total = cifra`, tt.n === 1 && tt.v === num(fig), `${fig} ${tt.raw}`);
  }
  check(`${tag}: se oculta lo que no llega (sin ventas una a una, sin acordeones, sin mes a mes)`, (await page.locator('[data-testid="acc-orders"], [data-testid="acc-relation"], [data-testid="acc-months"]').count()) === 0);
  check(`${tag}: la ventana dice que solo muestra el mes en curso`, (await page.locator('[data-testid="acc-single"]').count()) >= 1);
  await page.screenshot({ path: `${SHOTS}/${tag}-1-ventana.png` });
  check(`${tag}: sin errores`, errs.length === 0, errs.join("|"));
  await ctx.close();
  // ayuda sin cifras de explain: el % lleva «redondeado»
  reset21({ on: true, server: "old" });
}

async function printing(w, h) {
  const tag = `impresion${w}`;
  reset21({ on: true, server: "new" });
  const { ctx, page, errs } = await open(w, h);
  await openCard(page, "result");
  check(`${tag}: F23 botón estándar «PDF / Imprimir» en la ventana`, (await page.locator('[data-testid="dm-print"]').count()) === 1);
  await page.locator('[data-testid="dm-print"]').click(); await settle(page, 900);
  const html = await page.evaluate(() => document.getElementById("adm-print-frame")?.contentDocument?.documentElement?.outerHTML || "");
  check(`${tag}: «Imprimir» arma el documento en el iframe aislado`, html.length > 3000, String(html.length));
  const B = breakdownOf({ month: "2026-12" });
  const p2 = await ctx.newPage(); await p2.setContent(html, { waitUntil: "load" }); await p2.emulateMedia({ media: "print" });
  const pdf = `${SHOTS}/${tag}-estado.pdf`;
  await p2.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
  const info = execFileSync("pdfinfo", [pdf]).toString();
  check(`${tag}: el PDF sale en tamaño Letter (612 x 792)`, /Page size:\s+612 x 792/.test(info), info.match(/Page size.*/)?.[0]);
  execFileSync("pdftoppm", ["-png", "-r", "60", pdf, `${SHOTS}/${tag}-estado`]);
  const pt = execFileSync("pdftotext", ["-layout", pdf, "-"]).toString();
  check(`${tag}: membrete con negocio, tienda, período, zona horaria, emisión y emisor`, /Todas las tiendas/.test(pt) && /hora de Chicago/.test(pt) && /Emitido/.test(pt) && /2026/.test(pt), pt.slice(0, 400));
  check(`${tag}: trae la cascada completa (ingresos, costo, variables, fijos) y el resultado ${$(B.waterfall.result)}`, ["Ingresos", "Costo de lo vendido", "Gastos variables", "Gastos fijos del mes"].every((x) => pt.toLowerCase().includes(x.toLowerCase())) && pt.includes($(Math.abs(B.waterfall.result)).replace("-", "")));
  check(`${tag}: anexo «Cómo se calcula cada cifra», nota por cifra y pie «Página n de N»`, /Cómo se calcula cada cifra/i.test(pt) && /Página \d+ de \d+/.test(pt) && (html.match(/class="an"/g) || []).length > 5, "");
  check(`${tag}: el PDF no trae botones ni pestañas`, !/Imprimir|Cerrar/.test(pt), pt.slice(0, 200));
  await p2.close();
  check(`${tag}: sin errores`, errs.length === 0, errs.join("|"));
  await ctx.close();
}

async function mobile() {
  const tag = "movil390";
  reset21({ on: true, server: "new" });
  const { ctx, page, errs } = await open(390, 800);
  check(`${tag}: Reglas sin desborde horizontal`, (await overflow(page)) <= 1, await overflow(page));
  await page.screenshot({ path: `${SHOTS}/${tag}-1-reglas.png` });
  await openCard(page, "break_even");
  check(`${tag}: la ventana a 390: sin desborde horizontal`, (await overflow(page)) <= 1, await overflow(page));
  await page.screenshot({ path: `${SHOTS}/${tag}-2-ventana.png` });
  for (const tab of ["costs", "full"]) { await page.locator(`.brk-tabs [data-tab="${tab}"]`).click(); await settle(page, 400); check(`${tag}: pestaña ${tab} sin desborde`, (await overflow(page)) <= 1, await overflow(page)); }
  await page.screenshot({ path: `${SHOTS}/${tag}-3-completo.png` });
  const bx = await page.locator('[data-testid="dm-print"]').boundingBox();
  check(`${tag}: el botón Imprimir es tocable (≥ 36 px de alto)`, bx && bx.height >= 36, JSON.stringify(bx));
  check(`${tag}: sin errores`, errs.length === 0, errs.join("|"));
  await ctx.close();
}

async function english() {
  const tag = "en";
  reset21({ on: true, server: "new" });
  const { ctx, page, errs } = await open(1440, 900, { lang: "en" });
  const strip = await page.locator('[data-testid="acc-strip"]').innerText();
  check(`${tag}: la tira sale en inglés sin claves sueltas`, /NET SALES/i.test(strip) && !/adm\.f21|adm\.fin\./.test(await page.locator("body").innerText()), strip.slice(0, 120));
  await openCard(page, "break_even");
  const txt = await page.locator('[role="dialog"]').first().innerText();
  check(`${tag}: la ventana en inglés (Full statement, Print, Chicago time) sin claves`, /Full statement/.test(txt) && /Print/.test(txt) && /Chicago time/.test(txt) && !/adm\.f21|adm\.brk\./.test(txt), txt.slice(0, 200));
  await page.screenshot({ path: `${SHOTS}/${tag}-1-ventana.png` });
  check(`${tag}: sin errores`, errs.length === 0, errs.join("|"));
  await ctx.close();
}


async function salaries(w, h) {
  const tag = `salarios${w}`;
  reset21({ on: true, server: "new" });
  let { ctx, page, errs } = await open(w, h);
  const B = breakdownOf({ month: "2026-12" });
  const fl = await page.locator('[data-testid="acc-fixed-line"]').innerText().catch(() => "");
  check(`${tag}: bajo la tira los fijos se abren en salarios + demás + compartidos = ${$(B.waterfall.fixed)}`, /salarios \$/.test(fl) && fl.includes($(B.waterfall.fixed)) && /compartidos/.test(fl), fl);
  check(`${tag}: con salarios registrados no hay aviso`, (await page.locator('[data-testid="acc-salaries-warn"]').count()) === 0);
  await openCard(page, "result");
  const rt = await page.locator('[data-testid="acc-rows"]').innerText();
  check(`${tag}: la pestaña Resultado muestra Salarios aparte (${$(B.salaries.total)})`, /Salarios/.test(rt) && rt.includes($(B.salaries.total)) && /Demás fijos propios/.test(rt), rt.slice(0, 300));
  const hx = await page.locator('[data-testid="acc-real"]').innerText();
  check(`${tag}: «Cómo se calcula» del resultado dice los salarios con cifras reales`, hx.includes($(B.salaries.total)) && /no es ganancia/.test(hx), hx);
  await page.locator('.brk-tabs [data-tab="costs"]').click(); await settle(page, 300);
  check(`${tag}: Costos: Salarios con sus partidas y subtotal`, (await page.locator('tr[data-row="salaries:wages"]').count()) === 1 && (await page.locator('tr[data-row^="item:ci_b"]').count()) >= 2);
  await ctx.close();
  reset21({ on: true, server: "new", salaries: "none" });
  ({ ctx, page, errs } = await open(w, h));
  const warn = await page.locator('[data-testid="acc-salaries-warn"]').innerText().catch(() => "");
  check(`${tag}: sin salarios registrados: aviso «No hay salarios registrados en dic 2026: el resultado no descuenta sueldos»`, /No hay salarios registrados en dic 2026: el resultado no descuenta sueldos/.test(warn), warn);
  await page.screenshot({ path: `${SHOTS}/${tag}-1-aviso.png` });
  await page.locator('[data-testid="acc-salaries-warn"] button').click(); await settle(page, 500);
  check(`${tag}: el enlace abre el acordeón de costos fijos`, (await page.locator("#fin-acc-fixed").getAttribute("aria-expanded")) === "true");
  await openCard(page, "result");
  check(`${tag}: la ventana (Resultado) repite el aviso con su enlace`, (await page.locator('tr[data-row="salaries:none"]').count()) === 1 && (await page.locator('[data-testid="acc-salaries-link"]').count()) === 1);
  const hx2 = await page.locator('[data-testid="acc-real"]').innerText();
  check(`${tag}: la ayuda del resultado dice que no hay salarios registrados`, /no hay salarios registrados/i.test(hx2), hx2);
  await page.screenshot({ path: `${SHOTS}/${tag}-2-ventana-aviso.png` });
  await page.locator('[data-testid="acc-salaries-link"]').click(); await settle(page, 500);
  check(`${tag}: el enlace de la ventana la cierra y abre el acordeón`, (await page.locator('[role="dialog"]').count()) === 0);
  await openCard(page, "result");
  await page.locator('.brk-tabs [data-tab="full"]').click(); await settle(page, 300);
  await page.locator('[data-testid="dm-print"]').click(); await settle(page, 900);
  const pHtml = await page.evaluate(() => document.getElementById("adm-print-frame")?.contentDocument?.body?.innerText || "");
  check(`${tag}: la impresión también trae el aviso de salarios`, /No hay salarios registrados/.test(pHtml), pHtml.slice(0, 200));
  check(`${tag}: sin errores`, errs.length === 0, errs.join("|"));
  await ctx.close();
}

const only = A.only || "";
if (!only || only === "new") { await newServer(1440, 900); }
if (!only || only === "keys") await keys(1440, 900);
if (!only || only === "keys") await helps(1440, 900);
if (!only || only === "old") await oldServer(1440, 900);
if (!only || only === "print") await printing(1440, 900);
if (!only || only === "mobile") { await mobile(); await newServer(390, 800).catch((e) => check("movil: recorrido completo", false, e.message)); }
if (!only || only === "en") await english();
if (!only || only === "sal") await salaries(1440, 900);
await browser.close();
console.log(`\n${results.length - bad}/${results.length} comprobaciones ok${bad ? `, ${bad} FALLAN` : ""}`);
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify({ total: results.length, bad, results }, null, 1));
process.exit(bad ? 1 : 0);
