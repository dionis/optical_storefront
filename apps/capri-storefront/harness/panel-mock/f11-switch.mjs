// F11 · parte 0 «Interruptores sin espera»: mide, en la app REAL (dist) contra el servidor simulado con 1500 ms de retardo
// artificial en CADA petición (lecturas y escrituras), seis interruptores del panel:
//   1 Exposición de una montura en una tienda (el ojo de Monturas)      4 «Activo» de una partida de costo (Reglas y comisiones)
//   2 «TODAS» (interruptor general de una marca, con confirmación)      5 Alerta de ventas (casilla «Activa» del cajón + Guardar)
//   3 «Se cobra» de una regla por venta (tienda Op2 elegida)            6 Persona del equipo: Desactivar (menú + confirmación)
// Por cada uno anota: ms desde el clic hasta el cambio VISIBLE, si apareció un esqueleto/«cargando» mientras se guardaba,
// si la pantalla saltó (desplazamiento o posición del control) y, con el POST respondiendo 500, que el control vuelve atrás
// y aparece el aviso de error con «Reintentar».
//   node serve.mjs <dist> <puerto> &     (la app)         ·   Vite en 5420 sirviendo harness/finance.html (el simulador)
//   BASE=http://127.0.0.1:5462 AYUDA=http://127.0.0.1:5420 node f11-switch.mjs out=/ruta/f11.json [lag=1500] [w=1440]
// Con el build ANTERIOR (sin F11) el script corre igual y mide el «antes» (los selectores nuevos no se usan).
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { puente } from "./f7-puente.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5462"; const AYUDA = process.env.AYUDA || "http://127.0.0.1:5420";
const W = Number(args.w || 1440); const OUT = args.out || "f11-switch.json"; const LAG = Number(args.lag || 1500);
mode.role = "owner";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 1000 : 844 }, locale: "es-US", timezoneId: "America/Chicago" });
await install(ctx, { delay: 30, respondFn: respond, calls: [] });
await puente(ctx, { ayuda: AYUDA });
// Retardo y fallo artificiales: esta ruta se registró la última, así que corre primero y luego deja pasar (fallback).
const net = { lag: 0, fail: false, writes: [] };
await ctx.route(/\/medusa\//, async (route) => {
  const req = route.request(); const m = req.method();
  if (m === "OPTIONS") return route.fallback();
  if (net.lag) await sleep(net.lag);
  if (m !== "GET") {
    net.writes.push(`${m} ${new URL(req.url()).pathname.replace(/^.*\/medusa(-staging)?/, "")}`);
    if (net.fail) return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "simulated" }) });
  }
  return route.fallback();
});
await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), "es"]);
const page = await ctx.newPage(); const errs = [];
page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
const wait = (ms = 500) => page.waitForTimeout(ms);
async function open(q) {
  net.lag = 0; net.fail = false;
  await page.goto(`${BASE}/admin?${q}`, { waitUntil: "domcontentloaded" }); await wait(2800);
  const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {});
}

/**
 * Mide un clic. `find` (cuerpo de función en la página) devuelve el elemento del control; `read(el)` su estado visible;
 * `click` (opcional) el elemento que se pulsa si no es el propio control. Devuelve ms hasta el primer cambio visible,
 * esqueletos vistos, salto de pantalla y el estado final.
 */
async function measure({ find, read, click }) {
  return page.evaluate(async ([findSrc, readSrc, clickSrc, lag]) => {
    const find = new Function(`return (${findSrc})`)(); const read = new Function(`return (${readSrc})`)();
    const clickEl = clickSrc ? new Function(`return (${clickSrc})`)() : null;
    const ctl = find(); if (!ctl) return { error: "control no encontrado" };
    const scrollers = () => [window.scrollY, ...[...document.querySelectorAll(".pm-scroll, .adm-main, main")].map((e) => e.scrollTop)];
    const base = scrollers(); const top0 = ctl.getBoundingClientRect().top;
    const before = read(ctl); const t0 = performance.now();
    (clickEl ? clickEl() : ctl).click();
    let ms = null; let after = before;
    const check = () => { const e = find(); const v = e ? read(e) : null; if (v !== before && ms === null) { ms = performance.now() - t0; after = v; } };
    check();
    const skel = new Set(); let jump = 0; let topJump = 0;
    const SK = ".ux-skel, .ux-skel-rows, .ux-skel-kpis, .ux-kpi-skel, .adm-src-note.loading";
    const until = t0 + lag + 900;
    await new Promise((res) => {
      const tick = () => {
        check();
        document.querySelectorAll(SK).forEach((e) => skel.add(e.className));
        scrollers().forEach((v, i) => { jump = Math.max(jump, Math.abs(v - (base[i] ?? v))); });
        const e = find(); if (e) topJump = Math.max(topJump, Math.abs(e.getBoundingClientRect().top - top0));
        if (performance.now() < until) requestAnimationFrame(tick); else res();
      };
      requestAnimationFrame(tick);
    });
    const e = find();
    return { ms, before, after, final: e ? read(e) : null, skeleton: [...skel], scrollJump: Math.round(jump), topJump: Math.round(topJump) };
  }, [find.toString(), read.toString(), click ? click.toString() : null, net.lag]);
}
/** Tras un POST 500: ¿el control volvió atrás y apareció el aviso con «Reintentar»? */
async function failCheck({ find, read }) {
  await page.waitForTimeout(LAG + 700);
  return page.evaluate(([fs, rs]) => {
    const find = new Function(`return (${fs})`)(); const read = new Function(`return (${rs})`)();
    const e = find();
    return { value: e ? read(e) : null, retry: document.querySelectorAll(".ux-toast-retry").length, toasts: [...document.querySelectorAll('[role="alert"], [role="status"]')].map((n) => n.textContent.trim().slice(0, 60)).filter(Boolean).slice(0, 3) };
  }, [find.toString(), read.toString()]);
}

const rows = [];
async function run(name, { setup, spec, pre, post, noRevert = false }) {
  const out = { name };
  try {
    await setup(); await wait(300);
    net.lag = LAG; net.fail = false; net.writes = [];
    if (pre) await pre();
    out.ok = await measure(spec);
    if (post && !noRevert) out.post = await post();
    else if (post) out.post = await post();
    await wait(LAG * 2 + 600); // deja terminar escrituras y relecturas
    out.writes = [...net.writes];
    // Con error 500
    await setup(); await wait(300);
    net.lag = LAG; net.fail = true; net.writes = [];
    if (pre) await pre();
    const f = await measure(spec);
    const chk = await failCheck(spec);
    if (post && noRevert) { const p2 = await post(); out.failSave = { ...p2, toastsAfter: await page.evaluate(() => [...document.querySelectorAll('[role="alert"]')].map((n) => n.textContent.trim().slice(0, 60))), retryButtons: await page.evaluate(() => document.querySelectorAll(".ux-toast-retry").length), drawerOpen: await page.evaluate(() => Boolean(document.querySelector(".f8-check input"))) }; }
    out.fail = { ms: f.ms, moved: f.after, reverted: chk.value === f.before, value: chk.value, retryButtons: chk.retry, toasts: chk.toasts };
    net.fail = false;
  } catch (e) { out.error = String(e).slice(0, 200); }
  rows.push(out);
  console.log(JSON.stringify(out));
}
const ACTIVE = "Activo";
const clickSel = (sel) => page.evaluate((s) => document.querySelector(s)?.click(), sel);

// 1 · Exposición de una montura en una tienda (el ojo)
await run("1 exposición montura/tienda", {
  setup: () => open("tab=products&sub=frames"),
  spec: { find: () => document.querySelector(".pm-eye"), read: (e) => e.getAttribute("aria-pressed") },
});
// 2 · «TODAS» (interruptor general de la marca; apagar pide confirmación: se mide desde «Confirmar»)
await run("2 «TODAS» de una marca", {
  setup: () => open("tab=products&sub=frames"),
  pre: async () => { await page.evaluate(() => { const l = document.querySelector(".pm-chain"); l.setAttribute("data-f11", "1"); l.querySelector("input").click(); }); await page.waitForSelector(".dlg-btn-danger", { timeout: 4000 }); },
  spec: { find: () => document.querySelector('.pm-chain[data-f11="1"] input'), read: (e) => String(e.checked), click: () => document.querySelector(".dlg-btn-danger") },
});
// 3 · «Se cobra» de una regla por venta (Op2)
const rulesSetup = async () => {
  await page.goto(`${BASE}/admin?tab=products&sub=rules`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => { try { localStorage.setItem("adm_active_store", "est_02"); } catch {} });
  await open("tab=products&sub=rules");
  await ensureOpen("Costos por venta", 'input[aria-label="Se cobra en cada venta de esta tienda"]');
};
async function ensureOpen(title, probe) {
  if (await page.locator(probe).count()) return;
  await page.getByText(title, { exact: true }).first().click(); await wait(500);
}
await run("3 «Se cobra» de una regla", {
  setup: rulesSetup,
  spec: { find: () => document.querySelector('input[aria-label="Se cobra en cada venta de esta tienda"]'), read: (e) => String(e.checked) },
});
// 4 · «Activo» de una partida de costo
await run("4 «Activo» de una partida de costo", {
  setup: async () => { await rulesSetup(); await ensureOpen("Costos fijos de tienda", '.fin-c.flag[data-label="Activo"] input'); },
  spec: { find: () => document.querySelector('.fin-c.flag[data-label="Activo"] input'), read: (e) => String(e.checked) },
});
// 5 · Alerta de ventas: casilla «Activa» del cajón y Guardar (la lista no debe taparse con esqueleto)
await run("5 alerta (casilla del cajón + Guardar)", {
  setup: async () => { await open("tab=alerts"); await page.getByText("Resumen diario del dueño").first().click(); await page.waitForSelector(".f8-check input", { timeout: 4000 }); await wait(300); },
  spec: { find: () => document.querySelector(".f8-check input"), read: (e) => String(e.checked) },
  noRevert: true,
  post: async () => {
    // Guardar y vigilar que la lista no se tape con un esqueleto durante el guardado.
    const r = await page.evaluate(async () => {
      const btn = [...document.querySelectorAll("button")].find((x) => /Guardar regla/.test(x.textContent.trim()));
      if (!btn) return { error: "sin botón Guardar" };
      const skel = new Set(); const t0 = performance.now(); btn.click();
      await new Promise((res) => { const tick = () => { document.querySelectorAll(".ux-skel, .ux-skel-rows, .adm-src-note.loading").forEach((e) => skel.add(e.className)); if (performance.now() - t0 < 3600) requestAnimationFrame(tick); else res(); }; requestAnimationFrame(tick); });
      return { skeletonAfterSave: [...skel] };
    });
    return r;
  },
});
// 6 · Persona del equipo: Desactivar (se mide desde «Confirmar»; la fila queda atenuada «Inactivo»)
await run("6 persona del equipo (Desactivar)", {
  setup: async () => { await open("tab=team"); },
  pre: async () => {
    // El estado del servidor simulado se queda: la prueba con error usa a otra persona (la anterior ya quedó desactivada).
    await page.evaluate((mail) => {
      const tr = [...document.querySelectorAll("tr")].find((r) => r.textContent.includes(mail));
      tr?.setAttribute("data-f11", "1"); tr?.click();
    }, net.fail ? "dan@opticaelrancho.com" : "marilin@opticaelrancho.com");
    await page.waitForSelector(".ux-more-btn", { timeout: 4000 });
    await page.evaluate(() => document.querySelector(".ux-more-btn")?.click());
    await wait(300);
    await page.evaluate(() => [...document.querySelectorAll('[role="menuitem"]')].find((x) => /^Desactivar$/.test(x.textContent.trim()))?.click());
    await page.waitForSelector(".dlg-btn-danger", { timeout: 4000 });
  },
  spec: { find: () => document.querySelector('tr[data-f11="1"]'), read: (e) => String(/f8-off/.test(e.className)), click: () => document.querySelector(".dlg-btn-danger") },
});

console.log("\n| Interruptor | ms hasta el cambio visible | esqueleto | salto (scroll / control) | 500 → vuelve | aviso «Reintentar» |");
console.log("|---|---|---|---|---|---|");
for (const r of rows) {
  const o = r.ok || {}; const f = r.fail || {};
  console.log(`| ${r.name} | ${o.ms == null ? "sin cambio" : o.ms.toFixed(1)} | ${(o.skeleton || []).length || (r.post?.skeletonAfterSave || []).length ? "SÍ" : "no"} | ${o.scrollJump ?? "?"} / ${o.topJump ?? "?"} px | ${f.reverted ? "sí" : "NO"} | ${f.retryButtons ? "sí (" + f.retryButtons + ")" : "NO"} |`);
}
console.log("errores de página:", JSON.stringify(errs));
fs.writeFileSync(OUT, JSON.stringify({ lag: LAG, w: W, rows, errs }, null, 1));
await b.close();
