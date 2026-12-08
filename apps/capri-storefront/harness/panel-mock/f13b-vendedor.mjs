// F13b · Permisos del vendedor: en TODAS las ventanas de las pantallas que ve, nada de costo, margen, ganancia, comisión de otro ni datos de otro vendedor.
//   PORT=5751 node f13b-vendedor.mjs
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
mode.role = "seller";
const port = process.env.PORT || 5751;
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: "America/Chicago" });
await install(ctx, { delay: 15, respondFn: respond, calls: [] });
await ctx.addInitScript(([s]) => { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); const o = {}; for (const k of ["u_owner", "u_1", "u_2", "u_3", "u_4", "u_supervisor", "u_manager", "u_seller"]) o[k] = day; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 })]);
const page = await ctx.newPage(); let n = 0, bad = 0;
const reqs = []; page.on("request", (r) => reqs.push(new URL(r.url()).pathname + new URL(r.url()).search));
for (const tab of ["mysales", "pendingbalances", "cash", "storestatus", "receivablesaging"]) {
  await page.goto(`http://127.0.0.1:${port}/admin?tab=${tab}`); await page.waitForTimeout(2200);
  const cards = await page.$$eval("button[data-open-key]", (bs) => bs.filter((x) => x.getClientRects().length).map((x, i) => (x.setAttribute("data-sw", i), i)));
  for (const i of cards) {
    await page.click(`[data-sw="${i}"]`); await page.waitForTimeout(1600);
    const t = await page.evaluate(() => document.querySelector("[role=dialog]")?.innerText.replace(/\s+/g, " ") || "");
    n++;
    const leak = t.match(/\b(costo de lo vendido|margen|ganancia|utilidad|costo)\b/i);
    const others = t.match(/\b(OP1|MAR|LUC|RR01)\b/); // códigos de otros vendedores
    if (leak || (tab === "mysales" && others)) { bad++; console.log("FUGA", tab, i, leak?.[0] || others?.[0], "|", t.slice(0, 120)); }
    await page.keyboard.press("Escape"); await page.waitForTimeout(250);
  }
  console.log(tab, "ventanas:", cards.length);
}
// La antigüedad de saldos (finance/receivables-aging) es deuda por cobrar, permitida al vendedor: no es una lectura de costo.
const costReqs = reqs.filter((u) => /costing|store-costs|finance|margin|profit/i.test(u) && !/finance\/receivables-aging/.test(u));
console.log("lecturas de costo/margen pedidas por el vendedor:", costReqs.length, costReqs.slice(0, 3));
console.log("VENTANAS:", n, "FUGAS:", bad + costReqs.length);
await b.close();
