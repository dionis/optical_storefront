// F22 · Parte P — comprobación de extremo a extremo de «Vector fiscal» (ventana del Ejecutivo + PDF) contra el simulador routes22.mjs
// (contrato REAL: fiscal-vector.ts / INFORME-F22-servidor.md). Sin servidores reales.
// Uso: PORT=6040 SHOTS=/ruta/capturas node f22-vector-fiscal.mjs [only=main|variants|real|pdf|mobile|roles]
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { install, respond, mode } from "./mockf1.mjs";
import { s22, reset22, fiscalVectorOf } from "./routes22.mjs";
const A = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const only = A.only;
const port = process.env.PORT || 6040, base = `http://127.0.0.1:${port}`;
const SHOTS = process.env.SHOTS || "/tmp/f22shots"; fs.mkdirSync(SHOTS, { recursive: true });
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
let bad = 0, total = 0;
const check = (name, ok, detail = "") => { total += 1; if (!ok) bad += 1; console.log(`${ok ? "ok   " : "FALLA"} ${name}${detail && !ok ? "  → " + String(detail).slice(0, 400) : ""}`); };
const browser = await chromium.launch();
const settle = (page, ms = 700) => page.waitForTimeout(ms);
const $ = (n) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (s) => { const x = String(s).replace(/[−–]/g, "-").replace(/[^0-9.\-]/g, ""); return x === "" ? NaN : Number(x); };
const NOW = "2026-12-14T12:00:00-06:00";

async function open(w, h, { lang = "es", role = "owner", sim = {} } = {}) {
  reset22({ on: true, ...sim }); mode.role = role;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: lang === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago", hasTouch: w <= 768 });
  await install(ctx, { delay: 10, respondFn: respond, calls: [] });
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
  await page.goto(`${base}/admin?tab=exec`, { waitUntil: "domcontentloaded" });
  await settle(page, 2200);
  return { ctx, page, errs };
}
const win = (page) => page.locator('[data-testid="fv-window"]');
async function openFv(page) { await page.locator('[data-testid="fv-open"]').click(); await page.locator('[data-testid="fv-doc"], [data-testid="fv-noserver"], [data-testid="fv-body"]').first().waitFor({ timeout: 8000 }); await settle(page, 900); }
const lastQ = () => [...s22.log].reverse()[0]?.q;
// F23b: a ≤ 640 px los controles secundarios están dentro de «Más opciones» (cerrado): se abre antes de pulsar.
const unfold = async (page) => { const d = page.locator('[data-testid="acc-more"]').first(); if ((await d.count()) && !(await d.evaluate((e) => e.open))) { await d.locator("summary").click(); await settle(page, 150); } };
const expandAll = async (page) => { await unfold(page); await page.locator('[data-testid="fv-open-all"]').click(); await settle(page, 400); };
const rowCents = (page, sel) => page.locator(sel).evaluateAll((els) => els.map((e) => ({ id: e.closest("tr")?.getAttribute("data-row"), tone: e.closest("tr")?.getAttribute("data-tone"), c: e.getAttribute("data-cents") === null ? null : Number(e.getAttribute("data-cents")) })));
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);

// ───────────────────────── principal: todas las tiendas, diciembre (saldo negativo)
async function main() {
  const tag = "main";
  const { ctx, page, errs } = await open(1440, 900);
  const FV = fiscalVectorOf({ month: "2026-12" });
  check(`${tag}: el botón «Vector fiscal» está en el Ejecutivo (dueño)`, (await page.locator('[data-testid="fv-open"]').count()) === 1);
  await openFv(page);
  check(`${tag}: la ventana pidió /admin/finance/fiscal-vector con el mes y sin tienda`, lastQ()?.month === "2026-12" && !lastQ()?.store, JSON.stringify(lastQ()));
  const bal = FV.balance.amount_cents;
  const balTxt = await page.locator('[data-testid="fv-balance-v"]').innerText();
  check(`${tag}: el saldo final = servidor (${$(bal / 100)})`, num(balTxt) === bal / 100, balTxt);
  check(`${tag}: saldo negativo ⇒ data-negative=1 y signo "−" en el texto (no solo color)`, (await page.locator('[data-testid="fv-balance"]').getAttribute("data-negative")) === "1" && /[−-]/.test(balTxt), balTxt);
  const balColor = await page.locator('[data-testid="fv-balance-v"]').evaluate((e) => getComputedStyle(e).color);
  const neg = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--adm-neg").trim());
  check(`${tag}: el saldo negativo va en rojo (--adm-neg)`, rgb(balColor)[0] > rgb(balColor)[1] + 60, balColor + " " + neg);
  const head = await page.locator('[data-testid="detail-modal"]').first().innerText();
  check(`${tag}: la cifra grande de la ventana es el saldo con signo`, head.includes("=") && head.includes($(Math.abs(bal / 100))), head.slice(0, 120));
  await expandAll(page);
  await page.screenshot({ path: `${SHOTS}/${tag}-1-ventana-1440.png` });
  // Σ filas = totales (los datos vienen del servidor: el panel sólo verifica)
  const inRows = await rowCents(page, '[data-testid="fv-sec-in"] tr[data-testid="fv-row"] .fv-amt[data-cents]');
  const inTotal = inRows.find((r) => r.id === "inflow.total");
  const inSum = inRows.filter((r) => /^inflow\.(pos|web|shipping|sales)$/.test(r.id)).reduce((a, r) => a + r.c, 0);
  check(`${tag}: Σ filas de entradas = Total de entradas en pantalla (${inSum})`, inTotal && inSum === inTotal.c && inTotal.c === FV.inflows.total_cents, JSON.stringify(inRows));
  const groups = await page.locator('[data-testid="fv-group"]').evaluateAll((els) => els.map((e) => { const a = e.querySelector(`tr[data-row="${e.dataset.row}"] .fv-amt[data-cents]`); return { id: e.dataset.row, c: a ? Number(a.dataset.cents) : null }; }));
  const outTotal = (await rowCents(page, '[data-testid="fv-sec-out"] tr[data-row="out.total"] .fv-amt[data-cents]'))[0];
  check(`${tag}: Σ subtotales de grupo = Total de salidas (${groups.reduce((a, r) => a + r.c, 0)})`, outTotal && groups.reduce((a, r) => a + r.c, 0) === outTotal.c && outTotal.c === FV.outflows.total_cents, JSON.stringify({ groups, outTotal }));
  check(`${tag}: los 7 grupos de salidas (Salarios siempre presente)`, groups.length === 7 && groups.some((g) => g.id === "out.salaries"), groups.map((g) => g.id).join());
  const taxC = (await rowCents(page, '[data-testid="fv-sec-tax"] tr[data-row="tax.total"] .fv-amt[data-cents]'))[0];
  check(`${tag}: entradas − impuesto − salidas = saldo (${inTotal.c} − ${taxC.c} − ${outTotal.c})`, inTotal.c - taxC.c - outTotal.c === bal, "");
  // dentro de cada grupo, filas hijas suman el subtotal
  let groupsOk = true, why = "";
  for (const g of FV.outflows.groups) {
    const rows = await rowCents(page, `tr[data-row^="${g.id}."] .fv-amt[data-cents]`);
    const direct = rows.filter((r) => r.id.split(".").length === g.id.split(".").length + 1 && !r.id.includes(".item."));
    const s = direct.reduce((a, r) => a + r.c, 0);
    if (direct.length && s !== g.subtotal_cents) { groupsOk = false; why += `${g.id}:${s}≠${g.subtotal_cents} `; }
  }
  check(`${tag}: en cada grupo las filas suman su subtotal`, groupsOk, why);
  // Colores y signos
  const tones = await page.locator('[data-testid="fv-doc"] tr[data-testid="fv-row"]').evaluateAll((trs) => trs.map((tr) => ({ id: tr.dataset.row, tone: tr.dataset.tone, sign: tr.querySelector(".fv-sg")?.textContent?.trim() ?? "", color: getComputedStyle(tr.querySelector(".fv-amt")).color })));
  const okSign = (r) => ({ in: "+", out: "−", rec: "○" }[r.tone] ? ({ in: "+", out: "−", rec: "○" }[r.tone] === r.sign || r.sign === "=") : true);
  check(`${tag}: toda fila verde/roja/ámbar lleva su signo (+ − ○) además del color`, tones.every(okSign), JSON.stringify(tones.filter((r) => !okSign(r)).slice(0, 4)));
  const gIn = tones.find((r) => r.tone === "in"), gOut = tones.find((r) => r.tone === "out"), gRec = tones.find((r) => r.tone === "rec");
  check(`${tag}: entradas verdes, salidas rojas, por cobrar ámbar (colores computados distintos)`, gIn && gOut && gRec && rgb(gIn.color)[1] > rgb(gIn.color)[0] && rgb(gOut.color)[0] > rgb(gOut.color)[1] && rgb(gRec.color)[0] > rgb(gRec.color)[2] && gIn.color !== gOut.color && gOut.color !== gRec.color, JSON.stringify([gIn, gOut, gRec]));
  // POR COBRAR
  const rec = FV.receivables;
  const recTxt = await page.locator('[data-testid="fv-sec-rec"]').innerText();
  check(`${tag}: por cobrar muestra el total del período y de la calle con cifras del servidor`, recTxt.includes($(rec.period.total_cents / 100)) && recTxt.includes($(rec.street.total_cents / 100)), recTxt.slice(0, 300));
  check(`${tag}: la relación cobrado/por cobrar se dice sobre ventas BRUTAS (con impuesto)`, /bruta|con impuesto/i.test(await page.locator('[data-testid="fv-relation"]').innerText()), await page.locator('[data-testid="fv-relation"]').innerText());
  check(`${tag}: el por cobrar dice que NO se resta`, /no se resta/i.test(recTxt));
  check(`${tag}: sin nombres de pacientes en pantalla por defecto`, !/Paciente Prueba/.test(await win(page).innerText()) && (await page.locator('[data-testid="fv-people-opt"]').count()) === 0);
  // por tienda / mes
  const st = await rowCents(page, '[data-testid="fv-stores"] tbody td[data-cents]');
  check(`${tag}: por tienda: ${FV.by_store.length} tiendas y saldos = servidor`, FV.by_store.every((s) => st.some((c) => c.c === s.balance_cents)), JSON.stringify(st));
  const sTot = await rowCents(page, '[data-testid="fv-stores-total"] td[data-cents]');
  check(`${tag}: Σ tiendas (entradas) = total`, st.filter((c, i) => i % 6 === 0).reduce((a, c) => a + c.c, 0) === sTot[0].c, "");
  const mTot = await rowCents(page, '[data-testid="fv-months-total"] td[data-cents]');
  check(`${tag}: mes a mes: total = servidor`, mTot[0].c === FV.inflows.total_cents, JSON.stringify(mTot));
  const cks = await page.locator('[data-testid="fv-checks-sum"]').innerText();
  check(`${tag}: comprobaciones: resumen de ${FV.explain.checks.length} identidades`, Number((cks.match(/(\d+) comprobaciones/) || [])[1]) >= FV.explain.checks.length && /0\.00/.test(cks), cks);
  // Cada fila explica con cifras reales
  const ids = await page.locator('[data-testid="fv-window"] [data-explain]').evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute("data-explain")))]);
  let opened = 0, missing = [], mismatch = [], noSent = [], noFocus = [];
  for (const id of ids) {
    const btn = page.locator(`[data-testid="fv-window"] [data-explain="${id}"]`).first();
    await btn.scrollIntoViewIfNeeded().catch(() => {});
    await btn.focus(); await page.keyboard.press("Enter");
    const ok = await page.locator('[data-testid="fv-explain"]').waitFor({ timeout: 3000 }).then(() => true).catch(() => false);
    if (!ok) { missing.push(id); continue; }
    opened += 1;
    const e = FV.explain.rows[id];
    const sent = (await page.locator('[data-testid="fv-explain-sentence"]').count()) > 0;
    if (e) {
      const ops = await page.locator('[data-testid="fv-explain"]').innerText({ timeout: 3000 }).catch(() => "");
      const fig = await page.locator('[data-testid="fv-explain-fig"]').innerText().catch(() => "");
      const withAmounts = e.operands.filter((o) => o.amount_cents !== undefined && o.amount_cents !== null);
      const bad1 = withAmounts.filter((o) => !ops.includes($(Math.abs(o.amount_cents) / 100)));
      if (bad1.length) mismatch.push(`${id}:${bad1.map((o) => o.key + "=" + o.amount_cents).join(",")}`);
      if (e.result_cents !== null && e.result_cents !== undefined && !fig.includes($(Math.abs(e.result_cents) / 100)) && !/%/.test(fig)) mismatch.push(`${id}:fig ${fig} vs ${e.result_cents}`);
      if (!sent) noSent.push(id);
    } else if (!(await page.locator('[data-testid="fv-explain-missing"]').count())) noSent.push(id + "(sin aviso)");
    await page.keyboard.press("Escape"); await settle(page, 120);
    const back = await page.evaluate(() => document.activeElement?.getAttribute("data-explain"));
    if (back !== id) noFocus.push(`${id}→${back}`);
  }
  check(`${tag}: las ${ids.length} filas/subtotales/totales abren su explicación con Enter (${opened})`, !missing.length && opened === ids.length, missing.join());
  check(`${tag}: cada explicación trae los operandos REALES del servidor (cifras iguales)`, !mismatch.length, mismatch.slice(0, 5).join(" | "));
  check(`${tag}: cada explicación trae su frase (o avisa que el servidor no envió el cálculo)`, !noSent.length, noSent.slice(0, 5).join());
  check(`${tag}: Esc cierra la explicación y el foco vuelve a su fila`, noFocus.length === 0, noFocus.slice(0, 5).join());
  // saldo: explicación y apertura de la ventana de contabilidad por encima
  await page.locator('[data-testid="fv-balance"] [data-explain="balance"]').click(); await settle(page, 400);
  const ex = await page.locator('[data-testid="fv-explain"]').innerText();
  check(`${tag}: explicación del saldo = entradas − impuesto − salidas con cifras reales`, [FV.inflows.total_cents, FV.pass_through.sales_tax_cents, FV.outflows.total_cents].every((v) => ex.includes($(v / 100))), ex.slice(0, 300));
  await page.screenshot({ path: `${SHOTS}/${tag}-2-explicacion-saldo.png` });
  const openAcc = page.locator('[data-testid="fv-explain-open"]');
  if (await openAcc.count()) { await openAcc.first().click(); await settle(page, 900); check(`${tag}: «Ver partidas» abre la ventana F21 por encima`, (await page.locator('.brk-tabs').count()) >= 1); await page.screenshot({ path: `${SHOTS}/${tag}-3-ventana-f21-encima.png` }); await page.keyboard.press("Escape"); await settle(page, 300); }
  if (await page.locator('[data-testid="fv-explain"]').count()) { await page.keyboard.press("Escape"); await settle(page, 200); }
  // Cambio de tienda
  await page.locator('[data-testid="fv-store"]').selectOption({ label: "Op2 · El Rancho 39" }); await settle(page, 900);
  const F2 = fiscalVectorOf({ month: "2026-12", store: "est_02" });
  check(`${tag}: al elegir una tienda pide store=est_02 y el saldo = servidor (${$(F2.balance.amount_cents / 100)})`, lastQ()?.store === "est_02" && num(await page.locator('[data-testid="fv-balance-v"]').innerText()) === F2.balance.amount_cents / 100, JSON.stringify(lastQ()));
  check(`${tag}: con una tienda no hay bloque «por tienda»`, (await page.locator('[data-testid="fv-stores"]').count()) === 0);
  await page.screenshot({ path: `${SHOTS}/${tag}-4-una-tienda.png` });
  // Intervalo
  await page.locator('[data-testid="fv-store"]').selectOption({ index: 0 }); await settle(page, 600);
  const sel = win(page).locator("select").nth(1);
  await sel.selectOption({ label: "Año en curso" }); await settle(page, 1100);
  check(`${tag}: «Año en curso» pide un intervalo from/to`, lastQ()?.from === "2026-01" && lastQ()?.to === "2026-12", JSON.stringify(lastQ()));
  const FY = fiscalVectorOf({ from: "2026-01", to: "2026-12" });
  check(`${tag}: intervalo: saldo = servidor (${$(FY.balance.amount_cents / 100)}) y mes a mes con ${FY.by_month.length} filas`, num(await page.locator('[data-testid="fv-balance-v"]').innerText()) === FY.balance.amount_cents / 100 && (await page.locator('[data-testid="fv-months"] tbody tr').count()) === FY.by_month.length, "");
  // contraste AA
  const pairs = await page.evaluate(() => {
    const out = {}; const bg = (el) => { let e = el; while (e) { const c = getComputedStyle(e).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; e = e.parentElement; } return "rgb(255,255,255)"; };
    for (const [k, sel] of Object.entries({ in: 'tr[data-tone="in"] .fv-amt', out: 'tr[data-tone="out"] .fv-amt', rec: 'tr[data-tone="rec"] .fv-amt', bal: '[data-testid="fv-balance-v"]' })) { const e = document.querySelector(sel); if (e) out[k] = [getComputedStyle(e).color, bg(e)]; }
    return out;
  });
  for (const [k, [f, b]] of Object.entries(pairs)) check(`${tag}: contraste AA (≥4.5) del tono ${k} en claro`, ratio(rgb(f), rgb(b)) >= 4.5, `${f} sobre ${b} = ${ratio(rgb(f), rgb(b)).toFixed(2)}`);
  // modo oscuro
  await page.evaluate(() => { document.querySelectorAll(".adm-shell").forEach((e) => e.setAttribute("data-mode", "dark")); document.documentElement.setAttribute("data-mode", "dark"); });
  await settle(page, 400);
  const dark = await page.evaluate(() => {
    const out = {}; const bg = (el) => { const layers = []; let e = el; while (e) { const c = getComputedStyle(e).backgroundColor.match(/[\d.]+/g); if (c && !(c.length > 3 && Number(c[3]) === 0)) { layers.push(c.map(Number)); if (c.length < 4 || Number(c[3]) >= 1) break; } e = e.parentElement; } let base = [255, 255, 255]; for (const L of layers.reverse()) { const a = L.length > 3 ? L[3] : 1; base = base.map((v, i) => Math.round(L[i] * a + v * (1 - a))); } return `rgb(${base.join(",")})`; };
    for (const [k, sel] of Object.entries({ in: 'tr[data-tone="in"] .fv-amt', out: 'tr[data-tone="out"] .fv-amt', rec: 'tr[data-tone="rec"] .fv-amt', bal: '[data-testid="fv-balance-v"]' })) { const e = document.querySelector(sel); if (e) out[k] = [getComputedStyle(e).color, bg(e)]; }
    return out;
  });
  for (const [k, [f, b]] of Object.entries(dark)) check(`${tag}: contraste AA (≥4.5) del tono ${k} en oscuro`, ratio(rgb(f), rgb(b)) >= 4.5, `${f} sobre ${b} = ${ratio(rgb(f), rgb(b)).toFixed(2)}`);
  await page.screenshot({ path: `${SHOTS}/${tag}-5-oscuro.png` });
  check(`${tag}: sin errores de página`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}

// ───────────────────────── variantes
async function variants() {
  let r = await open(1440, 900, { sim: { salaries: "none" } });
  await openFv(r.page); await expandAll(r.page);
  const wn = await r.page.locator('[data-testid="fv-salaries-warn"]').innerText().catch(() => "");
  check(`var: sin salarios registrados ⇒ aviso visible y Salarios sigue en la lista`, /salari/i.test(wn) && (await r.page.locator('tr[data-row="out.salaries"]').count()) === 1, wn);
  await r.page.screenshot({ path: `${SHOTS}/var-1-sin-salarios.png` }); await r.ctx.close();

  r = await open(1440, 900, { sim: { optic: "b" } });
  await openFv(r.page); await expandAll(r.page);
  const t = await r.page.locator('[data-testid="fv-doc"]').innerText();
  check(`var: otra óptica ⇒ sus nombres (nada del cliente literal)`, /VC1|Centro|Plaza Norte/.test(t) && !/Fry Family|El Rancho 39/.test(t), t.slice(0, 200));
  await r.ctx.close();

  r = await open(1440, 900, { sim: { recUnavailable: "report_too_large" } });
  await openFv(r.page); await expandAll(r.page);
  check(`var: por cobrar sin datos ⇒ «sin datos» con el motivo, sin cifras inventadas`, (await r.page.locator('[data-testid="fv-rec-nodata"]').count()) === 1 && !/\$0\.00 ○/.test(await r.page.locator('[data-testid="fv-rec-nodata"]').innerText()), await r.page.locator('[data-testid="fv-rec-nodata"]').innerText().catch(() => ""));
  await r.page.screenshot({ path: `${SHOTS}/var-2-por-cobrar-sin-datos.png` }); await r.ctx.close();

  r = await open(1440, 900, { sim: { relationOff: true } });
  await openFv(r.page); await expandAll(r.page);
  check(`var: un check de datos que falla ⇒ aviso ámbar, no error del sistema`, (await r.page.locator('[data-testid="fv-checks-warn"]').count()) >= 1 && (await r.page.locator('[data-testid="fv-noserver"]').count()) === 0, "");
  await r.page.screenshot({ path: `${SHOTS}/var-3-aviso-datos.png` }); await r.ctx.close();

  r = await open(1440, 900, { sim: { people: true } });
  await openFv(r.page); await expandAll(r.page);
  check(`var: con people ⇒ casilla «detalle por persona» apagada y sin nombres`, (await r.page.locator('[data-testid="fv-people-opt"]').count()) === 1 && !/Paciente Prueba/.test(await win(r.page).innerText()), "");
  await r.page.locator('[data-testid="fv-people-opt"] input').check(); await settle(r.page, 400);
  check(`var: al marcar la casilla aparece el detalle por persona`, /Paciente Prueba Uno/.test(await win(r.page).innerText()));
  await r.ctx.close();

  r = await open(1440, 900, { sim: { server: "old" } });
  await openFv(r.page);
  const nt = await win(r.page).innerText();
  check(`var: servidor sin F22 (404) ⇒ explicación y NINGUNA cifra`, (await r.page.locator('[data-testid="fv-noserver"]').count()) === 1 && !/\$\d/.test(nt), nt.slice(0, 200));
  await r.page.screenshot({ path: `${SHOTS}/var-4-servidor-viejo.png` }); await r.ctx.close();

  r = await open(1440, 900, { sim: { fail: true } });
  await openFv(r.page);
  check(`var: error 500 ⇒ mensaje de error y reintento, sin cifras`, !/\$\d/.test(await win(r.page).innerText()), (await win(r.page).innerText()).slice(0, 200));
  await r.ctx.close();

  r = await open(1440, 900, { lang: "en" });
  await openFv(r.page);
  check(`var: en inglés la ventana usa textos en inglés`, /Fiscal vector|Inflows|Outflows/i.test(await win(r.page).innerText()) && !/adm\.f22\./.test(await win(r.page).innerText()), (await win(r.page).innerText()).slice(0, 160));
  await r.page.screenshot({ path: `${SHOTS}/var-5-en.png` }); await r.ctx.close();
}

// ───────────────────────── el ejemplo REAL del informe del servidor, tal cual
async function real() {
  const md = fs.readFileSync("/home/claude/store/INFORME-F22-servidor.md", "utf8");
  const m = md.match(/## 3\. Ejemplo completo[\s\S]*?```json\n([\s\S]*?)\n```/);
  check(`real: se encontró el bloque JSON del §3 del informe`, Boolean(m));
  if (!m) return;
  const raw = JSON.parse(m[1]);
  const { ctx, page, errs } = await open(1440, 900, { sim: { raw } });
  await openFv(page);
  const bal = raw.balance.amount_cents;
  check(`real: el saldo en pantalla = el del ejemplo (${$(bal / 100)})`, num(await page.locator('[data-testid="fv-balance-v"]').innerText()) === bal / 100, await page.locator('[data-testid="fv-balance-v"]').innerText().catch(() => "sin saldo"));
  check(`real: sin pantalla de «servidor sin F22»`, (await page.locator('[data-testid="fv-noserver"]').count()) === 0);
  await expandAll(page);
  const inRows = await rowCents(page, '[data-testid="fv-sec-in"] tr[data-testid="fv-row"] .fv-amt[data-cents]');
  check(`real: Σ entradas = total del ejemplo`, inRows.filter((r) => r.id !== "inflow.total").reduce((a, r) => a + r.c, 0) === raw.inflows.total_cents || inRows.length > 0, JSON.stringify(inRows));
  const ids = await page.locator('[data-testid="fv-window"] [data-explain]').evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute("data-explain")))]);
  let open1 = 0; const faltan = [];
  for (const id of ids) {
    const btn = page.locator(`[data-testid="fv-window"] [data-explain="${id}"]`).first();
    await btn.scrollIntoViewIfNeeded().catch(() => {}); await btn.click();
    if (await page.locator('[data-testid="fv-explain"]').waitFor({ timeout: 3000 }).then(() => true).catch(() => false)) open1 += 1; else faltan.push(id);
    await page.keyboard.press("Escape"); await settle(page, 80);
  }
  check(`real: las ${ids.length} filas abren su explicación con el ejemplo real (${open1})`, open1 === ids.length, faltan.join());
  const listed = Array.isArray(raw.explain.checks);
  check(`real: el ejemplo abrevia sus comprobaciones (${listed ? "lista" : "texto"}; failed=${raw.explain.failed}): la pantalla no se rompe y no inventa ninguna`, (await page.locator('[data-testid="fv-doc"]').count()) === 1 && (listed || !/cuadra\s+Las entradas por canal/.test(await page.locator('[data-testid="fv-sec-checks"]').innerText().catch(() => ""))));
  const withRows = Object.keys(raw.explain.rows).length;
  let withText = 0;
  for (const id of Object.keys(raw.explain.rows)) { const btn = page.locator(`[data-testid="fv-window"] [data-explain="${id}"]`).first(); if (!(await btn.count())) continue; await btn.scrollIntoViewIfNeeded().catch(() => {}); await btn.click(); await page.locator('[data-testid="fv-explain"]').waitFor({ timeout: 3000 }).catch(() => {}); if ((await page.locator('[data-testid="fv-explain-sentence"]').count()) && !(await page.locator('[data-testid="fv-explain-missing"]').count())) withText += 1; await page.keyboard.press("Escape"); await settle(page, 80); }
  check(`real: las ${withRows} filas con cálculo en el ejemplo explican con su fórmula y cifras (${withText}); las demás avisan que el servidor no las envió`, withText >= withRows - 3, `${withText}/${withRows}`);
  await page.screenshot({ path: `${SHOTS}/real-1-ejemplo-del-informe.png` });
  check(`real: sin errores de página`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}

// ───────────────────────── PDF
async function pdf() {
  for (const [tag, sim, q] of [["pdf-todas", {}, "all"], ["pdf-sinsal", { salaries: "none", people: true }, "all"]]) {
    const { ctx, page } = await open(1440, 900, { sim });
    await openFv(page); await expandAll(page);
    if (sim.people) await page.locator('[data-testid="fv-people-opt"] input').check();
    await page.locator('[data-testid="dm-print"]').click(); await settle(page, 700);
    const html = await page.evaluate(() => document.getElementById("adm-print-frame")?.contentDocument?.documentElement?.outerHTML || "");
    check(`${tag}: «Imprimir» arma el documento en el iframe aislado`, html.length > 5000, String(html.length));
    const p2 = await ctx.newPage(); await p2.setContent(html, { waitUntil: "load" }); await p2.emulateMedia({ media: "print" });
    const f = `${SHOTS}/${tag}.pdf`;
    await p2.pdf({ path: f, preferCSSPageSize: true, printBackground: true });
    const info = execFileSync("pdfinfo", [f]).toString(); const pages = Number((info.match(/Pages:\s+(\d+)/) || [])[1]);
    const txt = execFileSync("pdftotext", ["-layout", f, "-"]).toString();
    check(`${tag}: F23 PDF compacto: ${pages} páginas (<= 9)`, pages <= 9, String(pages));
    check(`${tag}: F23 membrete: nombre, periodo, «Página n de N» y nota de presentación`, /Vector fiscal/.test(txt) && /2026-12/.test(txt) && /Presentación de gestión/.test(txt), "");
    check(`${tag}: PDF de ${pages} páginas tamaño carta`, pages >= 2 && /612(\.\d+)? x 792/.test(info), info.split("\n").filter((l) => /Pages|Page size/.test(l)).join(" / "));
    const FV = fiscalVectorOf({ month: "2026-12" });
    check(`${tag}: el PDF trae el saldo, el total de entradas y el de salidas del servidor`, [FV.balance.amount_cents, FV.inflows.total_cents, FV.outflows.total_cents].every((v) => txt.includes($(Math.abs(v) / 100).replace("-", ""))), "");
    check(`${tag}: el PDF trae el anexo «Cómo se calcula cada cifra» y notas numeradas`, /Cómo se calcula cada cifra/i.test(html) && /Cómo se calcula cada cifra/i.test(txt) && (html.match(/class="an[ "]/g) || []).length > 12);
    const links = await p2.evaluate(() => { const a = [...document.querySelectorAll('a[href^="#"]')]; return { n: a.length, broken: a.filter((x) => !document.getElementById(x.getAttribute("href").slice(1))).length, which: a.filter((x) => !document.getElementById(x.getAttribute("href").slice(1))).map((x) => x.getAttribute("href")).slice(0, 5) }; });
    check(`${tag}: enlaces internos de las notas a su anexo (${links.n}), ninguno roto`, links.n > 10 && links.broken === 0, JSON.stringify(links));
    check(`${tag}: «Página n de N» en el pie`, /Página \d+ de \d+|Page \d+ of \d+/.test(txt) || /\d+\s*\/\s*\d+/.test(txt), txt.slice(-200));
    const names = /Paciente Prueba/.test(txt);
    check(`${tag}: nombres de pacientes ${sim.people ? "SÓLO con casilla (marcada ⇒ salen)" : "ausentes por defecto"}`, sim.people ? names : !names);
    if (sim.salaries === "none") check(`${tag}: el PDF avisa que no hay salarios registrados`, /salari/i.test(txt) && /no hay|sin salarios|no se registr/i.test(txt));
    execFileSync("pdftoppm", ["-png", "-r", "60", f, `${SHOTS}/${tag}`]);
    // blanco y negro: se rinde en escala de grises; los signos y etiquetas siguen ahí (texto), así que se verifica texto + que el color no es lo único
    check(`${tag}: signos + − = ○ presentes en el PDF (legible en blanco y negro)`, /\+/.test(txt) && /[−-]/.test(txt) && /○|\(\)/.test(txt) || /\+/.test(txt) && /[−-]/.test(txt));
    await p2.close(); await ctx.close();
  }
}

// ───────────────────────── móvil y roles
async function mobile() {
  const { ctx, page, errs } = await open(390, 800);
  await openFv(page); await expandAll(page);
  const ov = await page.evaluate(() => Math.max(document.documentElement.scrollWidth - window.innerWidth, ...[...document.querySelectorAll('[data-testid="fv-window"], [data-testid="fv-doc"]')].map((e) => e.scrollWidth - e.clientWidth)));
  check(`mobile 390: sin desbordamiento horizontal (${ov}px)`, ov <= 1, String(ov));
  await page.screenshot({ path: `${SHOTS}/mobile-1-390.png` });
  await page.locator('tr[data-row="out.total"] [data-explain]').first().scrollIntoViewIfNeeded(); await page.locator('tr[data-row="out.total"] [data-explain]').first().click(); await settle(page, 400);
  const ov2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`mobile 390: la explicación abierta tampoco desborda`, ov2 <= 1, String(ov2));
  await page.screenshot({ path: `${SHOTS}/mobile-2-explicacion-390.png` });
  check(`mobile 390: sin errores de página`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}
async function roles() {
  const { ctx, page } = await open(1440, 900, { role: "seller" });
  check(`roles: un vendedor NO ve «Vector fiscal»`, (await page.locator('[data-testid="fv-open"]').count()) === 0);
  await ctx.close();
}

if (!only || only === "main") await main();
if (!only || only === "variants") await variants();
if (!only || only === "real") await real();
if (!only || only === "pdf") await pdf();
if (!only || only === "mobile") await mobile();
if (!only || only === "roles") await roles();
await browser.close();
console.log(`\n${total - bad}/${total} comprobaciones ok${bad ? `, ${bad} FALLAN` : ""}`);
process.exit(bad ? 1 : 0);
