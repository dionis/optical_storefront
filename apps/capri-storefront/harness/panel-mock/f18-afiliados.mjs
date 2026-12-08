// F18 · Comprobación de extremo a extremo de Afiliados (panel del dueño + tienda pública + panel de la promotora), contra el simulador routes18.mjs.
// Uso: PORT=5921 SHOTS=/ruta/capturas OUT=/ruta/resultado.json node f18-afiliados.mjs [only=panel|store]
// Imprime una línea por comprobación (ok/FALLA) y un total. Sin servidores reales: todo /medusa/ lo contesta el simulador.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import fs from "node:fs";
import { install, respond } from "./mockf1.mjs";
import { s9, resetS9 } from "./routes18.mjs";
const A = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const port = process.env.PORT || 5921, base = `http://127.0.0.1:${port}`;
const SHOTS = process.env.SHOTS || "/tmp/f18shots"; fs.mkdirSync(SHOTS, { recursive: true });
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const results = []; let bad = 0;
const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 300) }); if (!ok) bad += 1; console.log(`${ok ? "ok   " : "FALLA"} ${name}${detail && !ok ? "  → " + String(detail).slice(0, 300) : ""}`); };
const browser = await chromium.launch();
const num = (s) => Number(String(s).replace(/[^0-9.\-]/g, ""));

async function ctxOf(w, h, { admin = false, lang = "es" } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: lang === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago", hasTouch: w <= 768, permissions: ["clipboard-read", "clipboard-write"] });
  const calls = [];
  await install(ctx, { delay: 10, respondFn: respond, calls });
  // Las tipografías de Google se bloquean en el simulador (sin red): un @import abortado haría fallar la precarga del CSS del panel en la tienda. Se contestan vacías.
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  await ctx.addInitScript(([s, adm, lg]) => {
    localStorage.setItem("oer_lang", lg);
    if (adm) { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("adm_period", JSON.stringify({ period: "month", explicit: true })); const o = {}; for (const k of ["u_owner", "u_1"]) o[k] = "2026-12-07"; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); }
  }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 }), admin, lang]);
  const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|favicon|net::ERR/.test(m.text())) errs.push("console: " + m.text().slice(0, 160)); });
  await page.clock.setFixedTime(new Date("2026-12-07T18:00:00-06:00"));
  return { ctx, page, calls, errs };
}
const lastCall = (calls, m, re) => [...calls].reverse().find((c) => c.m === m && re.test(c.p));
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const settle = (page, ms = 900) => page.waitForTimeout(ms);
// Captura de la ventana (con la barra lateral fija no sirven las capturas de página completa): se lleva el elemento a la vista.
const shot = async (page, file, target = "") => { try { if (target) await page.locator(target).first().scrollIntoViewIfNeeded(); else await page.evaluate(() => (document.scrollingElement || document.documentElement).scrollTo(0, 0)); await page.waitForTimeout(250); } catch { /* */ } await page.screenshot({ path: file, fullPage: false }); };
const full = (page, file) => page.screenshot({ path: file, fullPage: true });

// ───────────────────────── PANEL ─────────────────────────
async function panel(w, h) {
  const tag = `panel${w}`;
  resetS9();
  const { ctx, page, calls, errs } = await ctxOf(w, h, { admin: true });
  await page.goto(`${base}/admin?tab=referrals`, { waitUntil: "domcontentloaded" }); await settle(page, 2200);
  check(`${tag}: carga sin errores de página`, errs.length === 0, errs.join(" | "));
  check(`${tag}: tarjeta del enlace público con /afiliados`, (await page.locator('[data-testid="public-link"]').first().textContent().catch(() => ""))?.includes("/afiliados"));
  const tabTxt = await page.locator('[role="tab"]').allTextContents();
  check(`${tag}: 4 pestañas (Promotores · Solicitudes · Por afiliado · Por canal)`, tabTxt.length === 4 && /Solicitudes/.test(tabTxt[1]) && /Por canal/.test(tabTxt[3]), tabTxt.join(" / "));
  check(`${tag}: Solicitudes muestra 2`, /2/.test(tabTxt[1] || ""), tabTxt[1]);
  check(`${tag}: lista de promotores sin las pendientes`, (await page.locator("text=Marta Solís").count()) === 0);
  check(`${tag}: sin desborde horizontal`, (await overflow(page)) <= 1, await overflow(page));
  await shot(page, `${SHOTS}/${tag}-1-lista.png`);

  // Nuevo promotor en 4 campos
  await page.locator('[data-testid="new-promoter"]').click(); await settle(page, 300);
  check(`${tag}: «Nuevo promotor» muestra 4 campos (nombre, email, teléfono, comisión)`, (await page.locator('[data-testid="np-name"]:visible, [data-testid="np-email"]:visible, [data-testid="np-phone"]:visible, [data-testid="np-commission"]:visible').count()) === 4);
  await page.fill('[data-testid="np-name"]', "Lucía Gómez"); await page.fill('[data-testid="np-email"]', "lucia@mail.com"); await page.fill('[data-testid="np-phone"]', "7135550199");
  await shot(page, `${SHOTS}/${tag}-2-nuevo.png`, '[data-testid="new-form"]');
  await page.locator('[data-testid="np-submit"]').click(); await settle(page, 1200);
  const post = lastCall(calls, "POST", /^\/admin\/referrals$/);
  let pb = {}; try { pb = JSON.parse(post?.body || "{}"); } catch { /* */ }
  check(`${tag}: crear manda el cuerpo mínimo (name, email, phone, comisión)`, post && pb.name === "Lucía Gómez" && pb.email === "lucia@mail.com" && !("payout_account" in pb) && !("social_links" in pb), JSON.stringify(pb).slice(0, 200));
  check(`${tag}: aparece la tarjeta con el enlace corto /r/<código>`, /\/r\/[A-Z0-9]+$/.test((await page.locator('[data-testid="created-link"]').first().textContent().catch(() => "")) || ""), await page.locator('[data-testid="created-link"]').first().textContent().catch(() => "nada"));
  const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ""));
  check(`${tag}: el enlace quedó copiado al portapapeles`, /\/r\/[A-Z0-9]+$/.test(clip), clip);
  const chBtns = await page.locator('[data-testid="created-card"] [data-testid="channel-links"] button').count();
  check(`${tag}: un botón de enlace por canal (9)`, chBtns === 9, chBtns);
  if (chBtns) { await page.locator('[data-testid="created-card"] [data-testid="channel-links"] button').nth(1).click(); await settle(page, 300); const c2 = await page.evaluate(() => navigator.clipboard.readText().catch(() => "")); check(`${tag}: el botón de canal copia el enlace de ese canal`, /\/r\/[A-Z0-9]+\/[a-z]+$/.test(c2), c2); }
  const hasWa = await page.locator('[data-testid="created-card"] a[href^="https://wa.me/"]').count(), hasMail = await page.locator('[data-testid="created-card"] a[href^="mailto:"]').count();
  check(`${tag}: envío por WhatsApp (wa.me) y por correo (mailto)`, hasWa === 1 && hasMail === 1, `wa=${hasWa} mail=${hasMail}`);
  await page.waitForTimeout(3500); // que se vayan los avisos antes de la captura
  await shot(page, `${SHOTS}/${tag}-3-creado.png`, '[data-testid="created-card"]');

  // Solicitudes
  await page.locator('[role="tab"]').nth(1).click(); await settle(page, 400);
  check(`${tag}: solicitudes pendientes visibles (MARTA y JUANP)`, (await page.locator('[data-testid="approve-MARTA"]').count()) === 1 && (await page.locator('[data-testid="approve-JUANP"]').count()) === 1);
  await shot(page, `${SHOTS}/${tag}-4-solicitudes.png`, '[data-testid="approve-MARTA"]');
  await page.locator('[data-testid="approve-MARTA"]').click(); await settle(page, 300);
  await page.fill('[data-testid="approve-commission"]', "7"); await page.fill('[data-testid="approve-discount"]', "5");
  await page.screenshot({ path: `${SHOTS}/${tag}-5-aprobar.png` });
  await page.locator('[data-testid="approve-confirm"]').click(); await settle(page, 1000);
  const ap = lastCall(calls, "POST", /\/approve$/); let ab = {}; try { ab = JSON.parse(ap?.body || "{}"); } catch { /* */ }
  check(`${tag}: aprobar manda comisión 7 y descuento 5`, ap && ab.commission_pct === 7 && ab.customer_discount_pct === 5, ap?.body);
  check(`${tag}: el simulador quedó con MARTA aprobada`, s9.promoters.find((p) => p.code === "MARTA")?.status === "approved");
  await page.locator('[data-testid="reject-JUANP"]').click(); await settle(page, 400);
  const confirmBtn = page.locator('[role="alertdialog"] button, [role="dialog"] button').filter({ hasText: /Rechazar/ }).last();
  check(`${tag}: rechazar pide confirmación`, (await confirmBtn.count()) >= 1);
  await page.screenshot({ path: `${SHOTS}/${tag}-5b-rechazar.png` });
  await confirmBtn.click(); await settle(page, 1000);
  check(`${tag}: rechazar llama POST …/reject`, Boolean(lastCall(calls, "POST", /\/reject$/)) && s9.promoters.find((p) => p.code === "JUANP")?.status === "rejected");
  check(`${tag}: ya no quedan solicitudes (estado vacío)`, (await page.locator('[data-testid^="approve-"]').count()) === 0);
  await page.waitForTimeout(3500);
  await shot(page, `${SHOTS}/${tag}-5c-solicitudes-vacio.png`);

  // Por afiliado / Por canal
  await page.locator('[role="tab"]').nth(2).click(); await settle(page, 500);
  await shot(page, `${SHOTS}/${tag}-6-por-afiliado.png`, ".f18-tabs");
  check(`${tag}: «Por afiliado» lista a los promotores aprobados con ventas`, (await page.locator("table tbody tr").count()) >= 2);
  await page.locator('[role="tab"]').nth(3).click(); await settle(page, 600);
  check(`${tag}: «Por canal» con tabla y barra`, (await page.locator('[data-testid="by-channel"]').count()) === 1 && (await page.locator('[data-testid="channel-bar"]').count()) === 1);
  check(`${tag}: sin aviso de desajuste cuando las filas suman el total`, (await page.locator('[data-testid="channel-mismatch"]').count()) === 0);
  await shot(page, `${SHOTS}/${tag}-7-por-canal.png`, ".f18-tabs");
  const model = respond("GET", "/admin/referrals/stats", new URL("http://x/admin/referrals/stats?from=2026-12-01&to=2026-12-07")); const mj = JSON.parse(model.body);
  const sumCh = (k) => Math.round(mj.channels.reduce((a, c) => a + c[k], 0) * 100) / 100;
  check(`${tag}: simulador: canales suman ventas/comisión/visitas/compras al total (al centavo)`, sumCh("revenue") === mj.totals.revenue && sumCh("commission") === mj.totals.commission && sumCh("visits") === mj.totals.visits && sumCh("orders") === mj.totals.orders, JSON.stringify([sumCh("revenue"), mj.totals.revenue]));

  // Ajustes del enlace público
  await page.locator('[role="tab"]').nth(0).click(); await settle(page, 300);
  await page.evaluate(() => { const d = document.querySelector(".f18-settings"); if (d) d.open = true; });
  await settle(page, 200);
  await page.locator('[data-testid="set-auto"]').click(); await settle(page, 900);
  const pa = lastCall(calls, "PATCH", /\/referrals\/settings$/); let sb = {}; try { sb = JSON.parse(pa?.body || "{}"); } catch { /* */ }
  check(`${tag}: el interruptor «aprobar automáticamente» guarda en el servidor`, pa && sb.affiliate_auto_approve === true && s9.settings.auto_approve === true, pa?.body);
  await page.locator('[data-testid="set-signup"]').click(); await settle(page, 900);
  check(`${tag}: el interruptor «aceptar solicitudes» se guarda`, s9.settings.signup_enabled === false);
  await page.locator('[data-testid="set-commission"]').fill("6.5"); await page.locator('[data-testid="set-discount"]').fill("12");
  await page.locator('[data-testid="set-save"]').click(); await settle(page, 900);
  check(`${tag}: guardar ajustes: comisión 6.5 y descuento 12`, s9.settings.default_commission_pct === 6.5 && s9.settings.default_discount_pct === 12, JSON.stringify(s9.settings));
  await page.waitForTimeout(3500);
  await shot(page, `${SHOTS}/${tag}-8-ajustes.png`, '[data-testid="public-link-card"]');

  // Detalle con «Por canal»
  const detailBtn = page.getByRole("button", { name: /Accesos y pagos/i }).first();
  if (await detailBtn.count()) { await detailBtn.click(); await settle(page, 1000); check(`${tag}: el detalle del promotor muestra «Por canal» y los enlaces por canal`, (await page.locator('[data-testid="detail-channels"]').count()) === 1 && (await page.locator('[data-testid="detail-channels"] [data-testid="channel-links"]').count()) === 1); await page.screenshot({ path: `${SHOTS}/${tag}-9-detalle.png` }); await page.keyboard.press("Escape"); } else check(`${tag}: botón de detalle encontrado`, false);
  check(`${tag}: sin errores de página al final`, errs.length === 0, errs.join(" | "));

  // Negativo: desajuste de canales
  s9.mode.skewChannels = true;
  await page.goto(`${base}/admin?tab=referrals`, { waitUntil: "domcontentloaded" }); await settle(page, 2000);
  await page.locator('[role="tab"]').nth(3).click(); await settle(page, 500);
  check(`${tag}: control negativo: si las filas no suman el total sale el aviso`, (await page.locator('[data-testid="channel-mismatch"]').count()) === 1);
  await shot(page, `${SHOTS}/${tag}-10-desajuste.png`, ".f18-tabs");
  s9.mode.skewChannels = false;
  // Servidor sin F18 (legacy)
  s9.mode.legacy = true;
  await page.goto(`${base}/admin?tab=referrals`, { waitUntil: "domcontentloaded" }); await settle(page, 2000);
  check(`${tag}: servidor sin F18: la pantalla carga sin errores y sin la tarjeta del enlace público`, errs.length === 0 && (await page.locator('[data-testid="public-link-card"]').count()) === 0, errs.join(" | "));
  await page.locator('[role="tab"]').nth(3).click(); await settle(page, 500);
  check(`${tag}: servidor sin F18: «Por canal» dice que no hay desglose (sin inventar cifras)`, (await page.locator('[data-testid="by-channel"]').count()) === 0 && /desglose/i.test(await page.locator(".f18-tabs").innerText()));
  await shot(page, `${SHOTS}/${tag}-11-sin-f18.png`);
  s9.mode.legacy = false;
  await ctx.close();
}

// ───────────────────────── TIENDA ─────────────────────────
async function store(w, h) {
  const tag = `tienda${w}`;
  resetS9();
  for (const [path, want] of [["/r/AMA/instagram", "instagram"], ["/r/AMA", ""], ["/r/AMA/ig", "instagram"], ["/r/AMA/tiktok", "tiktok"], ["/r/AMA/nada-raro", "other"]]) {
    const { ctx, page, calls, errs } = await ctxOf(w, h);
    await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded" }); await settle(page, 1500);
    const tr = lastCall(calls, "POST", /\/store\/referrals\/track$/); let b = {}; try { b = JSON.parse(tr?.body || "{}"); } catch { /* */ }
    check(`${tag}: ${path} → track code=AMA src="${want}"`, tr && b.code === "AMA" && b.src === want, tr?.body);
    if (path === "/r/AMA/instagram") {
      const ls = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => /ref/i.test(k)).map(([k, v]) => k + "=" + v).join("\n"));
      check(`${tag}: la referencia guarda canal y descuento 10 (lo dice el servidor)`, /"src":"instagram"/.test(ls) && /"discount_pct":10/.test(ls), ls.slice(0, 300));
      const banner = await page.locator("[role=status]").filter({ hasText: "Amalia" }).first().innerText().catch(() => "");
      check(`${tag}: el aviso del descuento aparece (10%)`, /10\s*%/.test(banner), banner.slice(0, 160));
      await page.screenshot({ path: `${SHOTS}/${tag}-1-aviso.png` });
    }
    check(`${tag}: ${path} sin errores de página`, errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
  { s9.mode.nodiscount = true; const { ctx, page } = await ctxOf(w, h); await page.goto(`${base}/r/AMA/instagram`, { waitUntil: "domcontentloaded" }); await settle(page, 1500);
    const banner = await page.locator("[role=status]").filter({ hasText: "Amalia" }).first().innerText().catch(() => "");
    check(`${tag}: con descuentos apagados el aviso no promete porcentaje`, !/\d+\s*%/.test(banner), banner.slice(0, 160)); s9.mode.nodiscount = false; await ctx.close(); }

  { const { ctx, page, calls, errs } = await ctxOf(w, h);
    await page.goto(`${base}/afiliados`, { waitUntil: "domcontentloaded" }); await settle(page, 1500);
    check(`${tag}: /afiliados muestra el formulario`, (await page.locator('[data-testid="aff-form"]').count()) === 1);
    await full(page, `${SHOTS}/${tag}-2-afiliados.png`);
    check(`${tag}: /afiliados sin desborde horizontal`, (await overflow(page)) <= 1, await overflow(page));
    await page.locator('[data-testid="aff-form"] button.aff-submit').click(); await settle(page, 400);
    check(`${tag}: formulario vacío no envía nada y muestra errores`, !lastCall(calls, "POST", /affiliates\/apply/) && (await page.locator('[data-testid="aff-form"] [role="alert"], [data-testid="aff-form"] .field-error').count()) > 0);
    const PW = "MiClaveNueva#2026";
    await page.locator('[data-testid="aff-form"] input').nth(0).fill("Camila Ríos");
    await page.locator('[data-testid="aff-form"] input[type="email"]').fill("camila@mail.com");
    await page.locator('[data-testid="aff-form"] input[type="tel"]').fill("7135550123");
    await page.locator('[data-testid="aff-form"] input[autocomplete="new-password"]').fill("corta");
    await page.locator('[data-testid="aff-form"] input[type="checkbox"]').check();
    await page.locator('[data-testid="aff-form"] button.aff-submit').click(); await settle(page, 400);
    check(`${tag}: contraseña corta (<10) se rechaza sin enviar`, !lastCall(calls, "POST", /affiliates\/apply/));
    await page.locator('[data-testid="aff-form"] input[autocomplete="new-password"]').fill(PW);
    await page.locator('[data-testid="aff-form"] button.aff-submit').click(); await settle(page, 1200);
    const ap = lastCall(calls, "POST", /affiliates\/apply$/); let b = {}; try { b = JSON.parse(ap?.body || "{}"); } catch { /* */ }
    check(`${tag}: el registro viaja por POST con nombre, email, teléfono y contraseña`, ap && b.name === "Camila Ríos" && b.email === "camila@mail.com" && b.password === PW, Object.keys(b).join(","));
    check(`${tag}: el registro NO manda comisión ni descuento (los decide el servidor)`, ap && !("commission_pct" in b) && !("customer_discount_pct" in b) && !("discount_pct" in b));
    check(`${tag}: la contraseña no va en la URL`, ap && !ap.q.includes(PW) && !ap.p.includes(PW), ap?.q);
    check(`${tag}: campo trampa vacío en el envío de una persona`, ap && (b.website === "" || b.website == null));
    check(`${tag}: pantalla «recibido»`, (await page.locator('[data-testid="aff-done"]').count()) === 1);
    const stored = await page.evaluate((pw) => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]).includes(pw), PW);
    check(`${tag}: la contraseña no queda en localStorage ni sessionStorage`, !stored);
    check(`${tag}: la contraseña no queda en el DOM tras enviar`, !(await page.content()).includes(PW));
    check(`${tag}: la solicitud quedó pendiente en el simulador`, s9.promoters.find((p) => p.email === "camila@mail.com")?.status === "pending");
    await page.screenshot({ path: `${SHOTS}/${tag}-3-recibido.png` });
    check(`${tag}: /afiliados sin errores de página`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }
  { s9.settings.signup_enabled = false; const { ctx, page } = await ctxOf(w, h); await page.goto(`${base}/afiliados`, { waitUntil: "domcontentloaded" }); await settle(page, 1500);
    check(`${tag}: con el registro cerrado se ve el aviso y no el formulario`, (await page.locator('[data-testid="aff-closed"]').count()) === 1 && (await page.locator('[data-testid="aff-form"]').count()) === 0); s9.settings.signup_enabled = true; await ctx.close(); }
  { const { ctx, page } = await ctxOf(w, h); await page.goto(`${base}/afiliados`, { waitUntil: "domcontentloaded" }); await settle(page, 1200);
    await page.locator('[data-testid="aff-form"] input').nth(0).fill("Bot Malo"); await page.locator('[data-testid="aff-form"] input[type="email"]').fill("bot@mail.com"); await page.locator('[data-testid="aff-form"] input[type="tel"]').fill("7135550000");
    await page.locator('[data-testid="aff-form"] input[autocomplete="new-password"]').fill("UnaClaveLarga#99"); await page.locator('[data-testid="aff-form"] input[type="checkbox"]').check();
    await page.locator('.aff-trap input').evaluate((el) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, "http://spam"); el.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.locator('[data-testid="aff-form"] button.aff-submit').click(); await settle(page, 1000);
    check(`${tag}: honeypot lleno: no se crea ninguna solicitud`, !s9.promoters.some((p) => p.email === "bot@mail.com")); await ctx.close(); }

  { const { ctx, page, calls, errs } = await ctxOf(w, h);
    await page.goto(`${base}/promotor`, { waitUntil: "domcontentloaded" }); await settle(page, 1200);
    check(`${tag}: /promotor sin sesión muestra el acceso`, (await page.locator('[data-testid="pd-login"]').count()) === 1);
    await page.screenshot({ path: `${SHOTS}/${tag}-4-acceso.png` });
    const em = page.locator('[data-testid="pd-login"] input[type="email"]'), pwd = page.locator('[data-testid="pd-login"] input[autocomplete="current-password"]'), go = page.locator('[data-testid="pd-login"] button.aff-submit');
    await em.fill("amalia@mail.com"); await pwd.fill("incorrecta1234"); await go.click(); await settle(page, 700);
    const e1 = await page.locator('[data-testid="pd-login-error"]').innerText().catch(() => "");
    await em.fill("nadie@mail.com"); await pwd.fill("incorrecta1234"); await go.click(); await settle(page, 700);
    const e2 = await page.locator('[data-testid="pd-login-error"]').innerText().catch(() => "");
    check(`${tag}: error genérico igual para clave mala y correo desconocido`, e1 && e1 === e2, `${e1} / ${e2}`);
    await em.fill("amalia@mail.com"); await pwd.fill("ClaveSegura2026"); await go.click(); await settle(page, 1800);
    check(`${tag}: acceso correcto abre el panel`, (await page.locator('[data-testid="pd-page"]').count()) === 1, page.url());
    check(`${tag}: la URL no lleva clave ni token`, !/ClaveSegura|tok_|token=/.test(page.url()), page.url());
    const tokLocal = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)).includes("tok_sl_1")); const tokSess = await page.evaluate(() => sessionStorage.getItem("rl_aff_token"));
    check(`${tag}: el token está solo en sessionStorage (no en localStorage)`, !tokLocal && tokSess === "tok_sl_1", `local=${tokLocal} sess=${tokSess}`);
    check(`${tag}: la contraseña no queda guardada en el navegador`, !(await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]).includes("ClaveSegura2026"))));
    const lg = lastCall(calls, "POST", /affiliates\/login$/); check(`${tag}: la clave viaja en el cuerpo del POST, no en la URL`, lg && !lg.q && !lg.p.includes("Clave"));
    await settle(page, 800);
    const kp = await page.locator('[data-testid="pd-kpis"]').innerText();
    check(`${tag}: el panel muestra clics, compras, ventas, ganado y por cobrar`, /clics/i.test(kp) && /compras/i.test(kp) && /ventas/i.test(kp) && /ganad/i.test(kp) && /cobrar/i.test(kp), kp.replace(/\s+/g, " ").slice(0, 200));
    const dash = JSON.parse(respond("GET", "/store/seller-dashboard", new URL("http://x/store/seller-dashboard?token=tok_sl_1&from=2026-12-01&to=2026-12-07")).body);
    const shownClicks = num(await page.locator('[data-k="clicks"]').innerText()), shownOrders = num(await page.locator('[data-k="orders"]').innerText()), shownSales = num(await page.locator('[data-k="sales"]').innerText());
    check(`${tag}: clics, compras y ventas del panel = modelo del servidor simulado`, shownClicks === dash.totals.visits && shownOrders === dash.totals.orders && shownSales === dash.totals.revenue, `${shownClicks}/${dash.totals.visits} ${shownOrders}/${dash.totals.orders} ${shownSales}/${dash.totals.revenue}`);
    check(`${tag}: tabla «por canal» con filas`, (await page.locator('[data-testid="pd-bychannel"] tbody tr').count()) >= 2);
    const rowSum = (await page.locator('[data-testid="pd-bychannel"] tbody tr td:nth-child(2)').allInnerTexts()).reduce((a, x) => a + num(x), 0);
    check(`${tag}: las visitas por canal suman los clics del panel`, rowSum === shownClicks, `${rowSum} vs ${shownClicks}`);
    const revSum = Math.round((await page.locator('[data-testid="pd-bychannel"] tbody tr td:nth-child(4)').allInnerTexts()).reduce((a, x) => a + num(x), 0) * 100) / 100;
    check(`${tag}: las ventas por canal suman las ventas del panel (al centavo)`, revSum === shownSales, `${revSum} vs ${shownSales}`);
    check(`${tag}: un botón de enlace por canal (9) en el panel`, (await page.locator(".pd-chbtn").count()) === 9);
    await page.locator('.pd-chbtn[data-channel="tiktok"]').click(); await settle(page, 300);
    check(`${tag}: el botón de canal copia /r/AMA/tiktok`, /\/r\/AMA\/tiktok$/.test(await page.evaluate(() => navigator.clipboard.readText().catch(() => ""))));
    const pageText = await page.locator('[data-testid="pd-page"]').innerText();
    check(`${tag}: el panel no muestra datos de clientes (correo, teléfono)`, !/@[a-z0-9-]+\.[a-z]{2,}/i.test(pageText.replace(/amalia@mail\.com/gi, "")) && !/\+?\d[\d\s().-]{9,}\d/.test(pageText.replace(/\$[\d,.]+/g, "")), pageText.slice(0, 120));
    check(`${tag}: panel sin desborde horizontal`, (await overflow(page)) <= 1, await overflow(page));
    await full(page, `${SHOTS}/${tag}-5-panel.png`);
    let before = calls.length; await page.locator(".pd-range button").nth(0).click(); await settle(page, 1200);
    let dq = lastCall(calls.slice(before), "GET", /seller-dashboard/);
    check(`${tag}: el filtro «Hoy» pide from=to=hoy al servidor`, dq && /from=2026-12-07/.test(dq.q) && /to=2026-12-07/.test(dq.q), dq?.q);
    before = calls.length; await page.locator(".pd-range button").nth(3).click(); await settle(page, 1200);
    dq = lastCall(calls.slice(before), "GET", /seller-dashboard/);
    check(`${tag}: el filtro «Mes pasado» pide noviembre completo`, dq && /from=2026-11-01/.test(dq.q) && /to=2026-11-30/.test(dq.q), dq?.q);
    check(`${tag}: el periodo mostrado cambia con el filtro`, /30\/11\/2026|nov/i.test(await page.locator(".pd-period").innerText().catch(() => "")), await page.locator(".pd-period").innerText().catch(() => ""));
    await page.locator(".pd-range button").nth(4).click(); await settle(page, 300);
    check(`${tag}: «Personalizado» muestra dos fechas`, (await page.locator('.pd-custom input[type="date"]').count()) === 2);
    await page.locator('[data-testid="pd-password"] summary').click(); await settle(page, 200);
    check(`${tag}: cambiar contraseña pide la actual (ya tiene)`, (await page.locator('[data-testid="pd-password"] input[autocomplete="current-password"]').count()) === 1);
    await page.locator('[data-testid="pd-logout"]').click(); await settle(page, 500);
    check(`${tag}: salir borra el token y vuelve al acceso`, (await page.evaluate(() => sessionStorage.getItem("rl_aff_token"))) == null && (await page.locator('[data-testid="pd-login"]').count()) === 1);
    check(`${tag}: /promotor sin errores de página`, errs.length === 0, errs.join(" | "));
    await ctx.close(); }
  { const { ctx, page } = await ctxOf(w, h); await page.goto(`${base}/promotor`, { waitUntil: "domcontentloaded" }); await settle(page, 1000);
    const em = page.locator('[data-testid="pd-login"] input[type="email"]'), pwd = page.locator('[data-testid="pd-login"] input[autocomplete="current-password"]'), go = page.locator('[data-testid="pd-login"] button.aff-submit');
    for (let i = 0; i < 6; i += 1) { await em.fill("amalia@mail.com"); await pwd.fill("mala-clave-" + i); await go.click(); await settle(page, 300); }
    const t = await page.locator('[data-testid="pd-login-error"]').innerText().catch(() => "");
    check(`${tag}: tras 5 fallos el acceso se bloquea con su propio mensaje`, /intent|bloque|espera|minutos/i.test(t), t); await ctx.close(); }
  { const { ctx, page, calls } = await ctxOf(w, h); await page.goto(`${base}/promotor?t=tok_sl_2`, { waitUntil: "domcontentloaded" }); await settle(page, 1800);
    check(`${tag}: el enlace con token abre el panel`, (await page.locator('[data-testid="pd-page"]').count()) === 1);
    await page.locator('[data-testid="pd-password"] summary').click(); await settle(page, 200);
    check(`${tag}: quien no tiene contraseña no ve «contraseña actual»`, (await page.locator('[data-testid="pd-password"] input[autocomplete="current-password"]').count()) === 0);
    const f = page.locator('[data-testid="pd-password"] input[autocomplete="new-password"]'); await f.nth(0).fill("PrimeraClave#2026"); await f.nth(1).fill("PrimeraClave#2026");
    await page.locator('[data-testid="pd-password"] button.aff-submit').click(); await settle(page, 900);
    check(`${tag}: poner la primera contraseña funciona`, s9.passwords.sl_2 === "PrimeraClave#2026");
    const pc = lastCall(calls, "POST", /promoter\/password/); check(`${tag}: la clave nueva va en el cuerpo, solo el token en la URL`, pc && !pc.q.includes("PrimeraClave") && /token=/.test(pc.q)); await ctx.close(); }
  { const { ctx, page } = await ctxOf(w, h); await page.goto(`${base}/promotor`, { waitUntil: "domcontentloaded" }); await settle(page, 1000);
    await page.locator('.pd-links button').first().click(); await settle(page, 200);
    await page.locator('[data-testid="pd-login"] input[type="email"]').fill("amalia@mail.com"); await page.locator('[data-testid="pd-login"] button.aff-submit').click(); await settle(page, 700);
    const a = await page.locator('[data-testid="pd-forgot-done"]').innerText().catch(() => "");
    await page.reload(); await settle(page, 800); await page.locator('.pd-links button').first().click(); await page.locator('[data-testid="pd-login"] input[type="email"]').fill("noexiste@mail.com"); await page.locator('[data-testid="pd-login"] button.aff-submit').click(); await settle(page, 700);
    const b = await page.locator('[data-testid="pd-forgot-done"]').innerText().catch(() => "");
    check(`${tag}: «olvidé mi contraseña» responde igual exista o no el correo`, a && a === b, `${a} / ${b}`);
    await page.goto(`${base}/afiliados/clave?t=rst_sl_1`, { waitUntil: "domcontentloaded" }); await settle(page, 1000);
    check(`${tag}: la página de nueva clave borra el token de la URL`, !/rst_sl_1|t=/.test(page.url()), page.url());
    const inp = page.locator('input[autocomplete="new-password"]'); await inp.nth(0).fill("ClaveRenovada#2027"); await inp.nth(1).fill("ClaveRenovada#2027");
    await page.locator("button.aff-submit").click(); await settle(page, 900);
    check(`${tag}: restablecer la contraseña funciona`, (await page.locator('[data-testid="aff-reset-done"]').count()) === 1 && s9.passwords.sl_1 === "ClaveRenovada#2027");
    await page.screenshot({ path: `${SHOTS}/${tag}-6-clave.png` }); await ctx.close(); }
  { s9.mode.legacy = true; const { ctx, page, errs } = await ctxOf(w, h);
    await page.goto(`${base}/promotor?t=tok_sl_1`, { waitUntil: "domcontentloaded" }); await settle(page, 1800);
    check(`${tag}: servidor sin F18: el panel de la promotora abre y no inventa el desglose por canal`, (await page.locator('[data-testid="pd-page"]').count()) === 1 && (await page.locator('[data-testid="pd-bychannel"] tbody tr').count()) === 0, errs.join(" | "));
    check(`${tag}: servidor sin F18: sin errores de página`, errs.length === 0, errs.join(" | ")); await full(page, `${SHOTS}/${tag}-7-sin-f18.png`); s9.mode.legacy = false; await ctx.close(); }
}

const only = A.only;
if (!only || only === "panel") { await panel(1440, 900); await panel(390, 800); }
if (!only || only === "store") { await store(1440, 900); await store(390, 800); }
await browser.close();
const out = { total: results.length, failed: bad, results };
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
console.log(`\nTOTAL ${results.length} · ok ${results.length - bad} · FALLAN ${bad}`);
process.exit(bad ? 1 : 0);
