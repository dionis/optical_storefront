// F19 · Comprobación de extremo a extremo de «Pagos automáticos a afiliadas» (tienda + panel del dueño), contra el simulador routes19.mjs.
// Uso: PORT=5941 SHOTS=/ruta/capturas OUT=/ruta/resultado.json node f19-pagos.mjs [only=panel|store]
// Imprime una línea por comprobación (ok/FALLA) y un total. Sin servidores reales: todo /medusa/ lo contesta el simulador y Stripe es una página de mentira.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import fs from "node:fs";
import { install, respond } from "./mockf1.mjs";
import { s9, resetS9 } from "./routes18.mjs";
import { s19, reset19, ONLINE } from "./routes19.mjs";
const A = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const port = process.env.PORT || 5941, base = `http://127.0.0.1:${port}`;
const SHOTS = process.env.SHOTS || "/tmp/f19shots"; fs.mkdirSync(SHOTS, { recursive: true });
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const results = []; let bad = 0;
const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 300) }); if (!ok) bad += 1; console.log(`${ok ? "ok   " : "FALLA"} ${name}${detail && !ok ? "  → " + String(detail).slice(0, 300) : ""}`); };
const browser = await chromium.launch();
const num = (s) => Number(String(s).replace(/[^0-9.\-]/g, ""));
const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
const STRIPE_STUB = `<!doctype html><title>Stripe de mentira</title><body><h1 id="fake-stripe">Stripe (simulado)</h1><a id="back" href="/promotor?stripe=return">Volver</a></body>`;

async function ctxOf(w, h, { admin = false, lang = "es", store = "all" } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: lang === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago", hasTouch: w <= 768 });
  const calls = [];
  await install(ctx, { delay: 10, respondFn: respond, calls });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  const visited = [];
  await ctx.route(/^https:\/\/connect\.stripe\.com\//, (r) => { visited.push(r.request().url()); return r.fulfill({ status: 200, contentType: "text/html", body: STRIPE_STUB }); });
  await ctx.addInitScript(([s, adm, lg, st]) => {
    localStorage.setItem("oer_lang", lg);
    if (adm) { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("adm_period", JSON.stringify({ period: "month", explicit: true })); if (st !== "all") localStorage.setItem("adm_active_store", st); const o = {}; for (const k of ["u_owner", "u_1"]) o[k] = "2026-12-07"; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); }
  }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 }), admin, lang, store]);
  const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|favicon|net::ERR/.test(m.text())) errs.push("console: " + m.text().slice(0, 160)); });
  await page.clock.setFixedTime(new Date("2026-12-07T18:00:00-06:00"));
  return { ctx, page, calls, errs, visited };
}
const lastCall = (calls, m, re) => [...calls].reverse().find((c) => c.m === m && re.test(c.p));
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const settle = (page, ms = 900) => page.waitForTimeout(ms);
const shot = async (page, file, target = "") => { try { if (target) await page.locator(target).first().scrollIntoViewIfNeeded(); else await page.evaluate(() => (document.scrollingElement || document.documentElement).scrollTo(0, 0)); await page.waitForTimeout(250); } catch { /* */ } await page.screenshot({ path: file, fullPage: false }); };
const full = (page, file) => page.screenshot({ path: file, fullPage: true });
const bodyOf = (c) => { try { return JSON.parse(c?.body || "{}"); } catch { return {}; } };
const noMoneyKeys = (b) => !Object.keys(b).some((k) => /amount|total|cents|price|iban|routing|account_number/i.test(k));

// ───────────────────────── TIENDA ─────────────────────────
async function store(w, h) {
  const tag = `tienda${w}`;
  resetS9(); reset19({ on: true });
  // /afiliados con la pregunta «¿Cómo quieres cobrar?»
  const fillBase = async (page, name, email) => {
    await page.locator('[data-testid="aff-form"] input').nth(0).fill(name);
    await page.locator('[data-testid="aff-form"] input[type="email"]').fill(email);
    await page.locator('[data-testid="aff-form"] input[type="tel"]').fill("7135550123");
    await page.locator('[data-testid="aff-form"] input[autocomplete="new-password"]').fill("MiClaveNueva#2026");
    await page.locator('[data-testid="aff-form"] input[type="checkbox"]').check();
  };
  for (const kind of ["monthly", "weekly", "threshold", "low"]) {
    const { ctx, page, calls, errs } = await ctxOf(w, h);
    await page.goto(`${base}/afiliados`, { waitUntil: "domcontentloaded" }); await settle(page, 1500);
    if (kind === "monthly") {
      check(`${tag}: /afiliados muestra «¿Cómo quieres cobrar?» con 3 opciones`, (await page.locator('[data-testid="aff-how-paid"] [data-testid^="pp-"]:is(label)').count()) === 3 && /cobrar/i.test(await page.locator('[data-testid="aff-how-paid"]').innerText()), await page.locator('[data-testid="aff-how-paid"]').innerText().catch(() => "sin sección"));
      const t = await page.locator('[data-testid="aff-how-paid"]').innerText();
      check(`${tag}: dice que los pagos llegan por Stripe y que se conecta tras aprobar`, /Stripe/.test(t) && /aprob/i.test(t), norm(t).slice(0, 200));
      check(`${tag}: /afiliados NO pide datos bancarios (sin cuenta, ruta ni IBAN)`, (await page.locator('[data-testid="aff-form"]').innerText()).search(/IBAN|routing|n[uú]mero de cuenta|CLABE|SWIFT/i) < 0 && (await page.locator('[data-testid="aff-form"] select option[value="bank_transfer"]').count()) === 0);
      check(`${tag}: sin desborde horizontal`, (await overflow(page)) <= 1, await overflow(page));
      await full(page, `${SHOTS}/${tag}-1-afiliados.png`);
    }
    await fillBase(page, "Camila Ríos", `camila-${kind}@mail.com`);
    if (kind === "monthly") await page.locator('[data-testid="pp-day"]').selectOption("12");
    if (kind === "weekly") { await page.locator('[data-testid="pp-weekly"] input').check(); await page.locator('[data-testid="pp-weekday"]').selectOption("3"); }
    if (kind === "threshold" || kind === "low") {
      await page.locator('label[data-testid="pp-threshold"] input[type="radio"]').check();
      await page.locator('input[data-testid="pp-threshold"]').fill(kind === "low" ? "10" : "40");
      const lim = await page.locator('[data-testid="pp-limits"]').innerText().catch(() => "");
      if (kind === "threshold") check(`${tag}: «Cuando junte» enseña el mínimo y el máximo que dice el servidor`, /25/.test(lim) && /500/.test(lim), lim);
    }
    await page.locator('[data-testid="aff-form"] button.aff-submit').click(); await settle(page, 1200);
    const ap = lastCall(calls, "POST", /affiliates\/apply$/); const b = bodyOf(ap);
    if (kind === "low") {
      check(`${tag}: un umbral menor al mínimo del servidor no se envía`, !ap);
      await shot(page, `${SHOTS}/${tag}-2-umbral-bajo.png`, '[data-testid="aff-how-paid"]');
    } else {
      const want = kind === "monthly" ? { schedule: "monthly", day: 12 } : kind === "weekly" ? { schedule: "weekly", weekday: 3 } : { schedule: "threshold", threshold_cents: 4000 };
      check(`${tag}: ${kind}: payout_pref viaja con el cuerpo correcto`, ap && JSON.stringify(b.payout_pref) === JSON.stringify(want), JSON.stringify(b.payout_pref));
      check(`${tag}: ${kind}: el registro no manda importes ni datos bancarios`, ap && noMoneyKeys(b) && !b.payout?.account && noMoneyKeys(b.payout_pref || {}) === (kind === "threshold" ? false : true), Object.keys(b).join(","));
    }
    check(`${tag}: ${kind}: sin errores de página`, errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
  // Servidor anterior a F19: sin la pregunta (no ofrece algo que el servidor ignoraría).
  { reset19({ on: false }); const { ctx, page, calls } = await ctxOf(w, h); await page.goto(`${base}/afiliados`, { waitUntil: "domcontentloaded" }); await settle(page, 1500);
    check(`${tag}: servidor sin F19: /afiliados no ofrece «¿Cómo quieres cobrar?»`, (await page.locator('[data-testid="aff-how-paid"]').count()) === 0 && (await page.locator('[data-testid="aff-form"]').count()) === 1);
    await ctx.close(); reset19({ on: true }); }

  // /promotor · Mis pagos
  s19.payouts.push({ id: "po_f1", seller_id: "sl_1", amount_cents: 2200, status: "failed", failure_reason: "account_restricted", trigger: "auto", cycle: "2026-12", attempts: 1, failed_at: "2026-12-06T09:00:00Z", created_at: "2026-12-06T09:00:00Z", orders: [["o20", 1070, "2026-11-20", 2200]] });
  for (const st of ["none", "pending", "ready"]) {
    s19.mode.stripeState = st;
    const { ctx, page, calls, errs, visited } = await ctxOf(w, h);
    await page.goto(`${base}/promotor?t=tok_sl_1`, { waitUntil: "domcontentloaded" }); await settle(page, 1800);
    const card = page.locator('[data-testid="pd-mypayouts"]');
    const step = await card.getAttribute("data-step").catch(() => null);
    check(`${tag}: Mis pagos (${st}): paso ${st === "none" ? 0 : st === "pending" ? 1 : 2}`, step === String(st === "none" ? 0 : st === "pending" ? 1 : 2), step);
    const btn = norm(await page.locator('[data-testid="mp-stripe-btn"]').innerText().catch(() => ""));
    check(`${tag}: Mis pagos (${st}): botón «${st === "none" ? "Conectar con Stripe" : st === "pending" ? "Terminar de conectar" : "Ver mis depósitos en Stripe"}»`, new RegExp(st === "none" ? "Conectar con Stripe" : st === "pending" ? "Terminar de conectar" : "Ver mis dep", "i").test(btn), btn);
    const nxt = norm(await page.locator('[data-testid="mp-next"]').innerText().catch(() => ""));
    if (st === "ready") check(`${tag}: Mis pagos (listo): próximo pago con fecha`, /15|dic/i.test(nxt), nxt);
    else check(`${tag}: Mis pagos (${st}): próximo pago dice el MOTIVO (no una fecha inventada)`, (await page.locator('[data-testid="mp-next-reason"]').count()) === 1 && !/15 de dic|2026-12-15/i.test(nxt), nxt);
    check(`${tag}: Mis pagos (${st}): disponible $78.15 (lo dice el servidor)`, /78[.,]15/.test(norm(await page.locator('[data-testid="mp-available"]').innerText().catch(() => ""))));
    const rows = page.locator('[data-testid="mp-pay-row"]');
    const states = await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-status")));
    check(`${tag}: historial: Pagado, En proceso y No se pudo pagar con su propio estado`, states.includes("paid") && states.includes("processing") && states.includes("failed"), states.join(","));
    const failedRow = rows.filter({ has: page.locator('[data-status="failed"], .failed') }).first();
    const failTxt = norm(await page.locator('[data-testid="mp-pay-row"][data-status="failed"]').first().innerText().catch(() => ""));
    check(`${tag}: un pago fallido nunca se ve como pagado y trae el motivo en palabras llanas`, failTxt && !/\bPagado\b/i.test(failTxt) && /restring|cuenta/i.test(failTxt) && (await page.locator('[data-testid="mp-fail-reason"]').count()) === 1, failTxt);
    const allText = await page.locator("body").innerText();
    check(`${tag}: /promotor no pide ni muestra datos bancarios`, allText.search(/IBAN|routing number|n[uú]mero de ruta|n[uú]mero de cuenta bancaria/i) < 0 && (await page.locator('[data-testid="pd-mypayouts"] input[type="text"]:not([data-testid="pp-threshold"])').count()) === 0);
    check(`${tag}: sin desborde horizontal`, (await overflow(page)) <= 1, await overflow(page));
    await full(page, `${SHOTS}/${tag}-3-mis-pagos-${st}.png`);
    if (st === "none") {
      // Conectar: POST con el token, y se sale a Stripe (página de mentira)
      await page.locator('[data-testid="mp-stripe-btn"]').click(); await settle(page, 1500);
      const cc = lastCall(calls, "POST", /promoter\/stripe\/connect/);
      check(`${tag}: «Conectar con Stripe» llama al servidor con el token y sale a connect.stripe.com`, cc && /token=tok_sl_1/.test(cc.q) && /connect\.stripe\.com/.test(page.url()) && noMoneyKeys(bodyOf(cc)), `${cc?.q} → ${page.url()}`);
      // Volver de Stripe: consulta el estado
      s19.mode.stripeState = "ready";
      await page.goto(`${base}/promotor?stripe=return`, { waitUntil: "domcontentloaded" }); await settle(page, 2000);
      check(`${tag}: al volver de Stripe (?stripe=return) consulta el estado y muestra «lista»`, !!lastCall(calls, "GET", /promoter\/stripe\/status/) && (await page.locator('[data-testid="pd-mypayouts"]').getAttribute("data-step")) === "2", await page.locator('[data-testid="pd-mypayouts"]').getAttribute("data-step").catch(() => "sin tarjeta"));
      check(`${tag}: la dirección queda limpia (sin ?stripe=)`, !/stripe=/.test(page.url()), page.url());
      await shot(page, `${SHOTS}/${tag}-4-volver-de-stripe.png`, '[data-testid="pd-mypayouts"]');
    }
    if (st === "ready") {
      // preferencia editable
      await page.locator('[data-testid="mp-pref"] [data-testid="pp-weekly"] input').check();
      await page.locator('[data-testid="mp-pref"] [data-testid="pp-weekday"]').selectOption("5");
      await page.locator('[data-testid="mp-pref-save"]').click(); await settle(page, 900);
      const pc = lastCall(calls, "PATCH", /promoter\/payout-pref/); const pb = bodyOf(pc);
      check(`${tag}: guardar la preferencia manda PATCH con el cuerpo correcto`, pc && /token=tok_sl_1/.test(pc.q) && JSON.stringify(pb.payout_pref || pb) === JSON.stringify({ schedule: "weekly", weekday: 5 }) && noMoneyKeys(pb.payout_pref || pb), JSON.stringify(pb));
      check(`${tag}: el servidor simulado quedó con la preferencia`, s19.seller.sl_1.pref?.schedule === "weekly" && s19.seller.sl_1.pref?.weekday === 5);
      await page.locator('[data-testid="mp-stripe-btn"]').click(); await settle(page, 1200);
      check(`${tag}: «Ver mis depósitos en Stripe» abre el panel de Stripe`, visited.some((u) => /express\/acct_test\/dashboard/.test(u)), visited.join(","));
    }
    check(`${tag}: Mis pagos (${st}): sin errores de página`, errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
  // Un depósito rechazado por el banco
  { s19.mode.stripeState = "ready"; const { ctx, page } = await ctxOf(w, h); await page.goto(`${base}/promotor?t=tok_sl_1`, { waitUntil: "domcontentloaded" }); await settle(page, 1500);
    check(`${tag}: una cuenta lista sin aviso del banco no muestra la alerta de depósito`, (await page.locator('[data-testid="mp-bankfailed"]').count()) === 0); await ctx.close(); }
  // Servidor sin F19: la tarjeta antigua de pagos, sin «Mis pagos»
  { reset19({ on: false }); const { ctx, page, errs } = await ctxOf(w, h); await page.goto(`${base}/promotor?t=tok_sl_1`, { waitUntil: "domcontentloaded" }); await settle(page, 1800);
    check(`${tag}: servidor sin F19: /promotor abre, sin «Mis pagos» ni botón de Stripe`, (await page.locator('[data-testid="pd-page"]').count()) === 1 && (await page.locator('[data-testid="pd-mypayouts"]').count()) === 0 && (await page.locator('[data-testid="mp-stripe-btn"]').count()) === 0 && errs.length === 0, errs.join(" | "));
    await full(page, `${SHOTS}/${tag}-5-sin-f19.png`); await ctx.close(); reset19({ on: true }); }
}

// ───────────────────────── PANEL ─────────────────────────
const openRefs = async (page, sub = "") => { await page.goto(`${base}/admin?tab=referrals${sub ? "&sub=" + sub : ""}`, { waitUntil: "domcontentloaded" }); await settle(page, 2300); };
const dialogBtn = (page, name) => page.locator('[role="dialog"], [role="alertdialog"]').last().getByRole("button", { name });

async function panel(w, h) {
  const tag = `panel${w}`;
  // 1 · Stripe no configurado
  { reset19({ on: true, stripe: "none", webhook: false }); resetS9();
    const { ctx, page, errs } = await ctxOf(w, h, { admin: true }); await openRefs(page);
    const card = page.locator('[data-testid="auto-payouts-card"]');
    check(`${tag}: tarjeta «Pagos automáticos» visible`, (await card.count()) === 1 && /Pagos autom/i.test(await card.innerText()));
    check(`${tag}: Stripe no configurado: lo dice y el interruptor está apagado y deshabilitado`, (await page.locator('[data-testid="stripe-state"]').getAttribute("data-configured")) === "0" && /no configurado/i.test(await page.locator('[data-testid="stripe-state"]').innerText()) && (await page.locator('[data-testid="set-auto-payouts"] input').isDisabled()), await page.locator('[data-testid="stripe-state"]').innerText());
    check(`${tag}: …y explica por qué no se puede encender`, /Stripe/.test(await page.locator('[data-testid="auto-hint"]').innerText()) && /configurad/i.test(await page.locator('[data-testid="auto-hint"]').innerText()));
    const tabs = await page.locator('[role="tab"]').allTextContents();
    check(`${tag}: hay una pestaña «Pagos»`, tabs.some((t) => /^Pagos/.test(t.trim())), tabs.join(" / "));
    check(`${tag}: sin desborde horizontal`, (await overflow(page)) <= 1, await overflow(page));
    await shot(page, `${SHOTS}/${tag}-1-stripe-no-configurado.png`, '[data-testid="auto-payouts-card"]');
    await page.locator('[role="tab"]', { hasText: /^Pagos/ }).click(); await settle(page, 1200);
    check(`${tag}: con Stripe sin configurar «Pagar ahora» está apagado y dice por qué`, (await page.locator('[data-testid="pay-now"]').isDisabled()) && (await page.locator('[data-testid="pay-now-why"]').count()) === 1);
    check(`${tag}: sin errores de página`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }

  // 2 · Modo de prueba: interruptor, reglas, Próxima corrida
  { reset19({ on: true, stripe: "test", webhook: true }); resetS9();
    const { ctx, page, calls, errs } = await ctxOf(w, h, { admin: true }); await openRefs(page);
    check(`${tag}: Stripe en modo de prueba y webhook activo`, /prueba/i.test(await page.locator('[data-testid="stripe-state"]').innerText()) && /Webhook activo/i.test(await page.locator('[data-testid="stripe-state"]').innerText()), await page.locator('[data-testid="stripe-state"]').innerText());
    check(`${tag}: el interruptor está habilitado y apagado de serie`, !(await page.locator('[data-testid="set-auto-payouts"] input').isDisabled()) && !(await page.locator('[data-testid="set-auto-payouts"] input').isChecked()));
    await page.locator('[data-testid="set-auto-payouts"]').click();
    check(`${tag}: el interruptor cambia en el mismo fotograma (respuesta inmediata)`, await page.locator('[data-testid="set-auto-payouts"] input').isChecked());
    await settle(page, 900);
    check(`${tag}: encender manda PATCH { auto_payouts_enabled: true } y nada más`, JSON.stringify(bodyOf(lastCall(calls, "PATCH", /referrals\/settings/))) === JSON.stringify({ auto_payouts_enabled: true }) && s19.settings.auto_payouts_enabled === true, JSON.stringify(bodyOf(lastCall(calls, "PATCH", /referrals\/settings/))));
    await page.locator('[data-testid="pay-hold"]').fill("14"); await page.locator('[data-testid="pay-min"]').fill("30"); await page.locator('[data-testid="pay-maxPayout"]').fill("400"); await page.locator('[data-testid="pay-maxDay"]').fill("1500");
    await page.locator('[data-testid="pay-emails"]').fill("a@b.com, c@d.com");
    await page.locator('[data-testid="pay-save"]').click(); await settle(page, 900);
    const sb = bodyOf(lastCall(calls, "PATCH", /referrals\/settings/));
    check(`${tag}: guardar las reglas manda días, mínimo y topes en centavos y los correos`, sb.payout_hold_days === 14 && sb.payout_min_cents === 3000 && sb.max_per_payout_cents === 40000 && sb.max_per_day_cents === 150000 && sb.payout_notify_emails === "a@b.com, c@d.com", JSON.stringify(sb));
    await page.locator('[data-testid="pay-maxPayout"]').fill("10"); await settle(page, 200);
    check(`${tag}: un tope por pago menor que el mínimo se rechaza antes de enviar`, await page.locator('[data-testid="pay-save"]').isDisabled() && (await page.locator('[data-testid="auto-payouts-card"] [role="alert"]').count()) >= 1);
    await page.locator('[data-testid="pay-maxPayout"]').fill("400");
    await page.locator('[data-testid="pay-emails"]').fill("no-es-un-correo"); await settle(page, 200);
    check(`${tag}: un correo inválido se rechaza`, await page.locator('[data-testid="pay-save"]').isDisabled());
    await shot(page, `${SHOTS}/${tag}-2-tarjeta.png`, '[data-testid="auto-payouts-card"]');
    await page.locator('[data-testid="pay-emails"]').fill("a@b.com");

    await page.locator('[role="tab"]', { hasText: /^Pagos/ }).click(); await settle(page, 1300);
    const pRows = await page.locator('[data-testid="preview-pay-row"]').count();
    check(`${tag}: Próxima corrida: 2 afiliadas a pagar`, pRows === 2, pRows);
    const totTxt = await page.locator('[data-testid="preview-total"]').innerText();
    check(`${tag}: el total es el del servidor ($77.00) y las filas suman el total al centavo`, /77[.,]00/.test(totTxt) && (await page.locator('[data-testid="preview-pay-row"] td:nth-child(2)').allInnerTexts()).reduce((a, x) => a + num(x), 0) === 77, totTxt);
    const sk = norm(await page.locator('[data-testid="preview-skipped"]').innerText());
    check(`${tag}: a quién no se paga y por qué (inactiva, sin conectar, bajo el mínimo)`, (await page.locator('[data-testid="preview-skip-row"]').count()) === 3 && /inactiva/i.test(sk) && /Stripe/.test(sk) && /m[ií]nimo/i.test(sk), sk.slice(0, 260));
    check(`${tag}: sin desborde horizontal (pestaña Pagos)`, (await overflow(page)) <= 1, await overflow(page));
    await shot(page, `${SHOTS}/${tag}-3-proxima-corrida.png`, '[data-testid="next-run"]');

    // Pagar ahora: cancelar no paga; confirmar sí, sin importes
    await page.locator('[data-testid="pay-now"]').click(); await settle(page, 500);
    const cb = norm(await page.locator('[data-testid="run-confirm-body"]').innerText());
    check(`${tag}: «Pagar ahora» pide confirmación con el total ($77.00) y las 2 afiliadas`, /77[.,]00/.test(cb) && /2 afiliadas/.test(cb) && (await page.locator('[data-testid="run-affiliate"]').count()) === 2 && /Amalia/.test(cb) && /Roberto/.test(cb), cb.slice(0, 220));
    await shot(page, `${SHOTS}/${tag}-4-confirmar-pago.png`);
    await page.locator('[data-testid="run-cancel"]').click(); await settle(page, 400);
    check(`${tag}: cancelar la confirmación no paga nada`, !calls.some((c) => c.m === "POST" && /payouts\/run/.test(c.p)));
    await page.locator('[data-testid="pay-now"]').click(); await settle(page, 400);
    await page.locator('[data-testid="run-confirm"]').click(); await settle(page, 1500);
    const rc = calls.filter((c) => c.m === "POST" && /payouts\/run/.test(c.p));
    const rb = bodyOf(rc[0]);
    check(`${tag}: confirmar llama a /payouts/run UNA vez con { seller_ids, confirm:true } y ningún importe`, rc.length === 1 && rb.confirm === true && JSON.stringify(rb.seller_ids) === JSON.stringify(["sl_1", "sl_2"]) && Object.keys(rb).every((k) => ["seller_ids", "confirm"].includes(k)), JSON.stringify(rb));
    check(`${tag}: tras pagar, la próxima corrida queda vacía y el historial trae los 2 pagos nuevos`, (await page.locator('[data-testid="preview-pay-row"]').count()) === 0 && (await page.locator('[data-testid="payout-row"][data-status="paid"]').count()) >= 3, `${await page.locator('[data-testid="preview-pay-row"]').count()} / ${await page.locator('[data-testid="payout-row"][data-status="paid"]').count()}`);
    check(`${tag}: sin errores de página (Próxima corrida)`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }

  // 3 · Historial: fallidos, detalle, reintento, pagado a mano, descartar
  { reset19({ on: true, stripe: "test" }); resetS9();
    const { ctx, page, calls, errs } = await ctxOf(w, h, { admin: true }); await openRefs(page, "payouts");
    check(`${tag}: la dirección ?sub=payouts abre la pestaña «Pagos»`, (await page.locator('[data-testid="payouts-tab"]').count()) === 1);
    const all = await page.locator('[data-testid="payout-row"]').evaluateAll((els) => els.map((e) => [e.getAttribute("data-id"), e.getAttribute("data-status")]));
    check(`${tag}: el historial trae los 5 pagos y cada uno con su estado`, all.length === 5 && all.find((x) => x[0] === "po_2")?.[1] === "failed" && all.find((x) => x[0] === "po_3")?.[1] === "processing" && all.find((x) => x[0] === "po_1")?.[1] === "paid", JSON.stringify(all));
    const rowTxt = async (id) => norm(await page.locator(`[data-testid="payout-row"][data-id="${id}"]`).innerText());
    const t2 = await rowTxt("po_2"), t3 = await rowTxt("po_3"), t4 = await rowTxt("po_4");
    check(`${tag}: un pago fallido NUNCA se ve como pagado y dice su motivo`, !/Pagado/.test(t2) && /Fallido/.test(t2) && /saldo/i.test(t2) && /Fallido/.test(t4) && /revirti/i.test(t4), `${t2} | ${t4}`);
    check(`${tag}: «En proceso» no se pinta como pagado`, /En proceso/.test(t3) && !/Pagado/.test(t3), t3);
    await page.locator('[data-testid="hist-status"]').selectOption("failed"); await settle(page, 900);
    check(`${tag}: el filtro por estado deja solo los 2 pagos fallidos (la lectura de status=failed ya estaba en caché)`, (await page.locator('[data-testid="payout-row"]').count()) === 2 && (await page.locator('[data-testid="payout-row"]:not([data-status="failed"])').count()) === 0);
    await page.locator('[data-testid="hist-status"]').selectOption(""); await page.locator('[data-testid="hist-from"]').fill("2026-12-04"); await settle(page, 900);
    check(`${tag}: el filtro por fechas manda from= y deja los de desde esa fecha`, /from=2026-12-04/.test(lastCall(calls, "GET", /referrals\/payouts$/)?.q || "") && (await page.locator('[data-testid="payout-row"]').count()) === 2, await page.locator('[data-testid="payout-row"]').count());
    await page.locator('[data-testid="hist-from"]').fill(""); await settle(page, 700);
    await shot(page, `${SHOTS}/${tag}-5-historial.png`, '[data-testid="payout-hist"]');
    // ventana de detalle
    await page.locator('[data-testid="payout-row"][data-id="po_4"] [data-testid="payout-open"]').click(); await settle(page, 700);
    const dlg = norm(await page.locator('[role="dialog"]').last().innerText());
    check(`${tag}: el detalle del pago fallido muestra sus compras y el total $30.00 (suma = importe)`, /o7/.test(dlg) && /o8/.test(dlg) && /30[.,]00/.test(dlg) && !/sin desglose/i.test(dlg), dlg.slice(0, 260));
    await shot(page, `${SHOTS}/${tag}-6-detalle.png`);
    await page.keyboard.press("Escape"); await settle(page, 400);
    // reintentar
    await page.locator('[data-testid="payout-row"][data-id="po_2"] [data-testid="payout-retry"]').click(); await settle(page, 500);
    check(`${tag}: «Reintentar» pide confirmación (no reintenta solo)`, !calls.some((c) => c.m === "POST" && /\/retry$/.test(c.p)) && (await dialogBtn(page, /Reintentar/).count()) >= 1);
    await dialogBtn(page, /^Reintentar$/).last().click(); await settle(page, 1300);
    const rt = lastCall(calls, "POST", /payouts\/po_2\/retry$/);
    check(`${tag}: confirmar manda el reintento sin cuerpo de importes y el pago queda Pagado`, rt && Object.keys(bodyOf(rt)).length === 0 && s19.payouts.find((x) => x.id === "po_2").status === "paid" && /Pagado/.test(await rowTxt("po_2")), await rowTxt("po_2"));
    // reintento que vuelve a fallar
    s19.payouts.find((x) => x.id === "po_4").attempts = 1; s19.mode.retryFails = true;
    await page.locator('[data-testid="payout-row"][data-id="po_4"] [data-testid="payout-retry"]').click(); await settle(page, 500);
    await dialogBtn(page, /^Reintentar$/).last().click(); await settle(page, 1300);
    check(`${tag}: si el reintento falla otra vez sigue «Fallido», nunca «Pagado»`, /Fallido/.test(await rowTxt("po_4")) && !/Pagado/.test(await rowTxt("po_4")), await rowTxt("po_4"));
    s19.mode.retryFails = false;
    // marcar pagado a mano
    await page.locator('[data-testid="payout-row"][data-id="po_4"] [data-testid="payout-hand"]').click(); await settle(page, 500);
    const hb = norm(await page.locator('[data-testid="hand-body"]').innerText());
    check(`${tag}: «Marcar pagado a mano» pide confirmación con el total ($30.00) y la afiliada`, /30[.,]00/.test(hb) && /Roberto/.test(hb), hb.slice(0, 200));
    check(`${tag}: …y todavía no registró nada`, !calls.some((c) => c.m === "POST" && /\/resolve$/.test(c.p)));
    await page.locator('[data-testid="hand-ref"]').fill("Zelle 4411");
    await shot(page, `${SHOTS}/${tag}-7-pagado-a-mano.png`);
    await page.locator('[data-testid="hand-confirm"]').click(); await settle(page, 1500);
    const mp = lastCall(calls, "POST", /payouts\/po_4\/resolve$/); const mb = bodyOf(mp);
    check(`${tag}: pagado a mano llama a /payouts/po_4/resolve con { action:"manual", reference } y SIN importe`, mp && mb.action === "manual" && mb.reference === "Zelle 4411" && !("amount" in mb) && noMoneyKeys(mb), JSON.stringify(mb));
    check(`${tag}: el servidor cierra el fallido y deja un pago manual por $30.00`, s19.payouts.find((x) => x.id === "po_4").status === "voided" && s19.payouts.some((x) => x.trigger === "manual" && x.amount_cents === 3000 && x.status === "paid" && x.seller_id === "sl_2"));
    reset19({ on: true, stripe: "test" });
    await page.reload({ waitUntil: "domcontentloaded" }); await settle(page, 2000);
    // descartar
    reset19({ on: true, stripe: "test" });
    await page.reload({ waitUntil: "domcontentloaded" }); await settle(page, 2000);
    await page.locator('[data-testid="payout-row"][data-id="po_2"] [data-testid="payout-discard"]').click(); await settle(page, 500);
    check(`${tag}: «Descartar» pide confirmación antes de anular`, !calls.some((c) => c.m === "POST" && /po_2\/resolve/.test(c.p)));
    await dialogBtn(page, /^Descartar$/).last().click(); await settle(page, 1300);
    check(`${tag}: descartar llama a resolve { action:"discard" }, anula el pago y no manda dinero`, bodyOf(lastCall(calls, "POST", /payouts\/po_2\/resolve$/)).action === "discard" && s19.payouts.find((x) => x.id === "po_2").status === "voided" && !s19.payouts.some((x) => x.status === "paid" && x.seller_id === "sl_2" && x.created_at.startsWith("2026-12-05") && x.id !== "po_1"));
    check(`${tag}: sin errores de página (Historial)`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }

  // 4 · El aviso rojo: Estado de tienda, Ejecutivo y menú
  { reset19({ on: true, stripe: "test", online: true }); resetS9();
    const { ctx, page, errs } = await ctxOf(w, h, { admin: true });
    await page.goto(`${base}/admin?tab=storestatus`, { waitUntil: "domcontentloaded" }); await settle(page, 2600);
    const al = page.locator('[data-testid="aff-failed-alert"]');
    const at = norm(await al.innerText().catch(() => ""));
    check(`${tag}: Estado de tienda (todas): aviso rojo «Pagos a afiliados sin realizar (2) · $42.75»`, (await al.count()) === 1 && /Pagos a afiliados sin realizar \(2\)/.test(at) && /42[.,]75/.test(at), at);
    check(`${tag}: el aviso tiene role=alert`, (await al.getAttribute("role")) === "alert");
    await shot(page, `${SHOTS}/${tag}-8-estado-de-tienda.png`);
    await page.locator('[data-testid="aff-failed-open"]').click(); await settle(page, 700);
    const d = norm(await page.locator('[role="dialog"]').last().innerText());
    check(`${tag}: el detalle del aviso lista los 2 pagos y suma $42.75 al centavo`, /Roberto/.test(d) && /12[.,]75/.test(d) && /30[.,]00/.test(d) && /42[.,]75/.test(d) && !/sin desglose/i.test(d), d.slice(0, 260));
    await shot(page, `${SHOTS}/${tag}-9-detalle-aviso.png`);
    await page.keyboard.press("Escape"); await settle(page, 300);
    await page.locator('[data-testid="aff-failed-go"]').click(); await settle(page, 1500);
    check(`${tag}: «Ir a Pagos» abre Referidos → Pagos`, (await page.locator('[data-testid="payouts-tab"]').count()) === 1, page.url());
    const badge = await page.locator('nav [data-testid*="badge"], .adm-nav-badge, [class*="badge"]').allInnerTexts().catch(() => []);
    check(`${tag}: el menú Referidos lleva la insignia con 2`, await page.evaluate(() => [...document.querySelectorAll(".adm-nav-item")].some((e) => /Referidos/i.test(e.textContent) && e.querySelector(".adm-nav-badge")?.textContent.trim() === "2")), badge.join("|"));
    // Ejecutivo
    await page.goto(`${base}/admin?tab=exec`, { waitUntil: "domcontentloaded" }); await settle(page, 2600);
    const chip = page.locator('[data-testid="aff-failed-chip"]');
    check(`${tag}: Ejecutivo: píldora roja «Pagos a afiliados sin realizar (2) · $42.75»`, (await chip.count()) === 1 && /\(2\)/.test(await chip.innerText()) && /42[.,]75/.test(await chip.innerText()), await chip.innerText().catch(() => ""));
    const fit = await page.evaluate(() => { const r = document.querySelector(".adm-exec-hub"); const sc = document.scrollingElement || document.documentElement; return { vp: window.innerHeight, doc: sc.scrollHeight, over: sc.scrollWidth - window.innerWidth, hub: r ? Math.round(r.getBoundingClientRect().bottom) : null }; });
    check(`${tag}: el Ejecutivo sigue sin desborde horizontal con el aviso`, fit.over <= 1, JSON.stringify(fit));
    if (w >= 1200) check(`${tag}: el Ejecutivo sigue entrando sin desplazarse (alto del documento ≤ alto de la ventana)`, fit.doc <= fit.vp + 1, JSON.stringify(fit));
    await shot(page, `${SHOTS}/${tag}-10-ejecutivo.png`);
    await chip.click(); await settle(page, 600);
    check(`${tag}: la píldora del Ejecutivo abre el detalle con $42.75`, /42[.,]75/.test(norm(await page.locator('[role="dialog"]').last().innerText())));
    await page.keyboard.press("Escape");
    check(`${tag}: sin errores de página (aviso)`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }
  // sin pagos fallidos o en una tienda física: sin aviso
  { reset19({ on: true, stripe: "test", online: true }); s19.payouts = s19.payouts.filter((x) => x.status !== "failed"); resetS9();
    const { ctx, page } = await ctxOf(w, h, { admin: true }); await page.goto(`${base}/admin?tab=storestatus`, { waitUntil: "domcontentloaded" }); await settle(page, 2200);
    check(`${tag}: sin pagos fallidos no hay aviso rojo`, (await page.locator('[data-testid="aff-failed-alert"]').count()) === 0); await ctx.close(); }
  { reset19({ on: true, stripe: "test", online: true }); resetS9();
    const { ctx, page } = await ctxOf(w, h, { admin: true, store: "est_01" }); await page.goto(`${base}/admin?tab=storestatus`, { waitUntil: "domcontentloaded" }); await settle(page, 2400);
    check(`${tag}: en una tienda física el aviso rojo no sale`, (await page.locator('[data-testid="aff-failed-alert"]').count()) === 0 && (await page.locator('[data-testid="ss-one"], .ss').count()) >= 1);
    await ctx.close(); }

  // 5 · Estado de cuenta: bloque «Afiliados» solo en la tienda en línea
  { reset19({ on: true, stripe: "test", online: true }); resetS9();
    const { ctx, page, errs } = await ctxOf(w, h, { admin: true, store: "web" });
    await page.goto(`${base}/admin?tab=statement`, { waitUntil: "domcontentloaded" }); await settle(page, 3000);
    const blk = page.locator('[data-testid="sms-affiliates"]');
    check(`${tag}: Estado de cuenta de la tienda en línea muestra el bloque «Afiliados»`, (await blk.count()) === 1, (await page.locator('[data-testid="store-month-statement"]').innerText().catch(() => "")).slice(0, 120));
    if (await blk.count()) {
      const kp = {}; for (const k of ["accrued", "paid", "pending", "failed"]) kp[k] = num(await page.locator(`[data-testid="aff-kpi-${k}"] b`).innerText());
      const rows = await page.locator('[data-testid="aff-row"]').evaluateAll((els) => els.map((e) => [...e.querySelectorAll("td")].slice(1).map((t) => t.textContent)));
      const sums = [0, 1, 2, 3].map((i) => Math.round(rows.reduce((a, r) => a + Number(String(r[i]).replace(/[^0-9.\-]/g, "")), 0) * 100) / 100);
      check(`${tag}: devengado, pagado, pendiente y fallidos = suma por afiliada, al centavo`, JSON.stringify(sums) === JSON.stringify([kp.accrued, kp.paid, kp.pending, kp.failed]) && kp.accrued === 176.65 && kp.failed === 42.75, JSON.stringify({ kp, sums }));
      await page.locator('[data-testid="aff-kpi-accrued"]').click(); await settle(page, 600);
      const dd = norm(await page.locator('[role="dialog"]').last().innerText());
      check(`${tag}: la cifra «Devengado» abre su detalle por afiliada y suma $176.65`, /Amalia/.test(dd) && /Roberto/.test(dd) && /176[.,]65/.test(dd) && !/no suman|sin desglose/i.test(dd), dd.slice(0, 240));
      await page.keyboard.press("Escape"); await settle(page, 300);
      check(`${tag}: sin desborde horizontal (estado de cuenta)`, (await overflow(page)) <= 1, await overflow(page));
      await shot(page, `${SHOTS}/${tag}-11-estado-afiliados.png`, '[data-testid="sms-affiliates"]');
    }
    check(`${tag}: sin errores de página (estado de cuenta)`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }
  { reset19({ on: true, stripe: "test", online: true }); resetS9();
    const { ctx, page } = await ctxOf(w, h, { admin: true, store: "est_02" }); await page.goto(`${base}/admin?tab=statement`, { waitUntil: "domcontentloaded" }); await settle(page, 3000);
    check(`${tag}: en una tienda física el estado de cuenta NO muestra «Afiliados»`, (await page.locator('[data-testid="store-month-statement"]').count()) === 1 && (await page.locator('[data-testid="sms-affiliates"]').count()) === 0); await ctx.close(); }
  { reset19({ on: true, stripe: "test", online: true, skewStmt: true }); resetS9();
    const { ctx, page } = await ctxOf(w, h, { admin: true, store: "web" }); await page.goto(`${base}/admin?tab=statement`, { waitUntil: "domcontentloaded" }); await settle(page, 3000);
    check(`${tag}: si las filas no suman el total, el bloque lo dice (no calla)`, (await page.locator('[data-testid="aff-mismatch"]').count()) === 1);
    await page.locator('[data-testid="aff-kpi-accrued"]').click(); await settle(page, 500);
    check(`${tag}: …y el detalle dice «sin desglose» en vez de inventarlo`, /no suman|sin desglose/i.test(norm(await page.locator('[role="dialog"]').last().innerText()))); await ctx.close(); }

  // 6 · Por afiliada: estado de Stripe y preferencia
  { reset19({ on: true, stripe: "test", bankFailed: true }); resetS9();
    const { ctx, page, errs } = await ctxOf(w, h, { admin: true }); await openRefs(page);
    const card1 = norm(await page.locator(".sel-card, .sel-grid > *").first().innerText().catch(() => ""));
    const badges = await page.locator('[data-testid="aff-stripe"]').allInnerTexts();
    check(`${tag}: cada afiliada muestra su estado de Stripe y su preferencia de cobro`, badges.length >= 2 && badges.some((b) => /lista/i.test(b)) && (await page.locator('[data-testid="aff-pref"]').count()) >= 2, `${badges.join("|")} · ${card1.slice(0, 80)}`);
    check(`${tag}: el depósito rechazado por el banco se avisa en la tarjeta`, (await page.locator('[data-testid="aff-bank-failed"]').count()) === 1);
    await shot(page, `${SHOTS}/${tag}-12-afiliadas.png`, ".sel-grid");
    await page.locator(".sel-grid > *").first().click({ position: { x: 20, y: 20 } }).catch(() => {}); await settle(page, 600);
    check(`${tag}: sin errores de página (afiliadas)`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }

  // 7 · Servidor sin F19 o a medias: nada que el servidor ignoraría
  { reset19({ on: false }); resetS9();
    const { ctx, page, errs } = await ctxOf(w, h, { admin: true }); await openRefs(page);
    const tabs = await page.locator('[role="tab"]').allTextContents();
    check(`${tag}: servidor sin F19: sin tarjeta «Pagos automáticos» y sin pestaña «Pagos»`, (await page.locator('[data-testid="auto-payouts-card"]').count()) === 0 && !tabs.some((t) => /^Pagos/.test(t.trim())) && (await page.locator('[data-testid="public-link-card"]').count()) === 1, tabs.join(" / "));
    await page.goto(`${base}/admin?tab=referrals&sub=payouts`, { waitUntil: "domcontentloaded" }); await settle(page, 2300);
    check(`${tag}: servidor sin F19: ?sub=payouts vuelve a la lista sin romper`, (await page.locator('[data-testid="payouts-tab"]').count()) === 0 && (await page.locator(".sel-grid, .adm-empty").count()) >= 1);
    await page.goto(`${base}/admin?tab=storestatus`, { waitUntil: "domcontentloaded" }); await settle(page, 2200);
    check(`${tag}: servidor sin F19: Estado de tienda sin aviso y sin errores`, (await page.locator('[data-testid="aff-failed-alert"]').count()) === 0 && errs.length === 0, errs.join(" | "));
    await ctx.close(); }
  { reset19({ on: true, stripe: "test", noPreview: true }); resetS9();
    const { ctx, page, errs } = await ctxOf(w, h, { admin: true }); await openRefs(page, "payouts");
    check(`${tag}: servidor a medias (sin vista previa): lo dice y «Pagar ahora» no se ofrece`, (await page.locator('[data-testid="preview-missing"]').count()) === 1 && (await page.locator('[data-testid="pay-now"]').isDisabled()) && errs.length === 0, errs.join(" | "));
    await ctx.close(); }
  { reset19({ on: true, stripe: "test", noSnapshot: true }); resetS9();
    const { ctx, page } = await ctxOf(w, h, { admin: true }); await openRefs(page, "payouts");
    await page.locator('[data-testid="payout-row"][data-id="po_4"] [data-testid="payout-open"]').click(); await settle(page, 700);
    check(`${tag}: pago sin desglose del servidor: la ventana dice «sin desglose» con su motivo`, /sin desglose|no mand/i.test(norm(await page.locator('[role="dialog"]').last().innerText()))); await ctx.close(); }
  // inglés
  { reset19({ on: true, stripe: "live", online: true }); resetS9();
    const { ctx, page } = await ctxOf(w, h, { admin: true, lang: "en" }); await openRefs(page);
    const t = await page.locator('[data-testid="auto-payouts-card"]').innerText().catch(() => "");
    check(`${tag}: en inglés la tarjeta dice «Automatic payouts» y «Stripe: live»`, /Automatic payouts/.test(t) && /Stripe: live/.test(t), t.slice(0, 120));
    await page.goto(`${base}/admin?tab=storestatus`, { waitUntil: "domcontentloaded" }); await settle(page, 2500);
    check(`${tag}: en inglés el aviso rojo dice «Affiliate payouts not made (2)»`, /Affiliate payouts not made \(2\)/.test(norm(await page.locator('[data-testid="aff-failed-alert"]').innerText().catch(() => ""))));
    await ctx.close(); }
}

const only = A.only;
if (!only || only === "store") { await store(1440, 900); await store(390, 800); }
if (!only || only === "panel") { await panel(1440, 900); await panel(390, 800); }
await browser.close();
const out = { total: results.length, failed: bad, results };
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
console.log(`\nTOTAL ${results.length} · ok ${results.length - bad} · FALLAN ${bad}`);
process.exit(bad ? 1 : 0);
