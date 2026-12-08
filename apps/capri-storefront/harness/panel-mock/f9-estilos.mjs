// F9: huella de estilos calculados de TODAS las pestañas (rol dueño, es, claro) a un ancho. Sirve para demostrar que una limpieza de CSS
// no cambió nada: se graba antes y después y se comparan (node f9-estilos.mjs cmp antes.json.gz despues.json.gz).
//   BASE=http://127.0.0.1:5601 node f9-estilos.mjs rec out=/ruta/huella.json.gz w=1440 [mode=light] [role=owner] [tabs=a,b]
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs"; import zlib from "node:zlib";
const [cmd, ...rest] = process.argv.slice(2);
if (cmd === "cmp") {
  const [A, B] = rest.map((f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString()));
  let diffs = 0, tabsDiff = 0, nodes = 0;
  for (const t of Object.keys(A)) { const a = A[t], b = B[t] || []; let d = 0; if (a.length !== b.length) { console.log(t, "nº de elementos distinto", a.length, b.length); d++; }
    for (let i = 0; i < Math.min(a.length, b.length); i++) { nodes++; if (a[i][1] !== b[i][1]) { d++; if (d <= 4) { const pa = a[i][1].split("|"), pb = b[i][1].split("|"); const names = A.__props || []; const ch = pa.map((v, k) => v !== pb[k] ? (names[k] || k) + ": " + v + " → " + pb[k] : null).filter(Boolean); console.log("  ", t, a[i][0], ch.slice(0, 4).join("; ")); } } }
    if (d) { tabsDiff++; diffs += d; console.log(t, "elementos con estilo distinto:", d); } }
  console.log(`comparadas ${Object.keys(A).length - 1} pantallas, ${nodes} elementos; con diferencias: ${diffs} en ${tabsDiff} pantallas`); process.exit(diffs ? 1 : 0);
}
const args = Object.fromEntries(rest.map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const BASE = process.env.BASE || "http://127.0.0.1:5601"; const W = Number(args.w || 1440); const role = args.role || "owner"; mode.role = role;
const ALL = "exec reconcile receivablesaging discountsvoids journal storestatus salesboard pos possales cash mysales pendingbalances approvals stores storecosts finreport statement posconfig orders offreq patients products costs promotions sellers referrals setup team catalogsync alerts logbook security aiusage storeorders profile".split(" ");
const tabs = args.tabs ? args.tabs.split(",") : ALL;
const PROPS = ["color", "backgroundColor", "fontSize", "fontWeight", "fontFamily", "lineHeight", "letterSpacing", "marginTop", "marginRight", "marginBottom", "marginLeft", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderTopColor", "borderTopLeftRadius", "borderBottomRightRadius", "display", "position", "boxShadow", "opacity", "textAlign", "columnGap", "rowGap", "flexDirection", "justifyContent", "alignItems", "overflowX", "zIndex", "visibility", "textTransform", "textDecorationLine", "whiteSpace", "outlineStyle", "cursor"];
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: W > 900 ? 900 : 844 }, locale: "es-US", timezoneId: "America/Chicago", reducedMotion: "reduce" });
await install(ctx, { delay: 15, respondFn: respond, calls: [] });
await ctx.addInitScript(([s, m]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_color_mode", m); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); const o = {}; for (const k of ["u_owner", "u_1", "u_2", "u_3", "u_4", "u_supervisor", "u_manager", "u_seller"]) o[k] = day; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); } catch {} }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 }), args.mode || "light"]);
const page = await ctx.newPage(); const out = { __props: PROPS };
for (const t of tabs) {
  await page.goto(`${BASE}/admin?tab=${t}`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(1800);
  const c = page.locator(".sm-close").first(); if (await c.count()) { await c.click().catch(() => {}); await page.waitForTimeout(250); }
  out[t] = await page.evaluate((props) => { const rows = []; const els = document.querySelectorAll(".adm-shell, .adm-shell *"); let i = 0; for (const el of els) { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); const v = props.map((p) => cs[p]).join("|"); rows.push([el.tagName.toLowerCase() + "." + (typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "") + "#" + i++, v + "|" + Math.round(r.width) + "x" + Math.round(r.height)]); } return rows; }, PROPS);
  console.log(t, out[t].length);
}
out.__props = [...PROPS, "rect"]; fs.writeFileSync(args.out, zlib.gzipSync(JSON.stringify(out))); await b.close();
