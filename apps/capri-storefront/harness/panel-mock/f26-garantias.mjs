// F26 — guion del panel: pestaña «Garantías», aviso de montura del cliente y ofertas al vender (routes25.mjs, forma del servidor).
//   BASE=http://127.0.0.1:5925 node f26-garantias.mjs shots=/home/claude/f26/r/panel [only=pestana,aviso,venta]
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { s24, reset24 } from "./routes24.mjs";
import { s25, reset25 } from "./routes25.mjs";
import { reset22 } from "./routes22.mjs";
import { reset21 } from "./routes21.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5925"; const SHOTS = args.shots || "";
const ONLY = (args.only || "pestana,aviso,venta").split(",");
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
  reset24(true); reset25(true); const T = `[venta ${W} ${lang}]`;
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
  // F26: una palomita por garantía de pago que aplica; la incluida del fabricante sale sola y sin precio.
  const frameOffer = page.locator("[data-testid=warranty-offer]");
  check(`${T} se ofrece la garantía de montura`, (await frameOffer.count()) === 1, `n=${await frameOffer.count()}`);
  const inc = await page.locator("[data-testid=warranty-included]").allInnerTexts();
  check(`${T} la incluida del fabricante aparece sola`, inc.length >= 1 && /6/.test(inc[0]), inc.join(" | "));
  check(`${T} la incluida no tiene palomita`, (await page.locator('[data-warranty-id=w_maker] input').count()) === 0);
  check(`${T} la oculta no se ofrece`, (await page.locator('[data-warranty-id=w_lens]').count()) === 0);
  const sw = frameOffer.locator("[role=switch]").first();
  check(`${T} viene sin marcar`, (await sw.isChecked()) === false);
  check(`${T} sin marcar no hay renglón de garantía`, (await page.locator("[data-testid=quote-warranty-row]").count()) === 0);
  await sw.check({ force: true }); await wait(page, 1200);
  const arOffer = page.locator("[data-testid=ar-warranty-offer] [role=switch]");
  const hasAr = (await arOffer.count()) > 0;
  if (hasAr) { await arOffer.first().check({ force: true }); await wait(page, 1200); }
  const last = s25.quotes[s25.quotes.length - 1];
  const ids = (last?.lines || []).flatMap((l) => l.warranty_ids || []);
  check(`${T} la cotización manda warranty_ids`, ids.includes("w_frame") && (!hasAr || ids.includes("w_ar")) && !ids.includes("w_maker"), JSON.stringify(ids));
  const rows = await page.locator("[data-testid=quote-warranty-row]").allInnerTexts();
  const want = hasAr ? 2 : 1;
  check(`${T} un renglón por garantía de pago (${want}); la incluida sin renglón`, rows.length === want, rows.join(" | ").replace(/\s+/g, " "));
  const tot = (await page.locator("[data-testid=quote-warranty-total]").allInnerTexts()).join(" ");
  check(`${T} los totales suman las garantías`, /\$30\.00/.test(tot) && (!hasAr || /\$25\.00/.test(tot)), tot);
  await shot("venta-garantias"); await noKeys(page, T);
  for (let i = 0; i < 6 && !/Pago|Payment|Resumen|Summary/i.test(await stepOn()); i++) await advance();
  await shot("venta-resumen");
  await noKeys(page, T);
  await ctx.close();
}

// ───────── Pestaña «Garantías» ─────────
async function pestana(W, lang) {
  reset24(true); reset25(true); const T = `[pestaña ${W} ${lang}]`;
  const { ctx, page } = await session(W, lang); const shot = shotter(page, W, lang);
  const tid = (x) => page.locator(`[data-testid=${x}]`);
  await open(page, "/admin?tab=products&sub=warranties"); await wait(page, 900);
  if (!(await tid("warranties-tab").count())) { await page.locator('[role=tab]:has-text("Garant"), [role=tab]:has-text("Warrant"), button:has-text("Garantías"), button:has-text("Warranties")').first().click(); await wait(page, 900); }
  check(`${T} la pestaña existe`, (await tid("warranties-tab").count()) === 1);
  const n0 = await tid("warranty-row").count();
  check(`${T} lista las 4 del catálogo`, n0 === 4, n0);
  await shot("tab-lista");
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`${T} sin desborde horizontal`, (await over()) <= 1, await over());
  await tid("warranty-add").click(); await wait(page, 500);
  await tid("warranty-name-es").fill("Seguro de lentes"); await tid("warranty-name-en").fill("Lens cover");
  await tid("warranty-price").fill("0");
  await tid("warranty-text-es").fill("x".repeat(300)); await tid("warranty-text-en").fill("Covers peeling for {months} months.");
  const len = (await tid("warranty-text-es").inputValue()).length;
  check(`${T} el texto no pasa de 240`, len === 240, len);
  check(`${T} contador 240`, /240/.test(await tid("warranty-count-es").innerText()), await tid("warranty-count-es").innerText());
  await tid("warranty-save").click(); await wait(page, 700);
  check(`${T} con precio 0 no se guarda`, s25.catalog.length === 4 && (await tid("warranty-save").count()) === 1);
  await tid("warranty-price").fill("19.99"); await tid("warranty-months").fill("6"); await wait(page, 300);
  check(`${T} hay vista previa de hoja y de rollo`, (await tid("warranty-preview-sheet").count()) === 1 && (await tid("warranty-preview-roll").count()) === 1);
  await shot("tab-dialogo");
  await tid("warranty-save").click(); await wait(page, 900);
  const added = s25.catalog.at(-1);
  check(`${T} se guarda en centavos y meses`, s25.catalog.length === 5 && added.price_cents === 1999 && added.months === 6 && added.text.es.length === 240, JSON.stringify([added?.price_cents, added?.months]));
  await tid("warranty-add").click(); await wait(page, 500);
  await tid("warranty-type-included").click(); await wait(page, 200);
  check(`${T} incluida: precio bloqueado en 0`, (await tid("warranty-price").isDisabled()) || (await tid("warranty-price").getAttribute("readonly")) !== null, await tid("warranty-price").inputValue());
  await tid("warranty-name-es").fill("Ajuste gratis"); await tid("warranty-name-en").fill("Free fitting"); await tid("warranty-months").fill("12");
  await tid("warranty-text-es").fill("Ajustes sin costo."); await tid("warranty-text-en").fill("Free adjustments.");
  await shot("tab-dialogo-incluida");
  await tid("warranty-save").click(); await wait(page, 900);
  check(`${T} la incluida se guarda con precio 0`, s25.catalog.at(-1).included === true && s25.catalog.at(-1).price_cents === 0);
  const vis = page.locator("[data-testid=warranty-row][data-warranty-id=w_ar] [data-testid=warranty-visible]");
  await vis.click(); await wait(page, 700);
  check(`${T} ocultar manda is_active=false`, s25.catalog.find((w) => w.id === "w_ar").is_active === false);
  const before = s25.catalog.length;
  await page.locator("[data-testid=warranty-row][data-warranty-id=w_lens] [data-testid=warranty-delete]").click(); await wait(page, 500);
  const dlg = page.locator(".dlg-backdrop .dlg-actions button").last(); if (await dlg.count()) await dlg.click(); await wait(page, 800);
  check(`${T} borrar (con confirmación) la quita`, s25.catalog.length === before - 1 && !s25.catalog.some((w) => w.id === "w_lens"));
  await shot("tab-final"); await noKeys(page, T);
  await ctx.close();
}

// ───────── Aviso de montura del cliente en Configuración ─────────
async function aviso(W, lang) {
  reset24(true); reset25(true); const T = `[aviso ${W} ${lang}]`;
  const { ctx, page } = await session(W, lang); const shot = shotter(page, W, lang);
  await open(page, "/admin?tab=posconfig&sub=limits"); await wait(page, 900);
  if (!(await page.locator("[data-testid=own-notice-config]").count())) { await page.locator('[role=tab]:has-text("Límite"), [role=tab]:has-text("Limit")').first().click(); await wait(page, 900); }
  const card = page.locator("[data-testid=own-notice-config]");
  check(`${T} está la tarjeta del aviso`, (await card.count()) === 1);
  check(`${T} ya no hay tarjeta de garantía antigua`, (await page.locator("[data-testid=warranty-config], [data-testid=ar-warranty-price]").count()) === 0);
  await card.scrollIntoViewIfNeeded();
  const v = await page.locator(`[data-testid=own-notice-text-${lang}]`).inputValue();
  check(`${T} trae la redacción nueva`, lang === "es" ? /responsabilidad material/.test(v) : /material liability/.test(v), v.slice(0, 80));
  await shot("aviso"); await noKeys(page, T);
  await ctx.close();
}

const FN = { pestana, aviso, venta };
for (const name of ONLY) for (const [W, lang] of [[1440, "es"], [390, "en"]]) {
  try { await FN[name](W, lang); } catch (e) { check(`[${name} ${W} ${lang}] el guion termina`, false, String(e.message).split("\n")[0]); }
}
check("sin errores de página ni de consola", !errs.length, errs.slice(0, 3).join(" | "));
const ok = results.filter((r) => r.ok).length;
console.log(`f26-garantias: ${ok}/${results.length} comprobaciones ok`);
if (SHOTS) fs.writeFileSync(`${SHOTS}/resultado.json`, JSON.stringify(results, null, 1));
await b.close();
process.exit(ok === results.length ? 0 : 1);
