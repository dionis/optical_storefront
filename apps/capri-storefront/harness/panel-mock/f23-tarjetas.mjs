// F23 — tarjetas clicables, cifras explicables y PDF con membrete: comprobación de extremo a extremo de «Vector fiscal» (ventana del Ejecutivo + PDF) contra el simulador routes22.mjs
// (contrato REAL: fiscal-vector.ts / INFORME-F22-servidor.md). Sin servidores reales.
// Uso: PORT=6040 SHOTS=/ruta/capturas node f23-tarjetas.mjs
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
  await ctx.route(/\/store\/tenant/, (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ tenant: { brand: { primary: "#1b7f4c", primary_dark: "#14613a", accent: "#b5651d", logo_url: "/android-chrome-192x192.png", logo_mark_url: "/android-chrome-192x192.png" } } }) }));
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  await ctx.addInitScript(([s, lg]) => {
    localStorage.setItem("oer_lang", lg); sessionStorage.setItem("oer_admin_session", s);
    localStorage.setItem("adm_period", JSON.stringify({ period: "month", explicit: true }));
    const o = {}; for (const k of ["u_owner", "u_seller", "u_1"]) o[k] = "2026-12-14"; localStorage.setItem("adm.welcome.seen", JSON.stringify(o));
    localStorage.setItem("tenant_brand_v1", JSON.stringify({ primary: "#1b7f4c", primary_dark: "#14613a", accent: "#b5651d", logo_url: "/android-chrome-192x192.png", logo_mark_url: "/android-chrome-192x192.png" }));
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
const expandAll = async (page) => { await page.locator('[data-testid="fv-open-all"]').click(); await settle(page, 400); };
const rowCents = (page, sel) => page.locator(sel).evaluateAll((els) => els.map((e) => ({ id: e.closest("tr")?.getAttribute("data-row"), tone: e.closest("tr")?.getAttribute("data-tone"), c: e.getAttribute("data-cents") === null ? null : Number(e.getAttribute("data-cents")) })));
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);


const rep = [];
const inVp = (b, w, h) => b && b.x >= -1 && b.y >= -1 && b.x + b.width <= w + 1 && b.y + b.height <= h + 1;

async function negatives(w, h, lang) {
  const tag = `neg-${lang}-${w}`;
  const { ctx, page, errs } = await open(w, h, { lang });
  const FV = fiscalVectorOf({ month: "2026-12" });
  await openFv(page); await expandAll(page);
  // 1) tarjetas del resumen: las 5 son botones y abren su explicación
  const cards = page.locator('[data-testid="fv-card"]');
  const nCards = await cards.count();
  check(`${tag}: la franja trae 5 tarjetas y todas son botones`, nCards === 5 && (await cards.evaluateAll((els) => els.every((e) => e.tagName === "BUTTON"))), String(nCards));
  let cardOk = 0;
  for (let i = 0; i < nCards; i++) {
    await cards.nth(i).scrollIntoViewIfNeeded(); await cards.nth(i).click(); await settle(page, 250);
    const dlg = await page.locator('[role="dialog"]').last().isVisible().catch(() => false);
    if (dlg) cardOk += 1;
    await page.keyboard.press("Escape"); await settle(page, 150);
  }
  check(`${tag}: cada tarjeta de la franja abre su ventana (${cardOk}/${nCards}) y Esc la cierra`, cardOk === nCards && (await page.locator('[data-testid="fv-explain"], [data-testid="xf-dialog"]').count()) === 0, String(cardOk));
  rep.push(`franja ${lang} ${w}: ${cardOk}/${nCards}`);
  // 2) cada cifra de «Por tienda» y «Mes a mes»
  const cells = await page.locator('[data-cell]').evaluateAll((els) => els.map((e) => ({ key: e.getAttribute("data-cell"), txt: e.innerText.trim() })));
  check(`${tag}: las tablas por tienda y mes a mes tienen cifras explicables (${cells.length})`, cells.length >= (FV.by_store.length + FV.by_month.length) * 5, String(cells.length));
  let opened = 0, negTot = 0, negWhy = 0, offscreen = [], noFocus = [], noFull = [];
  for (const c of cells) {
    const btn = page.locator(`[data-cell="${c.key}"]`).first();
    await btn.scrollIntoViewIfNeeded().catch(() => {});
    const neg = /^[−-]/.test(c.txt.replace(/^\s+/, ""));
    await btn.focus(); await page.keyboard.press("Enter"); await settle(page, 80);
    const dlg = page.locator('[data-testid="xf-dialog"]').first();
    if (!(await dlg.isVisible().catch(() => false))) continue;
    opened += 1;
    if (!inVp(await dlg.boundingBox(), w, h)) offscreen.push(c.key);
    if (neg) {
      negTot += 1;
      const reasons = await page.locator('[data-testid="xf-reasons"] li, [data-testid="xf-reasons"] tr').count();
      const sentence = await page.locator('[data-testid="xf-sentence"]').count();
      if (reasons > 0 && sentence) negWhy += 1;
      if (!(await page.locator('[data-testid="xf-full"]').count())) noFull.push(c.key);
    }
    await page.keyboard.press("Escape"); await settle(page, 60);
    const back = await page.evaluate(() => document.activeElement?.getAttribute("data-cell"));
    if (back !== c.key) noFocus.push(`${c.key}→${back}`);
  }
  check(`${tag}: las ${cells.length} cifras abren su globo con Enter (${opened})`, opened === cells.length, `${opened}/${cells.length}`);
  check(`${tag}: ${negTot} cifras negativas: cada una dice POR QUÉ con las salidas más pesadas`, negTot > 0 && negWhy === negTot, `${negWhy}/${negTot}`);
  check(`${tag}: las negativas traen «Ver desglose completo»`, noFull.length === 0, noFull.slice(0, 4).join());
  check(`${tag}: ningún globo queda fuera de la pantalla`, offscreen.length === 0, offscreen.slice(0, 4).join());
  check(`${tag}: Esc cierra y el foco vuelve a la cifra`, noFocus.length === 0, noFocus.slice(0, 4).join());
  rep.push(`cifras ${lang} ${w}: ${opened}/${cells.length}, negativas con por qué ${negWhy}/${negTot}`);
  // 3) saldo del período negativo: abre su explicación con el punto de equilibrio
  await page.locator('[data-testid="fv-balance"] [data-explain="balance"], [data-explain="balance"]').first().click().catch(() => {});
  await settle(page, 250);
  const bt = await page.locator('[role="dialog"]').last().innerText().catch(() => "");
  check(`${tag}: el saldo negativo explica con cifras reales (entradas, impuesto, salidas)`, bt.includes($(Math.abs(FV.balance.amount_cents) / 100).replace("-", "")) && bt.includes($(FV.inflows.total_cents / 100)), bt.slice(0, 300));
  await page.keyboard.press("Escape"); await settle(page, 120);
  check(`${tag}: sin errores`, errs.length === 0, errs.join("|"));
  await ctx.close();
}

async function windows(w, h) {
  const tag = `ventana-${w}`;
  const { ctx, page, errs } = await open(w, h);
  await openFv(page);
  check(`${tag}: botón estándar «PDF / Imprimir» (texto + ícono) en la ventana del Vector fiscal`, (await page.locator('[data-testid="dm-print"]').count()) === 1 && /PDF/.test(await page.locator('[data-testid="dm-print"]').innerText()), "");
  // fondo desenfocado en TODA la pantalla (incluye barra lateral y superior)
  const sc = await page.locator(".ux-scrim.modal.ux-detail-scrim").first().evaluate((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { x: r.x, y: r.y, w: r.width, h: r.height, bf: cs.backdropFilter || cs.webkitBackdropFilter || "" }; });
  check(`${tag}: el fondo desenfocado cubre toda la pantalla (${Math.round(sc.w)}x${Math.round(sc.h)})`, sc.x <= 0 && sc.y <= 0 && sc.w >= w - 1 && sc.h >= h - 1 && (w < 640 || /blur/.test(sc.bf)), JSON.stringify(sc));
  // cerrada (todo en acordeones): cabe sin scroll
  if (w >= 1200) {
    const fit = await page.evaluate(() => { const b = document.querySelector('[data-testid="fv-window"]')?.closest(".ux-panel")?.querySelector(".ux-panel-body, .ux-detail-body") ; return b ? { sh: b.scrollHeight, ch: b.clientHeight } : null; });
    check(`${tag}: con todo cerrado la ventana cabe sin scroll`, fit && fit.sh <= fit.ch + 1, JSON.stringify(fit));
  }
  const heads = await page.locator('[data-testid="fv-window"] details > summary').count();
  check(`${tag}: acordeones con resumen en cada encabezado (${heads})`, heads >= 8);
  const open0 = await page.locator('[data-testid="fv-window"] details[open]').count();
  await page.locator('[data-testid="fv-open-all"]').click(); await settle(page, 300);
  const open1 = await page.locator('[data-testid="fv-window"] details[open]').count();
  await page.locator('[data-testid="fv-close-all"]').click(); await settle(page, 300);
  const open2 = await page.locator('[data-testid="fv-window"] details[open]').count();
  check(`${tag}: «Abrir todo / Cerrar todo» (${open0} → ${open1} → ${open2})`, open1 > open0 && open2 <= open0, "");
  await page.screenshot({ path: `${SHOTS}/${tag}-cerrada.png` });
  await page.locator('[data-testid="fv-open-all"]').click(); await settle(page, 300);
  await page.screenshot({ path: `${SHOTS}/${tag}-abierta.png` });
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`${tag}: sin desborde horizontal`, ov <= 1, String(ov));
  check(`${tag}: sin errores`, errs.length === 0, errs.join("|"));
  await ctx.close();
}

async function pdfAnnex() {
  const { ctx, page } = await open(1440, 900);
  await openFv(page);
  const pages = {};
  for (const withAnnex of [true, false]) {
    const box = page.locator('[data-testid="fv-annex-opt"]'); const inp = (await box.evaluate((e) => e.tagName)) === "INPUT" ? box : box.locator("input");
    await inp.setChecked(withAnnex); await page.locator('[data-testid="dm-print"]').click(); await settle(page, 900);
    const html = await page.evaluate(() => document.getElementById("adm-print-frame")?.contentDocument?.documentElement?.outerHTML || "");
    const p2 = await ctx.newPage(); await p2.setContent(html, { waitUntil: "load" }); await p2.emulateMedia({ media: "print" });
    const f = `${SHOTS}/f23-vector-${withAnnex ? "con" : "sin"}-anexo.pdf`; await p2.pdf({ path: f, preferCSSPageSize: true, printBackground: true });
    pages[withAnnex] = Number((execFileSync("pdfinfo", [f]).toString().match(/Pages:\s+(\d+)/) || [])[1]);
    const txt = execFileSync("pdftotext", ["-layout", f, "-"]).toString();
    check(`pdf anexo ${withAnnex ? "marcado" : "desmarcado"}: ${withAnnex ? "trae" : "no trae"} «Cómo se calcula cada cifra»`, withAnnex ? /CÓMO SE CALCULA CADA CIFRA/i.test(txt) : !/CÓMO SE CALCULA CADA CIFRA/i.test(txt), "");
    if (withAnnex) check("pdf: la explicación de por qué el saldo es negativo va en el anexo", /Por qué es negativo/i.test(txt), "");
    check(`pdf ${withAnnex ? "con" : "sin"} anexo: logo embebido en el membrete`, /<img[^>]+src="data:image/.test(html), (html.match(/<header class="lh2">.{0,300}/s) || ["sin header"])[0]+" IMGS="+JSON.stringify(await page.evaluate(() => [...document.images].map((i) => i.getAttribute("src")).slice(0, 5))));
    await p2.close();
  }
  check(`pdf: con anexo ${pages[true]} páginas (<= 9) y sin anexo ${pages[false]} (< con anexo)`, pages[true] <= 9 && pages[false] < pages[true], JSON.stringify(pages));
  rep.push(`PDF vector: ${pages[true]} páginas con anexo, ${pages[false]} sin anexo`);
  await ctx.close();
}

await negatives(1440, 900, "es"); await negatives(390, 800, "es"); await negatives(1440, 900, "en"); await negatives(390, 800, "en");
await windows(1440, 900); await windows(390, 800);
await pdfAnnex();
console.log("\nRESUMEN\n" + rep.join("\n"));
console.log(`\nTOTAL ${total} · ok ${total - bad} · FALLAN ${bad}`);
await browser.close(); process.exit(bad ? 1 : 0);
