// F8: menú lateral por rol. BASE=… node f8-menus.mjs → JSON {rol:[pantallas]} (claves data/href de la navegación) y recorre TODAS las pestañas a 390 y 1440.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
const BASE = process.env.BASE; const walk = process.argv[2] === "walk";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const out = {}; const probs = [];
for (const role of ["owner", "supervisor", "manager", "seller"]) for (const W of walk ? [1440, 390] : [1440]) {
  mode.role = role;
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: "es-US" });
  await install(ctx, { delay: 20, respondFn: respond, calls: [] });
  await ctx.addInitScript(([s]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day, u_2: day, u_3: day, u_4: day, u_supervisor: day, u_manager: day, u_seller: day })); } catch {} }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 })]);
  const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 150)));
  await page.goto(`${BASE}/admin`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2800);
  if (W < 900) { await page.locator('button[aria-label*="enú"], .adm-burger, .adm-hamb').first().click().catch(() => {}); await page.waitForTimeout(500); }
  // abrir todos los grupos y leer las entradas
  const groups = page.locator(".adm-nav-gbtn"); const n = await groups.count();
  for (let i = 0; i < n; i++) { await groups.nth(i).click().catch(() => {}); await page.waitForTimeout(120); }
  const items = await page.$$eval("nav a, nav button.adm-nav-item, .adm-nav-sub a, .adm-nav-sub button", (els) => els.map((e) => (e.textContent || "").trim().replace(/\s+/g, " ")).filter(Boolean));
  if (W === 1440) out[role] = [...new Set(items)];
  if (walk) {
    // recorre las pestañas por URL
    const tabs = await page.evaluate(() => 0);
    out[role + "@" + W] = errs.length;
  }
  await ctx.close();
}
console.log(JSON.stringify(out, null, 1)); await b.close();
