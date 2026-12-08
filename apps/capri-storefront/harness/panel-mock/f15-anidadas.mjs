// F15 · Ventanas de detalle ANIDADAS: (1) las seis cifras de «Costos del Ejecutivo» abren su ventana DENTRO de la ventana «Costos y margen» del Ejecutivo;
// (2) las cinco cifras del cajón de un promotor abren su ventana ENCIMA del cajón. En ambos: Esc cierra SOLO la de encima y el foco vuelve a la tarjeta.
// Uso: PORT=5881 node f15-anidadas.mjs
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
const port = process.env.PORT || 5881;
mode.role = "owner";
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-US", timezoneId: "America/Chicago" });
await install(ctx, { delay: 15, respondFn: respond, calls: [] });
await ctx.addInitScript(([s]) => { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_period", JSON.stringify({ period: "month", explicit: true })); const o = {}; for (const k of ["u_owner", "u_1", "u_manager", "u_seller", "u_supervisor", "u_2", "u_3", "u_4"]) o[k] = "2026-12-05"; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 })]);
const page = await ctx.newPage(); const errs = [];
page.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
await page.clock.setFixedTime(new Date("2026-12-05T18:00:00-06:00"));

// Qué dice la ventana de encima: cifra, cuenta (fórmula), Total o «sin desglose».
const peek = () => page.evaluate(() => { const ms = [...document.querySelectorAll("[role=dialog]")].filter((d) => d.querySelector("[data-testid=detail-modal]")); const d = ms[ms.length - 1]; if (!d) return "—"; const t = (s) => d.querySelector(s)?.innerText?.replace(/\s+/g, " ") || ""; return `fig=${t("[data-testid=dm-figure]")} | ${d.querySelector("[data-testid=dm-formula]") ? "fórmula=" + t("[data-testid=dm-formula-result-v]") : d.querySelector(".ux-dnoexact") ? "SIN DESGLOSE: " + t(".ux-dnoexact").slice(0, 70) : "total=" + [...d.querySelectorAll("[data-testid=dm-total]")].map((x) => x.innerText.replace(/\s+/g, " ")).join(" ‖ ")}`; });
let bad = 0; const ok = (n, c, x = "") => { console.log((c ? "OK  " : "MAL ") + n + (x ? " · " + x : "")); if (!c) bad++; };
// 1) Ejecutivo → ventana «Costos y margen» → cada cifra
await page.goto(`http://127.0.0.1:${port}/admin?tab=exec`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2500);
const sec = page.locator("button", { hasText: /Costos y margen/ }).first();
if (await sec.count()) {
  await sec.click(); await page.waitForTimeout(2500);
  const n = await page.locator("[role=dialog] .exc-kpis .cx-kpi.clickable").count();
  ok("Ejecutivo · Costos y margen: seis cifras clicables", n === 6, String(n));
  for (let i = 0; i < n; i++) {
    const card = page.locator("[role=dialog] .exc-kpis .cx-kpi.clickable").nth(i);
    const label = ((await card.innerText()) || "").replace(/\s+/g, " ").slice(0, 28);
    await card.click(); await page.waitForTimeout(1800);
    const dlgs = await page.locator("[role=dialog]").count();
    console.log("      ", await peek());
    const inner = await page.locator("[role=dialog] [data-testid=detail-modal]").count();
    await page.keyboard.press("Escape"); await page.waitForTimeout(500);
    const left = await page.locator("[role=dialog]").count();
    const focus = await page.evaluate(() => document.activeElement?.closest(".cx-kpi")?.className || "");
    ok(`  cifra ${i} «${label}»: abre encima (${dlgs} ventanas), Esc deja 1, foco a la tarjeta`, dlgs >= 2 && inner >= 1 && left === 1 && /cx-kpi/.test(focus), `dlg=${dlgs} left=${left} focus=${focus.slice(0, 20)}`);
  }
  await page.keyboard.press("Escape");
} else ok("Ejecutivo: no se halló la sección «Costos y margen»", false);
// 2) Referidos → cajón de un promotor → cifras
await page.goto(`http://127.0.0.1:${port}/admin?tab=referrals`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2500);
const opener = page.locator("button.btn-xs.primary").first();
if (await opener.count()) {
  await opener.click(); await page.waitForTimeout(1800);
  const kp = page.locator("[role=dialog] .cost-kpi-row button.cost-kpi");
  const n = await kp.count();
  ok("Promotor: cinco cifras clicables en el cajón", n === 5, String(n));
  for (let i = 0; i < n; i++) {
    const card = kp.nth(i); const label = ((await card.innerText()) || "").replace(/\s+/g, " ").slice(0, 24);
    await card.click(); await page.waitForTimeout(1500);
    const dlgs = await page.locator("[role=dialog]").count();
    console.log("      ", await peek());
    const vis = await page.evaluate(() => { const m = document.querySelector("[data-testid=detail-modal]"); if (!m) return false; const r = m.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + 40); return Boolean(e && m.contains(e)); });
    await page.keyboard.press("Escape"); await page.waitForTimeout(500);
    const left = await page.locator("[role=dialog]").count();
    const focus = await page.evaluate(() => document.activeElement?.className || "");
    ok(`  cifra ${i} «${label}»: ventana encima del cajón (${dlgs}), Esc deja el cajón, foco a la tarjeta`, dlgs >= 2 && vis && left === 1 && /cost-kpi/.test(focus), `vis=${vis} left=${left} focus=${String(focus).slice(0, 20)}`);
  }
} else ok("Referidos: no se halló cómo abrir un promotor", false);
console.log("errores de página:", errs.length ? errs.join(" | ") : "ninguno"); if (errs.length) bad++;
await b.close(); console.log("MALOS:", bad);
