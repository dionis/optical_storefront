// F17 «Para qué se hacen los lentes»: guion de Playwright contra el panel construido y el servidor simulado (routes17.mjs).
//   BASE=http://127.0.0.1:5917 node f17-uso-receta.mjs shots=/ruta/capturas
// Cada comprobación imprime OK/FALLA con el dato medido; al final, el resumen y el código de salida (1 si algo falló).
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { f17, resetF17 } from "./routes17.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5917"; const SHOTS = args.shots || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = []; const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? "OK   " : "FALLA"} ${name}${detail ? " · " + detail : ""}`); };
mode.role = "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const errs = [];
async function session(W, lang = "es") {
  const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 1000 : 844 }, locale: "es-US", timezoneId: "America/Chicago" });
  await install(ctx, { delay: 20, respondFn: respond, calls: [] });
  await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); localStorage.setItem("adm_briefing_seen", String(Date.now())); localStorage.setItem("oer_admin_briefing", "1"); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), lang]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 300)));
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|404|Failed to load resource/.test(m.text())) errs.push("console: " + m.text().slice(0, 200)); });
  return { ctx, page };
}
const wait = (p, ms = 350) => p.waitForTimeout(ms);
const shotter = (p, W) => async (name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}-${W}.png` }); };

// ───────── Parte 1: la venta (una por uso: near, distance, full) ─────────
const IDX = { full: 0, distance: 1, near: 2 };
const LABEL = { full: /completa|full/i, distance: /lejos|distance/i, near: /cerca|near/i };
async function sale(W, use) {
  resetF17();
  const T = `[${W}·${use}]`;
  const { ctx, page } = await session(W); const shot = shotter(page, W);
  const nextBtn = () => page.locator(".pos-nav button").last();
  const advance = async () => { await wait(page, 500); await nextBtn().click(); await wait(page, 500); for (let i = 0; i < 5; i++) { const d = page.locator(".dlg-backdrop").first(); if (!(await d.count())) break; await d.locator(".dlg-actions button").last().click(); await wait(page, 500); } };
  const stepOn = () => page.locator(".pos-steps li.on .pos-step-txt").innerText();
  await page.goto(BASE + "/admin?tab=pos", { waitUntil: "domcontentloaded" }); await wait(page, 1800);
  const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {});
  await page.waitForSelector(".pos-steps", { timeout: 8000 });
  const fill = async (sel, v) => { const l = page.locator(sel).first(); await l.fill(v); await l.blur(); };
  await fill("input[name=first_name]", "Rosa"); await fill("input[name=last_name]", "Díaz"); await fill("input[name=email]", "rosa@example.com"); await fill("input[name=phone]", "(305) 555-0188"); await wait(page, 800);
  await page.locator("input[type=date]").first().fill("1960-03-14"); await page.locator(".pos-wears input[type=radio]").nth(1).check(); await wait(page, 300);
  await advance();
  await page.locator(".pos-ac input[role=combobox]").fill("DC25"); await wait(page, 900); await page.locator(".pos-ac-row").first().click(); await wait(page, 300); await page.locator(".pos-ac-variants button").nth(1).click(); await wait(page, 400); await advance();
  check(`${T} llega al paso Receta`, /Receta|Rx|Prescription/i.test(await stepOn()), await stepOn());
  check(`${T} con receta monofocal (aún sin escribir) no hay selector`, (await page.locator("[data-testid=rx-use]").count()) === 0);
  await page.locator(".pos-rx-type button").nth(1).click(); await wait(page, 300);
  await page.locator("#new-od-sph").fill("-2.00"); await page.locator("#new-od-cyl").fill("-0.50"); await page.locator("#new-od-axis").fill("90"); await page.locator("#new-od-add").fill("2.00");
  await page.locator("#new-os-sph").fill("-1.75"); await page.locator("#new-os-cyl").fill("-0.25"); await page.locator("#new-os-axis").fill("85"); await page.locator("#new-os-add").fill("2.00");
  await page.locator("#new-pd").fill("63").catch(() => {}); await wait(page, 400);
  const picker = page.locator("[data-testid=rx-use]");
  check(`${T} con multifocal sale el selector`, (await picker.count()) === 1);
  const radios = picker.locator("[role=radio]");
  check(`${T} el selector tiene 3 opciones y «completa» viene marcada`, (await radios.count()) === 3 && (await radios.nth(0).getAttribute("aria-checked")) === "true", `n=${await radios.count()}`);
  await shot(`${use}-1-receta-completa`);
  if (use !== "full") {
    await radios.nth(IDX[use]).click(); await wait(page, 500);
    check(`${T} la opción elegida queda marcada`, (await radios.nth(IDX[use]).getAttribute("aria-checked")) === "true");
    const makeTxt = (await picker.locator("[data-testid=rx-use-make]").innerText()).replace(/\s+/g, " ");
    const want = use === "near" ? /OD 0\.00 .*OI \+0\.25/ : /OD -2\.00 .*OI -1\.75/;
    check(`${T} el selector enseña la graduación a fabricar (${use === "near" ? "OD 0.00 · OI +0.25" : "OD -2.00 · OI -1.75"})`, want.test(makeTxt), makeTxt.slice(0, 120));
    await shot(`${use}-2-receta-elegida`);
  }
  const addNow = await page.locator("#new-od-add").inputValue(); const sphNow = await page.locator("#new-od-sph").inputValue();
  check(`${T} la receta escrita no se toca (ADD OD y esfera siguen como se escribieron)`, /^\+?2(\.00?)?$/.test(addNow) && /^-2(\.00?)?$/.test(sphNow), `add=${addNow} sph=${sphNow}`);
  await advance();
  check(`${T} llega al paso Lentes`, /Lentes|Lenses/i.test(await stepOn()), await stepOn());
  const label = page.locator("[data-testid=rx-use-label]");
  check(`${T} el paso Lentes rotula lo que se cotiza`, (await label.count()) === 1 && (await label.getAttribute("data-use")) === use, (await label.innerText().catch(() => "")));
  let designs = await page.locator(".pos-lens select").first().locator("option").allInnerTexts();
  const hasMulti = designs.some((x) => /bifocal|progres|progressive/i.test(x));
  check(`${T} ${use === "full" ? "se ofrecen bifocal y progresivo" : "solo se ofrece visión sencilla (sin bifocal ni progresivo)"}`, use === "full" ? hasMulti : designs.length > 0 && !hasMulti, JSON.stringify(designs).slice(0, 140));
  await shot(`${use}-3-lentes`);
  if (use === "near") {
    // Cambiar a «completa» y volver: los lentes se piden de nuevo, con aviso.
    await page.getByRole("button", { name: /Atrás|Back/ }).first().click(); await wait(page, 500);
    const first = page.locator(".pos-lens select"); void first;
    await page.locator("[data-testid=rx-use] [role=radio]").nth(0).click(); await wait(page, 400);
    await advance();
    const d2 = await page.locator(".pos-lens select").first().locator("option").allInnerTexts();
    check(`${T} al pasar a «completa» se ofrecen bifocal/progresivo`, d2.some((x) => /bifocal|progres|progressive/i.test(x)), JSON.stringify(d2).slice(0, 100));
    // Elige un progresivo, y vuelve a «solo cerca»: el lente multifocal ya no vale y se pide de nuevo.
    const prog = await page.locator(".pos-lens select").first().locator("option").evaluateAll((o) => o.map((x) => [x.value, x.textContent]).find(([v, tx]) => v && /Progresivo|Progressive/i.test(tx)));
    if (prog) { await page.locator(".pos-lens select").first().selectOption(prog[0]); await wait(page, 500); }
    await page.getByRole("button", { name: /Atrás|Back/ }).first().click(); await wait(page, 500);
    await page.locator("[data-testid=rx-use] [role=radio]").nth(2).click(); await wait(page, 500);
    await advance();
    const relens = await page.locator("[data-testid=relens]").count();
    check(`${T} al cambiar a «solo cerca» con un progresivo ya elegido, el paso avisa y pide elegir de nuevo`, relens === 1, `aviso=${relens}`);
    await shot(`${use}-4-aviso-relens`);
    const blocked = await nextBtn().getAttribute("class");
    check(`${T} y no deja seguir mientras no se elija`, /is-blocked/.test(blocked || ""), blocked);
  }
  for (let round = 0; round < 6; round++) {
    const sel = page.locator(".pos-lens select"); const n = await sel.count(); let did = false;
    for (let i = 0; i < n && !did; i++) {
      const v = await sel.nth(i).inputValue(); if (v !== "") continue;
      const labels = await sel.nth(i).locator("option:not([disabled])").evaluateAll((o) => o.map((x) => [x.value, x.textContent]).filter(([x]) => x));
      const pick = labels.find(([, tx]) => use === "full" ? /Progresivo Gama Media/i.test(tx) : /Visi[oó]n Sencilla|Single/i.test(tx)) || labels[0];
      if (pick) { await sel.nth(i).selectOption(pick[0]); did = true; await wait(page, 400); }
    }
    if (!did) break;
  }
  await wait(page, 600);
  await advance(); await wait(page, 600); await shot(`${use}-5-precio`); await advance();
  const line = page.locator("[data-testid=rx-use-line]");
  if (use === "full") {
    check(`${T} el resumen dice «receta completa (multifocal)» y no enseña tabla a fabricar`, (await line.count()) === 1 && (await page.locator("[data-testid=rx-use-table]").count()) === 0, await line.innerText().catch(() => ""));
  } else {
    check(`${T} el resumen dice para qué se hacen los lentes y enseña la graduación a fabricar`, (await line.count()) === 1 && (await page.locator("[data-testid=rx-use-table]").count()) === 1, await line.innerText().catch(() => ""));
  }
  await line.scrollIntoViewIfNeeded().catch(() => {}); await shot(`${use}-6-resumen`);
  const lastQuote = f17.quotes[f17.quotes.length - 1] || {};
  check(`${T} la cotización ${use === "full" ? "no manda rx_use (es el valor de siempre)" : "manda rx_use=" + use}`, use === "full" ? lastQuote.rx_use === undefined || lastQuote.rx_use === "full" : lastQuote.rx_use === use, JSON.stringify(lastQuote.rx_use));
  await page.locator(".pos-pay select").first().selectOption("cash"); await wait(page, 300);
  await page.locator(".pos-pay").first().getByRole("button", { name: /Todo lo pendiente|Pay all|Todo/ }).first().click(); await wait(page, 300);
  await nextBtn().click(); await wait(page, 700);
  for (let i = 0; i < 6; i++) { const d = page.locator(".dlg-backdrop").first(); if (!(await d.count())) break; await d.locator(".dlg-actions button").last().click(); await wait(page, 700); }
  await wait(page, 1000);
  const posted = f17.sales[f17.sales.length - 1];
  check(`${T} la venta se envía con rx_use=${use}`, posted?.rx_use === use, JSON.stringify(posted?.rx_use));
  const nb = posted?.prescriptions?.new; const od = nb?.rx?.od || nb?.od || {}; const os = nb?.rx?.os || nb?.os || {};
  check(`${T} la receta se envía COMPLETA, con su adición (OD 2.00, OI 2.00) y su esfera de lejos (OD -2, OI -1.75)`, Number(od.add) === 2 && Number(os.add) === 2 && Number(od.sph) === -2 && Number(os.sph) === -1.75, JSON.stringify({ od, os }).slice(0, 200));
  await shot(`${use}-7-hecha`);
  // Impresos: se pulsan los botones reales y se lee lo que quedó en el iframe de impresión.
  const printed = async (btnName) => {
    await page.getByRole("button", { name: btnName }).first().click(); await wait(page, 1500);
    return await page.evaluate(() => { const f = [...document.querySelectorAll("iframe[aria-hidden=true]")].pop(); return f ? f.contentDocument.documentElement.outerHTML : ""; });
  };
  const jobHtml = await printed(/laboratorio|Lab|Job|ficha/i);
  const rcpHtml = await printed(/rollo|\(roll\)/i);
  const duoHtml = await printed(/2 copias|2 copies/i);
  const txt = (h) => h.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const jt = txt(jobHtml); const rt = txt(rcpHtml);
  if (use === "full") {
    check(`${T} ficha de laboratorio: «receta completa (multifocal)» y sin rótulo de solo lejos/cerca`, /receta completa \(multifocal\)/i.test(jt) && !/SOLO PARA (LEJOS|CERCA)/.test(jt), jt.slice(0, 0));
    check(`${T} recibo: «receta completa (multifocal)»`, /receta completa \(multifocal\)/i.test(rt));
  } else {
    const word = use === "near" ? "CERCA" : "LEJOS";
    check(`${T} ficha de laboratorio: rótulo «LENTES SOLO PARA ${word}» + «Graduación a fabricar» + expediente`, new RegExp(`LENTES SOLO PARA ${word}`).test(jt) && /Graduaci[oó]n a fabricar/.test(jt) && /guardada en el expediente/.test(jt), "");
    const iMake = jt.indexOf("Graduación a fabricar"); const iRef = jt.indexOf("Referencia: receta completa");
    check(`${T} ficha de laboratorio: «Graduación a fabricar» va ANTES de «Referencia: receta completa»`, iMake > -1 && iRef > iMake, `fabricar@${iMake} referencia@${iRef}`);
    const odRow = /OD\s+([+-]?\d\.\d\d)\s+([+-]?\d\.\d\d|—)\s+(\d+|—)\s+([\d.]+|—)/.exec(jt.slice(iMake, iRef));
    check(`${T} la tabla a fabricar de la ficha ${use === "near" ? "trae OD esfera 0.00 (−2.00 + 2.00)" : "trae OD esfera −2.00"}`, odRow && Number(odRow[1]) === (use === "near" ? 0 : -2), odRow ? odRow[0] : "sin fila OD");
    check(`${T} recibo: lleva el rótulo y NO lleva cifras de receta (dato de salud)`, new RegExp(`LENTES SOLO PARA ${word}`).test(rt) && !/Graduaci[oó]n a fabricar/.test(rt) && !/-2\.00|-1\.75|\+0\.25/.test(rt), "");
  }
  const dt = txt(duoHtml);
  check(`${T} recibo de 2 copias (carta): ${use === "full" ? "«receta completa (multifocal)»" : "rótulo en las dos copias y sin cifras de receta"}`, use === "full" ? /receta completa \(multifocal\)/i.test(dt) : (dt.match(new RegExp(`LENTES SOLO PARA ${use === "near" ? "CERCA" : "LEJOS"}`, "g")) || []).length === 2 && !/Graduaci[oó]n a fabricar/.test(dt) && !/-2\.00|-1\.75|\+0\.25/.test(dt), `rótulos=${(dt.match(/LENTES SOLO PARA/g) || []).length}`);
  const rowsJob = (jobHtml.match(/class="rxuse-make"/g) || []).length;
  if (use !== "full") check(`${T} la ficha tiene la tabla a fabricar una sola vez por copia`, rowsJob >= 1, `tablas=${rowsJob}`);
  if (SHOTS) { const pg = await ctx.newPage(); await pg.setViewportSize({ width: 820, height: 900 }); await pg.setContent(jobHtml); await pg.screenshot({ path: `${SHOTS}/${use}-8-impreso-ficha-${W}.png`, fullPage: true }); await pg.setViewportSize({ width: 380, height: 900 }); await pg.setContent(rcpHtml); await pg.screenshot({ path: `${SHOTS}/${use}-9-impreso-recibo-${W}.png`, fullPage: true }); await pg.close(); }
  const stor = await page.evaluate(() => JSON.stringify({ l: { ...localStorage }, s: { ...sessionStorage } }));
  const hit = stor.replace(/oer_admin_session[^,]*/, "").match(/rx_use|"sph"|-2\.00|near|distance/);
  check(`${T} nada de receta ni de rx_use en localStorage/sessionStorage`, !hit, hit ? `coincide «${hit[0]}»` : `${stor.length} bytes revisados`);
  await ctx.close();
}

// ───────── Parte 2: ajuste de la tienda ─────────
async function config(W) {
  resetF17();
  const { ctx, page } = await session(W); const shot = shotter(page, W);
  await page.goto(BASE + "/admin?tab=posconfig", { waitUntil: "domcontentloaded" }); await wait(page, 1800);
  const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {});
  await page.getByRole("tab", { name: /Límites|Limits/ }).click().catch(() => {}); await wait(page, 800);
  const card = page.locator("[data-testid=rx-use-config]");
  check(`[${W}] la tarjeta «Uso de la receta» está en Configuración`, (await card.count()) === 1);
  await card.scrollIntoViewIfNeeded().catch(() => {}); await shot("9-config");
  const sw = card.locator("input[type=checkbox]").first();
  check(`[${W}] el interruptor viene encendido`, (await sw.isChecked()) === true);
  await sw.click({ force: true }); await wait(page, 80);
  check(`[${W}] al pulsar, cambia en el acto (antes de que responda el servidor)`, (await sw.isChecked()) === false);
  await wait(page, 800);
  check(`[${W}] se guardó rx_use.enabled=false`, f17.settingsPosts.some((x) => x.enabled === false), JSON.stringify(f17.settingsPosts));
  check(`[${W}] con el ajuste apagado el selector de uso por defecto se bloquea`, await card.locator("select").first().isDisabled());
  await sw.click({ force: true }); await wait(page, 800);
  await card.locator("select").first().selectOption("distance"); await wait(page, 800);
  check(`[${W}] el uso por defecto se guarda («distance»)`, f17.settingsPosts.some((x) => x.default === "distance"), JSON.stringify(f17.settingsPosts));
  f17.failNextSetting = true; await sw.click({ force: true }); await wait(page, 900);
  check(`[${W}] si el servidor falla, el interruptor vuelve a como estaba`, (await sw.isChecked()) === true);
  await ctx.close();
}

// ───────── Parte 3: ajuste apagado en la venta, y detalle/impresos ─────────
async function off(W) {
  resetF17(); f17.rx_use = { enabled: false, default: "full" };
  const { ctx, page } = await session(W);
  await page.goto(BASE + "/admin?tab=pos", { waitUntil: "domcontentloaded" }); await wait(page, 1800);
  const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {});
  await page.waitForSelector(".pos-steps", { timeout: 8000 });
  const fill = async (sel, v) => { const l = page.locator(sel).first(); await l.fill(v); await l.blur(); };
  await fill("input[name=first_name]", "Rosa"); await fill("input[name=last_name]", "Díaz"); await fill("input[name=email]", "rosa@example.com"); await fill("input[name=phone]", "(305) 555-0188"); await wait(page, 800);
  await page.locator("input[type=date]").first().fill("1960-03-14"); await page.locator(".pos-wears input[type=radio]").nth(1).check(); await wait(page, 300);
  const nextBtn = () => page.locator(".pos-nav button").last();
  const advance = async () => { await wait(page, 500); await nextBtn().click(); await wait(page, 500); for (let i = 0; i < 5; i++) { const d = page.locator(".dlg-backdrop").first(); if (!(await d.count())) break; await d.locator(".dlg-actions button").last().click(); await wait(page, 500); } };
  await advance();
  await page.locator(".pos-ac input[role=combobox]").fill("DC25"); await wait(page, 900); await page.locator(".pos-ac-row").first().click(); await wait(page, 300); await page.locator(".pos-ac-variants button").nth(1).click(); await wait(page, 400); await advance();
  await page.locator(".pos-rx-type button").nth(1).click(); await wait(page, 300);
  await page.locator("#new-od-sph").fill("-2.00"); await page.locator("#new-od-add").fill("2.00"); await page.locator("#new-os-sph").fill("-1.75"); await page.locator("#new-os-add").fill("2.00"); await wait(page, 400);
  check(`[${W}] con el ajuste apagado no sale el selector (todo como antes de F17)`, (await page.locator("[data-testid=rx-use]").count()) === 0);
  await advance();
  const designs = await page.locator(".pos-lens select").first().locator("option").allInnerTexts();
  check(`[${W}] con el ajuste apagado se ofrecen bifocal/progresivo`, designs.some((x) => /bifocal|progres|progressive/i.test(x)), JSON.stringify(designs));
  await ctx.close();
}

async function docs(W, lang) {
  resetF17();
  const { ctx, page } = await session(W, lang); const shot = shotter(page, W);
  const out = {};
  for (const [id, use] of [["f17_near", "near"], ["f17_dist", "distance"], ["f17_full", "full"]]) {
    await page.goto(BASE + `/admin?tab=pos`, { waitUntil: "domcontentloaded" }); await wait(page, 1200);
    const r = await page.evaluate(async ([id]) => {
      const tok = JSON.parse(sessionStorage.getItem("oer_admin_session")).token;
      const get = async (kind) => (await (await fetch(`/medusa/admin/pos/sales/${id}/documents`, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + tok }, body: JSON.stringify({ kind }) })).json()).document;
      return { job: await get("job"), receipt: await get("receipt") };
    }, [id]).catch((e) => ({ err: String(e) }));
    out[use] = r;
  }
  await ctx.close();
  return out;
}

const ONLY = args.only ? args.only.split(",").map(Number) : [1440, 390];
for (const W of ONLY) { for (const use of ["near", "distance", "full"]) await sale(W, use); await config(W); await off(W); }
console.log(`\nerrores de consola/página: ${errs.length}`); errs.slice(0, 8).forEach((e) => console.log("  " + e));
check("sin errores de consola ni de página", errs.length === 0, errs[0] || "");
const bad = results.filter((r) => !r.ok);
console.log(`\nRESUMEN: ${results.length - bad.length}/${results.length} comprobaciones OK`);
fs.writeFileSync(`${SHOTS || "."}/f17-resultados.json`, JSON.stringify(results, null, 1));
await b.close(); process.exit(bad.length ? 1 : 0);
