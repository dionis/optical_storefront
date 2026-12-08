// F8: recorre TODAS las pestañas (?tab=) con un rol y un ancho; anota desbordamiento horizontal, claves sin traducir, límite de errores y errores de página.
// BASE=… node f8-recorrido.mjs role=owner w=390 keys=a,b,c
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE; const role = args.role; const W = Number(args.w); const keys = args.keys.split(",");
mode.role = role;
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 900 : 844 }, locale: "es-US" });
await install(ctx, { delay: 15, respondFn: respond, calls: [] });
await ctx.addInitScript(([s]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day, u_2: day, u_3: day, u_4: day, u_supervisor: day, u_manager: day, u_seller: day })); } catch {} }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 })]);
const page = await ctx.newPage(); let errs = [];
page.on("pageerror", (e) => errs.push(String(e).slice(0, 150)));
const bad = []; let n = 0;
for (const k of keys) {
  errs = [];
  await page.goto(`${BASE}/admin?tab=${k}`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(1700);
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, raw: (document.body.innerText.match(/\badm\.[a-z0-9_.]+/gi) || []).slice(0, 3), boundary: /Algo salió mal|Something went wrong/.test(document.body.innerText) }));
  n++;
  if (m.sw > m.iw + 1 || m.raw.length || m.boundary || errs.length) bad.push({ k, ow: m.sw > m.iw + 1 ? m.sw : 0, raw: m.raw, boundary: m.boundary, errs });
}
console.log(JSON.stringify({ role, W, visited: n, problems: bad }));
await b.close();
