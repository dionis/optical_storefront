// F11 · O1 «Acción principal siempre a la vista»: para cada pantalla con formulario o asistente (y cada paso de Nueva venta), mide con
// getBoundingClientRect si el botón principal está DENTRO de la ventana sin desplazarse (scrollY = 0) y también tras desplazarse al final
// de la página. Tamaños: 1440×900, 1280×720 y 390×844. Imprime la tabla y guarda JSON.
//   BASE=http://127.0.0.1:5601 node f11-accion-visible.mjs w=1440 h=900 out=/ruta/accion.json [shots=/ruta]
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const BASE = process.env.BASE || "http://127.0.0.1:5601"; const W = Number(args.w || 1440), H = Number(args.h || (W > 900 ? 900 : 844)); const SHOTS = args.shots || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
mode.role = "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: H }, locale: "es-US", timezoneId: "America/Chicago", hasTouch: W <= 768 });
await install(ctx, { delay: 20, respondFn: respond, calls: [] });
await ctx.addInitScript(([s]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); localStorage.setItem("adm_briefing_seen", String(Date.now())); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); const o = {}; for (const k of ["u_owner", "u_1", "u_2", "u_3", "u_4", "u_supervisor", "u_manager", "u_seller"]) o[k] = day; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 })]);
const page = await ctx.newPage(); const errs = [];
page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
const wait = (ms = 350) => page.waitForTimeout(ms);
const rows = [];
// Mide un botón (locator) a scrollY=0 y al final de la página.
async function check(name, loc, extra = {}) {
  // `keep`: formulario recién abierto con un clic; se mide donde el usuario queda (la pantalla lo lleva a la vista), sin volver arriba.
  if (!extra.keep) await page.evaluate(() => window.scrollTo(0, 0)); await wait(150);
  let r = null;
  if (await loc.count()) {
    const el = loc.first();
    const m0 = await el.evaluate((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height, vis: r.width > 0 && r.height > 0 && cs.visibility !== "hidden", sy: scrollY, ih: innerHeight, iw: innerWidth, sh: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) }; });
    r = m0;
  }
  const ok = !!r && r.vis && r.top >= 0 && r.bottom <= r.ih + 0.5 && r.left >= 0 && r.right <= r.iw + 0.5 && (extra.keep || r.sy === 0);
  rows.push({ name, ok, found: !!r, top: r ? Math.round(r.top) : null, bottom: r ? Math.round(r.bottom) : null, ih: r ? r.ih : H, h: r ? Math.round(r.h) : null, page: r ? +(r.sh / r.ih).toFixed(2) : null, ...extra });
  console.log(ok ? "OK   " : r ? "FUERA" : "NOHAY", name.padEnd(34), r ? `top ${Math.round(r.top)} bottom ${Math.round(r.bottom)} / ${r.ih}  alto ${Math.round(r.h)}  pág ${(r.sh / r.ih).toFixed(2)}` : "(sin botón)");
  if (!ok && r && process.env.DBG) console.log(await loc.first().evaluate((e) => { const out = []; for (let n = e; n && n !== document.body; n = n.parentElement) { const c = getComputedStyle(n); out.push(`${n.tagName}.${String(n.className).slice(0, 28)} ov=${c.overflowX}/${c.overflowY} pos=${c.position} disp=${c.display}`); } return out.join("\n"); }));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name.replace(/[^a-z0-9]+/gi, "-")}-${W}.png` });
}
const closeWelcome = async () => { const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {}); };
const go = async (tab) => { await page.goto(`${BASE}/admin?tab=${tab}`, { waitUntil: "domcontentloaded" }); await wait(1900); await closeWelcome(); };
const fill = async (sel, v) => { const l = page.locator(sel).first(); await l.fill(v); await l.blur(); };
const nextBtn = () => page.locator(".pos-nav button").last();
async function advance() { await wait(500); await nextBtn().click(); await wait(500); for (let i = 0; i < 6; i++) { const d = page.locator(".dlg-backdrop").first(); if (!(await d.count())) break; await d.locator(".dlg-actions button").last().click(); await wait(500); } }
const stepOn = () => page.locator(".pos-steps li.on .pos-step-txt").innerText().catch(() => "");

// ───── Nueva venta: cada paso ─────
await go("pos"); await page.waitForSelector(".pos-steps", { timeout: 8000 });
await fill("input[name=first_name]", "Carlos"); await fill("input[name=last_name]", "Mena"); await fill("input[name=email]", "carlos.mena@example.com"); await fill("input[name=phone]", "(305) 555-0188"); await wait(800);
await page.locator("input[type=date]").first().fill("1985-03-14"); await wait(200);
await page.locator(".pos-wears input[type=radio]").nth(1).check(); await wait(300);
await check("venta-1-cliente", nextBtn());
await advance();
await page.locator(".pos-ac input[role=combobox]").fill("DC25"); await wait(900); await page.locator(".pos-ac-row").first().click(); await wait(300);
await page.locator(".pos-ac-variants button").nth(1).click().catch(() => {}); await wait(400);
await check("venta-2-montura", nextBtn());
await advance();
for (const [e, v] of [["od", ["-2.25", "-0.50", "180"]], ["os", ["-2.00", "-0.75", "175"]]]) for (const [i, k] of ["sph", "cyl", "axis"].entries()) await page.locator(`#new-${e}-${k}`).fill(v[i]).catch(() => {});
await page.locator("#new-pd").fill("63").catch(() => {}); await wait(300);
await check("venta-3-receta", nextBtn());
await advance();
await page.locator(".pos-lens select").nth(3).selectOption({ index: 1 }).catch(() => {}); await wait(500);
await check("venta-4-lentes", nextBtn());
await advance();
await wait(700);
await check("venta-5-precio", nextBtn(), { total: await page.locator(".pos-run, .ux-actionbar-sum").first().evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }).catch(() => null) });
await advance();
await page.locator(".pos-pay select").first().selectOption("cash").catch(() => {}); await wait(200);
await page.locator(".pos-pay").first().locator("input[inputmode=decimal]").first().fill("50").catch(() => {}); await wait(300);
await check("venta-6-pago (Confirmar)", nextBtn(), { total: await page.locator(".pos-run, .ux-actionbar-sum").first().evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }).catch(() => null) });
await nextBtn().click(); await wait(600);
for (let i = 0; i < 6; i++) { const d = page.locator(".dlg-backdrop").first(); if (!(await d.count())) break; await d.locator(".dlg-actions button").last().click(); await wait(700); }
await wait(800);
await check("venta-7-hecha (Nueva venta)", page.locator(".pos-done > button.primary"));

// ───── Caja ─────
await go("cash");
await check("caja-cerrar (botón)", page.getByRole("button", { name: /Cerrar caja/ }));
await page.getByRole("button", { name: /Cerrar caja/ }).first().click().catch(() => {}); await wait(700);
await check("caja-cierre (confirmar cierre)", page.locator(".cash-card button.primary, .cash-card .cash-foot button.primary").last());
await page.keyboard.press("Escape"); await wait(300);
await page.getByRole("button", { name: /Registrar movimiento/ }).first().click().catch(() => {}); await wait(400);
await check("caja-movimiento (Registrar)", page.locator(".cash-form button.primary").first(), { keep: true });

// ───── Cobros pendientes ─────
await go("pendingbalances");
await page.getByRole("button", { name: /^Cobrar/ }).first().click().catch(() => {}); await wait(700);
await check("cobros-cobrar (confirmar)", page.locator(".pb-collect button.primary, .adm-collect button.primary, .ux-drawer button.primary, .cash-card button.primary, tr.pb-expand button.primary").last());

// ───── Configuración y formularios ─────
await go("setup"); await page.getByRole("tab", { name: /Perfil/ }).first().click().catch(() => {}); await wait(500); await check("setup-guardar-perfil", page.getByRole("button", { name: /Guardar perfil/ }));
await go("posconfig"); await page.getByRole("tab", { name: /Límites/ }).first().click().catch(() => {}); await wait(500); await check("posconfig-guardar (límites)", page.getByRole("button", { name: /^Guardar$/ }).first());
await go("alerts"); await page.getByRole("button", { name: /Nueva regla/ }).first().click().catch(() => {}); await wait(600);
await check("alertas-guardar-regla", page.locator(".ux-drawer button.primary, .ux-drawer-foot button.primary").last());
await go("catalogsync"); await page.getByRole("tab", { name: /Programación/ }).first().click().catch(() => {}); await wait(500); await check("sync-guardar-programacion", page.getByRole("button", { name: /Guardar programación/ }));
await go("team"); await page.getByRole("button", { name: /Añadir persona/ }).first().click().catch(() => {}); await wait(600);
await check("equipo-edicion (guardar/añadir)", page.locator(".ux-drawer button.primary, .ux-drawer-foot button.primary").last());
await go("promotions"); await page.getByRole("button", { name: /Nueva promoción/ }).first().click().catch(() => {}); await wait(600);
await check("promos-edicion (guardar)", page.locator(".ux-actionbar button.primary").last());
await go("products"); await page.goto(`${BASE}/admin?tab=products&sub=rules`, { waitUntil: "domcontentloaded" }); await wait(2200); await closeWelcome();
await check("reglas (acción principal)", page.locator("main button.primary, main .btn-sm.primary, main .btn-xs.primary, main .ux-btn.primary").first());
await go("storecosts"); await check("costos-tienda (añadir costo)", page.getByRole("button", { name: /Añadir costo/ }));
await page.getByRole("button", { name: /Añadir costo/ }).first().click().catch(() => {}); await wait(500); await check("costos-tienda-form (Guardar)", page.locator(".ux-actionbar button.primary").last(), { keep: true });
await go("profile"); await check("perfil-guardar", page.getByRole("button", { name: /Guardar perfil/ }));

console.log("\nerrores de página:", errs.length); for (const e of errs.slice(0, 5)) console.log(" ", e);
const okN = rows.filter((r) => r.ok).length;
console.log(`RESULTADO ${W}x${H}: ${okN}/${rows.length} a la vista sin desplazarse`);
if (args.out) fs.writeFileSync(args.out, JSON.stringify({ W, H, rows, errs }, null, 1));
await b.close();
