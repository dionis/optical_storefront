// F8 «Administración»: guion de escrituras para comparar «antes / después» del rediseño. Registra TODAS las peticiones que la app REAL
// hace al servidor simulado (método, URL con consulta y cuerpo) en orden. Las ESCRITURAS (POST/PUT/PATCH/DELETE) deben salir IDÉNTICAS
// byte a byte antes y después. Las contraseñas de prueba NO se guardan: en el archivo salen como «‹pw len=N sha=XXXXXXXX›».
//   node serve.mjs <dist> 5441 &   ·   BASE=http://127.0.0.1:5441 node f8-guion.mjs ui=antes|despues out=/ruta/peticiones.json [w=1440] [shots=/ruta]
// Guion (cada paso anota una marca):
//   1 Equipo   · alta de un encargado · cambio de rol de Marilin (→ supervisor) · desactivar y reactivar a Luis (confirmación) ·
//                cerrar sesiones de Daniela (confirmación) · contraseña temporal de Luis · tiendas de Marilin (+Op2)
//   2 Config.  · teléfono + recogida en tienda → «Guardar perfil» · «Dar por terminada la puesta en marcha» (confirmación)
//   3 Sincr.   · «Revisión completa» + «Ejecutar ahora» · «Detener» (confirmación) · día de la programación = 15 → «Guardar programación»
//   4 Alertas  · nueva regla · la regla «Anulaciones solicitadas» se apaga (marcar inactiva) y se guarda
//   5 Consumo IA · anotar una recarga de 25 USD
//   6 Mi perfil · teléfono móvil → «Guardar perfil»     7 Seguridad y Bitácora: solo lectura (no debe haber ninguna escritura)
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs";
import crypto from "node:crypto";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5441";
const W = Number(args.w || 1440); const OUT = args.out || "peticiones.json"; const SHOTS = args.shots || ""; const UI = args.ui || "antes";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
mode.role = "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 1000 : 844 }, locale: "es-US", timezoneId: "America/Chicago" });
await install(ctx, { delay: 30, respondFn: respond, calls: [] });
await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), "es"]);
const page = await ctx.newPage(); const errs = [];
page.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 300)));
const PW = /("(?:password|new_password|current_password)"\s*:\s*)"((?:[^"\\]|\\.)*)"/g;
const redact = (s) => s.replace(PW, (_, k, v) => `${k}"‹pw len=${v.length} sha=${crypto.createHash("sha256").update(v).digest("hex").slice(0, 8)}›"`);
const calls = [];
page.on("request", (r) => { const u = new URL(r.url()); if (!/\/medusa/.test(u.pathname)) return; const p = u.pathname.replace(/^.*\/medusa(-staging)?/, ""); calls.push({ m: r.method(), url: p + u.search, body: r.method() === "GET" ? "" : redact(r.postData() || "") }); });
const mark = (name) => calls.push({ mark: name });
const wait = (ms = 500) => page.waitForTimeout(ms);
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${W}.png` }); };
const open = async (q) => { await page.goto(`${BASE}/admin?${q}`, { waitUntil: "domcontentloaded" }); await wait(2600); const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {}); };
const confirmDlg = async () => { const d = page.locator('[role="alertdialog"] .dlg-btn').last(); await d.waitFor({ timeout: 4000 }); await d.click(); await wait(900); };
const btn = (re, scope = page) => scope.getByRole("button", { name: re });
// Etiqueta visible (diseño nuevo) o marcador/aria-label (diseño viejo): el mismo campo.
const fld = (scope, re) => scope.getByLabel(re).or(scope.getByPlaceholder(re));

// ── Equipo: en el diseño nuevo cada persona se edita en un cajón; en el viejo, en su fila ──
const NAME = { u_1: "Ana", u_5: "Rafael", u_3: "Marilin", u_2: "Daniela", u_4: "Carlos", u_6: "Luis" };
async function member(name) {
  if (UI === "antes") return page.locator(".adm-team-item", { hasText: name }).first();
  // después: la fila de la tabla tiene «Editar»; abre el cajón
  const d = page.locator(".ux-drawer");
  if (await d.count()) { await page.keyboard.press("Escape"); await wait(500); }
  const row = page.locator("tr, .dt-card", { hasText: name }).first();
  await btn(/^Editar$|^Edit$/, row).first().click(); await wait(800);
  return page.locator(".ux-drawer").first();
}
async function menuAction(scope, name, re) {
  // después: acciones secundarias en el menú «⋯» del cajón; antes: botón directo
  if (UI === "antes") { await btn(re, scope).first().click(); return; }
  const more = page.locator(".ux-drawer .ux-more-btn").first(); await more.click(); await wait(250);
  await page.getByRole("menuitem", { name: re }).first().click();
}

// ═════ 1 Equipo ═════
await open("tab=team"); mark("1 equipo");
{
  // 1a alta
  if (UI === "despues") { await btn(/Añadir persona/).first().click(); await wait(600); }
  const form = UI === "antes" ? page.locator(".adm-team-form") : page.locator(".ux-drawer").first();
  await form.locator('input[type="email"]').fill("paula.prueba@opticaelrancho.com");
  await form.locator('input[minlength="8"]').first().fill("Temporal-F8-01");
  await fld(form, /^Nombre/).first().fill("Paula");
  await fld(form, /^Apellidos/).first().fill("Prueba");
  await fld(form, /^Rol/).first().selectOption("manager");
  await shot("g1a-alta");
  await btn(/Crear encargado/, form).click(); await wait(1200); mark("1a alta de un encargado");
  if (UI === "despues" && await page.locator(".ux-drawer").count()) { await page.keyboard.press("Escape"); await wait(500); }
  // 1b rol de Marilin
  let sc = await member("Marilin");
  await sc.getByLabel(/^Rol$/).first().selectOption("supervisor"); await wait(1000); mark("1b Marilin → supervisor");
  // 1c tiendas de Marilin (lista desplegable: se guarda al cerrar)
  const sp = sc.locator("details.adm-team-stores").first();
  await sp.locator("summary").click(); await wait(300);
  await sp.locator("label", { hasText: "Op2" }).locator("input").check(); await wait(200);
  await sp.locator("summary").click(); await wait(1000); mark("1c tiendas de Marilin = Op1 + Op2");
  await shot("g1c-tiendas");
  // 1d desactivar y reactivar a Luis
  sc = await member("Luis");
  await menuAction(sc, "Luis", /^Desactivar$|^Deactivate$/); await confirmDlg(); mark("1d Luis desactivado");
  sc = await member("Luis");
  await menuAction(sc, "Luis", /^Reactivar$|^Reactivate$/); await wait(900); mark("1e Luis reactivado");
  // 1f cerrar sesiones de Daniela
  sc = await member("Daniela");
  await menuAction(sc, "Daniela", /Cerrar sus sesiones|Sign out their sessions/); await confirmDlg(); mark("1f sesiones de Daniela cerradas");
  // 1g contraseña temporal de Luis
  sc = await member("Luis");
  await menuAction(sc, "Luis", /^Contraseña$|^Password$|Restablecer/); await wait(400);
  await sc.locator('input[aria-label^="Contraseña temporal"], input[placeholder^="Contraseña temporal"]').last().fill("Temporal-F8-02");
  await shot("g1g-contrasena");
  await btn(/Cambiar contraseña/, sc).click(); await wait(1000); mark("1g contraseña temporal de Luis");
  if (UI === "despues" && await page.locator(".ux-drawer").count()) { await page.keyboard.press("Escape"); await wait(400); }
}
// ═════ 2 Configuración ═════
await open("tab=setup"); mark("2 configuración");
{
  await page.getByRole("tab", { name: /Perfil de la óptica/ }).first().click().catch(() => {}); await wait(400); // F11: el perfil está en su pestaña
  await page.getByLabel(/^Teléfono de atención/).first().fill("+1 713 555 0199");
  const pk = page.getByLabel(/Los pacientes pueden recoger/).first(); await pk.check(); await wait(300);
  await page.getByLabel(/^Dirección/).first().fill("1234 Calle Principal, Houston TX"); await wait(200);
  await shot("g2-config");
  await btn(/^Guardar perfil$/).first().click(); await wait(1500); mark("2a guardar perfil");
  await page.getByRole("tab", { name: /Primeros pasos/ }).first().click().catch(() => {}); await wait(400);
  await btn(/Dar por terminada/).first().click(); await confirmDlg(); await wait(900); mark("2b puesta en marcha terminada");
}
// ═════ 3 Sincronización ═════
await open("tab=catalogsync"); mark("3 sincronización");
{
  await page.getByLabel(/Revisión completa/).first().check(); await wait(200);
  await btn(/^Ejecutar ahora$/).first().click(); await wait(1500); mark("3a ejecutar ahora (revisión completa)");
  await shot("g3a-corriendo");
  await btn(/^Detener$/).first().click(); await confirmDlg(); mark("3b detener la corrida");
  await page.getByRole("tab", { name: /Programación/ }).first().click().catch(() => {}); await wait(400); // F11: pestaña de la programación
  await page.getByLabel(/^Día del mes/).first().selectOption("15"); await wait(200);
  await btn(/Guardar programación/).first().click(); await wait(1200); mark("3c guardar programación (día 15)");
}
// ═════ 4 Alertas ═════
await open("tab=alerts"); mark("4 alertas");
{
  await btn(/Nueva regla/).first().click(); await wait(600);
  const f = UI === "antes" ? page : page.locator(".ux-drawer").first();
  await f.getByLabel(/^Regla/).first().fill("Prueba F8"); await f.getByLabel(/^Direcciones de email/).first().fill("dueno@opticaelrancho.com");
  await shot("g4a-regla");
  await btn(/Guardar regla/, f).first().click(); await wait(1300); mark("4a nueva regla");
  const row = page.locator("tr, .dt-card", { hasText: "Anulaciones solicitadas" }).first();
  await btn(/^Editar$/, row).first().click(); await wait(700);
  const f2 = UI === "antes" ? page.locator(".alr-form") : page.locator(".ux-drawer").first();
  await f2.getByLabel(/^\s*Activa/).first().uncheck(); await wait(200);
  await btn(/Guardar regla/, f2).first().click(); await wait(1300); mark("4b regla «Anulaciones solicitadas» inactiva");
}
// ═════ 5 Consumo IA ═════
await open("tab=aiusage"); mark("5 consumo IA");
{
  await btn(/Anotar recarga/).first().click(); await wait(600);
  const f = page.locator("form.ai-form, .ux-drawer").first();
  await f.getByLabel(/^Monto/).first().fill("25"); await wait(200);
  await btn(/^Guardar$/, f).first().click(); await wait(1300); mark("5a recarga de 25 USD");
}
// ═════ 6 Mi perfil ═════
await open("tab=profile"); mark("6 mi perfil");
{
  await page.getByLabel(/^Teléfono móvil/).first().fill("+1 305 555 0177"); await wait(200);
  await btn(/^Guardar perfil$/).first().click(); await wait(1300); mark("6a perfil propio: móvil");
}
// ═════ 7 Solo lectura ═════
await open(UI === "antes" ? "tab=security" : "tab=security"); mark("7a seguridad (lectura)");
await open(UI === "antes" ? "tab=audit" : "tab=logbook&sub=changes"); mark("7b bitácora: cambios (lectura)");
await open(UI === "antes" ? "tab=oplog" : "tab=logbook&sub=ops"); mark("7c bitácora: operaciones (lectura)");
mark("errores de página: " + JSON.stringify(errs));
fs.writeFileSync(OUT, JSON.stringify(calls, null, 1));
const w = calls.filter((c) => c.m && c.m !== "GET");
console.log("peticiones", calls.filter((c) => c.m).length, "escrituras", w.length, "errores", errs.length, errs.join(" | "));
for (const c of w) console.log(" ", c.m, c.url, c.body.slice(0, 150));
await b.close();
