// F33 — invoice de tienda desde «Estado de tienda». Datos propios con la forma del servidor para GET /admin/pos/sales (filtro
// por días de la tienda o instante, tope 200, las más recientes primero) y GET /admin/sales-analytics/sales (páginas, anuladas,
// permiso de costos). El resto lo contesta el simulador de siempre (mockf1.mjs). La fecha del navegador se fija en 2-ene-2027.
//   node /home/claude/w/static.mjs <dist> 5971 &
//   BASE=http://127.0.0.1:5971 node f33-invoice.mjs shots=/home/claude/w/f33/shots
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5971"; const SHOTS = args.shots || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = []; const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok) }); console.log(`${ok ? "OK   " : "FALLA"} ${name}${detail !== "" ? "  · " + String(detail).slice(0, 220) : ""}`); };
const NOW = new Date("2027-01-02T12:00:00-06:00");
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 10 * 365 * 86400 })).toString("base64url") + ".y";
const errs = [];
const RAW_KEY = /\badm\.[a-z0-9_.]+/;
const FORBIDDEN = /costo|\bcost\b|ganancia|profit|margen|\bmargin\b/i;
const wait = (p, ms = 350) => p.waitForTimeout(ms);
const j = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

// ── Datos ──────────────────────────────────────────────────────────────────
const dayOf = (iso) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date(iso));
const c2d = (c) => c / 100;
function makeSale(i, iso, o = {}) {
  const list = 18000 + (i % 7) * 1250, discount = i % 5 === 0 ? 1000 : 0, tax = i % 2 ? Math.round((list - discount) * 0.0825) : 0, total = list - discount + tax;
  const balance = i % 6 === 0 ? 5000 : 0, insurance = i === 9 ? 6000 : 0, cost = 4100 + (i % 4) * 333;
  return {
    sale: { id: `s33_${i}`, number: `Op1-${String(1000 + i).padStart(6, "0")}`, establishment_id: "est_01", terminal_id: "t_est_01", seller_code: "MAR", created_at: iso, recorded_at: iso, status: "completed", list: c2d(list), discount: c2d(discount), total: c2d(total), paid: c2d(total - balance - insurance), insurance: c2d(insurance), balance: c2d(balance), customer_name: `Zutana Privada ${i}`, frame_brand: "Capri", frame_model: "CP-310", frame_color: "Carey", frame_sku: "CP-310-01", own_frame: false, has_rx: true, lens_summary: { es: "Progresivo · Policarbonato · AR", en: "Progressive · Polycarbonate · AR" }, items: "CP-310", missing: [], payments: [], delivery: "pickup", ...o.sale },
    econ: { sale_id: `s33_${i}`, tax: c2d(tax), cost: c2d(cost), profit: c2d(total - tax - cost), fee: 0, commission: 0, margin_pct: 50, missing_cost: false, waterfall: { cogs: c2d(cost) }, ...o.econ },
  };
}
const at = (month, day, hour) => new Date(`${month}-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:15:00-06:00`).toISOString();
/** Diciembre: 30 ventas (2 anuladas, 1 sin costo, 1 con costo incompleto, 1 con seguro). La 30 es del 31-dic a las 23:15 (en UTC ya es enero). */
function baseWorld() {
  return Array.from({ length: 30 }, (_, k) => {
    const i = k + 1; const o = {};
    if (i === 4 || i === 17) o.sale = { status: "voided" };
    if (i === 7) o.econ = { cost: 0, waterfall: { cogs: 0 }, missing_cost: true };
    if (i === 11) o.econ = { missing_cost: true };
    return makeSale(i, i === 30 ? at("2026-12", 31, 23) : at("2026-12", i, 10), o);
  });
}
/** 430 ventas en diciembre (más de dos vueltas de 200) y algunas de noviembre y enero que no deben entrar. */
function bigWorld() {
  return [
    ...Array.from({ length: 430 }, (_, k) => makeSale(k + 1, at("2026-12", 1 + (k % 31), 9 + (k % 11)))),
    makeSale(901, at("2026-11", 30, 23)), makeSale(902, at("2027-01", 1, 9)), makeSale(903, at("2027-01", 2, 9)),
  ];
}
const world = { list: baseWorld(), calls: [] };

const instant = (v, edge) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? null : Date.parse(v));
function inDays(iso, from, to) {
  if (from && (instant(from) === null ? dayOf(iso) < from : Date.parse(iso) < instant(from))) return false;
  if (to && (instant(to) === null ? dayOf(iso) > to : Date.parse(iso) > instant(to))) return false;
  return true;
}
function own(method, p, u) {
  const q = Object.fromEntries(u.searchParams);
  if (method !== "GET") return null;
  const profit = mode.role === "owner" || mode.role === "manager" && !world.noCosts;
  if (p === "/admin/pos/sales") {
    world.calls.push({ p, q });
    const rows = world.list.map((x) => x.sale).filter((s) => (!q.store || s.establishment_id === q.store) && inDays(s.created_at, q.from, q.to) && (!q.status || s.status === q.status))
      .sort((a, b2) => b2.created_at.localeCompare(a.created_at)).slice(0, Math.min(200, Number(q.limit) || 50));
    return j({ sales: rows });
  }
  if (p === "/admin/sales-analytics/sales") {
    world.calls.push({ p, q });
    const limit = Math.min(200, Number(q.limit) || 100), page = Number(q.page) || 0;
    const all = world.list.filter((x) => (!q.stores || x.sale.establishment_id === q.stores) && inDays(x.sale.created_at, q.from, q.to) && (q.voided === "1" || x.sale.status !== "voided"));
    const rows = all.slice(page * limit, page * limit + limit).map((x) => ({ ...x.econ, ...(profit ? {} : { cost: null, profit: null, fee: null, margin_pct: null, missing_cost: null, waterfall: { cogs: 0 } }) }));
    return j({ access: { profit, commission: profit }, sales: rows, page, limit, total: all.length, has_more: (page + 1) * limit < all.length });
  }
  return null;
}
const respondFn = (m, p, u) => own(m, p, u) || respond(m, p, u);

// ── Navegador ──────────────────────────────────────────────────────────────
async function session(W, lang = "es", { role = "owner", tab = "storestatus", store = "est_01" } = {}) {
  mode.role = role;
  const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 1000 : 844 }, locale: lang === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago", acceptDownloads: true });
  await install(ctx, { delay: 20, respondFn, calls: [] });
  await ctx.addInitScript(([s, l, st]) => {
    try {
      // La impresión no abre diálogo: se guarda el documento que se iba a imprimir.
      const grab = () => { window.top.__printed = window.top.__printed || []; window.top.__printed.push("<!doctype html>" + document.documentElement.outerHTML); };
      window.print = grab;
      sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l);
      if (st) localStorage.setItem("adm_active_store", st); else localStorage.removeItem("adm_active_store");
      localStorage.setItem("adm_period", JSON.stringify({ period: "lastMonth", explicit: true }));
      localStorage.setItem("adm_briefing_seen", String(Date.now())); localStorage.setItem("oer_admin_briefing", "1");
      localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: "2027-01-02", u_manager: "2027-01-02", u_supervisor: "2027-01-02", u_1: "2027-01-02" }));
    } catch {}
  }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 10 * 365 * 864e5 }), lang, store]);
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  page.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 300)));
  // La vista previa es un iframe aislado SIN scripts: Playwright avisa al intentar meter en él el guion de arranque.
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|403|404|409|422|Failed to load resource|Blocked script execution in .about:srcdoc./.test(m.text())) errs.push("console: " + m.text().slice(0, 200)); });
  await page.goto(`${BASE}/admin?tab=${tab}`, { waitUntil: "domcontentloaded" }); await wait(page, 1800);
  await closeBriefing(page);
  return { ctx, page };
}
const closeBriefing = async (page) => { const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {}); };
const txt = async (loc) => (await loc.first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
const win = (page) => page.locator("[data-testid=store-invoice]");
const doc = (page) => page.frameLocator("[data-testid=inv-preview]");
const openInvoice = async (page) => { await page.locator("[data-testid=ss-invoice]").first().click(); await win(page).waitFor({ timeout: 8000 }); };
const ready = async (page) => { await page.waitForFunction(() => { const b2 = document.querySelector("[data-testid=inv-print]"); return b2 && !b2.disabled; }, null, { timeout: 15000 }); await wait(page, 500); };
const money = (s) => Math.round(Number(String(s).replace(/[^0-9.-]/g, "")) * 100);
const sum = (page, k) => txt(doc(page).locator(`.inv-sum [data-k=${k}] dd`));
const shot = async (page, name) => { await wait(page, 300); if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const expectedCents = (filter, k = "total") => world.list.filter((x) => filter(x.sale)).reduce((a, x) => a + Math.round(x.sale[k] * 100), 0);
const december = (s) => s.status !== "voided" && dayOf(s.created_at).startsWith("2026-12");

/** Pulsa «PDF / Imprimir», toma el documento que se mandó a la impresora y lo pasa a PDF carta. */
async function printed(ctx, page, name) {
  await page.evaluate(() => { window.__printed = []; });
  await page.locator("[data-testid=inv-print]").click();
  // La impresión va en un iframe propio: el guion de arranque también corre en él.
  await page.waitForFunction(() => (window.__printed || []).length > 0, null, { timeout: 8000 }).catch(() => {});
  let html = await page.evaluate(() => (window.__printed || []).at(-1) || "");
  if (!html) html = await page.evaluate(() => { const f = document.getElementById("adm-print-frame"); return f ? "<!doctype html>" + f.contentDocument.documentElement.outerHTML : ""; });
  if (html && SHOTS) {
    const p = await ctx.newPage(); await p.setContent(html, { waitUntil: "load" });
    await p.pdf({ path: `${SHOTS}/${name}.pdf`, preferCSSPageSize: true, printBackground: true });
    await p.close();
  }
  return html;
}
async function download(page, testid) {
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }), page.locator(`[data-testid=${testid}]`).click()]);
  return { name: d.suggestedFilename(), bytes: fs.readFileSync(await d.path()) };
}
const pageChecks = async (page, T) => {
  const t = await page.locator("body").innerText(); check(`${T} sin claves de traducción a la vista`, !RAW_KEY.test(t), (t.match(RAW_KEY) || [""])[0]);
  const over = await page.evaluate(() => { const e = document.querySelector(".sinv-modal .ux-panel-body"); const m = document.querySelector(".sinv-modal"); return Math.max(e.scrollWidth - e.clientWidth, m.getBoundingClientRect().right - window.innerWidth); });
  check(`${T} la ventana no se desplaza a lo ancho`, over <= 1, over);
};

const L = {
  es: { lastMonth: "Mes pasado", cost: "Con costos (dueño)", plain: "Sin costos (para entregar)", number: "INV-Op1-202612", none: "sin costo registrado", patient: "Paciente", voided: "Anuladas (no suman)" },
  en: { lastMonth: "Last month", cost: "With costs (owner)", plain: "Without costs (to hand out)", number: "INV-Op1-202612", none: "no cost on record", patient: "Patient", voided: "Voided (not added)" },
};

async function principal(W, lang) {
  world.list = baseWorld(); world.calls = []; const T = `[invoice ${W} ${lang}]`; const x = L[lang];
  const { ctx, page } = await session(W, lang, { tab: "possales" });
  // El total que enseña «Ventas de tienda» (todas las ventas de esta tienda de prueba son de diciembre y son menos de 50).
  await wait(page, 1200);
  const kpiText = await page.locator("main, .adm-shell").first().innerText();
  const m = kpiText.match(new RegExp(`(?:Total)\\s*\\n?\\s*(\\$[\\d,]+\\.\\d{2})`, "i"));
  const salesScreen = m ? money(m[1]) : null;
  check(`${T} «Ventas de tienda» enseña el total`, salesScreen === expectedCents(december), m && m[1]);
  await shot(page, `ventas-de-tienda-${lang}-${W}`);
  await page.goto(`${BASE}/admin?tab=storestatus`, { waitUntil: "domcontentloaded" }); await wait(page, 1800); await closeBriefing(page);
  check(`${T} botón «Invoice» visible en la cabecera`, await page.locator("[data-testid=ss-invoice]").first().isVisible());
  await shot(page, `estado-de-tienda-${lang}-${W}`);
  await openInvoice(page); await ready(page);
  check(`${T} ventana al frente con el fondo difuminado`, /blur/.test(await page.locator(".ux-scrim.modal").first().evaluate((e) => getComputedStyle(e).backdropFilter)));
  check(`${T} la tienda es la del selector`, (await txt(page.locator("[data-testid=inv-store]"))).includes("Op1"));
  check(`${T} por defecto «${x.lastMonth}»`, (await page.locator("[data-testid=inv-period-lastMonth]").getAttribute("aria-pressed")) === "true" && (await txt(page.locator("[data-testid=inv-period-lastMonth]"))) === x.lastMonth);
  check(`${T} número ${x.number}`, (await txt(page.locator(".sinv-modal .ux-panel-sub"))) === x.number && (await doc(page).locator("body").innerText()).includes(x.number));
  check(`${T} por defecto sin costos y sin nombre`, (await page.locator("[data-testid=inv-plain]").getAttribute("aria-pressed")) === "true" && !(await page.locator("[data-testid=inv-patient]").isChecked()));
  check(`${T} 28 filas y 2 anuladas aparte`, (await doc(page).locator(".inv-main tbody:not(.inv-total) tr").count()) === 28 && (await doc(page).locator(".inv-void tbody tr").count()) === 2 && (await doc(page).locator(".inv-void h3").innerText()).toLowerCase() === x.voided.toLowerCase());
  const total = money(await sum(page, "total"));
  check(`${T} total = total de «Ventas de tienda»`, total === salesScreen && total === expectedCents(december), `${total} / ${salesScreen}`);
  for (const [k, field] of [["subtotal", "list"], ["discount", "discount"], ["paid", "paid"], ["balance", "balance"], ["insurance", "insurance"]]) check(`${T} pie «${k}» al centavo`, money(await sum(page, k)) === expectedCents(december, field), await sum(page, k));
  check(`${T} subtotal − descuento + impuesto = total`, money(await sum(page, "subtotal")) - money(await sum(page, "discount")) + money(await sum(page, "tax")) === total);
  check(`${T} total = cobrado + seguro + saldo`, money(await sum(page, "paid")) + money(await sum(page, "insurance")) + money(await sum(page, "balance")) === total);
  const dates = await doc(page).locator(".inv-main tbody:not(.inv-total) td.k-date").allInnerTexts();
  check(`${T} orden por fecha y la de las 23:15 del 31 entra como 31-dic`, /31/.test(dates.at(-1)) && /\b1\b/.test(dates[0]), `${dates[0]} … ${dates.at(-1)}`);

  const plainText = await doc(page).locator("body").innerText();
  check(`${T} sin costos: ni la palabra ni las columnas`, !FORBIDDEN.test(plainText) && (await doc(page).locator("[data-k=cost],[data-k=profit],[data-k=margin],.k-cost,.k-profit").count()) === 0, (plainText.match(FORBIDDEN) || [""])[0]);
  check(`${T} sin nombres de paciente`, !/Zutana/.test(plainText));
  const band = await doc(page).locator("[data-store-band]").first().getAttribute("data-store-band");
  check(`${T} franja de color de la tienda y título «Invoice»`, /^#1B7F4C$/i.test(band) && (await doc(page).locator(".lh2-doc h2").innerText()) === "Invoice", band);
  check(`${T} la vista previa no lleva scripts`, !/<script/i.test(await page.locator("[data-testid=inv-preview]").getAttribute("srcdoc")));
  await pageChecks(page, T);
  await shot(page, `sin-costos-${lang}-${W}`);
  const plainPrint = await printed(ctx, page, `invoice-sin-costos-${lang}-${W}`);
  check(`${T} lo impreso: carta vertical, 12 mm, sin costos ni nombres`, /@page\{size:letter portrait;margin:12mm/.test(plainPrint) && !FORBIDDEN.test(plainPrint.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/style="[^"]*"/g, "")) && !/Zutana/.test(plainPrint));
  const plainCsv = await download(page, "inv-csv"); const plainXlsx = await download(page, "inv-xlsx");
  const cells = (buf) => [...buf.toString("utf8").matchAll(/<t xml:space="preserve">([^<]*)<\/t>/g)].map((z) => z[1]).join("\n");
  check(`${T} CSV y Excel sin costos ni nombres`, plainCsv.name === `${x.number}.csv` && plainXlsx.name === `${x.number}.xlsx` && !FORBIDDEN.test(plainCsv.bytes.toString("utf8")) && !FORBIDDEN.test(cells(plainXlsx.bytes)) && !/Zutana/.test(plainCsv.bytes.toString("utf8") + cells(plainXlsx.bytes)), `${plainCsv.name} ${plainXlsx.name}`);

  await page.locator("[data-testid=inv-cost]").click(); await wait(page, 600);
  const costSum = world.list.filter((z) => december(z.sale)).reduce((a, z) => a + Math.round(z.econ.waterfall.cogs * 100), 0);
  const costed = world.list.filter((z) => december(z.sale) && !(z.econ.missing_cost && z.econ.waterfall.cogs === 0));
  const profitSum = costed.reduce((a, z) => a + Math.round(z.econ.profit * 100), 0);
  const base = costed.reduce((a, z) => a + Math.round(z.sale.total * 100), 0);
  check(`${T} con costos: costo total = suma de la analítica`, money(await sum(page, "cost")) === costSum, `${await sum(page, "cost")} / ${costSum}`);
  check(`${T} ganancia y margen (sin la venta sin costo)`, money(await sum(page, "profit")) === profitSum && (await sum(page, "margin")) === `${(Math.round(profitSum / base * 1000) / 10).toFixed(1)}%`, `${await sum(page, "profit")} ${await sum(page, "margin")}`);
  const costText = await doc(page).locator("body").innerText();
  check(`${T} «${x.none}» en una fila y aviso al pie; incompleto marcado`, (await doc(page).locator(".inv-main td", { hasText: x.none }).count()) === 1 && (await doc(page).locator(".inv-notes li").count()) === 4 && costText.includes(" *"));
  await pageChecks(page, `${T} con costos`);
  await shot(page, `con-costos-${lang}-${W}`);
  await printed(ctx, page, `invoice-con-costos-${lang}-${W}`);

  await page.locator("[data-testid=inv-patient]").check(); await wait(page, 600);
  check(`${T} con la casilla: columna y nombres`, (await doc(page).locator(".inv-main th", { hasText: new RegExp(x.patient, "i") }).count()) === 1 && /Zutana Privada 1/.test(await doc(page).locator("body").innerText()));
  await shot(page, `con-paciente-${lang}-${W}`);
  await page.locator(".sinv-modal .ux-panel-x").click(); await wait(page, 500);
  await openInvoice(page); await ready(page);
  check(`${T} al reabrir la casilla vuelve apagada`, !(await page.locator("[data-testid=inv-patient]").isChecked()));

  await page.locator("[data-testid=inv-period-month]").click(); await ready(page);
  check(`${T} «Este mes»: número por rango y sin ventas`, (await txt(page.locator(".sinv-modal .ux-panel-sub"))) === "INV-Op1-2027-01-01_2027-01-02" && (await doc(page).locator(".inv-empty").count()) === 1);
  await page.locator("[data-testid=inv-period-range]").click();
  await page.locator("[data-testid=inv-from]").fill("2026-12-10"); await page.locator("[data-testid=inv-to]").fill("2026-12-12"); await ready(page);
  check(`${T} «Rango» 10–12 dic: 3 ventas`, (await doc(page).locator(".inv-main tbody:not(.inv-total) tr").count()) === 3 && (await txt(page.locator(".sinv-modal .ux-panel-sub"))) === "INV-Op1-2026-12-10_2026-12-12");
  await shot(page, `rango-${lang}-${W}`);
  await page.locator("[data-testid=inv-to]").fill("2026-12-01"); await wait(page, 500);
  check(`${T} rango cruzado: aviso y botones apagados`, (await win(page).locator("[role=alert]").count()) === 1 && (await page.locator("[data-testid=inv-print]").isDisabled()));
  await ctx.close();
}

async function grande() {
  world.list = bigWorld(); world.calls = []; const T = "[430 ventas 1440 es]";
  const { ctx, page } = await session(1440);
  await openInvoice(page); await ready(page);
  check(`${T} entran las 430 ventas, ni una de otro mes`, (await doc(page).locator(".inv-main tbody:not(.inv-total) tr").count()) === 430 && money(await sum(page, "total")) === expectedCents(december), await sum(page, "total"));
  const numbers = await doc(page).locator(".inv-main tbody:not(.inv-total) td.k-number").allInnerTexts();
  check(`${T} sin repetidas`, new Set(numbers).size === 430);
  const calls = world.calls.filter((z) => z.p === "/admin/pos/sales" && z.q.limit === "200");
  const pages = world.calls.filter((z) => z.p === "/admin/sales-analytics/sales" && z.q.voided === "1" && z.q.limit === "200");
  check(`${T} la lista se pidió por tramos y la analítica por páginas`, calls.length >= 3 && pages.length >= 3, `${calls.length} / ${pages.length}`);
  await page.locator("[data-testid=inv-cost]").click(); await wait(page, 1500);
  const html = await printed(ctx, page, "invoice-430-con-costos-es");
  check(`${T} PDF largo generado`, html.includes("inv-main") && (!SHOTS || fs.statSync(`${SHOTS}/invoice-430-con-costos-es.pdf`).size > 20000));
  await ctx.close();
}

async function todas(W, lang) {
  world.list = baseWorld(); const T = `[todas las tiendas ${W} ${lang}]`;
  const { ctx, page } = await session(W, lang, { store: null });
  await openInvoice(page);
  check(`${T} pide elegir una tienda y no genera nada`, (await page.locator("[data-testid=inv-need-store]").count()) === 1 && (await page.locator("[data-testid=inv-print]").isDisabled()) && (await page.locator("[data-testid=inv-preview]").count()) === 0);
  await shot(page, `todas-elegir-${lang}-${W}`);
  await page.locator("[data-testid=inv-store-pick]").selectOption("est_01"); await ready(page);
  check(`${T} al elegir sale el invoice`, (await txt(page.locator(".sinv-modal .ux-panel-sub"))) === "INV-Op1-202612");
  await ctx.close();
}

async function permisos(W, lang) {
  world.list = baseWorld(); world.noCosts = true; const T = `[sin permiso de costos ${W} ${lang}]`;
  const { ctx, page } = await session(W, lang, { role: "manager" });
  await openInvoice(page); await ready(page);
  check(`${T} no existe «Con costos»`, (await page.locator("[data-testid=inv-cost]").count()) === 0 && (await page.locator("[data-testid=inv-plain]").count()) === 0 && !FORBIDDEN.test(await txt(win(page))));
  check(`${T} el documento no lleva costos`, !FORBIDDEN.test(await doc(page).locator("body").innerText()));
  await shot(page, `sin-permiso-${lang}-${W}`);
  await ctx.close(); world.noCosts = false;
}

try {
  for (const W of [1440, 390]) for (const lang of ["es", "en"]) await principal(W, lang);
  await grande();
  await todas(1440, "es"); await todas(390, "en");
  await permisos(1440, "es");
} catch (e) { check("el recorrido terminó", false, String(e).slice(0, 400)); }
check("sin errores de consola", errs.length === 0, errs.join(" | ").slice(0, 300));
await b.close();
const bad = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} comprobaciones OK`);
process.exit(bad ? 1 : 0);
