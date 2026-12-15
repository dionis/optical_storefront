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

async function open(w, h, { lang = "es", role = "owner", sim = {}, reduced = false, profile = undefined, dark = false, goto = "exec" } = {}) {
  reset22({ on: true, ...sim }); mode.role = role;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: lang === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago", hasTouch: w <= 768, ...(reduced ? { reducedMotion: "reduce" } : {}), ...(dark ? { colorScheme: "dark" } : {}) });
  await install(ctx, { delay: 10, respondFn: respond, calls: [] });
  await ctx.route(/\/store\/tenant/, (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ tenant: { brand: { primary: "#1b7f4c", primary_dark: "#14613a", accent: "#b5651d", logo_url: "/android-chrome-192x192.png", logo_mark_url: "/android-chrome-192x192.png" } } }) }));
  // El perfil del negocio (GET /admin/tenant): completo, vacío o 403 (el simulador no lo responde).
  if (profile !== undefined) await ctx.route(/\/admin\/tenant(\?.*)?$/, (r) => (profile === 403 ? r.fulfill({ status: 403, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ type: "not_allowed" }) }) : r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(profile) })));
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  await ctx.addInitScript(([s, lg, dk]) => {
    if (dk) localStorage.setItem("adm_color_mode", "dark");
    localStorage.setItem("oer_lang", lg); sessionStorage.setItem("oer_admin_session", s);
    localStorage.setItem("adm_period", JSON.stringify({ period: "month", explicit: true }));
    const o = {}; for (const k of ["u_owner", "u_seller", "u_1"]) o[k] = "2026-12-14"; localStorage.setItem("adm.welcome.seen", JSON.stringify(o));
    localStorage.setItem("tenant_brand_v1", JSON.stringify({ primary: "#1b7f4c", primary_dark: "#14613a", accent: "#b5651d", logo_url: "/android-chrome-192x192.png", logo_mark_url: "/android-chrome-192x192.png" }));
    window.__printed = 0; window.print = () => { window.__printed += 1; };
  }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 }), lang, dark]);
  const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 300)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|favicon|net::ERR/.test(m.text())) errs.push("console: " + m.text().slice(0, 200)); });
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto(`${base}/admin?tab=${goto}`, { waitUntil: "domcontentloaded" });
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
  const open0 = await page.locator('[data-testid="fv-window"] details.adm-acc[open]').count();
  await unfold(page); await page.locator('[data-testid="fv-open-all"]').click(); await settle(page, 300);
  const open1 = await page.locator('[data-testid="fv-window"] details.adm-acc[open]').count();
  await unfold(page); await page.locator('[data-testid="fv-close-all"]').click(); await settle(page, 300);
  const open2 = await page.locator('[data-testid="fv-window"] details.adm-acc[open]').count();
  check(`${tag}: «Abrir todo / Cerrar todo» (${open0} → ${open1} → ${open2})`, open1 > open0 && open2 <= open0, "");
  await page.screenshot({ path: `${SHOTS}/${tag}-cerrada.png` });
  await unfold(page); await page.locator('[data-testid="fv-open-all"]').click(); await settle(page, 300);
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


// ═════════════════════════ F23b ═════════════════════════
const FULL_PROFILE = { profile: { display_name: "Óptica Prueba", support_phone: "(555) 010-0000" }, effective: { name: "Óptica Prueba", legalName: "Prueba Holdings LLC", supportEmail: "hola@prueba.test", storefrontUrl: "https://www.prueba.test" } };
const ratioOf = (el) => el.evaluate((e) => {
  // Compone las capas de fondo (con transparencia) desde el ancestro opaco hasta el elemento y mide el contraste real del texto.
  const parse = (c) => { const m = c.match(/-?[\d.]+/g) || []; return { v: m.slice(0, 3).map(Number), a: m.length > 3 ? Number(m[3]) : 1, srgb: /^color\(srgb/.test(c) }; };
  const to255 = (p) => (p.srgb ? p.v.map((x) => x * 255) : p.v);
  const layers = []; let n = e;
  while (n) { const p = parse(getComputedStyle(n).backgroundColor); if (p.a > 0) { layers.push(p); if (p.a >= 0.999) break; } n = n.parentElement; }
  let bg = [255, 255, 255];
  for (const p of layers.reverse()) { const c = to255(p); bg = bg.map((x, i) => c[i] * p.a + x * (1 - p.a)); }
  const f = parse(getComputedStyle(e).color); const fc = to255(f).map((x, i) => x * f.a + bg[i] * (1 - f.a));
  const L = (c) => { const g = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * g(c[0]) + 0.7152 * g(c[1]) + 0.0722 * g(c[2]); };
  const a = L(fc), b = L(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
});
const printHtmlOf = async (page) => { await page.locator('[data-testid="dm-print"]').click(); await settle(page, 1100); return page.evaluate(() => document.getElementById("adm-print-frame")?.contentDocument?.documentElement?.outerHTML || ""); };
const htmlToPdf = async (ctx, html, file) => { const p2 = await ctx.newPage(); await p2.setContent(html, { waitUntil: "load" }); await p2.emulateMedia({ media: "print" }); await p2.pdf({ path: file, preferCSSPageSize: true, printBackground: true }); await p2.close(); return execFileSync("pdftotext", ["-layout", file, "-"]).toString(); };
const openAcc = async (page) => { const hd = page.getByRole("button", { name: /(Resultado de|Result of) \d{4}-\d{2}/ }).first(); if ((await hd.count()) && (await hd.getAttribute("aria-expanded")) === "false") { await hd.click(); await settle(page, 500); } };

// (A) aviso de salarios con la forma del servidor real
async function salariesNotice() {
  for (const [tag, sim, rx] of [["parcial (forma real: agregado registered:false, missing_months:[])", { salaries: "partial" }, /Sin salarios registrados en Op1 \(dic 2026\): el resultado de esas tiendas no descuenta sueldos\./], ["ninguna tienda", { salaries: "none" }, /No hay salarios registrados en dic 2026: el resultado no descuenta sueldos\./]]) {
    const { ctx, page, errs } = await open(1440, 900, { sim });
    await openFv(page);
    const w = (await page.locator('[data-testid="fv-salaries-warn"]').innerText().catch(() => "")).replace(/\s+/g, " ");
    check(`salarios ${tag}: el aviso de pantalla es la frase completa`, rx.test(w) && !/en :|\(\)|undefined/.test(w), w);
    const FV = fiscalVectorOf({ month: "2026-12" });
    check(`salarios ${tag}: el simulador manda la forma real`, sim.salaries === "none" || (FV.salaries.registered === false && FV.salaries.missing_months.length === 0 && FV.salaries.by_store.some((x) => x.registered)), JSON.stringify(FV.salaries).slice(0, 200));
    const head = (await page.locator('[data-testid="fv-sec-out"] > summary, [data-testid="fv-window"] details:has(tr[data-row="out.salaries"]) > summary').first().innerText().catch(() => "")).replace(/\s+/g, " ");
    check(`salarios ${tag}: el encabezado del acordeón no trae «en :» ni listas vacías`, !/en :|\(\)|undefined/.test(head), head);
    const html = await printHtmlOf(page);
    const plain = html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
    check(`salarios ${tag}: el PDF lleva la misma frase`, rx.test(plain), (plain.match(/.{0,60}salarios registrados.{0,120}/i) || ["(sin aviso)"])[0]);
    check(`salarios ${tag}: sin errores`, errs.length === 0, errs.join("|"));
    await ctx.close();
  }
}

// (B) el velo difuminado con «reducir movimiento»
async function blur() {
  let r = await open(1440, 900, { reduced: true });
  await openFv(r.page);
  const lite = await r.page.evaluate(() => document.documentElement.classList.contains("adm-lite"));
  const bf = await r.page.locator(".ux-scrim.modal").first().evaluate((e) => getComputedStyle(e).backdropFilter || getComputedStyle(e).webkitBackdropFilter || "none");
  check(`blur: con «reducir movimiento» (html.adm-lite=${lite}) el velo de la ventana sigue desenfocado a 1440 (${bf})`, lite && /blur/.test(bf) && bf !== "none", bf);
  await r.page.locator('[data-testid="fv-card"]').first().click(); await settle(r.page, 300);
  const bf2 = await r.page.locator(".ux-scrim.modal").last().evaluate((e) => getComputedStyle(e).backdropFilter || "none");
  check(`blur: el velo de la ventana de explicación también (${bf2})`, /blur/.test(bf2), bf2);
  const anim = await r.page.evaluate(() => getComputedStyle(document.querySelector(".ux-panel")).animationDuration);
  check(`blur: el modo ligero sigue quitando animaciones (${anim})`, /^0\.01ms|^1e-05s|^0s/.test(anim) || parseFloat(anim) <= 0.001, anim);
  await r.ctx.close();
  r = await open(390, 800, { reduced: true });
  await openFv(r.page);
  const t = await r.page.evaluate(() => ({ lite: document.documentElement.classList.contains("adm-lite"), touch: document.documentElement.classList.contains("adm-touch"), bf: getComputedStyle(document.querySelector(".ux-scrim.modal")).backdropFilter, bg: getComputedStyle(document.querySelector(".ux-scrim.modal")).backgroundColor }));
  check(`blur: en táctil ligera (390 px) no hay desenfoque y el velo es opaco (${t.bf}; ${t.bg})`, t.touch && t.lite && t.bf === "none" && Number((t.bg.match(/\/\s*([\d.]+)\s*\)$|,\s*([\d.]+)\s*\)$/) || [])[1] || (t.bg.match(/,\s*([\d.]+)\s*\)$/) || [])[1]) >= 0.6, JSON.stringify(t));
  await r.ctx.close();
}

// (C) texto sólo-lector oculto + (1.3) una sola lista + explicación de tienda sin equilibrio inventado
async function cellsAndExplain(w, h) {
  const tag = `celdas-${w}`;
  const { ctx, page, errs } = await open(w, h);
  await openFv(page); await expandAll(page);
  const bad = await page.locator('[data-cell]').evaluateAll((els) => els.map((e) => {
    const txt = []; const wk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n;
    while ((n = wk.nextNode())) { if (!n.parentElement.closest(".ux-sr")) txt.push(n.textContent); }
    const vis = txt.join("").replace(/\s+/g, " ").trim();
    const aux = [...e.querySelectorAll(".ux-sr, .sr-only")].map((a) => { const r = a.getBoundingClientRect(); return Math.max(r.width, r.height); });
    return { k: e.getAttribute("data-cell"), vis, aux };
  }).filter((x) => !/^[−+=○-]?\s?\(?-?\$?[\d,]+\.\d{2}\)?$|^—$/.test(x.vis) || x.aux.some((v) => v > 1)));
  check(`${tag}: el texto visible de cada cifra es sólo signo + importe y el texto auxiliar mide ≤ 1 px`, bad.length === 0, JSON.stringify(bad.slice(0, 3)));
  const srOnly = await page.locator('[data-testid="fv-window"] .sr-only').count();
  check(`${tag}: ningún elemento usa la clase «sr-only» (no existe en las hojas comunes; se usa .ux-sr)`, srOnly === 0, String(srOnly));
  const FV = fiscalVectorOf({ month: "2026-12" });
  const negStore = FV.by_store.find((x) => x.balance_cents < 0);
  if (negStore) {
    await page.locator(`[data-cell="store.${negStore.id}:balance"]`).first().scrollIntoViewIfNeeded(); await page.locator(`[data-cell="store.${negStore.id}:balance"]`).first().click(); await settle(page, 250);
    const why = await page.locator('[data-testid="xf-why"]').count(), reasons = await page.locator('[data-testid="xf-reasons"] li').count(), gap = await page.locator('[data-testid="xf-gap"]').count(), full = await page.locator('[data-testid="xf-full"]').count();
    check(`${tag}: la tienda con saldo negativo explica por qué (${reasons} razones) y NO inventa «para llegar a cero» (el servidor no entrega su equilibrio) y deja «Ver en la ventana de contabilidad»`, why === 1 && reasons >= 2 && gap === 0 && full === 1, `${why}/${reasons}/${gap}/${full}`);
    if (w >= 1200) await page.screenshot({ path: `${SHOTS}/explica-tienda-negativa-${w}.png` });
    await page.keyboard.press("Escape"); await settle(page, 120);
  }
  // una sola lista en la explicación del saldo
  await page.locator('[data-explain="balance"]').first().click(); await settle(page, 300);
  const ops = await page.locator('[data-testid="fv-explain-operands"]').count();
  const parts = await page.locator('[data-testid="fv-explain-parts"] li').count();
  const heads = (await page.locator('[data-testid="fv-explain"] h4').allInnerTexts()).map((x) => x.trim().toLowerCase());
  const lis = await page.locator('[data-testid="fv-explain-parts"] li').evaluateAll((els) => els.map((e) => ({ sign: e.querySelector(".fv-sign")?.textContent.trim(), amount: e.querySelector(".num")?.textContent.trim(), label: (e.querySelector("button, span:nth-child(2)")?.textContent || "").trim() })));
  check(`${tag}: la explicación del saldo trae UNA lista (${parts} filas con signo, etiqueta e importe) y no la tabla duplicada`, ops === 0 && parts >= 3 && lis.every((x) => x.sign && x.amount && x.label) && new Set(heads).size === heads.length, JSON.stringify({ ops, parts, heads, lis: lis.slice(0, 2) }));
  check(`${tag}: la fórmula (frase con cifras) queda arriba de la lista`, (await page.locator('[data-testid="fv-explain-sentence"]').count()) === 1, "");
  if (w >= 1200) await page.screenshot({ path: `${SHOTS}/explicacion-vector-unificada-${w}.png` });
  await page.keyboard.press("Escape"); await settle(page, 120);
  check(`${tag}: sin errores`, errs.length === 0, errs.join("|"));
  await ctx.close();
}

// (1.1) «Resultado por tienda»: cada cifra explica; las negativas dicen por qué; «Ver desglose completo» abre la ventana de ESA tienda con el bloque «por qué»
async function storeCosts(w, h, lang, dark) {
  const tag = `resultado-tienda-${w}-${lang}-${dark ? "oscuro" : "claro"}`;
  const { ctx, page, errs } = await open(w, h, { lang, dark, goto: "storecosts" });
  await settle(page, 1500);
  await openAcc(page);
  const cells = await page.locator('[data-testid="sc-xf"]').evaluateAll((els) => els.map((e) => ({ key: e.getAttribute("data-cell"), txt: e.innerText.trim() })));
  check(`${tag}: las cifras de ventas netas, contribución, fijos, resultado y equilibrio de cada tienda son explicables (${cells.length})`, cells.length >= 15 && ["net", "contribution", "fixed", "result", "break_even"].every((k) => cells.some((c) => c.key.startsWith(`${k}:`))), JSON.stringify(cells.slice(0, 3)));
  let opened = 0, negN = 0, negWhy = 0, noFormula = [], noFocus = [], off = [], lowC = [];
  for (const c of cells) {
    const btn = page.locator(`[data-testid="sc-xf"][data-cell="${c.key}"]`).first();
    await btn.scrollIntoViewIfNeeded().catch(() => {});
    await btn.focus(); await page.keyboard.press("Enter"); await settle(page, 90);
    const dlg = page.locator('[data-testid="xf-dialog"]').first();
    if (!(await dlg.isVisible().catch(() => false))) continue;
    opened += 1;
    if (!inVp(await dlg.boundingBox(), w, h)) off.push(c.key);
    if (!(await page.locator('[data-testid="xf-sentence"]').count())) noFormula.push(c.key + ":frase");
    if (!(await page.locator('[data-testid="xf-formula"]').count())) noFormula.push(c.key + ":fórmula");
    if (c.txt.startsWith("(")) {
      negN += 1;
      const r = await page.locator('[data-testid="xf-reasons"] li').count();
      const nb = (await page.locator('[data-testid="xf-why"]').count()) > 0;
      if ((c.key.startsWith("result") || c.key.startsWith("contribution")) ? r > 0 && nb : true) negWhy += 1;
    }
    if (c.key === "result:est_01" || c.key === "result:total") {
      for (const sel of ['[data-testid="xf-why"] h4', '[data-testid="xf-reasons"] li span', '[data-testid="xf-formula"]', '[data-testid="xf-sentence"]', '[data-testid="xf-gap"]']) {
        const el = page.locator(sel).first(); if (await el.count()) { const rr = await ratioOf(el); if (rr < 4.5) lowC.push(`${c.key} ${sel} ${rr.toFixed(2)}`); }
      }
    }
    await page.keyboard.press("Escape"); await settle(page, 60);
    const back = await page.evaluate(() => document.activeElement?.getAttribute("data-cell"));
    if (back !== c.key) noFocus.push(`${c.key}→${back}`);
  }
  check(`${tag}: las ${cells.length} cifras abren su globo con Enter (${opened})`, opened === cells.length, `${opened}/${cells.length}`);
  check(`${tag}: cada globo trae frase y fórmula con cifras reales`, noFormula.length === 0, noFormula.slice(0, 4).join());
  check(`${tag}: las ${negN} cifras negativas explican (resultado/contribución con «por qué» y razones)`, negN > 0 && negWhy === negN, `${negWhy}/${negN}`);
  check(`${tag}: ningún globo se sale de la pantalla y Esc devuelve el foco a la cifra`, off.length === 0 && noFocus.length === 0, off.concat(noFocus).slice(0, 4).join());
  check(`${tag}: contraste AA (≥ 4.5) en el bloque «por qué», la frase y la fórmula`, lowC.length === 0, lowC.join("; "));
  // el resultado negativo de una tienda: por qué con porcentajes sobre ventas netas sin impuesto; «Ver desglose completo» abre ESA tienda
  const SH = `${SHOTS}/resultado-tienda-explica-${w}-${lang}-${dark ? "oscuro" : "claro"}.png`;
  await page.locator('[data-testid="sc-xf"][data-cell="result:est_01"]').first().click(); await settle(page, 300);
  const body = (await page.locator('[data-testid="xf-dialog"]').innerText()).replace(/\s+/g, " ");
  const baseTxt = lang === "es" ? /Porcentajes sobre las ventas netas sin impuesto \(\$2,320\.00\)/ : /Percentages are of net sales before tax \(\$2,320\.00\)/;
  check(`${tag}: el «por qué» dice la base «ventas netas sin impuesto» con su cifra y no usa «entradas netas»`, baseTxt.test(body) && !/entradas netas|net inflows|before_rules/i.test(body), body.slice(0, 400));
  const pcts = await page.locator('[data-testid="xf-reasons"] li small').allInnerTexts();
  check(`${tag}: cada razón lleva su % y van de mayor a menor`, pcts.length >= 2 && pcts.every((x) => /\d/.test(x)) && pcts.map((x) => parseFloat(x.replace(/[^\d.]/g, ""))).every((v, i, a) => i === 0 || a[i - 1] >= v), pcts.join());
  await page.screenshot({ path: SH });
  await page.locator('[data-testid="xf-full"]').click(); await settle(page, 1300);
  const sel = await page.locator('[data-testid="acc-store"]').inputValue().catch(() => "?");
  check(`${tag}: «Ver desglose completo» abre la ventana de contabilidad de ESA tienda (est_01) en la pestaña Resultado`, sel === "est_01" && (await page.locator('.brk-tabs [aria-selected="true"]').getAttribute("data-tab")) === "result", sel);
  const wy = await page.locator('[data-testid="acc-why"]').count();
  const wtxt = wy ? (await page.locator('[data-testid="acc-why"]').innerText()).replace(/\s+/g, " ") : "";
  check(`${tag}: la ventana F21 abre con «Por qué es negativo» (salidas de mayor a menor con su %) y lo que falta para el equilibrio`, wy === 1 && /\d+(\.\d)? %/.test(wtxt) && (await page.locator('[data-testid="acc-why"] [data-testid="xf-gap"]').count()) === 1, wtxt.slice(0, 300));
  const ctxText = await page.locator('[data-testid="dm-context"]').innerText();
  if (!dark && lang === "es" && w >= 1200) await page.screenshot({ path: `${SHOTS}/f21-ventana-por-que.png` });
  check(`${tag}: la ventana F21 nunca muestra «antes de reglas»`, !/before_rules|antes de reglas/i.test(await page.locator('[role="dialog"]').last().innerText()), ctxText);
  // pestaña de contribución y la que no es negativa
  await page.locator('.brk-tabs [data-tab="margin"]').click(); await settle(page, 400);
  const mWhy = await page.locator('[data-testid="acc-why"]').count();
  await page.locator('.brk-tabs [data-tab="sales"]').click(); await settle(page, 400);
  check(`${tag}: en Ingreso neto (positivo) no aparece el bloque; en Margen sólo si la contribución es negativa (${mWhy})`, (await page.locator('[data-testid="acc-why"]').count()) === 0 && mWhy === 0, String(mWhy));
  check(`${tag}: sin errores`, errs.length === 0, errs.join("|"));
  await ctx.close();
}

// (2) resumen en el encabezado de cada acordeón de las ventanas de detalle
async function detailSummaries(lang) {
  const tag = `detalle-${lang}`;
  const { ctx, page, errs } = await open(1440, 900, { lang });
  await page.locator('[data-testid="fv-open"]').waitFor({ timeout: 8000 }).catch(() => {});
  for (const b of await page.$$(".ux-kpis-more button[aria-expanded=false]")) if (await b.isVisible()) await b.click();
  const n = await page.$$eval("button[data-open-key]", (bs) => bs.filter((b) => b.getClientRects().length > 0).map((b, i) => { b.setAttribute("data-sweep", String(i)); return i; }));
  let blocks = 0, withSum = 0, withTable = 0, noTable = 0, totOk = 0, totN = 0, kept = 0, keptN = 0; const missing = [], mism = [];
  let shot = false;
  for (const i of n) {
    await page.click(`[data-sweep="${i}"]`, { timeout: 5000 }).catch(() => {});
    await page.waitForSelector('[role="dialog"] [data-testid="detail-modal"]', { timeout: 5000 }).catch(() => {});
    await settle(page, 1300);
    const r = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"]'); if (!d) return null;
      const accs = [...d.querySelectorAll(".ux-dblock-acc")];
      const out = accs.map((a) => ({ title: a.querySelector(".acc-title")?.textContent.trim(), pills: [...a.querySelectorAll(".acc-pill")].map((p) => p.innerText.replace(/\s+/g, " ").trim()), hasTable: Boolean(a.querySelector("table tbody tr:not(.ux-dlist-empty)")), total: (() => { const t = a.querySelector('[data-testid="dm-total"] .ux-money'); return t ? t.textContent.trim() : null; })(), open: a.open }));
      return { out, key: document.querySelector("[data-sweep]") ? 1 : 0 };
    });
    if (!r) continue;
    const moneyBlocks = r.out.filter((x) => x.total);
    for (const a of r.out) {
      blocks += 1;
      if (a.hasTable) { withTable += 1; if (a.pills.length) withSum += 1; else missing.push(`${i}:${a.title}`); } else noTable += 1;
    }
    if (moneyBlocks.length === 1) {
      totN += 1;
      const a = moneyBlocks[0];
      const tp = a.pills.find((p) => /total/i.test(p));
      if (tp && tp.replace(/total/i, "").replace(/\s+/g, "") === a.total.replace(/\s+/g, "")) totOk += 1; else mism.push(`${i}:${a.title} pills=${a.pills.join("|")} dm-total=${a.total}`);
    }
    if (r.out.some((x) => x.hasTable) && !shot && lang === "es") {
      const firstWithPills = r.out.findIndex((x) => x.pills.length >= 3);
      if (firstWithPills >= 0) { await page.screenshot({ path: `${SHOTS}/detalle-ejecutivo-resumenes.png` }); shot = true; }
    }
    // plegar el primer acordeón con tabla: el resumen sigue a la vista
    const idx = r.out.findIndex((x) => x.hasTable && x.pills.length);
    if (idx >= 0) {
      keptN += 1;
      const acc = page.locator('[role="dialog"] .ux-dblock-acc').nth(idx);
      const before = (await acc.locator(".acc-pill").allInnerTexts()).join("|");
      if (await acc.evaluate((e) => e.open)) await acc.locator("summary").first().click();
      await settle(page, 250);
      const after = (await acc.locator(".acc-pill").allInnerTexts()).join("|");
      if (after && after === before) kept += 1;
    }
    await page.keyboard.press("Escape"); await settle(page, 200);
  }
  check(`${tag}: cada acordeón con tabla trae resumen en el encabezado (${withSum}/${withTable}; ${noTable} bloques sin tabla de filas)`, withTable > 0 && withSum === withTable, missing.slice(0, 6).join(" ; "));
  check(`${tag}: con un solo bloque de importes el Total del resumen = fila dm-total (${totOk}/${totN})`, totN > 0 && totOk === totN, mism.slice(0, 4).join(" ; "));
  check(`${tag}: al plegar el acordeón el resumen sigue visible y no cambia (${kept}/${keptN})`, keptN > 0 && kept === keptN, "");
  rep.push(`resúmenes ${lang}: ${blocks} acordeones, ${withSum}/${withTable} con tabla resumidos, total=dm-total ${totOk}/${totN}`);
  check(`${tag}: sin errores`, errs.length === 0, errs.join("|"));
  await ctx.close();
}

// (3) membrete: perfil completo, vacío y 403 (Vector fiscal y estado F21)
async function letterhead() {
  const stores = [/Op1 · Fry Family Clinic — 1200 Fry Rd, Houston TX · \(713\) 555-0101/, /Op2 · El Rancho 39 — 3920 W Flagler St, Miami FL · \(305\) 555-0139/];
  for (const [tag, profile] of [["perfil completo", FULL_PROFILE], ["perfil vacío", {}], ["403", 403]]) {
    const { ctx, page, errs } = await open(1440, 900, { profile });
    await openFv(page);
    const html = await printHtmlOf(page);
    const plain = html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
    const full = profile === FULL_PROFILE;
    check(`membrete Vector fiscal (${tag}): nombre y razón social del documento del servidor (fv.business), teléfono, correo y sitio ${full ? "del perfil" : "se omiten sin inventar"}`, full ? /\(555\) 010-0000/.test(plain) && /hola@prueba\.test/.test(plain) && /www\.prueba\.test/.test(plain) : !/undefined|null|Prueba Holdings|hola@prueba/.test(plain) && /<h1>[^<]+<\/h1>/.test(html), plain.slice(0, 300));
    check(`membrete Vector fiscal (${tag}): 2 tiendas, una línea cada una con dirección y teléfono`, (html.match(/<li>/g) || []).length >= 2 && stores.every((r) => r.test(plain)), (plain.match(/Tiendas?:.{0,300}/) || [""])[0]);
    check(`membrete Vector fiscal (${tag}): logo embebido`, /<img[^>]+src="data:image/.test(html), "");
    if (full) { const txt = await htmlToPdf(ctx, html, `${SHOTS}/f23b-vector-membrete.pdf`); check("membrete Vector fiscal: el PDF contiene las credenciales", /\(555\) 010-0000/.test(txt) && /hola@prueba\.test/.test(txt), txt.slice(0, 200)); }
    await ctx.close();
    // estado F21 (Resultado por tienda → desglose → PDF)
    const r2 = await open(1440, 900, { profile, goto: "storecosts" });
    await settle(r2.page, 1500); await openAcc(r2.page);
    await r2.page.locator('[data-testid="sc-xf"][data-cell="result:est_01"]').first().click(); await settle(r2.page, 250);
    await r2.page.locator('[data-testid="xf-full"]').click(); await settle(r2.page, 1300);
    const h2 = await printHtmlOf(r2.page);
    const p2 = h2.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
    check(`membrete estado F21 (${tag}): ${full ? "credenciales completas" : "sin datos inventados"} y la tienda con dirección y teléfono`, (full ? /Prueba Holdings LLC/.test(p2) && /hola@prueba\.test/.test(p2) && /\(555\) 010-0000/.test(p2) : !/undefined|null|Prueba Holdings/.test(p2)) && /Op1 · Fry Family Clinic — 1200 Fry Rd, Houston TX · \(713\) 555-0101/.test(p2), (p2.match(/Tiendas?:.{0,200}/) || [""])[0]);
    check(`membrete estado F21 (${tag}): logo embebido; ningún nombre de paciente`, /<img[^>]+src="data:image/.test(h2) && !/Marilin|José Hernández|Ana Lugo|Pedro Ramos|Carmen Díaz/.test(p2), "");
    if (full) { const txt = await htmlToPdf(r2.ctx, h2, `${SHOTS}/f23b-estado-f21-membrete.pdf`); check("membrete estado F21: el PDF contiene las credenciales", /Prueba Holdings LLC/.test(txt), txt.slice(0, 200)); }
    check(`membrete (${tag}): sin errores`, r2.errs.length === 0, r2.errs.join("|"));
    await r2.ctx.close();
  }
}

// (4) móvil 390: controles plegados
async function mobile() {
  const { ctx, page, errs } = await open(390, 800);
  await openFv(page);
  const more = page.locator('[data-testid="fv-controls"] [data-testid="acc-more"]');
  check("móvil: «Más opciones» existe y está cerrado", (await more.count()) === 1 && !(await more.evaluate((e) => e.open)), "");
  const vis = async (sel) => page.locator(sel).first().isVisible().catch(() => false);
  check("móvil: tienda y período visibles en una sola fila (2 columnas)", (await vis('[data-testid="fv-store"]')) && (await vis('[data-testid="acc-preset"]')) && await (async () => { const a = await page.locator('[data-testid="fv-store"]').boundingBox(), b = await page.locator('[data-testid="acc-preset"]').boundingBox(); return Math.abs(a.y - b.y) < 6 && b.x > a.x + a.width - 2; })(), "");
  check("móvil: fechas, abrir/cerrar y anexo quedan dentro de «Más opciones» (ocultos)", !(await vis('[data-testid="acc-from"]')) && !(await vis('[data-testid="fv-open-all"]')) && !(await vis('[data-testid="fv-annex-opt"]')), "");
  const pos = await page.evaluate(() => { const r = (s) => document.querySelector(s)?.getBoundingClientRect(); const c = r('[data-testid="fv-card"]'), a = r(".fv-acc > summary, .fv-acc"); return { card: c && { t: c.top, b: c.bottom }, acc: a && { t: a.top, b: a.bottom }, vh: innerHeight }; });
  check(`móvil: la franja de tarjetas y el primer acordeón se ven sin desplazarse en 390x800 (tarjeta ${Math.round(pos.card?.b)}, acordeón ${Math.round(pos.acc?.b)})`, pos.card && pos.acc && pos.card.b <= 800 && pos.acc.b <= 800 && pos.card.t >= 0, JSON.stringify(pos));
  await page.screenshot({ path: `${SHOTS}/movil-390-controles-plegados.png` });
  await more.locator("summary").click(); await settle(page, 200);
  check("móvil: al abrir «Más opciones» aparecen abrir/cerrar todo y el anexo; las fechas sólo con período = intervalo", (await vis('[data-testid="fv-open-all"]')) && (await vis('[data-testid="fv-annex-opt"]')) && !(await vis('[data-testid="acc-from"]')), "");
  await page.locator('[data-testid="acc-preset"]').selectOption("custom"); await settle(page, 200);
  check("móvil: al elegir «A medida» salen las fechas dentro de «Más opciones»", (await vis('[data-testid="acc-from"]')) && (await vis('[data-testid="acc-to"]')), "");
  await page.screenshot({ path: `${SHOTS}/movil-390-controles-abiertos.png` });
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("móvil: sin desborde horizontal", ov <= 1, String(ov));
  check("móvil: sin errores", errs.length === 0, errs.join("|"));
  await ctx.close();
  const r2 = await open(390, 800, { goto: "storecosts" });
  await settle(r2.page, 1500); await openAcc(r2.page);
  await r2.page.locator('[data-testid="sc-xf"][data-cell="result:est_01"]').first().click(); await settle(r2.page, 250);
  await r2.page.locator('[data-testid="xf-full"]').click(); await settle(r2.page, 1300);
  const h = await r2.page.locator('[data-testid="acc-controls"] [data-testid="acc-pickers"]').boundingBox();
  check(`móvil: la ventana F21 pliega también sus controles (alto ${Math.round(h?.height)} px, «Más opciones» cerrado)`, (await r2.page.locator('[data-testid="acc-more"]').count()) === 1 && h && h.height < 160, JSON.stringify(h));
  await r2.page.screenshot({ path: `${SHOTS}/movil-390-f21-controles-plegados.png` });
  await r2.ctx.close();
}

const on = (k) => !only || only === k;
if (on("old")) { await negatives(1440, 900, "es"); await negatives(390, 800, "es"); await negatives(1440, 900, "en"); await negatives(390, 800, "en"); await windows(1440, 900); await windows(390, 800); await pdfAnnex(); }
if (on("sal")) await salariesNotice();
if (on("blur")) await blur();
if (on("cells")) { await cellsAndExplain(1440, 900); await cellsAndExplain(390, 800); }
if (on("sc")) for (const [w, h] of [[1440, 900], [390, 800]]) for (const lang of ["es", "en"]) for (const dark of [false, true]) await storeCosts(w, h, lang, dark);
if (on("det")) { await detailSummaries("es"); await detailSummaries("en"); }
if (on("lh")) await letterhead();
if (on("mob")) await mobile();
console.log("\nRESUMEN\n" + rep.join("\n"));
console.log(`\nTOTAL ${total} · ok ${total - bad} · FALLAN ${bad}`);
await browser.close(); process.exit(bad ? 1 : 0);
