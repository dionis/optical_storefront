// F13b · Barrido de TODAS las tarjetas de cifras que abren ventana de detalle, en las pantallas migradas.
// Por cada (pantalla × rol × tienda × período): abre cada tarjeta (button[data-open-key]) y comprueba
//   1) hay ventana con título y línea de contexto no vacíos;
//   2) la cifra de la cabecera = la cifra de la tarjeta (el texto de la tarjeta la contiene);
//   3) F15 · veredicto EXPLÍCITO (ya no vale «la cifra se repite en el cuerpo»). Una tarjeta pasa SOLO si tiene:
//        · un cuerpo de CUENTA (data-testid=dm-formula) cuya última línea (dm-formula-result-v) es la cifra, o
//        · un CONTEO: la fila Total dice «N …» con N = la cifra y las filas visibles son min(N, 50) (50 = una página), o
//        · un TOTAL en dinero = la cifra al centavo (y, con todas las filas en pantalla, la suma de la columna del Total = el Total), o
//        · el aviso «sin desglose» CON su porqué (texto de al menos 25 letras).
//      Cualquier otra cosa es «SIN TOTAL» (malo). Al final se imprime y se guarda cuántas tarjetas dicen «sin desglose» y cuáles.
//   4) Esc cierra la ventana y el foco VUELVE a la tarjeta;
//   5) el botón «Abrir en pantalla completa» aparece 0 o 1 veces (nunca dos).
// Uso: S=<scratch> PORT=5751 node f13b-detalle.mjs tabs=cash,pendingbalances roles=owner,manager stores=all,est_01 periods=month,week out=/ruta.json [shots=/ruta] [ls=k=v;k=v] [lang=es]
//   F15: `periods` admite un rango «range:2026-11-01:2026-12-05»; MOCK_F16=0|1 (variable de entorno) enciende o apaga los campos de F16 del simulador.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import fs from "node:fs";
import { install, respond, mode } from "./mockf1.mjs";
const A = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const tabs = (A.tabs || "storestatus").split(","), roles = (A.roles || "owner").split(","), stores = (A.stores || "all").split(","), periods = (A.periods || "month").split(",");
const port = process.env.PORT || 5751, WAIT = Number(A.wait || 1500), LANG = A.lang || "es";
const EXTRA_LS = (A.ls || "").split(";").filter(Boolean).map((x) => { const i = x.indexOf("="); return [x.slice(0, i), x.slice(i + 1)]; });
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
const nums = (x) => (String(x).match(/-?[$(]?-?[0-9][0-9,]*(\.[0-9]+)?\)?/g) || []).map((y) => { const neg = /^\(|^-|\(|-\$/.test(y); const v = Number(y.replace(/[^0-9.]/g, "")); return neg ? -v : v; });
const browser = await chromium.launch();
const results = [];
let bad = 0;
if (A.shots) fs.mkdirSync(A.shots, { recursive: true });
for (const role of roles) for (const store of stores) for (const period of periods) {
  mode.role = role; mode.cascade = process.env.CASCADE === "1";
  const ctx = await browser.newContext({ viewport: { width: Number(A.w || 1440), height: Number(A.h || 900) }, locale: LANG === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago", hasTouch: Number(A.w || 1440) <= 768 });
  await install(ctx, { delay: 15, respondFn: respond, calls: [] });
  await ctx.addInitScript(([s, st, p, extra, lang]) => { for (const [k, v] of extra) localStorage.setItem(k, v); sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", lang); localStorage.setItem("adm_period", JSON.stringify(/^range:/.test(p) ? { period: "range", from: p.split(":")[1], to: p.split(":")[2], explicit: true } : { period: p, explicit: true })); if (st !== "all") localStorage.setItem("adm_active_store", st); const o = {}; for (const k of ["u_owner", "u_1", "u_manager", "u_seller", "u_supervisor", "u_2", "u_3", "u_4"]) o[k] = "2026-12-05"; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 }), store, period, EXTRA_LS, LANG]);
  const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await page.clock.setFixedTime(new Date("2026-12-05T18:00:00-06:00"));
  for (const tab of tabs) {
    errs.length = 0;
    await page.goto(`http://127.0.0.1:${port}/admin?tab=${tab}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(WAIT + 1000);
    const there = await page.evaluate((tb) => new URL(location.href).searchParams.get("tab") === tb, tab);
    for (const b of await page.$$(".ux-kpis-more button[aria-expanded=false]")) if (await b.isVisible()) await b.click();
    await page.waitForTimeout(300);
    const cards = await page.$$eval("button[data-open-key]", (bs) => bs.filter((b) => b.getClientRects().length > 0).map((b, i) => { b.setAttribute("data-sweep", i); return { i, text: (b.innerText || "").replace(/\s+/g, " ").trim().slice(0, 100) }; }));
    const rec = { tab, role, store, period, visible: there, cards: [] };
    for (const c of cards) {
      let verdict = "ok", detail = {};
      try {
        await page.click(`[data-sweep="${c.i}"]`, { timeout: 5000 });
        await page.waitForSelector("[role=dialog] [data-testid=detail-modal], [role=dialog] .brk-body", { timeout: 6000 });
        await page.waitForTimeout(Number(A.settle || 1400));
        const r = await page.evaluate(() => {
          const d = document.querySelector("[role=dialog]"); const q = (s) => d?.querySelector(s);
          const tots = [...d.querySelectorAll("[data-testid=dm-total], [data-testid=cb-cogs], tr[data-row=result], table tfoot tr")].map((x) => x.innerText.replace(/\s+/g, " ")); const formula = Boolean(q("[data-testid=dm-formula]")); const txt = d.innerText.replace(/\s+/g, " "); const rc = (txt.match(/(\d[\d,]*)\s+filas/) || [])[1] || "";
          const key = [...d.querySelectorAll("[data-testid=dm-waterfall] tr.k-key")].map((x) => x.innerText.replace(/\s+/g, " "));
          let lastSum = null; { const tb2 = d.querySelector("table.ux-dlist"); if (tb2 && !d.querySelector(".ux-dpager")) lastSum = [...tb2.querySelectorAll("tbody tr:not(.ux-dlist-empty)")].reduce((a, tr) => a + (Number(((tr.lastElementChild?.innerText || "").match(/-?[0-9][0-9,]*/) || ["0"])[0].replace(/,/g, "")) || 0), 0); }
          const fres = q("[data-testid=dm-formula-result-v]")?.innerText || "";
          // Conteo: la fila Total «Total · 14 ventas» (celda inline) → el número que lleva.
          const cnt = (tots.find((x) => /^\s*(Total|Suma)?\s*·?\s*\d[\d,]*\s+\D/.test(x) && !/[$]/.test(x)) || "").match(/(\d[\d,]*)\s+\D/)?.[1] || "";
          // Suma de la columna del Total (solo con todas las filas en pantalla).
          let colSum = null; const tb = d.querySelector("table.ux-dlist"); const tc = tb?.querySelector("tfoot [data-testid=dm-total]"); const td = tc?.closest("td,th");
          if (tb && td && !td.hasAttribute("colspan")) { const idx = [...td.parentElement.children].indexOf(td); const vals = [...tb.querySelectorAll("tbody tr:not(.ux-dlist-empty)")].map((tr) => tr.children[idx]?.innerText || ""); const pg = /\d+\s*[–-]\s*\d+/.test(d.innerText) && d.querySelector(".ux-dpager"); if (!pg && vals.length) colSum = vals.map((v) => Number((v.match(/-?[0-9][0-9,]*(\.[0-9]+)?/) || ["0"])[0].replace(/,/g, "")) * (/^\s*[−-]|\(/.test(v) ? -1 : 1)).reduce((a, b) => a + b, 0); } const figTxt = (q("[data-testid=dm-figure]")?.innerText || "").replace(/\s+/g, " ").trim(); const again = figTxt ? txt.split(figTxt).length - 1 : 0;
          return { key, lastSum, hasDl: Boolean(d.querySelector("table.ux-dlist")), formula, rc, fres, cnt, colSum, again, fig: q("[data-testid=dm-figure]")?.innerText, title: d.querySelector("h2")?.innerText, ctx: q("[data-testid=dm-context]")?.innerText, tots, no: q(".ux-dnoexact")?.innerText || "", rows: d.querySelectorAll("table.ux-dlist tbody tr:not(.ux-dlist-empty)").length, fulls: [...d.querySelectorAll("button")].filter((b) => /pantalla completa|full screen/i.test(b.innerText)).length, how: !!d.querySelector(".ux-dhow") };
        });
        detail = { fig: norm(r.fig), title: norm(r.title), ctx: norm(r.ctx), tot: r.tots.map(norm).join(" ‖ "), filas: r.rows, noExact: norm(r.no).slice(0, 80), fulls: r.fulls };
        const f = nums(r.fig)[0];
        const inCard = norm(c.text).includes(norm(r.fig)) || nums(c.text).includes(f);
        if (!r.fig) verdict = "SIN CIFRA";
        else if (!r.title || !r.ctx) verdict = "SIN TÍTULO/CONTEXTO";
        else if (!inCard) verdict = "CIFRA≠TARJETA";
        else if (r.fulls > 1) verdict = "PANTALLA COMPLETA x" + r.fulls;
        else if (r.no) verdict = norm(r.no).replace(/[^A-Za-zÁÉÍÓÚáéíóúñÑ]/g, "").length >= 25 ? "sin desglose (con porqué)" : "SIN DESGLOSE SIN PORQUÉ";
        else if (r.formula) {
          // Cuenta: la última línea es la cifra (el último número de cada lado: «30% · $345.00» y «$345.00» comparan $345.00).
          const lastOf = (x) => { const n = nums(x); return n.length ? Math.abs(n[n.length - 1]) : NaN; };
          verdict = Math.abs(lastOf(r.fres) - lastOf(r.fig)) < 0.005 ? "ok (fórmula)" : "FÓRMULA≠CIFRA";
        } else if (r.cnt) {
          const n = Number(r.cnt.replace(/,/g, ""));
          verdict = n === f && (r.rows === Math.min(n, 50) || !r.hasDl || r.lastSum === n) ? "ok (conteo: " + n + " filas)" : n !== f ? "CONTEO≠CIFRA" : "FILAS≠CONTEO";
        } else if (r.key.length) {
          verdict = r.key.some((x) => nums(x).some((v) => Math.abs(Math.abs(v) - Math.abs(f)) < 0.005)) ? "ok (cascada: línea resaltada)" : "CASCADA≠CIFRA";
        } else if (r.tots.length) {
          if (!r.tots.some((x) => nums(x).some((v) => Math.abs(Math.abs(v) - Math.abs(f)) < 0.005))) verdict = "TOTAL≠CIFRA";
          else if (r.colSum != null && Math.abs(Math.abs(r.colSum) - Math.abs(f)) > 0.005) verdict = "FILAS≠TOTAL";
          else verdict = "ok (total)";
        } else verdict = "SIN TOTAL";
        if (A.shots && c.i === Number(A.shotcard ?? 0)) await page.screenshot({ path: `${A.shots}/${tab}-${role}-${store}-${period}-${c.i}.png` });
        await page.keyboard.press("Escape"); await page.waitForTimeout(350);
        const still = await page.$("[role=dialog]");
        const focusBack = await page.evaluate((i) => document.activeElement === document.querySelector(`[data-sweep="${i}"]`), c.i);
        if (still) verdict = "NO CIERRA CON ESC";
        else if (!focusBack) verdict = verdict + " · FOCO NO VUELVE";
      } catch (e) { verdict = "ERROR " + String(e).slice(0, 80); await page.keyboard.press("Escape").catch(() => {}); }
      if (/^(SIN TOTAL|SIN CIFRA|SIN TÍTULO|SIN DESGLOSE|CIFRA|TOTAL|FILAS|CONTEO|CASCADA|FÓRMULA|NO |ERROR|PANTALLA)/.test(verdict) || /FOCO NO/.test(verdict)) bad++;
      rec.cards.push({ i: c.i, card: c.text, verdict, ...detail });
      console.log(`${tab} ${role} ${store} ${period} [${c.i}] ${norm(c.text).slice(0, 44).padEnd(44)} | fig=${detail.fig} tot=${(detail.tot || "").slice(0, 38)} filas=${detail.filas} → ${verdict}`);
    }
    rec.errors = errs.slice(0, 3);
    if (!there) console.log(`${tab} ${role}: la pestaña no está visible para este rol`);
    if (errs.length) { console.log("  errores de página:", errs.join(" | ")); bad++; }
    results.push(rec);
  }
  await ctx.close();
}
await browser.close();
const sinDesglose = results.flatMap((r) => r.cards.filter((c) => /^sin desglose/.test(c.verdict)).map((c) => `${r.tab}|${r.role}|${r.store}|${r.period}|${norm(c.card).slice(0, 30)}`));
const okN = results.reduce((a, r) => a + r.cards.filter((c) => /^ok/.test(c.verdict)).length, 0);
if (A.out) fs.writeFileSync(A.out, JSON.stringify({ args: A, f16: process.env.MOCK_F16 !== "0", bad, ok: okN, sinDesglose, results }, null, 1));
console.log(`TARJETAS ok: ${okN} · sin desglose: ${sinDesglose.length} (MOCK_F16=${process.env.MOCK_F16 === "0" ? 0 : 1})`);
console.log("MALOS:", bad);
