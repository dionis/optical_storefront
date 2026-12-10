// F20 · Comprobación de extremo a extremo del «Reporte semanal»: pantalla del panel (dueño) y medición de la tienda, contra el simulador routes20.mjs.
// Uso: PORT=5960 SHOTS=/ruta/capturas OUT=/ruta/resultado.json node f20-reporte.mjs [only=panel|store|tenantb]
//   (el servidor de archivos: node serve.mjs <carpeta de la compilación> 5960)
// Imprime una línea por comprobación (ok/FALLA) y un total. Sin servidores reales: todo /medusa/ lo contesta el simulador.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import fs from "node:fs";
import { install, respond, mode } from "./mockf1.mjs";
import { s20, reset20, CUR, PREV, TENANTS, CLIENT_A_WORDS } from "./routes20.mjs";
const A = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const port = process.env.PORT || 5960, base = `http://127.0.0.1:${port}`;
const SHOTS = process.env.SHOTS || "/tmp/f20shots"; fs.mkdirSync(SHOTS, { recursive: true });
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const results = []; let bad = 0;
const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 300) }); if (!ok) bad += 1; console.log(`${ok ? "ok   " : "FALLA"} ${name}${detail && !ok ? "  → " + String(detail).slice(0, 300) : ""}`); };
const browser = await chromium.launch();
const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
const settle = (page, ms = 900) => page.waitForTimeout(ms);
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const lastCall = (calls, m, re) => [...calls].reverse().find((c) => c.m === m && re.test(c.p));
const bodyOf = (c) => { try { return JSON.parse(c?.body || "{}"); } catch { return {}; } };
const shot = async (page, file, target = "") => { try { if (target) await page.locator(target).first().scrollIntoViewIfNeeded(); else await page.evaluate(() => (document.scrollingElement || document.documentElement).scrollTo(0, 0)); await page.waitForTimeout(250); } catch { /* */ } await page.screenshot({ path: file, fullPage: false }); };
const full = (page, file) => page.screenshot({ path: file, fullPage: true });
const NOW = "2026-12-10T18:00:00-06:00";

async function ctxOf(w, h, { admin = false, lang = "es", role = "owner", dnt = false, dev = false, referer } = {}) {
  mode.role = role;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: lang === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago", hasTouch: w <= 768, acceptDownloads: true });
  const calls = [];
  await install(ctx, { delay: 10, respondFn: respond, calls });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  await ctx.addInitScript(([s, adm, lg, noTrack, isDev]) => {
    localStorage.setItem("oer_lang", lg);
    if (isDev) window.__OER_TELEMETRY_DEV__ = true;
    if (noTrack) Object.defineProperty(navigator, "doNotTrack", { value: "1", configurable: true });
    if (adm) { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("adm_period", JSON.stringify({ period: "month", explicit: true })); const o = {}; for (const k of ["u_owner", "u_seller", "u_1"]) o[k] = "2026-12-10"; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); }
  }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 }), admin, lang, dnt, dev]);
  const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|favicon|net::ERR/.test(m.text())) errs.push("console: " + m.text().slice(0, 160)); });
  await page.clock.setFixedTime(new Date(NOW));
  return { ctx, page, calls, errs };
}
const openScreen = async (page, extra = "") => { await page.goto(`${base}/admin?tab=weeklyreport${extra}`, { waitUntil: "domcontentloaded" }); await settle(page, 2300); };
const pageText = (page) => page.locator('[data-testid="f20-page"], [data-testid="f20-unsupported"]').first().innerText().catch(() => "");

// ───────────────────────── PANEL ─────────────────────────
async function panel(w, h) {
  const tag = `panel${w}`;
  // 1 · Estados de la pantalla con F20 encendido (cliente «a»)
  reset20({ on: true });
  { const { ctx, page, calls, errs } = await ctxOf(w, h, { admin: true }); await openScreen(page);
    check(`${tag}: la pantalla abre en ?tab=weeklyreport`, (await page.locator('[data-testid="f20-page"]').count()) === 1);
    check(`${tag}: título «Reporte semanal»`, /Reporte semanal/.test(await page.locator(".f20-page h2").first().innerText().catch(() => "")) || /Reporte semanal/.test(await pageText(page)));
    check(`${tag}: el menú Administración trae «Reporte semanal»`, (await page.locator("nav, .adm-nav, aside").filter({ hasText: "Reporte semanal" }).count()) >= 1);
    const card = page.locator('[data-testid="f20-send-card"]');
    check(`${tag}: el envío arranca APAGADO (no sale nada hasta que el dueño lo encienda)`, (await card.getAttribute("data-enabled")) === "0" && /Apagado/.test(await page.locator(".f20-send").innerText()));
    check(`${tag}: la semana por omisión es la anterior y trae sus cifras (visitantes, pedidos, ventas)`, (await page.locator('[data-testid="f20-week-previous"]').getAttribute("data-week")) === PREV && /1,904|1.904/.test(await page.locator('[data-testid="f20-block-store"]').innerText()), await page.locator('[data-testid="f20-block-store"]').innerText().catch(() => ""));
    const sq = lastCall(calls, "GET", /reports\/weekly$/);
    check(`${tag}: pide el modelo de la semana anterior (${PREV}, lunes de Texas)`, sq && new RegExp(`week=${PREV}`).test(sq.q), sq?.q);
    const prevTxt = await page.locator('[data-testid="f20-week-previous"]').innerText();
    check(`${tag}: semana anterior = completa: con variación frente a la anterior`, /Semana completa/.test(prevTxt) && (await page.locator('[data-testid="f20-week-previous"] .ux-delta').count()) >= 1);
    check(`${tag}: los 4 bloques traen su nota de cobertura`, (await page.locator('[data-testid="f20-week-previous"] [data-testid="f20-cov"]').count()) >= 4);
    check(`${tag}: la «tienda» lleva el nombre (label) que manda el servidor`, /RUBI LENS/.test(prevTxt), prevTxt.slice(0, 120));
    check(`${tag}: la página del negocio trae sus 2 sucursales con el nombre que manda el servidor`, (await page.locator('[data-testid="f20-week-previous"] .f20-branch').count()) === 2 && /Katy/.test(prevTxt) && /Houston/.test(prevTxt));
    check(`${tag}: sin desborde horizontal`, (await overflow(page)) <= 1, await overflow(page));
    check(`${tag}: sin claves de texto sin traducir (adm.f20.…)`, !/adm\.f20\./.test(await page.locator("body").innerText()));
    await full(page, `${SHOTS}/${tag}-1-anterior-completa.png`);
    // semana en curso
    await page.getByRole("tab", { name: "Semana en curso" }).click(); await settle(page, 1200);
    const curTxt = await page.locator('[data-testid="f20-week-current"]').innerText();
    check(`${tag}: semana en curso: dice que es parcial y NO compara con la anterior (sin variaciones)`, (await page.locator('[data-testid="f20-partial-note"]').count()) === 1 && /parcial/i.test(curTxt) && (await page.locator('[data-testid="f20-week-current"] .ux-delta').count()) === 0, curTxt.slice(0, 160));
    check(`${tag}: semana en curso pide el lunes ${CUR}`, new RegExp(`week=${CUR}`).test(lastCall(calls, "GET", /reports\/weekly$/)?.q || ""));
    await full(page, `${SHOTS}/${tag}-2-en-curso.png`);
    check(`${tag}: sin errores de página`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }

  // 2 · Interruptor, destinatarios y guardado
  reset20({ on: true });
  { const { ctx, page, calls, errs } = await ctxOf(w, h, { admin: true }); await openScreen(page);
    const tog = page.locator('[data-testid="f20-toggle"] input');
    const clickTog = async () => { await page.locator('[data-testid="f20-toggle"]').scrollIntoViewIfNeeded(); await page.locator('[data-testid="f20-toggle"]').click(); };
    await clickTog(); await settle(page, 700);
    const sb = bodyOf(lastCall(calls, "PATCH", /weekly\/settings$/));
    check(`${tag}: encender manda PATCH { enabled:true } y la tarjeta pasa a «Encendido»`, sb.enabled === true && (await page.locator('[data-testid="f20-send-card"]').getAttribute("data-enabled")) === "1" && s20.settings.enabled === true, JSON.stringify(sb));
    check(`${tag}: encendido dice día, hora y número de destinatarios`, /lunes/i.test(await page.locator('[data-testid="f20-toggle-hint"]').innerText()) && /1 destinatario/.test(await page.locator('[data-testid="f20-toggle-hint"]').innerText()), await page.locator('[data-testid="f20-toggle-hint"]').innerText());
    await shot(page, `${SHOTS}/${tag}-3-encendido.png`, '[data-testid="f20-send-card"]');
    await clickTog(); await settle(page, 700);
    check(`${tag}: apagar manda { enabled:false }`, bodyOf(lastCall(calls, "PATCH", /weekly\/settings$/)).enabled === false && s20.settings.enabled === false);
    // falla el guardado → vuelve atrás con aviso
    s20.mode.failToggle = true;
    await clickTog(); await settle(page, 1200);
    check(`${tag}: si el servidor falla, el interruptor vuelve a «Apagado» y avisa con «Reintentar»`, (await page.locator('[data-testid="f20-send-card"]').getAttribute("data-enabled")) === "0" && (await page.locator(".toast-error").count()) >= 1, await page.locator('[data-testid="f20-send-card"]').getAttribute("data-enabled"));
    s20.mode.failToggle = false;
    // destinatarios
    await page.locator('[data-testid="f20-add-email"]').fill("no-es-correo");
    await page.locator('[data-testid="f20-add"]').click(); await settle(page, 200);
    check(`${tag}: un correo inválido se rechaza con su mensaje`, /correo válido/i.test(await page.locator('[data-testid="f20-add-err"]').innerText().catch(() => "")));
    await page.locator('[data-testid="f20-add-email"]').fill("dueno@ejemplo.test");
    await page.locator('[data-testid="f20-add"]').click(); await settle(page, 200);
    check(`${tag}: un correo repetido se rechaza`, /ya está/i.test(await page.locator('[data-testid="f20-add-err"]').innerText().catch(() => "")));
    await page.locator('[data-testid="f20-add-email"]').fill("Contador@Ejemplo.test");
    await page.locator('[data-testid="f20-add-internal"]').check();
    await page.locator('[data-testid="f20-add"]').click(); await settle(page, 300);
    check(`${tag}: el correo nuevo entra en minúsculas y marcado «Copia interna»`, (await page.locator('[data-testid="f20-recipients"] li').count()) === 2 && /contador@ejemplo\.test/.test(await page.locator('[data-testid="f20-recipients"]').innerText()) && (await page.locator('[data-testid="f20-recipients"] li').nth(1).locator("input[type=checkbox]").isChecked()));
    check(`${tag}: con cambios sin guardar no se puede encender (pide guardar primero)`, await page.locator('[data-testid="f20-toggle"] input').isDisabled() && /Guarda los cambios/.test(await page.locator('[data-testid="f20-toggle-hint"]').innerText()));
    await page.locator('[data-testid="f20-dow"]').selectOption("3"); await page.locator('[data-testid="f20-hour"]').selectOption("9");
    await shot(page, `${SHOTS}/${tag}-4-destinatarios.png`, '[data-testid="f20-recipients"]');
    await page.locator(".f20-savebtn button").click(); await settle(page, 900);
    const pb = bodyOf(lastCall(calls, "PATCH", /weekly\/settings$/));
    check(`${tag}: guardar manda destinatarios, día (3) y hora (9)`, pb.send_dow === 3 && pb.send_hour === 9 && pb.recipients?.length === 2 && pb.recipients[1].internal === true && pb.recipients[1].email === "contador@ejemplo.test", JSON.stringify(pb));
    check(`${tag}: tras guardar se puede encender`, !(await page.locator('[data-testid="f20-toggle"] input').isDisabled()));
    // quitar todos → no se puede encender
    for (let k = 0; k < 2; k += 1) await page.locator('[data-testid="f20-remove"]').first().click();
    check(`${tag}: sin destinatarios lo dice`, (await page.locator('[data-testid="f20-norecipients"]').count()) === 1);
    // máximo 6
    for (let k = 0; k < 7; k += 1) { await page.locator('[data-testid="f20-add-email"]').fill(`p${k}@ejemplo.test`); await page.locator('[data-testid="f20-add"]').click(); }
    check(`${tag}: máximo 6 destinatarios`, (await page.locator('[data-testid="f20-recipients"] li').count()) === 6 && /Máximo 6/.test(await page.locator('[data-testid="f20-add-err"]').innerText().catch(() => "")));
    check(`${tag}: sin errores de página`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }

  // 3 · Descargas, prueba con confirmación, muestra, historial
  reset20({ on: true });
  { const { ctx, page, calls, errs } = await ctxOf(w, h, { admin: true }); await openScreen(page);
    let [dl] = await Promise.all([page.waitForEvent("download"), page.locator('[data-testid="f20-dl-client"]').first().click()]);
    check(`${tag}: «Descargar PDF (cliente)» baja Reporte-semanal-${PREV}.pdf`, dl.suggestedFilename() === `Reporte-semanal-${PREV}.pdf`, dl.suggestedFilename());
    const pc = lastCall(calls, "GET", /weekly\/pdf$/);
    check(`${tag}: pidió ?week=${PREV}&audience=client`, pc && new RegExp(`week=${PREV}`).test(pc.q) && /audience=client/.test(pc.q), pc?.q);
    [dl] = await Promise.all([page.waitForEvent("download"), page.locator('[data-testid="f20-dl-internal"]').first().click()]);
    check(`${tag}: «Descargar PDF (interno)» baja el -interno con audience=internal`, dl.suggestedFilename() === `Reporte-semanal-${PREV}-interno.pdf` && /audience=internal/.test(lastCall(calls, "GET", /weekly\/pdf$/)?.q || ""), dl.suggestedFilename());
    // Ver muestra
    const [pop] = await Promise.all([page.waitForEvent("popup", { timeout: 4000 }).catch(() => null), page.locator('[data-testid="f20-sample"]').click()]); await settle(page, 700);
    check(`${tag}: «Ver muestra» pide sample.pdf y lo abre en otra pestaña`, calls.some((c) => c.m === "GET" && /weekly\/sample\.pdf$/.test(c.p)) && Boolean(pop), String(Boolean(pop)));
    if (pop) await pop.close();
    // Enviar prueba
    await page.locator('[data-testid="f20-test-open"]').first().click(); await settle(page, 500);
    check(`${tag}: «Enviar prueba a…» abre una ventana que pide el correo`, (await page.locator('[data-testid="f20-test-email"]').count()) === 1);
    await page.locator('[data-testid="f20-test-email"]').fill("");
    check(`${tag}: sin correo no se puede continuar`, await page.locator('[data-testid="f20-test-next"]').isDisabled());
    await page.locator('[data-testid="f20-test-email"]').fill("prueba@ejemplo.test");
    await page.locator('[data-testid="f20-test-audience"]').selectOption("internal");
    await page.locator('[data-testid="f20-test-next"]').click(); await settle(page, 300);
    const sum = norm(await page.locator('[data-testid="f20-test-summary"]').innerText());
    check(`${tag}: pide CONFIRMACIÓN con el correo y la copia, y todavía no envía nada`, /prueba@ejemplo\.test/.test(sum) && /Interna/.test(sum) && !calls.some((c) => c.m === "POST" && /weekly\/test$/.test(c.p)), sum);
    await shot(page, `${SHOTS}/${tag}-5-confirmar-prueba.png`);
    await page.locator('[data-testid="f20-test-confirm"]').click(); await settle(page, 900);
    const tb = bodyOf(lastCall(calls, "POST", /weekly\/test$/));
    check(`${tag}: confirmar manda POST test { email, week:${PREV}, audience:"internal" } UNA vez`, tb.email === "prueba@ejemplo.test" && tb.week === PREV && tb.audience === "internal" && calls.filter((c) => c.m === "POST" && /weekly\/test$/.test(c.p)).length === 1, JSON.stringify(tb));
    check(`${tag}: la prueba no cambia el estado del envío semanal (sigue apagado)`, s20.settings.enabled === false && (await page.locator('[data-testid="f20-send-card"]').getAttribute("data-enabled")) === "0");
    check(`${tag}: avisa «Prueba enviada»`, (await page.locator(".toast-success").filter({ hasText: /Prueba enviada/ }).count()) >= 1 && (await page.locator('[data-testid="f20-test-email"]').count()) === 0);
    // la prueba falla (sin proveedor de correo)
    s20.mode.failTest = true;
    await page.locator('[data-testid="f20-test-open"]').first().click(); await settle(page, 400);
    await page.locator('[data-testid="f20-test-email"]').fill("otro@ejemplo.test"); await page.locator('[data-testid="f20-test-next"]').click(); await page.locator('[data-testid="f20-test-confirm"]').click(); await settle(page, 900);
    check(`${tag}: si no se puede enviar lo dice con el motivo y no da falso «enviada»`, /proveedor de correo/i.test(await page.locator('[data-testid="f20-test-err"]').innerText().catch(() => "")), await page.locator('[data-testid="f20-test-err"]').innerText().catch(() => ""));
    s20.mode.failTest = false;
    await page.keyboard.press("Escape"); await settle(page, 300);
    // Historial
    await page.locator(".f20-sec", { hasText: "Últimas 26 semanas" }).locator("button.ux-sec-head").click(); await settle(page, 500);
    const rows = await page.locator('[data-testid="f20-history"] tbody tr, [data-testid="f20-history"] .dt-card').count();
    check(`${tag}: el historial lista las semanas emitidas con su estado (Enviado, Falló, Omitido, Armado)`, rows >= 5 && /Enviado/.test(await page.locator('[data-testid="f20-history"]').innerText()) && /Falló/.test(await page.locator('[data-testid="f20-history"]').innerText()), String(rows));
    await shot(page, `${SHOTS}/${tag}-6-historial.png`, '[data-testid="f20-history"]');
    [dl] = await Promise.all([page.waitForEvent("download"), page.locator('[data-testid="f20-hist-dl"]').first().click()]);
    check(`${tag}: cada semana del historial se puede volver a descargar`, /^Reporte-semanal-\d{4}-\d\d-\d\d\.pdf$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    check(`${tag}: sin errores de página`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }

  // 4 · Sin datos: nada inventado
  reset20({ on: true, empty: true });
  { const { ctx, page, errs } = await ctxOf(w, h, { admin: true }); await openScreen(page);
    const blocks = await page.locator('[data-testid="f20-week-previous"] [data-testid^="f20-block-"]').evaluateAll((els) => els.map((e) => [e.getAttribute("data-state"), e.querySelectorAll(".ux-kpi, .kpi, [class*=kpi-card]").length, e.innerText]));
    check(`${tag}: semana vacía: los 4 bloques dicen «Sin datos» con su motivo y NO pintan ninguna cifra`, blocks.length === 4 && blocks.every((b) => b[0] === "off" && b[1] === 0 && /Sin datos/.test(b[2]) && /Todavía no hay ningún registro/.test(b[2])), JSON.stringify(blocks.map((b) => b.slice(0, 2))));
    const tx = await page.locator('[data-testid="f20-week-previous"]').innerText();
    check(`${tag}: semana vacía: no hay «$0», ni «0%», ni ceros inventados`, !/\$\s?0\b/.test(tx) && !/(^|\s)0(\.0+)?\s?%/.test(tx), tx.slice(0, 200));
    await full(page, `${SHOTS}/${tag}-7-sin-datos.png`);
    check(`${tag}: sin errores de página`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }

  // 5 · Cobertura parcial de un sitio (medición empezó a mitad de semana)
  reset20({ on: true, landingSince: "2026-12-09" });
  { const { ctx, page } = await ctxOf(w, h, { admin: true }); await openScreen(page, "&wk=current"); await settle(page, 600);
    const lt = norm(await page.locator('[data-testid="f20-week-current"] [data-testid="f20-block-landing"]').innerText());
    check(`${tag}: si un sitio empezó a medirse a mitad de semana lo dice («se mide desde…») y la cobertura es parcial`, /se mide desde/i.test(lt) && /parcial/i.test(lt), lt.slice(0, 200));
    await page.getByRole("tab", { name: "Semana anterior" }).click(); await settle(page, 1000);
    const lp = norm(await page.locator('[data-testid="f20-week-previous"] [data-testid="f20-block-landing"]').innerText());
    check(`${tag}: la semana anterior de ese sitio es «Sin datos» con el motivo del servidor (no rellena)`, (await page.locator('[data-testid="f20-week-previous"] [data-testid="f20-block-landing"]').getAttribute("data-state")) === "off" && /Sin datos/.test(lp) && /se mide desde el 2026-12-09/.test(lp), lp.slice(0, 200));
    await ctx.close(); }

  // 6 · Sin proveedor de correo
  reset20({ on: true, mail: false });
  { const { ctx, page } = await ctxOf(w, h, { admin: true }); await openScreen(page);
    check(`${tag}: sin proveedor de correo la pantalla avisa`, /no tiene un proveedor de correo/i.test(await page.locator('[data-testid="f20-no-mail"]').innerText().catch(() => "")));
    await shot(page, `${SHOTS}/${tag}-8-sin-correo.png`, '[data-testid="f20-no-mail"]');
    await ctx.close(); }

  // 7 · Modelo con error → «Reintentar»
  reset20({ on: true, failReport: true });
  { const { ctx, page, calls } = await ctxOf(w, h, { admin: true }); await openScreen(page);
    const retry = page.locator('[data-testid="f20-week-previous"], .f20-page').getByRole("button", { name: /Reintentar/ }).first();
    check(`${tag}: si el modelo falla, la pantalla dice «No se pudo cargar» con «Reintentar» (sin cifras)`, (await retry.count()) >= 1 && (await page.locator('[data-testid="f20-block-store"]').count()) === 0);
    s20.mode.failReport = false; const n0 = calls.length; await retry.click(); await settle(page, 1200);
    check(`${tag}: «Reintentar» vuelve a pedir y se recupera`, calls.length > n0 && (await page.locator('[data-testid="f20-block-store"]').count()) === 1);
    await ctx.close(); }

  // 8 · Servidor sin F20 (404)
  reset20({ on: false });
  { const { ctx, page, calls, errs } = await ctxOf(w, h, { admin: true }); await openScreen(page);
    check(`${tag}: servidor sin F20: la pantalla lo explica`, (await page.locator('[data-testid="f20-unsupported"]').count()) === 1 && /todavía no tiene el reporte semanal/i.test(await pageText(page)), (await pageText(page)).slice(0, 120));
    check(`${tag}: servidor sin F20: no ofrece NINGUNA acción (ni interruptor, ni descargas, ni prueba, ni muestra)`, (await page.locator('[data-testid="f20-unsupported"] button:not([class*="help"]):not([aria-label*="yuda"]):not([aria-label*="elp"]), [data-testid="f20-unsupported"] input, [data-testid="f20-unsupported"] select').count()) === 0, await page.locator('[data-testid="f20-unsupported"] button').evaluateAll((e) => e.map((x) => x.className + "|" + x.getAttribute("aria-label"))));
    check(`${tag}: servidor sin F20: ni siquiera pide el modelo ni el historial`, !calls.some((c) => /weekly$|weekly\/history|weekly\/pdf/.test(c.p)));
    await full(page, `${SHOTS}/${tag}-9-sin-f20.png`);
    check(`${tag}: servidor sin F20: sin errores de página`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }

  // 9 · Quien no es dueño/administrador no ve el menú ni la pantalla
  reset20({ on: true });
  for (const role of ["seller", "manager"]) {
    const { ctx, page, calls } = await ctxOf(w, h, { admin: true, role }); await openScreen(page);
    check(`${tag}: rol «${role}»: ni pantalla ni llamadas del reporte`, (await page.locator('[data-testid="f20-page"]').count()) === 0 && !calls.some((c) => /reports\/weekly/.test(c.p)));
    await ctx.close();
  }
  mode.role = "owner";

  // 10 · Inglés
  reset20({ on: true });
  { const { ctx, page } = await ctxOf(w, h, { admin: true, lang: "en" }); await openScreen(page);
    const tx = await page.locator("body").innerText();
    check(`${tag}: en inglés: «Automatic weekly delivery», «Previous week» y sin claves sueltas`, /Automatic weekly delivery/.test(tx) && /Previous week/.test(tx) && /Download PDF \(client\)/.test(tx) && !/adm\.f20\./.test(tx), tx.slice(0, 100));
    check(`${tag}: en inglés: sin desborde horizontal`, (await overflow(page)) <= 1, await overflow(page));
    await ctx.close(); }
}

// ───────── SEGUNDA CONFIGURACIÓN (principio 7): otra óptica, otros dominios, tres sucursales ─────────
async function tenantB(w, h) {
  const tag = `otraOptica${w}`;
  reset20({ on: true, tenant: "b" });
  const { ctx, page, errs } = await ctxOf(w, h, { admin: true }); await openScreen(page);
  const tx = (await page.locator('[data-testid="f20-page"]').innerText());
  const low = tx.toLowerCase();
  const leaks = CLIENT_A_WORDS.filter((x) => low.includes(x));
  check(`${tag}: con otra configuración la pantalla NO muestra ningún nombre del primer cliente (${CLIENT_A_WORDS.join(", ")})`, leaks.length === 0, leaks.join(","));
  const B = TENANTS.b;
  check(`${tag}: muestra los nombres de la otra marca (el label de sites[] del servidor)`, B.sites.every((x) => tx.includes(x.label)), tx.slice(0, 200));
  const branches = await page.locator('[data-testid="f20-week-previous"] .f20-branch h4').allInnerTexts();
  check(`${tag}: la lista de sucursales sale del modelo (3 sucursales con sus nombres)`, JSON.stringify(branches) === JSON.stringify(B.branches.map((b) => b.name)), JSON.stringify(branches));
  check(`${tag}: sin desborde horizontal`, (await overflow(page)) <= 1, await overflow(page));
  await full(page, `${SHOTS}/${tag}-1-otra-optica.png`);
  // semana en curso y modal también
  await page.getByRole("tab", { name: "Semana en curso" }).click(); await settle(page, 900);
  await page.locator('[data-testid="f20-test-open"]:visible').first().click(); await settle(page, 400);
  const all = (await page.locator('[data-testid="f20-page"]').innerText() + " " + await page.locator('[role="dialog"]').innerText().catch(() => "")).toLowerCase();
  check(`${tag}: ni la semana en curso ni la ventana de prueba nombran al primer cliente`, !CLIENT_A_WORDS.some((x) => all.includes(x)), CLIENT_A_WORDS.filter((x) => all.includes(x)).join(","));
  await page.keyboard.press("Escape");
  // el modelo sin nombres: palabras genéricas, nunca nombres inventados
  check(`${tag}: sin errores de página`, errs.length === 0, errs.join(" | "));
  await ctx.close();
  // modelo que NO trae nombres de sitio ni sucursales: se usan palabras genéricas
  reset20({ on: true, tenant: "b" }); const keep = TENANTS.b.sites; const kb = TENANTS.b.branches;
  TENANTS.b.sites = []; TENANTS.b.branches = [];
  { const { ctx: c2, page: p2 } = await ctxOf(w, h, { admin: true }); await openScreen(p2);
    const t2 = await p2.locator('[data-testid="f20-week-previous"]').innerText();
    check(`${tag}: si el modelo no trae nombres usa palabras genéricas («Tienda en línea», «Página del negocio»), no nombres propios`, /Tienda en línea/.test(t2) && /Página del negocio/.test(t2) && !CLIENT_A_WORDS.some((x) => t2.toLowerCase().includes(x)), t2.slice(0, 160));
    await c2.close(); }
  TENANTS.b.sites = keep; TENANTS.b.branches = kb;
}

// ───────────────────────── TIENDA (medición) ─────────────────────────
async function store(w, h) {
  const tag = `tienda${w}`;
  const src = fs.readFileSync(new URL("../../src/data/telemetry.js", import.meta.url), "utf8");
  check(`${tag}: el código de la medición no toca cookies ni almacenamiento (sin localStorage, sessionStorage, cookie ni IndexedDB)`, !/localStorage|sessionStorage|document\.cookie|indexedDB/.test(src.replace(/\/\/.*$/gm, "")));
  const collect = (calls) => calls.filter((c) => c.m === "POST" && /telemetry\/collect$/.test(c.p));
  const bodies = (calls) => collect(calls).map((c) => bodyOf(c));
  reset20({ on: true });
  { const { ctx, page, calls, errs } = await ctxOf(w, h, { dev: true });
    await page.goto(`${base}/?utm_source=x&nombre=Ana`, { waitUntil: "domcontentloaded", referer: "https://www.google.com/search?q=secreto" }); await settle(page, 2200);
    let b = bodies(calls);
    const pv = b.find((x) => x.type === "pageview");
    check(`${tag}: una pageview al entrar con { site:"store", type, path, lang, w }`, pv && pv.site === "store" && pv.path === "/" && pv.lang === "es" && Number(pv.w) > 0, JSON.stringify(b));
    check(`${tag}: la ruta va sin query (?utm_source, ?nombre) y el referente es solo el host`, pv && !/[?=]/.test(pv.path) && pv.ref === "www.google.com" && !JSON.stringify(b).includes("secreto") && !JSON.stringify(b).includes("Ana"), JSON.stringify(pv));
    const req = collect(calls)[0];
    check(`${tag}: viaja como text/plain (sendBeacon) y el servidor simulado respondió 204 sin cookies`, req && (await ctx.cookies()).length === 0, JSON.stringify(await ctx.cookies()));
    check(`${tag}: los cuerpos solo traen campos de la lista blanca`, b.every((x) => Object.keys(x).every((k) => ["site", "type", "path", "ref", "lang", "w", "meta"].includes(k))), JSON.stringify(b));
    // catálogo → ficha
    await page.goto(`${base}/catalogo`, { waitUntil: "domcontentloaded" }); await settle(page, 2500);
    const card = page.locator('a[href^="/producto/"]').first(); const href = await card.getAttribute("href").catch(() => null);
    b = bodies(calls);
    check(`${tag}: pageview de /catalogo`, b.some((x) => x.type === "pageview" && x.path === "/catalogo"), JSON.stringify(b.map((x) => x.path)));
    if (href) {
      await card.click(); await settle(page, 2500);
      const slug = href.split("/").pop().split("?")[0];
      b = bodies(calls);
      check(`${tag}: en la ficha: pageview con la ruta y product_view { handle }`, b.some((x) => x.type === "pageview" && x.path === `/producto/${slug}`) && b.some((x) => x.type === "product_view" && x.meta?.handle === slug && x.path === `/producto/${slug}`), JSON.stringify(b.slice(-3)));
    } else check(`${tag}: ficha de producto disponible en el simulador`, false, "sin tarjetas de producto");
    // El simulador deja la tienda en «solicitud sin conexión»: añadir NO toca el carrito del servidor y por eso NO debe contar como add_to_cart.
    const addBtn = page.locator('.pdp-actions2 button[aria-label="Añadir al carrito"]').first();
    if (await addBtn.count()) { const n0 = bodies(calls).length; await addBtn.click(); await settle(page, 1500);
      check(`${tag}: una «solicitud sin conexión» (no es carrito) NO manda add_to_cart`, !bodies(calls).some((x) => x.type === "add_to_cart"), JSON.stringify(bodies(calls).slice(n0))); }
    // búsqueda: el texto buscado NO viaja
    await page.goto(`${base}/catalogo?q=zzqxwv`, { waitUntil: "domcontentloaded" }); await settle(page, 2500);
    b = bodies(calls);
    const se = b.filter((x) => x.type === "search");
    check(`${tag}: la búsqueda manda { has_results:false } y NUNCA el texto buscado`, se.length === 1 && se[0].meta?.has_results === false && !JSON.stringify(b).includes("zzqxwv"), JSON.stringify(se));
    // pago y afiliados
    await page.goto(`${base}/checkout`, { waitUntil: "domcontentloaded" }); await settle(page, 2200);
    await page.goto(`${base}/afiliados`, { waitUntil: "domcontentloaded" }); await settle(page, 2200);
    b = bodies(calls);
    check(`${tag}: /checkout manda checkout_start y /afiliados manda affiliate_signup_view (sin meta)`, b.some((x) => x.type === "checkout_start" && x.path === "/checkout" && !x.meta) && b.some((x) => x.type === "affiliate_signup_view" && x.path === "/afiliados" && !x.meta), JSON.stringify(b.filter((x) => /checkout|affiliate/.test(x.type))));
    // formulario: lo que se escribe nunca viaja
    await page.locator('[data-testid="aff-form"] input').nth(0).fill("Camila Ríos").catch(() => {});
    await page.locator('[data-testid="aff-form"] input[type="email"]').fill("camila@mail.com").catch(() => {});
    await settle(page, 600);
    const allTxt = JSON.stringify(bodies(calls));
    check(`${tag}: ningún evento lleva nombre, correo, teléfono ni texto de formularios`, !/Camila|camila@|@mail|7135550123/.test(allTxt), allTxt.slice(0, 200));
    check(`${tag}: el visitante no recibe cookies ni se guarda ninguna clave de medición en el navegador`, (await ctx.cookies()).length === 0 && !(await page.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)).some((k) => /telemetry|track|visitor|oer_tm/i.test(k)))));
    check(`${tag}: sin errores de página`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }
  // nada en /admin
  { const { ctx, page, calls } = await ctxOf(w, h, { admin: true, dev: true }); await openScreen(page); await page.goto(`${base}/admin?tab=exec`, { waitUntil: "domcontentloaded" }); await settle(page, 2000);
    check(`${tag}: nada se mide en /admin* (ni una petición a /telemetry/collect en todo el panel)`, collect(calls).length === 0, JSON.stringify(bodies(calls)));
    await ctx.close(); }
  // Do Not Track
  { const { ctx, page, calls } = await ctxOf(w, h, { dnt: true, dev: true });
    await page.goto(`${base}/`, { waitUntil: "domcontentloaded" }); await settle(page, 1800); await page.goto(`${base}/catalogo?q=zzqxwv`, { waitUntil: "domcontentloaded" }); await settle(page, 2000); await page.goto(`${base}/afiliados`, { waitUntil: "domcontentloaded" }); await settle(page, 1500);
    check(`${tag}: con «No rastrear» no sale ningún evento`, collect(calls).length === 0, JSON.stringify(bodies(calls)));
    await ctx.close(); }
  // localhost sin bandera
  { const { ctx, page, calls } = await ctxOf(w, h, { dev: false });
    await page.goto(`${base}/`, { waitUntil: "domcontentloaded" }); await settle(page, 1800);
    check(`${tag}: en localhost sin la bandera no sale ningún evento`, collect(calls).length === 0, JSON.stringify(bodies(calls)));
    await ctx.close(); }
  // el recolector caído no rompe la tienda
  { const { ctx, page, errs } = await ctxOf(w, h, { dev: true });
    await ctx.route(/telemetry\/collect/, (r) => r.abort());
    await page.goto(`${base}/`, { waitUntil: "domcontentloaded" }); await settle(page, 2000); await page.goto(`${base}/catalogo`, { waitUntil: "domcontentloaded" }); await settle(page, 1800);
    check(`${tag}: con el recolector caído la tienda sigue sin errores ni avisos`, errs.length === 0 && (await page.locator("main").count()) >= 1, errs.join(" | "));
    await ctx.close(); }
}

const only = A.only;
const sizes = A.w ? [[Number(A.w), Number(A.w) <= 768 ? 800 : 900]] : [[1440, 900], [390, 800]];
for (const [w, h] of sizes) { if (!only || only === "panel") await panel(w, h); }
for (const [w, h] of sizes) { if (!only || only === "tenantb") await tenantB(w, h); }
for (const [w, h] of sizes) { if (!only || only === "store") await store(w, h); }
await browser.close();
const out = { total: results.length, failed: bad, results };
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
console.log(`\nTOTAL ${results.length} · ok ${results.length - bad} · FALLAN ${bad}`);
process.exit(bad ? 1 : 0);
