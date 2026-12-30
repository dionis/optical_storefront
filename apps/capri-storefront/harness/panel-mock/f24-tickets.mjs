// F24 · P5 — los 4 documentos impresos (ficha de laboratorio, ficha doble, recibo de rollo de 80 mm, recibo doble) con el contrato C3:
// franja de color de la tienda (alto, código en grande, contraste, color aunque «gráficos de fondo» esté apagado), edad del paciente (o «no registrada»),
// garantía (marca en la ficha; renglón y letra pequeña en los recibos), UNA sola hoja donde antes era una y que nada se corte en las hojas dobles.
// Cada caso guarda su PDF y sus PNG (rasterizados del PDF, lo que de verdad saldría en papel) en `out`.
//
//   node f24-tickets.mjs out=/home/claude/f24/r/tickets [src=/ruta/a/src] [label=despues] [only=job,receipt] [quick=1]
//   `src` por omisión = ../../src de este repositorio. Con `src` de una copia del código ANTERIOR a F24 mide «antes» (los campos nuevos se ignoran).
// Sin servidores: el HTML sale de las mismas funciones que usa el panel (SaleDocuments.jsx, empaquetado con esbuild) y se imprime con Chromium.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildDoc } from "./doc24.mjs";

const A = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, "../..");
const SRC = A.src ? path.resolve(A.src) : path.join(APP, "src");
const OUT = path.resolve(A.out || "/home/claude/f24/r/tickets");
const LABEL = A.label || "despues";
const ONLY = A.only ? A.only.split(",") : null;
fs.mkdirSync(OUT, { recursive: true });
const work = path.join(OUT, `_${LABEL}`); fs.mkdirSync(work, { recursive: true });

// ── empaquetar SaleDocuments.jsx (+ el diccionario del panel) para usarlo en Node ──
const entry = path.join(work, "entry.mjs");
const docBand = fs.existsSync(path.join(SRC, "admin/print/docBand.js")) ? `export * from "${SRC}/admin/print/docBand.js";` : "";
fs.writeFileSync(entry, `import "${SRC}/i18n/adminDict.js";\nexport * from "${SRC}/admin/SaleDocuments.jsx";\n${docBand}\n`);
const bundle = path.join(work, "docs.bundle.mjs");
execFileSync(path.join(APP, "node_modules/.bin/esbuild"), [entry, "--bundle", "--format=esm", "--platform=node", `--outfile=${bundle}`, "--loader:.jsx=jsx", "--jsx=automatic", "--define:import.meta.env={}", "--log-level=error", "--banner:js=import{createRequire as __cr}from'module';const require=__cr(import.meta.url);"], { stdio: "inherit" });
const M = await import(pathToFileURL(bundle).href + `?v=${Date.now()}`);

const JOB_DUO_PAGE_CSS = "@page{size:letter landscape;margin:8mm 20mm 8mm 12mm}";
const pageHtml = M.documentPageHtml || ((title, body, extra = "") => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>${M.PRINT_CSS}${extra}</style></head><body>${body}</body></html>`);
const KINDS = {
  job: { html: M.jobHtml, css: "", note: "ficha de laboratorio (carta vertical)" },
  job_duo: { html: M.jobDuoHtml, css: JOB_DUO_PAGE_CSS, note: "ficha doble (carta apaisada, una hoja por línea con lentes)" },
  receipt: { html: M.receiptHtml, css: "@page{size:80mm auto;margin:0}", note: "recibo de rollo de 80 mm" },
  receipt_duo: { html: M.receiptDuoHtml, css: M.DUO_PAGE_CSS, note: "recibo doble (carta apaisada)" },
};
const hasBand = Boolean(M.bandHtml);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const LIGHT = "#FFD84D", DARK = "#1B2A4A";
const results = []; let bad = 0;
const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 300) }); if (!ok) bad += 1; if (!ok || A.v) console.log(`${ok ? "ok   " : "FALLA"} ${name}${detail ? " · " + String(detail).slice(0, 200) : ""}`); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1056, height: 816 }, locale: "es-US", timezoneId: "America/Chicago" });
const page = await ctx.newPage();
const pyPixels = path.join(work, "pixels.py");
fs.writeFileSync(pyPixels, `
import sys, json
from PIL import Image
# uso: pixels.py imagen.png R G B  -> {w,h,runs:[{x,mm}]}: la mayor tira vertical contigua (en mm) del color pedido en varias columnas
img = Image.open(sys.argv[1]).convert("RGB"); w, h = img.size
target = tuple(int(v) for v in sys.argv[2:5]); dpi = float(sys.argv[5])
cols = [float(c) for c in sys.argv[6].split(",")]
px = img.load(); out = []
def near(p): return all(abs(p[i]-target[i]) <= 16 for i in range(3))
for c in cols:
    x = min(w-1, max(0, int(w*c))); best = 0; run = 0; start = 0; bstart = 0
    for y in range(h):
        if near(px[x, y]):
            if run == 0: start = y
            run += 1
            if run > best: best = run; bstart = start
        else: run = 0
    out.append({"x": c, "mm": round(best / dpi * 25.4, 1), "top_mm": round(bstart / dpi * 25.4, 1)})
print(json.dumps({"w": w, "h": h, "cols": out}))
`);
const bandRun = (png, hex, dpi, cols) => JSON.parse(execFileSync("python3", ["-I", pyPixels, png, ...rgb(hex).map(String), String(dpi), cols.join(",")], { encoding: "utf8" }));
const pages = (pdf) => Number(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [pdf], { encoding: "utf8" }))[1]);

const measure = () => page.evaluate(() => {
  const mm = (px) => px / 96 * 25.4;
  const bands = [...document.querySelectorAll("[data-store-band]")].map((b) => { const r = b.getBoundingClientRect(); const cs = getComputedStyle(b); const code = b.querySelector(".sb-code"); const nm = b.querySelector(".sb-name"); const ccs = code ? getComputedStyle(code) : null; const ncs = nm ? getComputedStyle(nm) : null; return { codeColor: ccs && ccs.color, plateBg: ccs && ccs.backgroundColor, plateBorder: ccs && ccs.borderTopColor, plateBorderW: ccs ? parseFloat(ccs.borderTopWidth) : 0, plateRadius: ccs ? parseFloat(ccs.borderTopLeftRadius) : 0, plateAdjust: ccs && (ccs.printColorAdjust || ccs.webkitPrintColorAdjust), nameColor: ncs && ncs.color, nameShadow: ncs && ncs.textShadow, nameStroke: ncs ? parseFloat(ncs.webkitTextStrokeWidth) : 0, nameStrokeColor: ncs && ncs.webkitTextStrokeColor, nameBlur: ncs && ncs.filter, h: mm(r.height), w: mm(r.width), bg: cs.backgroundColor, border: cs.borderTopColor, ink: cs.color, codePt: code ? parseFloat(getComputedStyle(code).fontSize) * 0.75 : 0, text: b.innerText.replace(/\s+/g, " ").trim(), top: r.top };
  });
  const ages = [...document.querySelectorAll(".age")].map((a) => ({ text: a.innerText.trim(), none: a.classList.contains("none"), px: parseFloat(getComputedStyle(a).fontSize) }));
  const marks = [...document.querySelectorAll("[data-warranty-mark]")].map((a) => a.innerText.trim());
  const rows = [...document.querySelectorAll("[data-warranty-row]")].map((a) => a.innerText.replace(/\s+/g, " ").trim());
  const fines = [...document.querySelectorAll("[data-warranty-fine]")].map((a) => { const foot = a.closest(".foot"); const fr = foot ? foot.getBoundingClientRect() : null; const r = a.getBoundingClientRect(); return { text: a.innerText.trim(), pt: parseFloat(getComputedStyle(a).fontSize) * 0.75, inFoot: foot ? r.top >= fr.top - 1 && r.bottom <= fr.bottom + 1 : null, footH: fr ? mm(fr.height) : null }; });
  const halves = [...document.querySelectorAll(".half")].map((h) => ({ over: h.scrollHeight - h.clientHeight, clientH: mm(h.clientHeight) }));
  const foots = [...document.querySelectorAll(".foot")].map((f) => mm(f.getBoundingClientRect().height));
  // la suma de los importes de las líneas (incluida la garantía) = el subtotal del documento
  const priceSum = (root) => [...root.querySelectorAll("table:first-of-type td.r, tbody tr")].length;
  const money = (s) => Number(String(s).replace(/[^0-9.\\-]/g, ""));
  const itemTables = [...document.querySelectorAll(".rcpt table, .duo .half > table")];
  const lineSums = itemTables.length ? (() => {
    const out = [];
    document.querySelectorAll(".rcpt, .duo .half").forEach((root) => {
      const t = root.matches(".rcpt") ? [...root.querySelectorAll("table")].find((x) => x.querySelector(".lp")) : root.querySelector(":scope > table");
      if (!t) return;
      out.push([...t.querySelectorAll("tbody > tr")].reduce((s, tr) => { const c = tr.querySelector("td.r"); return s + (c ? money(c.innerText) : 0); }, 0));
    });
    return out;
  })() : [];
  // cadena impresa de cada recibo: filas de artículos (con la garantía aparte) − descuento + impuesto = TOTAL, al centavo
  const chain = [];
  document.querySelectorAll(".rcpt, .duo .half").forEach((root) => {
    const cells = [...root.querySelectorAll("tr")].map((tr) => ({ lab: (tr.children[0]?.innerText || "") + " " + (tr.children[1]?.innerText || ""), val: tr.querySelector("td.r:last-child")?.innerText || "", tot: tr.classList.contains("tot") }));
    const items = root.matches(".rcpt") ? [...root.querySelectorAll("table")].find((x) => x.querySelector(".lp")) : root.querySelector(":scope > table");
    if (!items) return;
    const itemsSum = [...items.querySelectorAll("tbody > tr")].reduce((a, tr) => { const c = tr.querySelector("td.r:last-child"); return a + (c ? money(c.innerText) : 0); }, 0);
    const disc = cells.filter((c) => /^\s*[−-]\s*\$/.test(c.val)).reduce((a, c) => a + Math.abs(money(c.val)), 0);
    const tax = cells.filter((c) => /Impuesto|Tax/.test(c.lab) && !c.tot).reduce((a, c) => a + money(c.val), 0);
    const total = cells.find((c) => c.tot && /Total/.test(c.lab));
    chain.push({ itemsSum, disc, tax, total: total ? money(total.val) : null });
  });
  const h = document.documentElement.scrollHeight;
  return { bands, ages, marks, rows, fines, halves, foots, lineSums, chain, scrollH: h, text: document.body.innerText, html: document.body.innerHTML.length, priceSum: null };
});

async function runCase(kind, o, tag) {
  const K = KINDS[kind];
  const doc = buildDoc({ ...o, kind: kind === "receipt" ? "receipt" : kind === "receipt_duo" ? "receipt_duo" : "job" });
  const lang = o.lang || "es";
  const body = K.html(doc);
  await page.setViewportSize(kind === "job" ? { width: 816, height: 1056 } : kind === "receipt" ? { width: 302, height: 900 } : { width: 1056, height: 816 });
  await page.setContent(pageHtml(`${doc.sale.number}`, body, K.css), { waitUntil: "load" });
  if (M.fitDocument && kind !== "job") await page.evaluate(`(${M.fitDocument.toString()})(document)`); // lo mismo que hace la app antes de imprimir
  const m = await measure();
  const base = path.join(OUT, `${LABEL}-${tag}`);
  const pdfOpts = kind === "job" ? { format: "Letter", printBackground: true } : kind === "receipt" ? { width: "80mm", height: `${Math.ceil(m.scrollH + 4)}px`, printBackground: true, preferCSSPageSize: false } : { preferCSSPageSize: true, printBackground: true };
  await page.pdf({ path: `${base}.pdf`, ...pdfOpts });
  const n = pages(`${base}.pdf`);
  const dpi = 100;
  execFileSync("pdftoppm", ["-r", String(dpi), "-png", `${base}.pdf`, base]);
  return { doc, m, n, base, lang, dpi };
}

const tickets = (o) => (o.long ? 2 : 1);
const expectPages = (kind, o) => (kind === "job" || kind === "job_duo" ? tickets(o) : 1);
const ageText = (lang, n) => (n === null ? (lang === "es" ? "Edad: no registrada" : "Age: not on file") : lang === "es" ? `Edad: ${n} años` : `Age: ${n}`);
const warrRow = (lang) => (lang === "es" ? "Garantía de montura · 12 meses" : "Frame warranty · 12 months");
const warrMark = (lang) => (lang === "es" ? "Garantía 12 m" : "Warranty 12 mo");
const luminance = (hex) => { const [r, g, b] = rgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const toHex = (c) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c); return m ? "#" + [1, 2, 3].map((i) => Number(m[i]).toString(16).padStart(2, "0")).join("").toUpperCase() : c; };
const colCols = (kind) => (kind === "receipt" ? [0.08, 0.95] : kind === "job" ? [0.25, 0.6, 0.9] : kind === "job_duo" ? [0.12, 0.3, 0.62, 0.9] : [0.1, 0.3, 0.62, 0.9]);

const foots = new Map(); // (kind|color|lang|age) → alto del pie sin garantía, para comparar con garantía
async function matrix() {
  const kinds = Object.keys(KINDS).filter((k) => !ONLINE || ONLY?.includes(k));
  for (const kind of kinds) {
    for (const [cname, color] of [["claro", LIGHT], ["oscuro", DARK]]) {
      for (const lang of ["es", "en"]) {
        for (const warranty of [false, true]) {
          for (const age of [47, null]) {
            if (A.quick && (lang === "en" && cname === "oscuro")) continue;
            const o = { lang, color, age, warranty };
            const tag = `${kind}-${cname}-${lang}-${warranty ? "garantia" : "sin-garantia"}-${age === null ? "sin-edad" : "edad"}`;
            const r = await runCase(kind, o, tag);
            verify(kind, o, r, tag, { color, cname });
            if (kind === "receipt_duo") { const key = `${cname}|${lang}|${age}`; if (!warranty) foots.set(key, r.m.foots[0]); else check(`${tag}: el pie no crece con la garantía`, Math.abs((r.m.foots[0] ?? 0) - (foots.get(key) ?? r.m.foots[0])) <= 0.6, `con ${r.m.foots[0]?.toFixed(1)} mm · sin ${foots.get(key)?.toFixed(1)} mm`); }
          }
        }
      }
    }
  }
}
const ONLINE = Boolean(ONLY);

function verify(kind, o, r, tag, { color, cname }) {
  const { m, doc, lang } = r; const T = `${LABEL}/${tag}`;
  check(`${T}: ${expectPages(kind, o)} hoja(s)`, r.n === expectPages(kind, o), `hojas=${r.n}`);
  if (!hasBand) { // código anterior a F24 (solo para medir «antes»): hojas y recortes
    if (kind === "job_duo" || kind === "receipt_duo") check(`${T}: nada se corta dentro de cada mitad`, m.halves.every((h) => h.over <= 1), JSON.stringify(m.halves.map((h) => h.over)));
    return;
  }
  check(`${T}: sin claves de texto a la vista`, !/\badm\.[a-z0-9_]+\.[\w.]+|\bval\.[a-z]+/i.test(m.text), (m.text.match(/\badm\.[\w.]+|\bval\.\w+/) || [""])[0]);
  check(`${T}: no imprime la fecha de nacimiento`, !/nacimiento|birth|1979|19[0-9]{2}-\d{2}-\d{2}/i.test(m.text.replace(/\d{4}-\d{2}-\d{2}/g, (d) => (d.startsWith("2026") || d.startsWith("2027") ? "" : d))));
  if (hasBand) {
    const want = kind === "receipt" ? 1 : kind === "job" ? tickets(o) : kind === "job_duo" ? 2 * tickets(o) : 2;
    check(`${T}: ${want} franja(s) de color`, m.bands.length === want, `franjas=${m.bands.length}`);
    const minH = kind === "job" ? 14 : kind === "receipt" ? 12 : 10;
    const minPt = 22;
    const wantBg = color;
    for (const [i, b] of m.bands.entries()) {
      check(`${T}: franja ${i + 1} alto ≥ ${minH} mm`, b.h >= minH, `${b.h.toFixed(1)} mm`);
      check(`${T}: franja ${i + 1} código ≥ ${minPt} pt`, b.codePt >= minPt, `${b.codePt.toFixed(1)} pt`);
      check(`${T}: franja ${i + 1} fondo y borde = ${wantBg}`, toHex(b.bg) === wantBg && toHex(b.border) === wantBg, `${toHex(b.bg)} / ${toHex(b.border)}`);
      check(`${T}: franja ${i + 1} contraste ≥ 4.5`, ratio(toHex(b.bg), toHex(b.ink)) >= 4.5, ratio(toHex(b.bg), toHex(b.ink)).toFixed(2));
      // F24 · legibilidad (dueño): placa blanca con texto negro y contorno negro para el código; halo opuesto a la tinta para el nombre.
      check(`${T}: franja ${i + 1} código en placa blanca, texto negro, contraste ≥ 7:1`, toHex(b.plateBg) === "#FFFFFF" && toHex(b.codeColor) === "#000000" && ratio(toHex(b.plateBg), toHex(b.codeColor)) >= 7, `${toHex(b.codeColor)} sobre ${toHex(b.plateBg)} = ${ratio(toHex(b.plateBg), toHex(b.codeColor)).toFixed(1)}`);
      check(`${T}: franja ${i + 1} placa con contorno negro fino, esquinas redondas y print-color-adjust exact`, toHex(b.plateBorder) === "#000000" && b.plateBorderW >= 0.9 && b.plateRadius > 2 && b.plateAdjust === "exact", `${toHex(b.plateBorder)} ${b.plateBorderW.toFixed(2)}px r=${b.plateRadius.toFixed(1)} ${b.plateAdjust}`);
      if (b.text.length > doc.store.code.length) {
        const wantHalo = toHex(b.ink) === "#FFFFFF" ? "#000000" : "#FFFFFF";
        const sh = String(b.nameShadow || "");
        check(`${T}: franja ${i + 1} nombre con halo ${wantHalo} (4 direcciones + difuso 2px) y trazo`, (sh.match(new RegExp(`rgb\\(${rgb(wantHalo).join(", ")}\\)`, "g")) || []).length >= 5 && toHex(b.nameStrokeColor) === wantHalo && b.nameStroke > 0.5 && (!b.nameBlur || b.nameBlur === "none"), `${sh.slice(0, 90)} · trazo ${b.nameStroke}px ${toHex(b.nameStrokeColor)} · filtro ${b.nameBlur}`);
        check(`${T}: franja ${i + 1} el nombre usa la tinta de contraste`, toHex(b.nameColor) === toHex(b.ink), `${toHex(b.nameColor)} vs ${toHex(b.ink)}`);
      }
      check(`${T}: franja ${i + 1} trae el código y el nombre de la tienda`, b.text.includes(doc.store.code) && (kind === "receipt" || b.text.includes(doc.store.name)), b.text);
    }
    // en la hoja: lo primero es la franja (ningún otro contenido encima)
    check(`${T}: la franja es lo primero de la hoja`, m.bands[0] && m.bands[0].top <= (kind === "receipt" ? 20 : 40), `top=${m.bands[0]?.top.toFixed(0)} px`);
  }
  // edad
  if (kind === "job" || kind === "job_duo") {
    const copies = kind === "job" ? tickets(o) : 2 * tickets(o);
    check(`${T}: edad visible en cada ficha (${copies})`, m.ages.length === copies && m.ages.every((a) => a.text === ageText(lang, o.age)), JSON.stringify(m.ages.map((a) => a.text)));
    check(`${T}: edad ${o.age === null ? "«no registrada» en recuadro que se nota" : "en recuadro"}`, m.ages.every((a) => a.none === (o.age === null)) && m.ages.every((a) => a.px >= 17), `px=${m.ages[0]?.px}`);
    check(`${T}: marca de garantía ${o.warranty ? "presente" : "ausente"}`, o.warranty ? m.marks.length === copies && m.marks.every((x) => x === warrMark(lang)) : m.marks.length === 0, JSON.stringify(m.marks));
  } else {
    const copies = kind === "receipt" ? 1 : 2;
    // F26: el recibo lleva la edad en su recuadro junto al nombre, también cuando no está registrada (el dueño: «que siempre aparezca»).
    check(`${T}: edad en recuadro junto al paciente (${copies})`, m.ages.length === copies && m.ages.every((x) => x.text === ageText(lang, o.age) && x.none === (o.age === null)), JSON.stringify(m.ages.map((x) => x.text)));
    check(`${T}: renglón de garantía ${o.warranty ? "presente" : "ausente"}`, o.warranty ? m.rows.length === copies * (o.long ? 2 : 1) && m.rows.every((x) => x.startsWith(warrRow(lang)) && x.endsWith("$30.00")) : m.rows.length === 0, JSON.stringify(m.rows));
    check(`${T}: letra pequeña ${o.warranty ? "presente en el idioma del ticket" : "ausente"}`, o.warranty ? m.fines.length === copies && m.fines.every((f) => f.text === doc.warranty_text[lang]) : m.fines.length === 0, m.fines[0]?.text?.slice(0, 50));
    if (o.warranty) {
      check(`${T}: letra pequeña de 7 a 8 pt`, m.fines.every((f) => f.pt >= 6.9 && f.pt <= 8.1), m.fines.map((f) => f.pt.toFixed(2)).join(","));
      if (kind === "receipt_duo") check(`${T}: letra pequeña dentro del pie (espacio en blanco)`, m.fines.every((f) => f.inFoot === true), JSON.stringify(m.fines.map((f) => f.inFoot)));
    }
    check(`${T}: filas − descuento + impuesto = TOTAL impreso, al centavo (y = total del documento)`, m.chain.length === copies && m.chain.every((c) => c.total !== null && Math.abs(Math.round((c.itemsSum - c.disc + c.tax) * 100) - Math.round(c.total * 100)) === 0 && Math.round(c.total * 100) === Math.round(doc.totals.total * 100)), JSON.stringify(m.chain));
    check(`${T}: las líneas (con la garantía aparte) suman el subtotal`, m.lineSums.length === copies && m.lineSums.every((s) => Math.abs(s - doc.totals.list) < 0.005), `suma=${m.lineSums.join(",")} subtotal=${doc.totals.list}`);
  }
  if (kind === "job_duo" || kind === "receipt_duo") check(`${T}: nada se corta dentro de cada mitad`, m.halves.every((h) => h.over <= 1), JSON.stringify(m.halves.map((h) => h.over)));
  // el color realmente sale en el papel (raster del PDF)
  if (hasBand) {
    const wantBg = color;
    const png = fs.readdirSync(OUT).filter((f) => f.startsWith(path.basename(r.base) + "-") && f.endsWith(".png")).sort()[0];
    const runs = bandRun(path.join(OUT, png), wantBg, r.dpi, colCols(kind));
    const best = Math.max(...runs.cols.map((c) => c.mm));
    const minH = kind === "job" ? 14 : kind === "receipt" ? 12 : 10;
    check(`${T}: el color de la franja sale en el PDF (alto ≥ ${minH} mm)`, best >= minH - 0.8, `mejor columna ${best} mm (${JSON.stringify(runs.cols.map((c) => c.mm))})`);
  }
}

// «gráficos de fondo» apagados: sin `print-color-adjust: exact`, sin fondos CSS; el color tiene que salir igual (borde + SVG).
async function noBackground() {
  if (!hasBand) return;
  for (const kind of Object.keys(KINDS)) {
    if (ONLINE && !ONLY.includes(kind)) continue;
    for (const [cname, color] of [["claro", LIGHT], ["oscuro", DARK]]) {
      const o = { lang: "es", color, age: 47, warranty: true };
      const K = KINDS[kind]; const doc = buildDoc({ ...o });
      await page.setViewportSize(kind === "job" ? { width: 816, height: 1056 } : kind === "receipt" ? { width: 302, height: 900 } : { width: 1056, height: 816 });
      await page.setContent(pageHtml("x", K.html(doc), K.css + "*,*::before,*::after{-webkit-print-color-adjust:economy!important;print-color-adjust:economy!important}"), { waitUntil: "load" });
      const h = await page.evaluate(() => document.documentElement.scrollHeight);
      const tag = `${kind}-${cname}-es-FONDO-APAGADO`; const base = path.join(OUT, `${LABEL}-${tag}`);
      await page.pdf({ path: `${base}.pdf`, ...(kind === "job" ? { format: "Letter" } : kind === "receipt" ? { width: "80mm", height: `${Math.ceil(h + 4)}px` } : { preferCSSPageSize: true }), printBackground: false });
      execFileSync("pdftoppm", ["-r", "100", "-png", `${base}.pdf`, base]);
      const png = fs.readdirSync(OUT).filter((f) => f.startsWith(`${LABEL}-${tag}-`) && f.endsWith(".png")).sort()[0];
      const wantBg = color;
      const runs = bandRun(path.join(OUT, png), wantBg, 100, colCols(kind));
      const best = Math.max(...runs.cols.map((c) => c.mm));
      const minH = kind === "job" ? 14 : kind === "receipt" ? 12 : 10;
      check(`${LABEL}/${tag}: con «gráficos de fondo» apagados el color sale igual (≥ ${minH} mm)`, best >= minH - 0.8, `mejor columna ${best} mm`);
    }
  }
}

// F24 · legibilidad: colores difíciles (gris medio, casi negro, casi blanco, naranja saturado). Por cada documento y color:
// verificación completa (franja, placa 7:1, halo), una captura en ESCALA DE GRISES (térmica monocromática) y una con el FONDO de la franja QUITADO
// (fondos sin imprimir: el código sigue en negro sobre su placa con contorno y el nombre con su halo sobre papel blanco).
const HARD = [["gris", "#808080"], ["casinegro", "#111111"], ["casiblanco", "#F5F5F5"], ["naranja", "#EA580C"]];
const NOBG_CSS = ".sband{background:none!important;border-color:transparent!important}.sband .sb-bg{display:none!important}.sband .sb-code{background:none!important}";
async function hardColors() {
  if (!hasBand) return;
  for (const kind of Object.keys(KINDS)) {
    if (ONLINE && !ONLY.includes(kind)) continue;
    for (const [cname, color] of HARD) {
      const o = { lang: "es", color, age: 47, warranty: true };
      const tag = `${kind}-color-${cname}-es`;
      const r = await runCase(kind, o, tag);
      verify(kind, o, r, tag, { color, cname });
      const K = KINDS[kind];
      for (const [variant, css] of [["grises", "html{filter:grayscale(1)}"], ["sin-fondo", NOBG_CSS]]) {
        await page.setContent(pageHtml("x", K.html(r.doc), K.css + css), { waitUntil: "load" });
        const png = path.join(OUT, `${LABEL}-${kind}-color-${cname}-${variant}.png`);
        const band = page.locator("[data-store-band]").first();
        await page.screenshot({ path: png, clip: { ...(await band.boundingBox()), x: 0, width: (await page.viewportSize()).width, y: 0, height: Math.min(260, (await band.boundingBox()).y + (await band.boundingBox()).height + 20) }, scale: "device" });
        // legibilidad medida: el código (negro) sobre su placa blanca; en «sin-fondo» el nombre con su halo sobre blanco
        const info = await page.evaluate(() => { const b = document.querySelector("[data-store-band]"); const c = getComputedStyle(b.querySelector(".sb-code")); const n = b.querySelector(".sb-name"); return { code: c.color, plate: c.backgroundColor, name: n ? getComputedStyle(n).color : null, halo: n ? getComputedStyle(n).webkitTextStrokeColor : null }; });
        if (variant === "grises") check(`${LABEL}/${tag}-${variant}: captura en escala de grises guardada (${path.basename(png)})`, fs.existsSync(png), "mirar el PNG");
        else check(`${LABEL}/${tag}-${variant}: sin fondo el código es negro (${toHex(info.code)}) y el nombre ${info.name ? toHex(info.name) + " con halo " + toHex(info.halo) : "—"}`, toHex(info.code) === "#000000", JSON.stringify(info));
      }
    }
  }
}

// garantía con impuesto propio (taxable): cada recibo cuadra con el total al centavo
async function taxableWarranty() {
  for (const kind of ["receipt", "receipt_duo"]) {
    if (ONLINE && !ONLY.includes(kind)) continue;
    for (const long of [false, true]) {
      const o = { lang: "es", color: LIGHT, age: 47, warranty: true, taxable: true, long };
      const tag = `${kind}-IMPUESTO${long ? "-LARGA" : ""}-es`;
      const r = await runCase(kind, o, tag);
      verify(kind, o, r, tag, { color: LIGHT, cname: "claro" });
    }
  }
}

// «sin color de tienda»: franja negra con texto blanco, nunca una hoja sin franja
async function noColor() {
  if (!hasBand) return;
  for (const kind of Object.keys(KINDS)) {
    if (ONLINE && !ONLY.includes(kind)) continue;
    const o = { lang: "es", color: null, age: 47, warranty: true };
    const r = await runCase(kind, o, `${kind}-sin-color-es`);
    check(`${LABEL}/${kind}-sin-color: franja negra con texto blanco`, r.m.bands.length >= 1 && r.m.bands.every((b) => toHex(b.bg) === "#000000" && toHex(b.ink) === "#FFFFFF"), JSON.stringify(r.m.bands.map((b) => [toHex(b.bg), toHex(b.ink)])));
  }
}

// la venta más larga (2 líneas, promoción, 4 pagos, nota larga, horario, re-impresión, nombre largo)
async function longest() {
  for (const kind of Object.keys(KINDS)) {
    if (ONLINE && !ONLY.includes(kind)) continue;
    for (const [cname, color] of [["claro", LIGHT], ["oscuro", DARK]]) {
      for (const lang of ["es", "en"]) {
        for (const warranty of [true, false]) {
          const o = { lang, color, age: 47, warranty, long: true };
          const tag = `${kind}-LARGA-${cname}-${lang}-${warranty ? "garantia" : "sin-garantia"}`;
          const r = await runCase(kind, o, tag);
          verify(kind, o, r, tag, { color, cname });
        }
      }
    }
  }
}

console.log(`F24 tickets · ${LABEL} · src=${SRC} · franja=${hasBand ? "sí" : "no (código anterior)"}`);
await matrix();
await noBackground();
await noColor();
await hardColors();
await taxableWarranty();
await longest();
await browser.close();
const summary = { label: LABEL, src: SRC, total: results.length, failed: bad, results };
fs.writeFileSync(path.join(OUT, `resultado-${LABEL}.json`), JSON.stringify(summary, null, 1));
console.log(`\n${LABEL}: ${results.length - bad}/${results.length} comprobaciones ok · ${bad} con falla`);
process.exit(bad ? 1 : 0);
