// F13b · Altura de pantallas en «ventanas» (alto del documento / alto de la ventana), con datos largos (MOCK_ROWS=120).
// Uso: BASE=http://127.0.0.1:5751 [MOCK_ROWS=120] node f13b-altura.mjs role=owner w=1440 h=900 tabs=logbook,security[,logbook:sub=ops] [out=/ruta.json] [max=1.6]
// `tab@Texto` pulsa antes la pestaña interna con ese nombre. `tab:clave=valor` agrega un parámetro de URL (p. ej. logbook:sub=ops). Imprime «tab altura/alto = ventanas» y marca > max.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import fs from "node:fs";
import { install, respond, mode } from "./mockf1.mjs";
const A = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const BASE = process.env.BASE || "http://127.0.0.1:5751", W = Number(A.w || 1440), H = Number(A.h || 900), MAX = Number(A.max || 1.6);
mode.role = A.role || "owner";
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: W, height: H }, locale: "es-US", timezoneId: "America/Chicago", hasTouch: W <= 768 });
await install(ctx, { delay: 15, respondFn: respond, calls: [] });
await ctx.addInitScript(([s]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); const o = {}; for (const k of ["u_owner", "u_1", "u_2", "u_3", "u_4", "u_supervisor", "u_manager", "u_seller"]) o[k] = day; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); } catch {} }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 })]);
const page = await ctx.newPage();
const out = []; let over = 0;
for (const spec of (A.tabs || "").split(",").filter(Boolean)) {
  const [tabAt, ...qs] = spec.split(":"); const [tab, clickText] = tabAt.split("@");
  await page.goto(`${BASE}/admin?tab=${tab}${qs.map((x) => "&" + x).join("")}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2200);
  if (clickText) { await page.getByRole("tab", { name: clickText }).first().click(); await page.waitForTimeout(1200); }
  const m = await page.evaluate(() => ({ rows: document.querySelectorAll("tbody tr").length, sh: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight), ih: innerHeight, inner: [...document.querySelectorAll("main, .adm-main, .adm-content")].map((e) => e.scrollHeight)[0] || 0 }));
  const win = Math.round((m.sh / m.ih) * 100) / 100; if (win > MAX) over++;
  out.push({ tab: spec, ...m, win }); console.log(spec.padEnd(28), String(m.sh).padStart(6), "/", m.ih, "=", win, win > MAX ? "  > " + MAX : "");
}
if (A.out) fs.writeFileSync(A.out, JSON.stringify(out, null, 1));
await b.close(); console.log("SOBRE:", over);
