// F9: estados de carga, error y vacío de TODAS las pestañas (dueño). Tres pasadas por pestaña con la API simulada:
//   carga  → respuestas lentas (delay): a los 500 ms no debe verse ninguna cifra en cero ($0.00, 0, 0 %) ni la pantalla en blanco;
//   error  → todas las lecturas fallan (mode.fail): debe verse un mensaje con «Reintentar» (o texto de error) y nunca una pantalla en blanco / «Algo salió mal»;
//   vacío  → el mundo sin datos (mode.empty): debe verse un mensaje (estado vacío) y nunca cero «de verdad» sin explicación.
//   BASE=http://127.0.0.1:5601 node f9-estados.mjs out=/ruta/estados.json [tabs=a,b] [role=owner] [lang=es]
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const BASE = process.env.BASE || "http://127.0.0.1:5601"; const role = args.role || "owner"; const LANG = args.lang || "es"; mode.role = role;
const ALL = "exec reconcile receivablesaging discountsvoids journal storestatus salesboard pos possales cash mysales pendingbalances approvals stores storecosts finreport statement posconfig orders offreq patients products costs promotions sellers referrals setup team catalogsync alerts logbook security aiusage storeorders profile".split(" ");
const tabs = args.tabs ? args.tabs.split(",") : ALL;
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const res = {};
async function pass(kind, delay, set) {
  mode.fail = false; mode.empty = false; set();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-US", timezoneId: "America/Chicago" });
  await install(ctx, { delay, respondFn: respond, calls: [] });
  await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); const o = {}; for (const k of ["u_owner", "u_1", "u_2", "u_3", "u_4", "u_supervisor", "u_manager", "u_seller"]) o[k] = day; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); } catch {} }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 }), LANG]);
  const page = await ctx.newPage();
  for (const t of tabs) {
    await page.goto(`${BASE}/admin?tab=${t}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(kind === "carga" ? 650 : 1800);
    const c = page.locator(".sm-close").first(); if (await c.count()) { await c.click().catch(() => {}); await page.waitForTimeout(150); }
    const m = await page.evaluate((kind) => {
      const root = document.querySelector(".adm-main, main, .adm-content") || document.body;
      const clone = root.cloneNode(true); clone.querySelectorAll(".adm-nav-badge, nav, aside, .adm-bar, .adm-top, header, script, style").forEach((e) => e.remove());
      const txt = (clone.innerText || "").replace(/\s+/g, " ").trim();
      const zeros = (txt.match(/(^|[\s(])(\$0(\.00)?|0\s?%|0\.0\s?%)(?=[\s),.]|$)/g) || []).length;
      const bareZeros = (txt.match(/(^|\s)0(\s|$)/g) || []).length;
      const busy = !!document.querySelector("[aria-busy='true'], .ux-skel, .ux-skeleton, .adm-skel, [class*='skeleton']");
      const retry = !!([...document.querySelectorAll("button")].find((x) => /reintentar|retry/i.test(x.textContent)));
      const boundary = /Algo salió mal|Something went wrong|no se pudo mostrar/i.test(document.body.innerText);
      return { len: txt.length, zeros, bareZeros, busy, retry, boundary, sample: txt.slice(0, 110) };
    }, kind);
    (res[t] ??= {})[kind] = m;
  }
  await ctx.close();
}
await pass("carga", 1800, () => {}); await pass("error", 20, () => { mode.fail = true; }); await pass("vacio", 20, () => { mode.empty = true; });
await b.close();
fs.writeFileSync(args.out || "f9-estados.json", JSON.stringify(res, null, 1));
for (const [t, r] of Object.entries(res)) console.log(t.padEnd(16), "carga: ceros", r.carga.zeros + "/" + r.carga.bareZeros, r.carga.busy ? "skel" : "NO-skel", "len", r.carga.len, "| error:", r.error.retry ? "Reintentar" : "sin-reintentar", r.error.boundary ? "BOUNDARY" : "", "len", r.error.len, "| vacío: len", r.vacio.len, "ceros", r.vacio.zeros);
