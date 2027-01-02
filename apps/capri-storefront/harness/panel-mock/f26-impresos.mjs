// F26 · P4 — auditoría de TODO lo que se imprime desde el panel: cada «PDF / Imprimir» se pulsa en el panel construido (servidor simulado), se captura el
// documento que iría a la impresora, se guarda como PDF + PNG (papel de verdad) y se comprueba que lleva el color de la tienda (franja: una; tira: varias).
//   BASE=http://127.0.0.1:5925 node f26-impresos.mjs out=/home/claude/f26/r/impresos [tabs=exec,cash]
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { execFileSync } from "node:child_process";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs";

const A = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")));
const BASE = process.env.BASE || "http://127.0.0.1:5925";
const OUT = A.out || "/home/claude/f26/r/impresos";
fs.mkdirSync(OUT, { recursive: true });
const TABS = (A.tabs || "exec,salesboard,cash,possales,pendingbalances,statement,storestatus,storecosts,storeorders,costs,finreport,journal,logbook,discountsvoids,reconcile,receivablesaging,referrals,sellers,mysales,patients,orders,offreq,approvals,posconfig,pos,stores,products,promotions,team,security,aiusage,alerts,weeklyreport,profile,setup,catalogsync").split(",");
mode.role = "owner";
const results = []; const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 300) }); console.log(`${ok ? "OK   " : "FALLA"} ${name}${detail ? "  · " + String(detail).slice(0, 220) : ""}`); };
const prints = []; const seen = new Set(); const notes = [];
const browser = await chromium.launch();
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "es-US", timezoneId: "America/Chicago" });
await install(ctx, { delay: 10, respondFn: respond, calls: [] });
await ctx.addInitScript((s) => {
  try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); localStorage.setItem("adm_briefing_seen", String(Date.now())); localStorage.setItem("oer_admin_briefing", "1"); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_1: day })); } catch { /* sin almacenamiento */ }
  window.print = function () {
    const t = window.top; t.__prints = t.__prints || [];
    t.__prints.push({ html: document.documentElement.outerHTML, iframe: window !== t });
    window.dispatchEvent(new Event("afterprint"));
  };
}, JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }));
const page = await ctx.newPage();
const errs = []; page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
const wait = (ms = 300) => page.waitForTimeout(ms);
const open = async (url) => { await page.goto(BASE + url, { waitUntil: "domcontentloaded" }); await wait(1600); const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {}); };
const take = async (label) => {
  await wait(700);
  const got = await page.evaluate(() => { const p = window.__prints || []; window.__prints = []; return p; });
  for (const [i, p] of got.entries()) prints.push({ ...p, name: got.length > 1 ? `${label}-${i + 1}` : label });
  return got.length;
};
const PDF_SEL = 'button[title="Exportar a PDF / imprimir"], button[aria-label="Exportar a PDF / imprimir"], button:has-text("PDF"), button:has-text("Imprimir")';
async function clickPrints(prefix, scope = "body", max = 4) {
  const loc = page.locator(scope).locator(PDF_SEL);
  const n = await loc.count(); let done = 0;
  for (let i = 0; i < n && done < max; i++) {
    const b = loc.nth(i);
    if (!(await b.isVisible().catch(() => false)) || (await b.isDisabled().catch(() => true))) continue;
    const label = ((await b.innerText().catch(() => "")) || (await b.getAttribute("title")) || "pdf").replace(/\s+/g, " ").trim();
    await b.click({ timeout: 2000 }).catch((e) => notes.push(`${prefix}: no se pudo pulsar «${label}» (${String(e.message).split("\n")[0]})`));
    let got = await take(`${prefix}-b${i}`);
    if (!got) { // un menú desplegable: se elige la opción PDF
      const item = page.locator('[role=menuitem]:has-text("PDF"), [role=menu] button:has-text("PDF")').first();
      if (await item.count()) { await item.click().catch(() => {}); got = await take(`${prefix}-b${i}`); }
      await page.keyboard.press("Escape").catch(() => {});
    }
    if (got) done += 1;
  }
  return done;
}

for (const tab of TABS) {
  await open(`/admin?tab=${tab}`);
  const n = await clickPrints(tab);
  console.log(`· ${tab}: ${n} documento(s)`);
}
if (A.extra) { const m = await import(A.extra); await m.default({ page, open, take, clickPrints, wait, notes }); }

// ── cada documento capturado → PDF + PNG, y la comprobación de la marca de tienda ──
const work = await ctx.newPage();
let current = "";
await work.route("**/__print", (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: current }));
for (const p of prints) {
  const key = p.html.replace(/\d{1,2}:\d{2}(:\d{2})?/g, "").slice(0, 20000) + p.html.length;
  if (seen.has(key)) continue; seen.add(key);
  current = "<!doctype html>" + p.html.replace(/<script\b[\s\S]*?<\/script>/g, "");
  await work.goto(BASE + "/__print", { waitUntil: "load" });
  await work.emulateMedia({ media: "print" });
  await work.evaluate(() => document.fonts.ready);
  await work.waitForTimeout(250);
  const info = await work.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(e).visibility !== "hidden"; };
    const bands = [...document.querySelectorAll("[data-store-band]")].filter(vis).map((e) => e.getAttribute("data-store-band"));
    const chips = [...document.querySelectorAll("[data-store-chip]")].filter(vis).map((e) => e.getAttribute("data-store-chip"));
    return { bands, chips, title: document.title, raw: (document.body.innerText.match(/\badm\.[a-z0-9_.]+/) || [""])[0] };
  });
  const pdf = `${OUT}/${p.name}.pdf`;
  await work.pdf({ path: pdf, preferCSSPageSize: true, printBackground: false, format: "Letter" });
  const pages = Number(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [pdf], { encoding: "utf8" }))[1]);
  execFileSync("pdftoppm", ["-r", "50", "-png", "-f", "1", "-l", "1", "-singlefile", pdf, `${OUT}/${p.name}`]);
  const colors = [...info.bands, ...info.chips];
  check(`${p.name}: lleva el color de la tienda`, colors.length > 0, `${info.bands.length ? "franja " + info.bands[0] : info.chips.length ? "tira " + info.chips.join(" ") : "SIN MARCA"} · ${pages} pág. · ${info.title}`);
  check(`${p.name}: sin claves de traducción`, !info.raw, info.raw);
}
check("sin errores de página", !errs.length, errs.slice(0, 3).join(" | "));
fs.writeFileSync(`${OUT}/resultado.json`, JSON.stringify({ results, notes, documentos: seen.size }, null, 1));
const ok = results.filter((r) => r.ok).length;
console.log(notes.join("\n"));
console.log(`f26-impresos: ${ok}/${results.length} comprobaciones ok · ${seen.size} documentos distintos`);
await browser.close();
process.exit(ok === results.length ? 0 : 1);
