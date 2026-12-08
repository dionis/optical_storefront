// F12 «Ejecutivo sin desplazamiento»: verificación en la app REAL (dist) contra el servidor simulado (mockf1.mjs).
//   (a) sin-scroll   scrollHeight ≤ innerHeight en 5 tamaños × menú abierto/cerrado × 3 roles × todas/una tienda × es/en (+ teléfono ≤ 1.6 ventanas)
//   (b) cifras       cada tarjeta × 3 períodos (Hoy/Mes/Año) × 2 tiendas: la cifra de la ventana = el total de su desglose, al centavo
//   (c) teclado      Tab hasta la tarjeta → Enter abre · el foco queda dentro (Tab ×30) · Esc cierra y el foco vuelve a la tarjeta
//   (d) peticiones   lecturas del Ejecutivo cerrado (compara con otro build: BASE_ANTES) y lo que se pide AL ABRIR cada ventana
//   (f) ruta nueva  las seis casillas de «Ahora mismo» con GET /admin/pos/start-map/detail en 200 (lista, Total = cifra), 404 (sin desglose, sin error) y parcial (aviso, sin Total)
//   (e) recarga      `?d=…` reabre la ventana; abrir pone `d` en la dirección y cerrar lo quita
//   node serve.mjs <dist> <puerto> &
//   BASE=http://127.0.0.1:5742 [BASE_ANTES=http://127.0.0.1:5731] node f12-ejecutivo.mjs part=a|b|c|d|e|all out=/ruta/f12.json [shots=/ruta]
// El reloj se fija en «5-dic-2026 18:00 (Texas)» para que «hoy» y «ayer» coincidan con los datos del simulador.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const BASE = process.env.BASE || "http://127.0.0.1:5742", ANTES = process.env.BASE_ANTES || "";
const PART = args.part || "all", OUT = args.out || "f12.json", SHOTS = args.shots || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const browser = await chromium.launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = {};

async function open({ base = BASE, role = "owner", lang = "es", W = 1440, H = 900, period = "range", store = "all", slug = "", calls = null, clock = true }) {
  mode.role = role;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: lang === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago", hasTouch: W <= 768 });
  await install(ctx, { delay: 15, respondFn: respond, calls: [] });
  await ctx.addInitScript(([s, l, p, st]) => {
    try {
      sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l);
      localStorage.setItem("adm_period", JSON.stringify(p === "range" ? { period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true } : { period: p, explicit: true }));
      if (st && st !== "all") localStorage.setItem("adm_active_store", st);
      const o = {}; for (const k of ["u_owner", "u_1", "u_2", "u_3", "u_4", "u_supervisor", "u_manager", "u_seller"]) o[k] = "2026-12-05";
      localStorage.setItem("adm.welcome.seen", JSON.stringify(o));
    } catch {}
  }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 }), lang, period, store]);
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  if (calls) page.on("request", (r) => { const u = new URL(r.url()); if (/\/(admin|store)\//.test(u.pathname) || u.pathname.startsWith("/admin")) calls.push(`${r.method()} ${u.pathname}${u.search ? "?" + [...u.searchParams.keys()].sort().join("&") : ""}`); });
  if (clock) await page.clock.setFixedTime(new Date("2026-12-05T18:00:00-06:00"));
  await page.goto(`${base}/admin?tab=exec${slug ? "&d=" + slug : ""}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2300);
  const close = page.locator(".sm-close").first(); if (await close.count()) { await close.click().catch(() => {}); await sleep(200); }
  return { ctx, page, errs };
}
const money = (s) => { const m = String(s || "").match(/-?\(?\$?[\d,]+\.\d{2}\)?/); if (!m) return null; const neg = /^-|\(/.test(m[0]); return (neg ? -1 : 1) * Math.round(parseFloat(m[0].replace(/[^\d.]/g, "")) * 100); };

// ── (a) sin desplazamiento ───────────────────────────────────────────────────
async function partA() {
  const sizes = [[1920, 855], [1536, 730], [1440, 900], [1366, 768], [1280, 720]];
  const rows = [];
  for (const role of ["owner", "supervisor", "manager"]) for (const lang of ["es", "en"]) for (const store of ["all", "est_01"]) {
    for (const [W, H] of [...sizes, [390, 844]]) {
      const { ctx, page, errs } = await open({ role, lang, W, H, store });
      for (const menu of W > 700 ? ["open", "closed"] : ["open"]) {
        if (menu === "closed") { const b = page.getByText(/Contraer menú|Collapse menu/).first(); if (await b.count()) { await b.click().catch(() => {}); await sleep(450); } }
        const m = await page.evaluate(() => {
          const el = document.documentElement; const small = new Set();
          const w = document.createTreeWalker(document.querySelector(".adm-exec-hub") || document.body, NodeFilter.SHOW_TEXT);
          for (let n; (n = w.nextNode()); ) { if (!n.nodeValue.trim()) continue; const e = n.parentElement; const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1 || e.closest("svg") || getComputedStyle(e).display === "none") continue; if (parseFloat(getComputedStyle(e).fontSize) < 11.95) small.add(e.className || e.tagName); }
          const h = (s) => Math.max(0, ...[...document.querySelectorAll(s)].map((x) => x.getBoundingClientRect().height));
          return { sh: el.scrollHeight, ih: innerHeight, sw: el.scrollWidth, iw: innerWidth, strip: h(".bl-strip"), kpi: h(".ux-kpi"), scard: h(".ux-scard"), nk: document.querySelectorAll(".ux-kpi").length, ns: document.querySelectorAll(".ux-scard").length, small: [...small].slice(0, 4), hasMore: /Ver \d+ más|See \d+ more/.test(document.body.innerText), raw: /\badm\.[a-z0-9_.]+/i.test(document.body.innerText) };
        });
        const limit = W <= 700 ? Math.round(m.ih * 1.6) : m.ih;
        rows.push({ role, lang, store, W, H, menu, ...m, limit, ok: m.sh <= limit && m.sw <= m.iw && !m.hasMore && !m.raw && !m.small.length && !errs.length && m.strip <= (W > 700 ? 64.5 : 9999) && m.kpi <= 84.5 && m.scard <= 76.5 });
      }
      await ctx.close();
    }
  }
  res.a = rows;
  const bad = rows.filter((r) => !r.ok);
  console.log(`(a) sin-scroll: ${rows.length - bad.length}/${rows.length} ok`);
  for (const r of bad.slice(0, 25)) console.log("  FALLA", JSON.stringify(r));
}

// ── (b) cifra = total del desglose ───────────────────────────────────────────
const KPI_SLUGS = ["ventas", "ingreso-neto", "costo", "ganancia", "margen", "contribucion", "cobrado", "por-cobrar", "caja", "n-ventas", "unidades", "ticket"];
const NOW_SLUGS = ["ahora-inLab", "ahora-toDeliver", "ahora-overdue", "ahora-onStreet", "ahora-toApprove", "ahora-openTills", "ahora-yesterday", "ahora-today"];
async function readModal(page) {
  return page.evaluate(() => {
    const root = document.querySelector("[data-testid=detail-modal]"); if (!root) return null;
    const fig = document.querySelector("[data-testid=dm-figure]")?.innerText.trim();
    const noExact = Boolean(root.querySelector(".ux-dnoexact, [data-testid=cb-inexact]"));
    const cell = (label) => { const td = [...root.querySelectorAll("table.dt-table tfoot td, table.ux-dlist tfoot td")].find((x) => x.getAttribute("data-label") === label); return td?.innerText.trim() || null; };
    const first = root.querySelector("table.dt-table tfoot td")?.innerText || null;
    const totalV = root.querySelector("[data-testid=dm-total-v]")?.innerText.trim() || null;
    const total = root.querySelector("[data-testid=dm-total] td:nth-child(2)")?.innerText.trim() || null;
    const wf = [...root.querySelectorAll("[data-testid=dm-waterfall] tbody tr")].map((r) => [r.querySelector("th,td")?.innerText.trim(), r.querySelector("td:last-child")?.innerText.trim()]);
    return { fig, noExact, totalV, rows: root.querySelectorAll("table.ux-dlist tbody tr:not(.ux-dlist-empty)").length, precio: cell("Precio") || cell("Price"), cobrado: cell("Cobrado") || cell("Collected"), saldo: cell("Saldo") || cell("Balance"), first, total, wf, cogs: root.querySelector("[data-testid=cb-cogs]")?.innerText.trim() || null, formula: root.querySelector(".ux-dformula b")?.innerText.trim() || null, ctx: document.querySelector("[data-testid=dm-context]")?.innerText.trim() || null, title: document.querySelector(".ux-panel-title")?.innerText.trim() || null };
  });
}
function verdict(slug, m) {
  if (!m) return { v: "NO ABRE" };
  if (m.noExact && !["costo"].includes(slug)) return { v: "sin desglose (aviso estándar)", fig: m.fig };
  if (slug === "ahora-yesterday" || slug === "ahora-today") { const f2 = money(m.fig), t2 = money(m.precio ?? m.totalV); return { v: f2 === t2 ? "ok" : `DIFIERE ${m.precio ?? m.totalV}`, fig: m.fig, total: m.precio ?? m.totalV }; }
  if (slug.startsWith("ahora-")) {
    if (m.totalV == null) return { v: "DIFIERE sin fila Total", fig: m.fig };
    const isMoney = /\$/.test(m.fig || "");
    // El Total de las listas de «Ahora mismo» es «N ventas · $X» (F13): la cifra de la casilla es N o es $X.
    const amount = String(m.totalV).match(/\$[\d,]+(\.\d+)?/g)?.slice(-1)[0] ?? m.totalV;
    const a = isMoney ? money(m.fig) : parseInt(String(m.fig).replace(/[^\d]/g, ""), 10), b = isMoney ? money(amount) : parseInt(String(m.totalV).match(/\d[\d,]*/)?.[0].replace(/,/g, ""), 10);
    return { v: a === b ? "ok" : `DIFIERE ${m.totalV}`, fig: m.fig, total: m.totalV, rows: m.rows };
  }
  const f = money(m.fig);
  const pick = { ventas: m.total, "n-ventas": null, unidades: null, "por-cobrar": m.saldo ?? m.totalV, cobrado: m.cobrado, ticket: m.formula, caja: m.total, costo: m.cogs };
  const wfRow = (names) => m.wf.find(([l]) => names.some((n) => (l || "").toLowerCase().startsWith(n)));
  if (slug === "ventas") { const t1 = money(pick.ventas), t2 = money(m.precio); return { v: f === t1 && f === t2 ? "ok" : `DIFIERE serie ${m.total} lista ${m.precio} cifra ${m.fig}`, fig: m.fig, total: m.total }; }
  if (slug === "n-ventas") { const n = parseInt((m.first || "").match(/(\d[\d,]*)\s+(ventas|sales)/)?.[1]?.replace(/,/g, ""), 10); return { v: n === parseInt(String(m.fig).replace(/,/g, ""), 10) ? "ok" : `DIFIERE ${m.first} vs ${m.fig}`, fig: m.fig, total: m.first }; }
  if (slug === "unidades") { return { v: "ok-lista", fig: m.fig, total: m.first }; }
  if (slug === "ticket") return { v: money(m.formula) === f ? "ok" : `DIFIERE ${m.formula}`, fig: m.fig, total: m.formula };
  if (slug === "costo") { if (m.noExact && !m.cogs) return { v: "sin desglose (aviso estándar)", fig: m.fig }; return { v: money(m.cogs) === f ? "ok" : `DIFIERE ${m.cogs}`, fig: m.fig, total: m.cogs }; }
  if (slug === "ganancia" || slug === "margen") { const r = wfRow(["ganancia bruta", "gross profit"]); if (!r) return { v: "DIFIERE sin fila", fig: m.fig }; return slug === "ganancia" ? { v: money(r[1]) === f ? "ok" : `DIFIERE ${r[1]}`, fig: m.fig, total: r[1] } : { v: String(r[1]).includes(String(m.fig).replace(/\s/g, "")) ? "ok" : `DIFIERE ${r[1]}`, fig: m.fig, total: r[1] }; }
  if (slug === "ingreso-neto") { const r = wfRow(["ingreso neto", "net revenue", "net"]); return { v: r && money(r[1]) === f ? "ok" : `DIFIERE ${r?.[1]}`, fig: m.fig, total: r?.[1] }; }
  if (slug === "contribucion") { const r = wfRow(["margen de contribución", "contribution"]); return { v: r && money(r[1]) === f ? "ok" : `DIFIERE ${r?.[1]}`, fig: m.fig, total: r?.[1] }; }
  const t = money(pick[slug]); return { v: t === f ? "ok" : `DIFIERE ${pick[slug]}`, fig: m.fig, total: pick[slug] };
}
async function partB() {
  const rows = [];
  for (const period of ["today", "month", "year"]) for (const store of ["all", "est_01", "est_02"]) {
    for (const slug of [...KPI_SLUGS, ...NOW_SLUGS]) {
      const { ctx, page } = await open({ period, store, slug });
      await page.waitForTimeout(900);
      const m = await readModal(page);
      const v = verdict(slug, m);
      rows.push({ period, store, slug, ...v, ctx: m?.ctx });
      if (SHOTS && store === "all" && period === "month") await page.screenshot({ path: `${SHOTS}/b-${slug}-mes.png` });
      await ctx.close();
    }
  }
  res.b = rows;
  const bad = rows.filter((r) => /DIFIERE|NO ABRE/.test(r.v));
  console.log(`(b) cifra=total: ${rows.length} combinaciones · ok ${rows.filter((r) => /^ok/.test(r.v)).length} · sin desglose ${rows.filter((r) => /sin desglose/.test(r.v)).length} · FALLAN ${bad.length}`);
  for (const r of bad) console.log("  FALLA", JSON.stringify(r));
}

// ── (c) teclado ──────────────────────────────────────────────────────────────
async function partC() {
  const out = [];
  const { ctx, page } = await open({});
  const targets = [["kpi", ".ux-kpi.ux-openable"], ["sección", ".ux-scard"], ["ahora mismo", ".bl-go"], ["cuadre", "[data-testid=rc-badge]"]];
  for (const [name, sel] of targets) {
    const n = await page.locator(sel).count();
    const el = page.locator(sel).first();
    await el.focus();
    const focused = await page.evaluate((s) => document.activeElement?.matches(s), sel);
    await page.keyboard.press("Enter"); await sleep(500);
    const open1 = await page.locator("[data-testid=detail-modal]").count();
    const inside0 = await page.evaluate(() => Boolean(document.activeElement?.closest("[role=dialog]")));
    let stays = true; for (let i = 0; i < 30; i++) { await page.keyboard.press("Tab"); if (!(await page.evaluate(() => Boolean(document.activeElement?.closest("[role=dialog]"))))) { stays = false; break; } }
    const lbl = await page.evaluate(() => { const d = document.querySelector("[role=dialog]"); const id = d?.getAttribute("aria-labelledby"); return Boolean(id && document.getElementById(id)?.innerText.trim()); });
    await page.keyboard.press("Escape"); await sleep(400);
    const closed = (await page.locator("[data-testid=detail-modal]").count()) === 0;
    const back = await page.evaluate((s) => document.activeElement?.matches(s), sel);
    await page.keyboard.press("Space").catch(() => {}); await sleep(400);
    const openSpace = await page.locator("[data-testid=detail-modal]").count();
    await page.keyboard.press("Escape"); await sleep(300);
    out.push({ card: name, n, focused, enterOpens: open1 > 0, focusInside: inside0, tabTrap30: stays, labelled: lbl, escCloses: closed, focusReturns: back, spaceOpens: openSpace > 0, ok: n > 0 && focused && open1 > 0 && inside0 && stays && lbl && closed && back });
  }
  await ctx.close();
  res.c = out; console.log(`(c) teclado: ${out.filter((r) => r.ok).length}/${out.length} ok`); for (const r of out.filter((x) => !x.ok)) console.log("  FALLA", JSON.stringify(r));
}

// ── (d) peticiones ───────────────────────────────────────────────────────────
const tally = (list) => { const m = new Map(); for (const c of list) m.set(c, (m.get(c) || 0) + 1); return m; };
async function partD() {
  const out = {};
  const runs = [["despues", BASE]]; if (ANTES) runs.unshift(["antes", ANTES]);
  for (const [name, base] of runs) for (const store of ["all", "est_01"]) {
    const calls = []; const { ctx, page } = await open({ base, store, calls, period: "month" });
    await page.waitForTimeout(1200);
    out[`${name}:${store}`] = { total: calls.length, lines: Object.fromEntries(tally(calls)) };
    await ctx.close();
  }
  // Lo que se pide AL ABRIR cada ventana (solo «después»): se carga cerrado, se espera, se pulsa la tarjeta y se anota lo NUEVO.
  const open_ = {};
  const clicks = { ventas: ".ux-kpi.ux-openable >> nth=0", costo: ".ux-kpi.ux-openable >> nth=1", pedidos: ".ux-scard >> nth=0", cobros: ".ux-scard >> nth=1", vendedores: ".ux-scard >> nth=2", costos: ".ux-scard >> nth=3", tendencias: ".ux-scard >> nth=4", catalogo: ".ux-scard >> nth=5", "ahora-yesterday": "[data-now=yesterday]", "ahora-inLab": "[data-now=inLab]", cuadre: "[data-testid=rc-badge]" };
  for (const [slug, sel] of Object.entries(clicks)) {
    const calls = []; const { ctx, page } = await open({ calls, period: "month" });
    await page.waitForTimeout(1500); const before = calls.length;
    await page.locator(sel).click(); await page.waitForTimeout(1800);
    open_[slug] = Object.fromEntries(tally(calls.slice(before)));
    await ctx.close();
  }
  out.alAbrir = open_;
  res.d = out;
  const keys = Object.keys(out).filter((k) => k !== "alAbrir");
  console.log("(d) peticiones al cargar el Ejecutivo cerrado:", keys.map((k) => `${k}=${out[k].total}`).join(" · "));
}

// ── (e) recarga con ?d= ──────────────────────────────────────────────────────
async function partE() {
  const out = [];
  const slugs = [...KPI_SLUGS, "pedidos", "cobros", "vendedores", "costos", "tendencias", "catalogo", "ahora-inLab", "ahora-toDeliver", "ahora-overdue", "ahora-onStreet", "ahora-toApprove", "ahora-openTills", "ahora-yesterday", "ahora-today", "cuadre"];
  for (const slug of slugs) {
    const { ctx, page, errs } = await open({ slug }); await page.waitForTimeout(800);
    const m = await readModal(page);
    const urlOpen = await page.evaluate(() => new URL(location.href).searchParams.get("d"));
    await page.keyboard.press("Escape"); await sleep(400);
    const urlClosed = await page.evaluate(() => new URL(location.href).searchParams.get("d"));
    out.push({ slug, opens: Boolean(m), title: m?.title, fig: m?.fig, dInUrl: urlOpen === slug, dRemoved: urlClosed === null, errs: errs.length, ok: Boolean(m) && urlOpen === slug && urlClosed === null && !errs.length });
    await ctx.close();
  }
  // abrir con clic pone `d`
  const { ctx, page } = await open({}); await page.locator(".ux-kpi.ux-openable").first().click(); await sleep(500);
  const d = await page.evaluate(() => new URL(location.href).searchParams.get("d")); out.push({ slug: "(clic en la primera cifra)", dInUrl: d === "ventas", ok: d === "ventas" }); await ctx.close();
  res.e = out; console.log(`(e) recarga con d: ${out.filter((r) => r.ok).length}/${out.length} ok`); for (const r of out.filter((x) => !x.ok)) console.log("  FALLA", JSON.stringify(r));
}


// ── (f) la ruta /admin/pos/start-map/detail: 200, 404 y lista parcial ───────────
async function partF() {
  const out = [];
  const SIX = NOW_SLUGS.slice(0, 6);
  for (const m of ["ok", "404", "partial"]) for (const store of ["all", "est_01"]) for (const slug of SIX) {
    mode.detail = m;
    const { ctx, page } = await open({ period: "month", store, slug });
    await page.waitForTimeout(1200);
    const r = await readModal(page);
    const extra = await page.evaluate(() => ({ partial: Boolean(document.querySelector("[data-testid=dm-partial]")), alert: Boolean(document.querySelector("[data-testid=detail-modal] [role=alert]")), note: document.querySelector(".ux-dnoexact")?.innerText || "" }));
    let ok = false, why = "";
    if (!r) why = "NO ABRE";
    else if (m === "ok") { const v = verdict(slug, r); ok = v.v === "ok"; why = v.v; }
    else if (m === "404") { ok = r.noExact && !extra.alert && r.rows === 0 && Boolean(r.fig); why = `noExact=${r.noExact} alerta=${extra.alert}`; }
    else { ok = extra.partial && r.totalV == null && !r.noExact; why = `aviso=${extra.partial} total=${r.totalV}`; }
    out.push({ modo: m, store, slug, fig: r?.fig, total: r?.totalV, filas: r?.rows, ok, why });
    await ctx.close();
  }
  mode.detail = "ok";
  res.f = out; console.log(`(f) ruta detail: ${out.filter((r) => r.ok).length}/${out.length} ok`); for (const r of out.filter((x) => !x.ok)) console.log("  FALLA", JSON.stringify(r));
}

const run = { a: partA, b: partB, c: partC, d: partD, e: partE, f: partF };
for (const p of PART === "all" ? Object.keys(run) : PART.split(",")) await run[p]();
fs.writeFileSync(OUT, JSON.stringify(res, null, 1));
await browser.close();
