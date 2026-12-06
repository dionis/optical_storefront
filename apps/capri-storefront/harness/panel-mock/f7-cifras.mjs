// F7: «ninguna cifra cambia». Recorre las pantallas de «Comercial» con la API simulada y guarda, por pantalla, TODAS las cifras
// visibles: importes ($1,234.50), porcentajes y el valor de cada casilla numérica. Se corre con la app de antes y con la de
// después y se compara con `node f7-cifras.mjs cmp antes.json despues.json`.
//   BASE=http://127.0.0.1:5431 AYUDA=http://127.0.0.1:5420 node f7-cifras.mjs out=cifras.json
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { puente } from "./f7-puente.mjs";
import fs from "node:fs";
if (process.argv[2] === "cmp") {
  const [A, B] = process.argv.slice(3).map((f) => JSON.parse(fs.readFileSync(f, "utf8"))); let bad = 0;
  console.log("| Pantalla | cifras antes | cifras después | resultado |\n|---|---|---|---|");
  for (const k of Object.keys(A)) {
    const a = A[k].slice().sort(), b = (B[k] || []).slice().sort(); const same = a.length === b.length && a.every((x, i) => x === b[i]);
    const miss = a.filter((x) => !b.includes(x)).slice(0, 6), extra = b.filter((x) => !a.includes(x)).slice(0, 6);
    console.log(`| ${k} | ${a.length} | ${b.length} | ${same ? "igual" : "DIFIERE (faltan: " + miss.join(" ") + " · nuevas: " + extra.join(" ") + ")"} |`); if (!same) bad++;
  }
  process.exit(bad ? 1 : 0);
}
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5431"; const AYUDA = process.env.AYUDA || "http://127.0.0.1:5420";
mode.role = "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, locale: "es-US", timezoneId: "America/Chicago" });
await install(ctx, { delay: 30, respondFn: respond, calls: [] }); await puente(ctx, { ayuda: AYUDA });
await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), "es"]);
const page = await ctx.newPage(); const out = {};
const grab = () => page.evaluate(() => {
  const root = document.querySelector("main") || document.querySelector(".adm-main") || document.body;
  const txt = root.innerText || ""; const vals = [];
  for (const m of txt.matchAll(/-?\$[\d,]+(?:\.\d+)?|-?\d+(?:[.,]\d+)?\s?%/g)) vals.push(m[0].replace(/\s/g, ""));
  for (const i of root.querySelectorAll("input,select")) { if (i.type === "checkbox" || i.type === "radio") { vals.push("chk:" + (i.getAttribute("aria-label") || "") + "=" + i.checked); continue; } if (i.value !== "" && /^-?[\d.,]+$/.test(i.value)) vals.push("in:" + (i.getAttribute("aria-label") || i.name || "") + "=" + i.value); }
  return vals;
});
const screens = [["products·frames", "products", "frames"], ["products·cases", "products", "cases"], ["products·lenses", "products", "lenses"], ["products·treatments", "products", "treatments"], ["products·rules(todas)", "products", "rules"], ["promotions", "promotions"], ["sellers", "sellers"], ["referrals", "referrals"], ["posconfig", "posconfig"]];
for (const [name, tab, sub] of screens) {
  await page.goto(`${BASE}/admin?tab=${tab}${sub ? "&sub=" + sub : ""}`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2600);
  const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {});
  out[name] = await grab();
}
// reglas con una tienda elegida (interruptores «Se cobra» y costo de la montura)
await page.evaluate(() => localStorage.setItem("adm_active_store", "est_02"));
await page.goto(`${BASE}/admin?tab=products&sub=rules`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2600);
const c2 = page.locator(".sm-close").first(); if (await c2.count()) await c2.click().catch(() => {});
await page.getByText("Costos por venta", { exact: true }).first().click().catch(() => {}); await page.waitForTimeout(500);
out["products·rules(Op2)"] = await grab();
fs.writeFileSync(args.out || "cifras.json", JSON.stringify(out, null, 1));
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(24), v.length);
await b.close();
