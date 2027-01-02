// F32 — ficha de venta: evolución de la receta, foto de la montura en grande y accesos a «Editar pedido» (routes32.mjs).
//   BASE=http://127.0.0.1:5961 PORT=5961 node f32-ficha.mjs shots=/home/claude/f32/shots
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { s27, reset27 } from "./routes27.mjs";
import { s32, reset32 } from "./routes32.mjs";
import { reset25 } from "./routes25.mjs";
import { reset22 } from "./routes22.mjs";
import { reset21 } from "./routes21.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5961"; const SHOTS = args.shots || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = []; const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? "OK   " : "FALLA"} ${name}${detail !== "" ? "  · " + String(detail).slice(0, 220) : ""}`); };
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const errs = [];
const RAW_KEY = /\badm\.[a-z0-9_.]+/;
const wait = (p, ms = 350) => p.waitForTimeout(ms);

async function session(W, lang = "es", role = "owner", extra = {}) {
  mode.role = role;
  const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 1000 : 844 }, locale: lang === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago", ...extra });
  await install(ctx, { delay: 20, respondFn: respond, calls: [] });
  await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-31", explicit: true })); localStorage.setItem("adm_briefing_seen", String(Date.now())); localStorage.setItem("oer_admin_briefing", "1"); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), lang]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 300)));
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|403|404|409|422|Failed to load resource/.test(m.text())) errs.push("console: " + m.text().slice(0, 200)); });
  await page.goto(BASE + "/admin?tab=pendingbalances", { waitUntil: "domcontentloaded" }); await wait(page, 1800);
  const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {});
  return { ctx, page };
}
const fresh = () => { reset27(true); reset32(true); reset25(true); reset21({ on: true }); reset22({ on: true }); };
const openSale = async (page) => { await page.locator(".pb-num button, [data-testid=pb-open], td button").first().click(); await page.locator(".sd-panel .sd-card").first().waitFor({ timeout: 8000 }); await wait(page, 1300); };
const block = (page) => page.locator("[data-testid=sale-rx-history]");
const txt = async (loc) => (await loc.first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
const shot = async (page, name) => { await wait(page, 500); if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
/** Nada se desborda a lo ancho: ni el cuerpo de la ficha, ni las tablas, ni el texto de ninguna celda. */
const overflow = (page) => page.evaluate(() => {
  const body = document.querySelector(".sd-body"); const out = [];
  if (body.scrollWidth > body.clientWidth + 1) out.push(`sd-body ${body.scrollWidth}>${body.clientWidth}`);
  const right = body.getBoundingClientRect().right;
  for (const t of document.querySelectorAll(".sd-rxh table")) if (t.getBoundingClientRect().right > right + 1) out.push("tabla fuera");
  for (const c of document.querySelectorAll(".sd-rxh th, .sd-rxh td")) { const r = document.createRange(); r.selectNodeContents(c.firstChild || c); const w = r.getBoundingClientRect().width; if (w > c.clientWidth + 1) out.push(`celda cortada «${c.textContent}» ${Math.round(w)}>${c.clientWidth}`); }
  return out.join(", ");
});

const L = {
  es: { title: "Evolución de la receta", mine: "Esta venta", only: "Es la única receta registrada", before: "antes", editRx: "Editar receta", addAr: "Agregar antirreflejo", change: "Cambiar lentes o tratamientos", close: "Cerrar" },
  en: { title: "Prescription history", mine: "This sale", only: "This is the only prescription on file", before: "was", editRx: "Edit prescription", addAr: "Add anti-reflective coating", change: "Change lenses or treatments", close: "Close" },
};

async function evolucion(W, lang) {
  fresh(); const T = `[evolución ${W} ${lang}]`; const x = L[lang]; const { ctx, page } = await session(W, lang);
  await openSale(page);
  const acc = block(page).locator("details");
  check(`${T} bloque con su título`, (await txt(block(page))).includes(x.title), await txt(block(page)));
  check(`${T} con 4 recetas está cerrado`, (await acc.getAttribute("data-open")) === "0");
  await acc.locator("summary").click(); await wait(page, 400);
  const ids = await block(page).locator("[data-rx]").evaluateAll((n) => n.map((e) => e.dataset.rx));
  check(`${T} todas, de la más reciente a la más antigua`, ids.join() === "rx_4,rx_3,rx_2,rx_1", ids.join());
  check(`${T} «${x.mine}» solo en la receta de la venta`, (await block(page).locator(".sd-rxh-this").count()) === 1 && (await txt(block(page).locator('[data-rx="rx_4"]'))).includes(x.mine));
  check(`${T} número de receta a la vista`, (await txt(block(page).locator('[data-rx="rx_3"]'))).includes("RX-1003"));
  const cell = (rx, k) => block(page).locator(`[data-rx="${rx}"] [data-k="${k}"]`);
  const marks = await block(page).locator('[data-rx="rx_4"] td.sd-rxh-diff').evaluateAll((n) => n.map((e) => e.dataset.k).sort().join());
  check(`${T} marcas de la más reciente: solo lo que cambió`, marks === "od-sph,os-pd,os-prism", marks);
  check(`${T} title con el valor anterior`, (await cell("rx_4", "od-sph").getAttribute("title")) === `${x.before} −1.50` && (await cell("rx_4", "os-pd").getAttribute("title")) === `${x.before} 31.5` && (await cell("rx_4", "os-prism").getAttribute("title")) === `${x.before} —`, await cell("rx_4", "od-sph").getAttribute("title"));
  check(`${T} la más antigua no lleva marcas`, (await block(page).locator('[data-rx="rx_1"] td.sd-rxh-diff').count()) === 0);
  check(`${T} una sola petición del expediente`, s32.calls === 1, s32.calls);
  check(`${T} sin scroll horizontal ni celdas cortadas`, (await overflow(page)) === "", await overflow(page));
  await block(page).scrollIntoViewIfNeeded(); await shot(page, `evolucion-${lang}-${W}`);
  await block(page).locator('[data-rx="rx_1"]').scrollIntoViewIfNeeded(); await shot(page, `evolucion-fin-${lang}-${W}`);
  const t = await page.locator("body").innerText(); check(`${T} sin claves de traducción a la vista`, !RAW_KEY.test(t), (t.match(RAW_KEY) || [""])[0]);
  await page.emulateMedia({ media: "print" }); await wait(page, 300);
  check(`${T} al imprimir no salen la evolución ni los botones nuevos`, !(await block(page).isVisible()) && !(await page.locator("[data-testid=sale-edit-rx]").isVisible()) && !(await page.locator("[data-testid=sale-edit-lens]").isVisible()));
  await page.emulateMedia({ media: "screen" });
  await ctx.close();
}

async function foto(W, lang) {
  fresh(); const T = `[foto ${W} ${lang}]`; const x = L[lang]; const { ctx, page } = await session(W, lang);
  await openSale(page);
  const thumb = page.locator(".sd-line .sd-zoom"); const big = page.locator("[data-testid=frame-photo-big]"); const win = page.locator(".sd-photo-modal");
  const focused = () => thumb.evaluate((e) => document.activeElement === e);
  await thumb.click(); await big.waitFor({ timeout: 5000 }); await wait(page, 500);
  const box = await big.boundingBox(); const vp = page.viewportSize();
  check(`${T} clic abre la foto en grande (máx. 90vw × 85vh, contain)`, box && box.width <= vp.width * 0.9 + 1 && box.height <= vp.height * 0.85 + 1 && box.width > 130 && (await big.evaluate((e) => getComputedStyle(e).objectFit)) === "contain", box && `${Math.round(box.width)}×${Math.round(box.height)}`);
  check(`${T} con el título de la montura`, (await txt(win.locator(".ux-panel-title"))).includes("Ray-Ban RB2140"), await txt(win.locator(".ux-panel-title")));
  check(`${T} fondo difuminado y por encima de la ficha`, /blur/.test(await page.locator(".sd-photo-scrim").evaluate((e) => getComputedStyle(e).backdropFilter)) && (await big.evaluate((e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e; })));
  await shot(page, `foto-${lang}-${W}`);
  let inside = true; for (let i = 0; i < 4; i++) { await page.keyboard.press("Tab"); inside = inside && (await page.evaluate(() => Boolean(document.activeElement?.closest(".sd-photo-modal")))); }
  check(`${T} foco atrapado`, inside);
  await page.keyboard.press("Escape"); await wait(page, 500);
  check(`${T} Esc cierra solo la foto y el foco vuelve a la miniatura`, (await big.count()) === 0 && (await page.locator(".sd-panel").count()) === 1 && (await focused()));
  for (const key of ["Enter", "Space"]) {
    await page.keyboard.press(key); await wait(page, 500);
    const opened = (await big.count()) === 1;
    await win.locator(".ux-panel-foot button", { hasText: x.close }).click(); await wait(page, 500);
    check(`${T} ${key} abre; botón «${x.close}» cierra y devuelve el foco`, opened && (await big.count()) === 0 && (await focused()));
  }
  await thumb.click(); await wait(page, 500);
  await page.mouse.click(5, 5); await wait(page, 500);
  check(`${T} clic fuera cierra`, (await big.count()) === 0 && (await page.locator(".sd-panel").count()) === 1);
  await ctx.close();
}

async function botones(W, lang) {
  fresh(); const T = `[botones ${W} ${lang}]`; const x = L[lang]; const { ctx, page } = await session(W, lang);
  await openSale(page);
  const rxBtn = page.locator("[data-testid=sale-edit-rx]"); const lensBtn = page.locator("[data-testid=sale-edit-lens]");
  const selected = () => page.locator("[data-testid=edit-sale] [role=tab][aria-selected=true]").getAttribute("id");
  const close = async () => { await page.locator(".es-modal .ux-panel-x").click(); await wait(page, 600); };
  check(`${T} sin antirreflejo: «${x.addAr}»`, (await txt(lensBtn)) === x.addAr, await txt(lensBtn));
  check(`${T} botón «${x.editRx}» habilitado`, (await txt(rxBtn)) === x.editRx && (await rxBtn.isEnabled()), await txt(rxBtn));
  await rxBtn.scrollIntoViewIfNeeded(); await shot(page, `botones-${lang}-${W}`);
  await rxBtn.click(); await wait(page, 1200);
  check(`${T} «${x.editRx}» abre la pestaña de receta`, (await selected()) === "es-tab-rx", await selected());
  await shot(page, `destino-receta-${lang}-${W}`); await close();
  await lensBtn.click(); await wait(page, 1500);
  check(`${T} el otro abre la pestaña de montura y lentes, con el antirreflejo a mano`, (await selected()) === "es-tab-frame" && (await page.locator(".es-line .pos-lens select").count()) > 0, await selected());
  await shot(page, `destino-lentes-${lang}-${W}`); await close();
  check(`${T} abrir las ventanas no repite la petición del expediente`, s32.calls === 1, s32.calls);
  await ctx.close();
  fresh(); s32.ar = { es: "Antirreflejo", en: "Anti-reflective" }; const two = await session(W, lang); await openSale(two.page);
  check(`${T} con antirreflejo: «${x.change}»`, (await txt(two.page.locator("[data-testid=sale-edit-lens]"))) === x.change, await txt(two.page.locator("[data-testid=sale-edit-lens]")));
  await two.ctx.close();
}

async function guardarReceta() {
  fresh(); const T = "[guardar receta 1440 es]"; const { ctx, page } = await session(1440);
  await openSale(page); await page.locator("[data-testid=sale-edit-rx]").click(); await wait(page, 1200);
  const sph = page.locator(".es-body .sd-edit input:not([type=date]):not([type=checkbox]):not([type=file])").first();
  const sel = page.locator(".es-body .sd-edit select").first();
  if (await page.locator(".es-body input").count()) { await sph.fill("-2.00").catch(async () => { await sel.selectOption({ index: 2 }); }); await sph.blur().catch(() => {}); }
  await wait(page, 500);
  const save = page.locator(".es-body .sd-void-row button.primary");
  const can = await save.isEnabled();
  if (can) { await save.click(); await wait(page, 2000); }
  check(`${T} tras guardar la receta se vuelve a leer la evolución (2 peticiones)`, can && Boolean(s27.updates.at(-1)?.prescription) && s32.calls === 2, `guardar=${can} calls=${s32.calls}`);
  await ctx.close();
}

async function variantes(W, lang) {
  const x = L[lang];
  for (const n of [3, 2]) {
    fresh(); s32.count = n; const { ctx, page } = await session(W, lang); await openSale(page);
    check(`[${n} recetas ${W} ${lang}] abierto por defecto`, (await block(page).locator("details").getAttribute("data-open")) === "1" && (await block(page).locator("[data-rx]").count()) === n);
    await ctx.close();
  }
  { fresh(); s32.count = 1; const { ctx, page } = await session(W, lang); await openSale(page);
    check(`[única ${W} ${lang}] una línea, sin acordeón ni tabla repetida`, (await txt(page.locator("[data-testid=sale-rx-only]"))) === x.only && (await block(page).locator("details, table").count()) === 0, await txt(block(page)));
    await block(page).scrollIntoViewIfNeeded(); await shot(page, `unica-${lang}-${W}`); await ctx.close(); }
  for (const status of [403, 500]) {
    fresh(); s32.status = status; const { ctx, page } = await session(W, lang); await openSale(page); await wait(page, 800);
    check(`[error ${status} ${W} ${lang}] sin bloque, sin error en rojo, la ficha sigue`, (await block(page).count()) === 0 && (await page.locator(".toast-stack .error, .sd-panel .adm-login-err").count()) === 0 && (await page.locator(".sd-rx-grid").count()) === 1 && s32.calls >= 1, s32.calls);
    await ctx.close();
  }
  { fresh(); s32.canViewRx = false; const { ctx, page } = await session(W, lang, "seller"); await openSale(page);
    check(`[sin permiso de receta ${W} ${lang}] no se pide ni se muestra`, (await block(page).count()) === 0 && s32.calls === 0, s32.calls);
    const btn = page.locator("[data-testid=sale-edit-rx]");
    check(`[sin permiso de receta ${W} ${lang}] «${x.editRx}» deshabilitado con el motivo`, (await btn.count()) === 1 && (await btn.isDisabled()) && /rol|role/i.test((await btn.getAttribute("title")) || ""), (await btn.count()) ? await btn.getAttribute("title") : "no está");
    await ctx.close(); }
  { fresh(); const { ctx, page } = await session(W, lang, "manager"); await openSale(page);
    const btn = page.locator("[data-testid=sale-edit-lens]");
    check(`[encargado ${W} ${lang}] lentes deshabilitado con el motivo de la pestaña`, (await btn.isDisabled()) && /dueño|owner/i.test((await btn.getAttribute("title")) || ""), await btn.getAttribute("title"));
    check(`[encargado ${W} ${lang}] receta habilitada`, await page.locator("[data-testid=sale-edit-rx]").isEnabled());
    await ctx.close(); }
  { fresh(); s32.noPhoto = true; const { ctx, page } = await session(W, lang); await openSale(page);
    check(`[sin foto ${W} ${lang}] la miniatura no es clicable`, (await page.locator(".sd-line .sd-zoom").count()) === 0 && (await page.locator(".sd-line .pos-frame-photo.noimg").count()) === 1);
    await ctx.close(); }
}

for (const W of [1440, 390]) for (const lang of ["es", "en"]) { await evolucion(W, lang); await foto(W, lang); await botones(W, lang); }
await evolucion(380, "es");
await variantes(1440, "es"); await variantes(390, "en");
await guardarReceta();
{ // Movimiento reducido: la foto abre sin animación.
  fresh(); const { ctx, page } = await session(1440, "es", "owner", { reducedMotion: "reduce" }); await openSale(page);
  await page.locator(".sd-line .sd-zoom").click(); await wait(page, 300);
  const a = await page.locator(".sd-photo-modal").evaluate((e) => [getComputedStyle(e).animationName, getComputedStyle(e.parentElement).animationName].join());
  check("[movimiento reducido] sin animación", a === "none,none", a); await ctx.close();
}
{ // La tabla compartida sigue en Pacientes.
  fresh(); reset32(false); reset27(false); const { ctx, page } = await session(1440, "es");
  await page.goto(BASE + "/admin?tab=patients", { waitUntil: "domcontentloaded" }); await wait(page, 2200);
  await page.locator(".dt-wrap tbody tr, table tbody tr").first().click(); await wait(page, 1500);
  check("[pacientes] las tarjetas de receta siguen ahí", (await page.locator(".pt-file .pt-rx table").count()) >= 1, await txt(page.locator(".pt-file .pt-rx")));
  await page.locator(".pt-file .pt-rx").first().scrollIntoViewIfNeeded().catch(() => {}); await shot(page, "pacientes-es-1440"); await ctx.close();
}
check("sin errores de consola ni de página", errs.length === 0, errs.slice(0, 3).join(" | "));
await b.close();
const bad = results.filter((r) => !r.ok).length;
if (SHOTS) fs.writeFileSync(`${SHOTS}/resultado.json`, JSON.stringify(results, null, 1));
console.log(`\nf32-ficha: ${results.length - bad}/${results.length} comprobaciones ok`);
process.exit(bad ? 1 : 0);
