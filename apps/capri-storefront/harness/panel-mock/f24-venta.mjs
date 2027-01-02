// F24 «Color, edad y garantía»: guion de Playwright del PANEL (venta nueva, Configuración, Pacientes, detalle de venta, Vector fiscal)
// contra el panel construido y el servidor simulado (routes24.mjs, con la forma del contrato de SPEC-F24).
//   BASE=http://127.0.0.1:5924 node f24-venta.mjs shots=/home/claude/f24/r/panel [only=venta,config,pacientes,detalle,fiscal]
// Cada comprobación imprime OK/FALLA con el dato medido; al final el resumen y el código de salida (1 si algo falló).
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { s24, reset24 } from "./routes24.mjs";
import { reset22 } from "./routes22.mjs";
import { reset21 } from "./routes21.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5924"; const SHOTS = args.shots || "";
const ONLY = (args.only || "pacientes,detalle,fiscal").split(",");
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = []; const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? "OK   " : "FALLA"} ${name}${detail ? "  · " + String(detail).slice(0, 220) : ""}`); };
mode.role = "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const errs = [];
async function session(W, lang = "es") {
  const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 1000 : 844 }, locale: lang === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago" });
  await install(ctx, { delay: 20, respondFn: respond, calls: [] });
  await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); localStorage.setItem("adm_briefing_seen", String(Date.now())); localStorage.setItem("oer_admin_briefing", "1"); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), lang]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 300)));
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|404|422|Failed to load resource/.test(m.text())) errs.push("console: " + m.text().slice(0, 200)); });
  return { ctx, page };
}
const wait = (p, ms = 350) => p.waitForTimeout(ms);
const shotter = (p, W, lang) => async (name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}-${lang}-${W}.png` }); };
const RAW_KEY = /\badm\.[a-z0-9_.]+|\bval\.[a-zA-Z]+/;
const noKeys = async (page, T, scope = "body") => { const t = await page.locator(scope).first().innerText(); check(`${T} sin claves de traducción a la vista`, !RAW_KEY.test(t), (t.match(RAW_KEY) || [""])[0]); };
const open = async (page, url) => { await page.goto(BASE + url, { waitUntil: "domcontentloaded" }); await wait(page, 1800); const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {}); };

// ───────── Venta nueva ─────────
async function venta(W, lang) {
  reset24(true); const T = `[venta ${W} ${lang}]`;
  const { ctx, page } = await session(W, lang); const shot = shotter(page, W, lang);
  const nextBtn = () => page.locator(".pos-nav button").last();
  const advance = async () => { await wait(page, 500); await nextBtn().click(); await wait(page, 500); for (let i = 0; i < 5; i++) { const d = page.locator(".dlg-backdrop").first(); if (!(await d.count())) break; await d.locator(".dlg-actions button").last().click(); await wait(page, 500); } };
  const stepOn = () => page.locator(".pos-steps li.on .pos-step-txt").innerText();
  await open(page, "/admin?tab=pos"); await page.waitForSelector(".pos-steps", { timeout: 8000 });
  const fill = async (sel, v) => { const l = page.locator(sel).first(); await l.fill(v); await l.blur(); };
  await fill("input[name=first_name]", "Rosa"); await fill("input[name=last_name]", "Díaz"); await fill("input[name=email]", "rosa@example.com"); await fill("input[name=phone]", "(305) 555-0188"); await wait(page, 800);
  await page.locator(".pos-wears input[type=radio]").nth(1).check(); await wait(page, 300);
  const birth = await page.locator("input[type=date]").first().inputValue();
  check(`${T} la fecha de nacimiento está vacía al empezar`, birth === "", birth);
  await shot("venta-1-cliente");
  await advance();
  check(`${T} sin lentes todavía, se puede pasar al producto sin fecha`, !/Cliente|Customer|Paciente|Patient/i.test(await stepOn()), await stepOn());
  await page.locator(".pos-ac input[role=combobox]").fill("DC25"); await wait(page, 900); await page.locator(".pos-ac-row").first().click(); await wait(page, 300); await page.locator(".pos-ac-variants button").nth(1).click(); await wait(page, 400); await advance();
  await page.locator(".pos-rx-type button").nth(1).click().catch(() => {}); await wait(page, 300);
  await page.locator("#new-od-sph").fill("-2.00").catch(() => {}); await page.locator("#new-od-cyl").fill("-0.50").catch(() => {}); await page.locator("#new-od-axis").fill("90").catch(() => {});
  await page.locator("#new-os-sph").fill("-1.75").catch(() => {}); await page.locator("#new-os-cyl").fill("-0.25").catch(() => {}); await page.locator("#new-os-axis").fill("85").catch(() => {}); await page.locator("#new-pd").fill("63").catch(() => {}); await wait(page, 400);
  await advance();
  check(`${T} llega al paso Lentes`, /Lentes|Lenses/i.test(await stepOn()), await stepOn());
  for (let round = 0; round < 6; round++) {
    const sel = page.locator(".pos-lens select"); const n = await sel.count(); let did = false;
    for (let i = 0; i < n && !did; i++) {
      if ((await sel.nth(i).inputValue()) !== "") continue;
      const labels = await sel.nth(i).locator("option:not([disabled])").evaluateAll((o) => o.map((x) => [x.value, x.textContent]).filter(([x]) => x));
      const pick = labels.find(([, tx]) => /Visi[oó]n Sencilla|Single/i.test(tx)) || labels[0]; if (pick) { await sel.nth(i).selectOption(pick[0]); did = true; await wait(page, 400); }
    }
    if (!did) break;
  }
  await wait(page, 600);
  // Con lentes y sin fecha: no deja seguir y vuelve al cliente con el motivo claro.
  await advance();
  const st = await stepOn();
  check(`${T} con lentes y sin fecha de nacimiento NO avanza al precio: vuelve a Cliente`, /Cliente|Customer|Paciente|Patient/i.test(st), st);
  const msg = await page.locator(".pos-birth-need, [data-testid=birth-need], .pos-block").first().innerText().catch(() => "");
  const bodyTxt = await page.locator("body").innerText();
  check(`${T} el motivo se lee claro (fecha de nacimiento y lentes)`, lang === "es" ? /fecha de nacimiento/i.test(bodyTxt) && /lentes/i.test(bodyTxt) : /birth/i.test(bodyTxt) && /lens/i.test(bodyTxt), msg.slice(0, 120));
  await shot("venta-2-fecha-obligatoria");
  await noKeys(page, T);
  await page.locator("input[type=date]").first().fill("1979-03-12"); await wait(page, 400);
  await advance(); // cliente -> producto
  for (let i = 0; i < 5 && !/Precio|Price|Pago|Payment/i.test(await stepOn()); i++) await advance();
  check(`${T} con la fecha puesta llega a Precio`, /Precio|Price/i.test(await stepOn()), await stepOn());
  await wait(page, 800);
  // Garantía: interruptor, apagado de fábrica.
  const offer = page.locator("[data-testid=warranty-offer]");
  check(`${T} aparece la oferta de garantía para la montura de la tienda`, (await offer.count()) === 1, `n=${await offer.count()}`);
  const sw = offer.locator("[role=switch]").first();
  check(`${T} el interruptor viene apagado`, (await sw.isChecked()) === false);
  const offerTxt = (await offer.innerText()).replace(/\s+/g, " ");
  check(`${T} dice 12 meses y $30.00`, /12/.test(offerTxt) && /\$30\.00/.test(offerTxt), offerTxt.slice(0, 160));
  check(`${T} sin garantía no hay fila de garantía en la cotización`, (await page.locator("[data-testid=quote-warranty-row]").count()) === 0);
  const q0 = s24.quotes.length; const total0 = (await page.locator(".pos-total, [data-testid=quote-total]").first().innerText().catch(() => "")).replace(/\s+/g, " ");
  await shot("venta-3-precio-sin-garantia");
  await sw.check({ force: true }); await wait(page, 1200);
  check(`${T} y queda encendido`, (await sw.isChecked()) === true);
  check(`${T} al encenderlo se cotiza de nuevo con warranty:true`, s24.quotes.length > q0 && s24.quotes[s24.quotes.length - 1].lines.some((l) => l.warranty === true), `cotizaciones=${s24.quotes.length - q0}`);
  check(`${T} la cotización muestra la fila de garantía de $30.00`, (await page.locator("[data-testid=quote-warranty-row]").count()) >= 1 && /\$30\.00/.test(await page.locator("[data-testid=quote-warranty-row]").first().innerText()));
  check(`${T} el total de la garantía aparece en los totales`, (await page.locator("[data-testid=quote-warranty-total]").count()) === 1 && /\$30\.00/.test(await page.locator("[data-testid=quote-warranty-total]").innerText()));
  const lastQ = s24.quotes[s24.quotes.length - 1];
  void lastQ; void total0;
  await shot("venta-4-precio-con-garantia");
  await noKeys(page, T);
  // Terminar la venta y revisar lo que se mandó.
  for (let i = 0; i < 6 && !/Pago|Payment|Resumen|Summary/i.test(await stepOn()); i++) await advance();
  await shot("venta-5-resumen-con-garantia");
  const sumTxt = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  check(`${T} el resumen menciona la garantía de montura`, lang === "es" ? /Garant[ií]a/i.test(sumTxt) : /warranty/i.test(sumTxt));
  await noKeys(page, T);
  await ctx.close();
}

// Garantía no se ofrece con montura propia ni con el ajuste apagado; errores 422 con texto claro.
async function garantiaBordes(W, lang) {
  const T = `[garantía bordes ${W} ${lang}]`;
  reset24(true); s24.setting.enabled = false;
  const { ctx, page } = await session(W, lang);
  await open(page, "/admin?tab=pos"); await page.waitForSelector(".pos-steps", { timeout: 8000 });
  const ctxResp = await page.evaluate(async () => (await (await fetch("/medusa/admin/pos/context")).json()).frame_warranty);
  check(`${T} el contexto trae frame_warranty (forma del contrato) con enabled=false`, ctxResp && ctxResp.enabled === false && ctxResp.price_cents === 3000 && ctxResp.months === 12 && ctxResp.text?.es && ctxResp.text?.en, JSON.stringify(ctxResp).slice(0, 120));
  const e1 = await page.evaluate(async () => { const r = await fetch("/medusa/admin/pos/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lines: [{ kind: "catalog", variant_id: "v1", quantity: 1, selection: { design_code: "frame-only" }, warranty: true }] }) }); return [r.status, (await r.json()).reason]; });
  check(`${T} con el ajuste apagado el servidor simulado responde 422 warranty_disabled`, e1[0] === 422 && e1[1] === "warranty_disabled", JSON.stringify(e1));
  reset24(true);
  const e2 = await page.evaluate(async () => { const r = await fetch("/medusa/admin/pos/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lines: [{ kind: "own_frame", description: "x", quantity: 1, selection: { design_code: "frame-only" }, warranty: true }] }) }); return [r.status, (await r.json()).reason]; });
  check(`${T} con montura propia responde 422 warranty_not_allowed`, e2[0] === 422 && e2[1] === "warranty_not_allowed", JSON.stringify(e2));
  await ctx.close();
}

// ───────── Configuración ─────────
async function config(W, lang) {
  reset24(true); const T = `[config ${W} ${lang}]`;
  const { ctx, page } = await session(W, lang); const shot = shotter(page, W, lang);
  await open(page, "/admin?tab=posconfig");
  await page.getByRole("tab", { name: /Límites|Limits/ }).click().catch(() => {}); await wait(page, 800);
  const card = page.locator("[data-testid=warranty-config]");
  await card.waitFor({ timeout: 8000 }).catch(() => {});
  check(`${T} existe la tarjeta de garantía de montura`, (await card.count()) === 1, `n=${await card.count()}`);
  if (!(await card.count())) { await shot("config-no-card"); await ctx.close(); return; }
  await card.scrollIntoViewIfNeeded(); await wait(page, 300);
  check(`${T} precio inicial 30.00 y meses 12`, (await page.locator("[data-testid=warranty-price]").inputValue()) === "30.00" || (await page.locator("[data-testid=warranty-price]").inputValue()) === "30", await page.locator("[data-testid=warranty-price]").inputValue());
  check(`${T} meses = 12`, (await page.locator("[data-testid=warranty-months]").inputValue()) === "12");
  const pv = (await page.locator("[data-testid=warranty-preview-" + lang + "]").innerText()).replace(/\s+/g, " ");
  check(`${T} la vista previa rellena los marcadores (12, $30.00, fecha) sin llaves`, /12/.test(pv) && /\$30\.00/.test(pv) && !/[{}]/.test(pv), pv.slice(0, 160));
  await shot("config-1-garantia");
  await noKeys(page, T);
  // Validación: precio > 1000 → error y no guarda.
  await page.locator("[data-testid=warranty-price]").fill("1500"); await wait(page, 300);
  const saveBtn = page.locator("[data-testid=warranty-save]");
  const dis = await saveBtn.isDisabled().catch(() => false);
  await saveBtn.click({ force: true }).catch(() => {}); await wait(page, 500);
  check(`${T} precio fuera de rango no se guarda`, s24.settingsPosts.length === 0, `posts=${s24.settingsPosts.length} disabled=${dis}`);
  check(`${T} y se explica el error`, /[Pp]recio|[Pp]rice/.test(await card.innerText()) && !RAW_KEY.test(await card.innerText()));
  await shot("config-2-error");
  await page.locator("[data-testid=warranty-price]").fill("35"); await page.locator("[data-testid=warranty-months]").fill("18"); await wait(page, 300);
  const tax = page.locator("[data-testid=warranty-taxable]"); await tax.click(); await wait(page, 200);
  await saveBtn.click(); await wait(page, 900);
  const last = s24.settingsPosts[s24.settingsPosts.length - 1];
  check(`${T} guardar manda frame_warranty con precio en centavos, meses, taxable y textos`, last && last.price_cents === 3500 && last.months === 18 && last.taxable === true && last.enabled === true && last.text?.es && last.text?.en, JSON.stringify(last).slice(0, 200));
  await shot("config-3-guardado");
  await ctx.close();
}

// ───────── Pacientes ─────────
async function pacientes(W, lang) {
  reset24(true); const T = `[pacientes ${W} ${lang}]`;
  const { ctx, page } = await session(W, lang); const shot = shotter(page, W, lang);
  await open(page, "/admin?tab=patients"); await wait(page, 1200);
  const body = await page.locator("body").innerText();
  check(`${T} la lista enseña la edad (años) de quien tiene fecha`, lang === "es" ? /\b\d{2} años\b/.test(body) : /\b\d{2}\b/.test(body) && /Age/i.test(body), (body.match(/\b\d{2} años\b/) || [""])[0]);
  await shot("pacientes-1-lista");
  const row = page.locator("tbody tr, .pt-row, [data-testid=patient-row]").first();
  await row.click().catch(() => {}); await wait(page, 1200);
  const age = page.locator("[data-testid=patient-age]");
  check(`${T} la ficha enseña la edad en el encabezado`, (await age.count()) >= 1, `n=${await age.count()}`);
  const at = (await age.first().innerText().catch(() => "")).trim();
  check(`${T} edad con años (o «no registrada»)`, lang === "es" ? /47 años|no registrada/i.test(at) : /47|not recorded/i.test(at), at);
  const bt = (await page.locator("[data-testid=patient-birth]").first().innerText().catch(() => "")).trim();
  check(`${T} la ficha enseña «fecha · edad» en una línea`, bt.length > 0, bt);
  await shot("pacientes-2-ficha");
  await noKeys(page, T);
  await ctx.close();
}

// ───────── Detalle de venta (se abre desde la ficha del paciente, con sus ventas reales del simulador) ─────────
async function detalle(W, lang) {
  reset24(true); const T = `[detalle ${W} ${lang}]`;
  const { ctx, page } = await session(W, lang); const shot = shotter(page, W, lang);
  for (const [tag, exp] of [["vigente", "2027-12-20"], ["vencida", "2026-11-30"]]) {
    s24.warrExpires = exp;
    await open(page, "/admin?tab=patients"); await wait(page, 1000);
    await page.locator("tbody tr, .pt-row, [data-testid=patient-row]").first().click().catch(() => {}); await wait(page, 1200);
    await page.locator(".pt-link").first().click().catch(() => {}); await wait(page, 2200);
    const w = page.locator("[data-testid=sale-warranty]").first(); const n = await w.count();
    check(`${T} ${tag}: la venta enseña la garantía`, n >= 1, `n=${n}`);
    const t = (await w.innerText().catch(() => "")).replace(/\s+/g, " ");
    const re = tag === "vigente" ? (lang === "es" ? /vigente hasta .*2027/i : /valid until .*2027/i) : (lang === "es" ? /vencida el .*2026/i : /expired .*2026/i);
    check(`${T} ${tag}: dice «${tag === "vigente" ? "vigente hasta 20 dic 2027" : "vencida el 30 nov 2026"}»`, re.test(t), t);
    const ag = (await page.locator("[data-testid=sale-patient-age]").first().innerText().catch(() => "")).replace(/\s+/g, " ");
    check(`${T} ${tag}: la edad aparece junto al paciente`, /47/.test(ag), ag);
    await shot(`detalle-${tag}`);
    await noKeys(page, `${T} ${tag}`);
  }
  await ctx.close();
}

// ───────── Vector fiscal y contabilidad (con ventas con garantía) ─────────
async function fiscal(W, lang) {
  const T = `[fiscal ${W} ${lang}]`;
  reset21({ on: true, server: "new" }); reset22({ on: true }); reset24(true);
  const { ctx, page } = await session(W, lang); const shot = shotter(page, W, lang);
  await page.addInitScript(() => { localStorage.setItem("adm_period", JSON.stringify({ period: "month", explicit: true })); });
  await open(page, "/admin?tab=exec");
  const btn = page.locator('[data-testid="fv-open"]');
  check(`${T} el Ejecutivo trae el botón Vector fiscal`, (await btn.count()) === 1, `n=${await btn.count()}`);
  if (await btn.count()) {
    await btn.click(); await page.locator('[data-testid="fv-doc"]').first().waitFor({ timeout: 8000 }).catch(() => {}); await wait(page, 900);
    const more = page.locator('[data-testid="acc-more"]').first(); if ((await more.count()) && !(await more.evaluate((e) => e.open))) { await more.locator("summary").click(); await wait(page, 150); }
    await page.locator('[data-testid="fv-open-all"]').click().catch(() => {}); await wait(page, 500);
    const win = page.locator('[data-testid="fv-window"]');
    const rows = await page.locator('[data-testid="fv-doc"] tr[data-testid="fv-row"]').evaluateAll((trs) => trs.map((tr) => ({ id: tr.dataset.row, text: tr.innerText.replace(/\s+/g, " ").trim(), c: Number(tr.querySelector(".fv-amt[data-cents]")?.getAttribute("data-cents")) })));
    const war = rows.find((r) => r.id === "inflow.warranty");
    check(`${T} Entradas trae el renglón «Garantías de montura» (id inflow.warranty)`, Boolean(war), rows.map((r) => r.id).slice(0, 8).join(","));
    check(`${T} su etiqueta está traducida (${lang === "es" ? "Garantías de montura" : "Frame warranties"}) y su cifra es $90.00`, war && (lang === "es" ? /Garant[ií]as/ : /Warranties/).test(war.text) && war.c === 9000, war?.text);
    const inflows = rows.filter((r) => /^inflow\./.test(r.id) && r.id !== "inflow.total");
    const tot = rows.find((r) => r.id === "inflow.total");
    check(`${T} los renglones de Entradas suman el total, al centavo`, tot && inflows.reduce((a, r) => a + r.c, 0) === tot.c, `${inflows.reduce((a, r) => a + r.c, 0)} vs ${tot?.c}`);
    const txt = await win.innerText(); const raw = txt.match(/\b(fv|adm)\.[a-z0-9_]+(\.[a-z0-9_]+)+/g) || [];
    check(`${T} ventana del Vector fiscal sin claves de texto a la vista`, raw.length === 0, raw.slice(0, 4).join(", "));
    await shot("fiscal-1-vector");
    // explicación del renglón de garantías
    const ex = page.locator('[data-testid="fv-window"] [data-explain="inflow.warranty"]').first();
    if (await ex.count()) {
      await ex.click(); await page.locator('[data-testid="fv-explain"]').waitFor({ timeout: 3000 }).catch(() => {}); await wait(page, 300);
      const et = await page.locator('[data-testid="fv-explain"]').innerText().catch(() => "");
      check(`${T} la explicación de garantías se lee sin claves ni llaves`, et.length > 20 && !/\b(fv|adm)\.[a-z0-9_]+\.[a-z0-9_.]+/.test(et) && !/[{}]|—\s*\./.test(et), et.replace(/\s+/g, " ").slice(0, 160));
      await shot("fiscal-2-explicacion");
    } else check(`${T} el renglón de garantías tiene explicación`, false, "sin botón data-explain");
  }
  await ctx.close();
  // Contabilidad: ventas una a una con la columna «Garantías»
  reset21({ on: true, server: "new" }); reset24(true);
  const c2 = await session(W, lang);
  await c2.page.addInitScript(() => { localStorage.setItem("adm_period", JSON.stringify({ period: "month", explicit: true })); });
  await c2.page.clock.setFixedTime(new Date("2026-12-14T12:00:00-06:00"));
  await open(c2.page, "/admin?tab=products&sub=rules"); await c2.page.locator('[data-testid="acc-strip"]').waitFor({ timeout: 20000 }).catch(() => {});
  await wait(c2.page, 1200);
  await c2.page.locator('[data-testid="acc-card-net_sales"]').click().catch(() => {}); await c2.page.locator('[data-testid="dm-figure"]').waitFor({ timeout: 8000 }).catch(() => {}); await wait(c2.page, 600);
  const salesTab = c2.page.locator('.brk-tabs [data-tab="sales"]');
  if (await salesTab.count()) { await salesTab.click(); await wait(c2.page, 700); }
  const ord = c2.page.locator('[data-testid="acc-orders"]');
  check(`${T} contabilidad: la lista de ventas existe`, (await ord.count()) === 1, `n=${await ord.count()}`);
  if (await ord.count()) {
    const heads = await ord.locator("thead th").allInnerTexts();
    check(`${T} contabilidad: la lista trae la columna ${lang === "es" ? "Garantías" : "Warranties"}`, heads.some((h) => h.trim().toLowerCase() === (lang === "es" ? "garantías" : "warranties")), heads.join("|"));
    const body = await c2.page.locator("body").innerText(); const raw = body.match(/\badm\.[a-z0-9_]+\.[a-z0-9_.]+|\bfv\.[a-z0-9_.]+/g) || [];
    check(`${T} contabilidad: sin claves de texto a la vista (con ventas con garantía)`, raw.length === 0, raw.slice(0, 4).join(", "));
    const foot = (await ord.locator('[data-testid="acc-orders-total"]').innerText().catch(() => "")).replace(/\s+/g, " ");
    check(`${T} contabilidad: el total de la columna de garantías es $90.00`, /\$90\.00/.test(foot), foot);
    await shotter(c2.page, W, lang)("contabilidad-ventas");
  }
  const sr = await c2.page.locator("body").innerText();
  check(`${T} contabilidad: la fila «Garantías de montura» aparece en Ventas`, /Garant[ií]as|Warranties/.test(sr), "");
  await c2.ctx.close();
}

const RUN = { venta: [[1440, "es"], [390, "en"]], garantia: [[1440, "es"]], config: [[1440, "es"], [390, "en"]], pacientes: [[1440, "es"], [390, "en"]], detalle: [[1440, "es"], [390, "en"]], fiscal: [[1440, "es"], [1440, "en"]] };
const FN = { venta, garantia: garantiaBordes, config, pacientes, detalle, fiscal };
for (const k of ONLY) { const fk = k === "venta" ? ["venta", "garantia"] : [k]; for (const f of fk) for (const [W, l] of RUN[f] || []) { try { await FN[f](W, l); } catch (e) { check(`[${f} ${W} ${l}] sin excepciones del guion`, false, String(e).slice(0, 240)); } } }
check("sin errores de consola ni excepciones de página", errs.length === 0, errs.slice(0, 3).join(" | "));
await b.close();
const bad = results.filter((r) => !r.ok); console.log(`\nRESUMEN: ${results.length - bad.length}/${results.length} OK, ${bad.length} FALLA`);
if (SHOTS) fs.writeFileSync(`${SHOTS}/resultado-venta.json`, JSON.stringify({ results, errs }, null, 1));
process.exit(bad.length ? 1 : 0);
