// F25 · P5 — los documentos impresos con FOTO, AVISO DE MONTURA DEL CLIENTE y GARANTÍAS (contrato C3 de SPEC-F25).
// Matriz: ficha de laboratorio / ficha doble / recibo doble en carta y A4, y recibo de rollo en 80 y 58 mm × foto que carga / falla (404) /
// tarda 5 s × montura de catálogo / de la tienda / del cliente × 0, 1, 2 y 3 garantías (con la incluida del fabricante; también la forma del servidor de F24) × es / en; aparte: el peor caso (2 líneas, nombres largos,
// dos garantías, aviso, nota larga, 3 y 4 pagos), sin aviso, foto sin CORS / vertical / que no responde, y el reintento.
// Comprueba: foto visible (y en el PDF) o icono con «Sin foto», pie de foto, tamaño mínimo sin deformar, aviso, renglones y letra pequeña, suma al
// centavo, número de hojas, nada cortado y ningún solape entre las cajas del pie. Guarda PDF + PNG (rasterizado del PDF) de cada caso.
//   node f25-tickets.mjs out=/home/claude/f25/r/tickets [only=receipt_duo] [worst=1] [v=1]
// Sin servidores: el HTML sale de SaleDocuments.jsx (empaquetado con esbuild); las fotos las sirve una ruta local con retraso o fallo a voluntad
// y las prepara el MISMO preparePhotos del panel, ejecutado en Chromium.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildDoc25, OWN_NOTICE } from "./doc25.mjs";

const A = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, "../..");
const SRC = path.join(APP, "src");
const OUT = path.resolve(A.out || "/home/claude/f25/r/tickets");
const ASSETS = path.resolve(OUT, "../assets");
const ONLY = A.only ? A.only.split(",") : null;
fs.mkdirSync(OUT, { recursive: true });
const work = path.join(OUT, "_build"); fs.mkdirSync(work, { recursive: true });

const esbuild = (entry, outfile, extra) => execFileSync(path.join(APP, "node_modules/.bin/esbuild"), [entry, "--bundle", `--outfile=${outfile}`, "--loader:.jsx=jsx", "--jsx=automatic", "--define:import.meta.env={}", "--log-level=error", ...extra], { stdio: "inherit" });
fs.writeFileSync(path.join(work, "entry.mjs"), `import "${SRC}/i18n/adminDict.js";\nexport * from "${SRC}/admin/SaleDocuments.jsx";\nexport { docLineWarranties, docWarrantyEntries, docWarrantyNotes, bilingual, warrantyDate } from "${SRC}/admin/pos/warranty.js";\n`);
esbuild(path.join(work, "entry.mjs"), path.join(work, "docs.mjs"), ["--format=esm", "--platform=node", "--banner:js=import{createRequire as __cr}from'module';const require=__cr(import.meta.url);"]);
esbuild(path.join(SRC, "admin/print/docPhotos.js"), path.join(work, "photos.js"), ["--format=iife", "--global-name=DP"]);
const M = await import(pathToFileURL(path.join(work, "docs.mjs")).href + `?v=${Date.now()}`);

// ── fotos: la ruta local con retraso o fallo ──
if (!fs.existsSync(path.join(ASSETS, "catalog.jpg"))) execFileSync("python3", ["-I", "-c", `
from PIL import Image, ImageDraw
import os,sys
os.makedirs(sys.argv[1], exist_ok=True)
def g(w,h,p,fr,le):
    im=Image.new("RGB",(w,h),(248,248,246)); d=ImageDraw.Draw(im); lw=int(w*.34); lh=int(h*.62); y=int(h*.2); t=max(8,w//60)
    for x in (int(w*.10),int(w*.56)): d.rounded_rectangle([x,y,x+lw,y+lh],radius=lh//3,fill=le,outline=fr,width=t)
    d.arc([int(w*.43),y+lh//8,int(w*.57),y+lh//2],180,360,fill=fr,width=t); d.rectangle([2,2,w-3,h-3],outline=(200,60,60),width=6); im.save(p,quality=88)
g(1280,520,sys.argv[1]+"/catalog.jpg",(30,60,120),(190,215,240)); g(600,800,sys.argv[1]+"/portrait.jpg",(120,40,30),(225,205,170))
`, ASSETS]);
const IMG = fs.readFileSync(path.join(ASSETS, "catalog.jpg")), TALL = fs.readFileSync(path.join(ASSETS, "portrait.jpg"));
const hits = {};
const browser = await chromium.launch();
const ctx = await browser.newContext({ locale: "es-US", timezoneId: "America/Chicago" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await ctx.route("https://fotos.test/**", async (route) => {
  const name = new URL(route.request().url()).pathname.slice(1).replace(/\.jpg$/, "");
  hits[name] = (hits[name] || 0) + 1;
  const send = (body, cors = true) => route.fulfill({ status: 200, contentType: "image/jpeg", body, headers: cors ? { "access-control-allow-origin": "*" } : {} }).catch(() => {});
  if (name === "missing") return route.fulfill({ status: 404, contentType: "text/plain", body: "no", headers: { "access-control-allow-origin": "*" } });
  if (name === "slow") { await sleep(5000); return send(IMG); }
  if (name === "hang") { await sleep(12000); return send(IMG); }
  // Sin CORS: la descarga (fetch) falla y solo la carga de <img> funciona (Playwright añade las cabeceras CORS a lo que responde: se aborta el fetch).
  if (name === "nocors") return route.request().resourceType() === "fetch" ? route.abort("failed") : send(IMG, false);
  if (name === "flaky") return hits[name] <= 2 ? route.fulfill({ status: 500, body: "boom", headers: { "access-control-allow-origin": "*" } }) : send(IMG);
  return send(name === "portrait" ? TALL : IMG);
});
await ctx.route("http://panel.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>x</title>" }));

const results = []; let bad = 0;
const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 300) }); if (!ok) bad += 1; if (!ok || A.v) console.log(`${ok ? "ok   " : "FALLA"} ${name}${detail !== "" ? " · " + String(detail).slice(0, 260) : ""}`); };

// preparePhotos del panel, en el navegador
const prep = await ctx.newPage();
await prep.goto("http://panel.test/");
await prep.addScriptTag({ path: path.join(work, "photos.js") });
const prepare = (doc) => prep.evaluate(async (d) => { const t = performance.now(); const out = await window.DP.preparePhotos(d); return { doc: out, ms: performance.now() - t }; }, doc);
const URL_OF = { ok: "https://fotos.test/ok.jpg", fail: "https://fotos.test/missing.jpg", slow: "https://fotos.test/slow.jpg", nocors: "https://fotos.test/nocors.jpg", portrait: "https://fotos.test/portrait.jpg", hang: "https://fotos.test/hang.jpg", flaky: "https://fotos.test/flaky.jpg" };
const prepared = {};
for (const [state, url] of Object.entries(URL_OF)) {
  const r = await prepare(buildDoc25({ photo: url }));
  const l = r.doc.lines[0];
  prepared[state] = { url: l.image_url, failed: Boolean(l.photo_failed), ms: r.ms, same: r.doc.tickets[0].line.image_url === l.image_url };
}
for (const s of ["ok", "slow", "portrait", "flaky"]) check(`fotos: «${s}» queda incrustada como data URL (líneas y tickets)`, /^data:image\/jpeg;base64,/.test(prepared[s].url || "") && prepared[s].same, `${String(prepared[s].url).slice(0, 30)} ${Math.round(prepared[s].ms)} ms`);
check("fotos: la que tarda 5 s se espera (no se abre el diálogo antes)", prepared.slow.ms >= 4900 && prepared.slow.ms < 8500, `${Math.round(prepared.slow.ms)} ms`);
check("fotos: 404 → sin foto (nunca una URL rota)", prepared.fail.url === null && prepared.fail.failed);
check("fotos: 404 se reintenta una vez", hits.missing >= 2, `peticiones=${hits.missing}`);
check("fotos: sin CORS → cae a la carga <img> y conserva la URL ya decodificada", prepared.nocors.url === URL_OF.nocors && !prepared.nocors.failed, prepared.nocors.url);
check("fotos: un fallo pasajero se salva con el reintento", !prepared.flaky.failed, `peticiones=${hits.flaky}`);
check("fotos: la que no responde se abandona a los 8 s", prepared.hang.url === null && prepared.hang.ms >= 7900 && prepared.hang.ms < 9000, `${Math.round(prepared.hang.ms)} ms`);

// ── formatos ──
const PX = (mm) => Math.round(mm / 25.4 * 96);
const FORMATS = {
  job: [["carta", { w: 215.9 - 20, h: 279.4 - 16, pdf: { format: "Letter" } }], ["a4", { w: 210 - 20, h: 297 - 16, pdf: { format: "A4" } }]],
  job_duo: [["carta", { w: 279.4 - 32, h: 215.9 - 16, pdf: { format: "Letter", landscape: true } }], ["a4", { w: 297 - 32, h: 210 - 16, pdf: { format: "A4", landscape: true } }]],
  receipt_duo: [["carta", { w: 279.4 - 32, h: 215.9 - 16, pdf: { format: "Letter", landscape: true } }], ["a4", { w: 297 - 32, h: 210 - 16, pdf: { format: "A4", landscape: true } }]],
  receipt: [["80mm", { w: 80, h: 250, roll: 80 }], ["58mm", { w: 58, h: 250, roll: 58 }]],
};
const SIZE_PT = { carta: { job: "612 x 792", job_duo: "792 x 612", receipt_duo: "792 x 612" }, a4: { job: "59[45](\\.\\d+)? x 84[12](\\.\\d+)?", job_duo: "84[12](\\.\\d+)? x 59[45](\\.\\d+)?", receipt_duo: "84[12](\\.\\d+)? x 59[45](\\.\\d+)?" } };
const MIN_PHOTO = { job: [55, 28], job_duo: [55, 28], receipt_duo: [32, 18], receipt: [26, 14] };
const KIND = {
  job: { html: (d) => M.jobHtml(d), css: "" },
  job_duo: { html: (d) => M.jobDuoHtml(d), css: M.PAGE_CSS_BY_KIND.job },
  receipt_duo: { html: (d) => M.receiptDuoHtml(d), css: M.DUO_PAGE_CSS },
  receipt: { html: (d, f) => M.receiptHtml(d, { width: f.roll }), css: M.ROLL_PAGE_CSS },
};
// El nombre del paciente en la orden de laboratorio impresa: 22 pt en la ficha doble, reducida al 66 %.
const LAB_PT = 14.5;
const page = await ctx.newPage();
await page.emulateMedia({ media: "print" });

const measure = () => page.evaluate(() => {
  const mm = (px) => px / 96 * 25.4;
  const zoomOf = (el) => { let z = 1; for (let e = el; e; e = e.parentElement) z *= Number(getComputedStyle(e).zoom) || 1; return z; };
  const ptOf = (el) => parseFloat(getComputedStyle(el).fontSize) * zoomOf(el) * 0.75;
  const rect = (el) => el.getBoundingClientRect();
  const photos = [...document.querySelectorAll(".phw")].map((w) => { const box = w.querySelector(".ph"), img = w.querySelector("img"), r = rect(box); return { kind: w.dataset.photo, caption: w.querySelector(".phc")?.innerText.trim() || "", text: box.innerText.trim(), hasImg: Boolean(img), loaded: img ? img.complete && img.naturalWidth > 0 : null, fit: img ? getComputedStyle(img).objectFit : null, filter: img ? getComputedStyle(img).filter : null, w: mm(r.width), h: mm(r.height) }; });
  const texts = (sel) => [...document.querySelectorAll(sel)].map((e) => ({ text: e.innerText.replace(/\s+/g, " ").trim(), pt: ptOf(e) }));
  const overlaps = [];
  document.querySelectorAll(".duo .half, .rcpt, .job").forEach((root) => {
    const sel = ".ownbox, .wfine, .note, .bc svg, .qr svg, .copy, .qr .muted, .codes .mid .muted, .phw, table, .hours, .fold .big";
    const boxes = [...root.querySelectorAll(sel)].filter((e) => rect(e).height > 0);
    for (let i = 0; i < boxes.length; i++) for (let k = i + 1; k < boxes.length; k++) {
      const a = boxes[i], b = boxes[k]; if (a.contains(b) || b.contains(a)) continue;
      const x = rect(a), y = rect(b); const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
      if (w > 1 && h > 1) overlaps.push(`${(a.className.baseVal ?? a.className) || a.tagName} × ${(b.className.baseVal ?? b.className) || b.tagName} ${w.toFixed(0)}x${h.toFixed(0)}`);
    }
  });
  // nada cortado: cada elemento dentro de su media hoja / rollo / ficha
  const outside = [];
  document.querySelectorAll(".half, .rcpt, body > .job").forEach((root) => {
    const R = rect(root);
    root.querySelectorAll("*").forEach((e) => { if (e.closest("svg") && e.tagName !== "svg") return; const r = rect(e); if (!r.width || !r.height) return; if (r.right > R.right + 1.5 || r.left < R.left - 1.5 || (root.classList.contains("half") && r.bottom > R.bottom + 1.5)) outside.push(`${e.tagName}.${e.className.baseVal ?? e.className} ${(r.right - R.right).toFixed(0)}/${(r.bottom - R.bottom).toFixed(0)}`); });
  });
  // ninguna media hoja (ni sus códigos del pie) más abajo que la hoja: lo que pasa de ahí no sale en el papel
  document.querySelectorAll(".duo, .jobduo").forEach((sheet) => { const bottom = rect(sheet).bottom; sheet.querySelectorAll(".half, .codes .bc, .codes .qr, .copy, .fold").forEach((e) => { if (rect(e).bottom > bottom + 1.5) outside.push(`bajo la hoja: ${e.className} ${(rect(e).bottom - bottom).toFixed(0)}`); }); });
  const money = (s) => Math.round(Number(String(s).replace(/[^0-9.]/g, "")) * 100);
  const chain = [];
  document.querySelectorAll(".rcpt, .duo .half").forEach((root) => {
    const items = root.matches(".rcpt") ? [...root.querySelectorAll("table")].find((t) => t.querySelector(".lp")) : root.querySelector(":scope > table");
    const sum = (trs) => trs.reduce((s, tr) => { const c = tr.querySelector("td.r:last-child"); return s + (c ? money(c.innerText) : 0); }, 0);
    const rows = [...items.querySelectorAll("tbody > tr")];
    const cells = [...root.querySelectorAll("tr")].map((tr) => ({ lab: tr.children[0]?.innerText || "", val: tr.querySelector("td.r:last-child")?.innerText || "", tot: tr.classList.contains("tot") }));
    chain.push({
      all: sum(rows), warr: sum(rows.filter((r) => r.hasAttribute("data-warranty-row"))),
      disc: cells.filter((c) => /^\s*[−-]\s*\$/.test(c.val)).reduce((s, c) => s + money(c.val), 0),
      tax: cells.filter((c) => /Impuesto|Tax/.test(c.lab) && !c.tot).reduce((s, c) => s + money(c.val), 0),
      total: money(cells.find((c) => c.tot && /Total/.test(c.lab))?.val || ""),
    });
  });
  const names = [...document.querySelectorAll("[data-patient-name]")].map((e) => { const st = getComputedStyle(e), lh = st.lineHeight === "normal" ? parseFloat(st.fontSize) * 1.15 : parseFloat(st.lineHeight); return { text: e.innerText.trim(), pt: ptOf(e), lines: Math.round(e.offsetHeight / lh) }; });
  const zones = [...document.querySelectorAll("[data-warranty-zone]")].map((z) => ({ state: z.dataset.warrantyState || z.dataset.state, text: z.innerText.replace(/\s+/g, " ").trim(), entries: [...z.querySelectorAll("[data-warranty-entry]")].map((e) => e.innerText.replace(/\s+/g, " ").trim()), fines: [...z.querySelectorAll("[data-warranty-fine]")].map((e) => ({ text: e.innerText.replace(/\s+/g, " ").trim(), pt: ptOf(e) })), more: z.querySelector("[data-warranty-more]")?.dataset.warrantyMore || "0", h: mm(rect(z).height) }));
  const fineBoxes = texts("[data-warranty-fine]");
  return {
    jobZoom: [...document.querySelectorAll(".jobduo .job")].map((j) => Number(getComputedStyle(j).zoom)),
    names, zones, ages: document.querySelectorAll("[data-age]").length,
    photos, notices: texts("[data-own-notice]"), rows: [...document.querySelectorAll("[data-warranty-row]")].map((e) => ({ kind: e.dataset.warrantyRow, text: e.innerText.replace(/\s+/g, " ").trim() })),
    fines: [...document.querySelectorAll("[data-warranty-fine]")].map((e, i) => ({ kind: e.dataset.warrantyFine, ...fineBoxes[i] })), marks: texts("[data-warranty-mark]"), arMarks: texts("[data-ar-mark]"),
    overlaps, outside, chain,
    over: [...document.querySelectorAll(".half")].map((h) => h.scrollHeight - h.clientHeight), fit: [...document.querySelectorAll(".duo .half")].map((h) => `${[...h.classList].filter((c) => c.startsWith("fit")).at(-1) || "-"}${h.style.zoom ? " z" + h.style.zoom : ""}`),
    wide: document.documentElement.scrollWidth - window.innerWidth, height: mm(document.documentElement.scrollHeight), text: document.body.innerText,
    jobs: [...document.querySelectorAll("body > .job")].map((j) => mm(rect(j).height)),
  };
});

const CAPTION = { catalog: { es: "Foto de catálogo", en: "Catalog photo" }, store: { es: "Foto tomada en la tienda", en: "Photo taken in store" }, customer: { es: "Montura del cliente · foto tomada en la tienda", en: "Customer's frame · photo taken in store" } };
const pdfPages = (pdf) => { const info = execFileSync("pdfinfo", [pdf], { encoding: "utf8" }); return { n: Number(/Pages:\s+(\d+)/.exec(info)[1]), size: /Page size:\s+(.+?) pts/.exec(info)?.[1] }; };
const pdfImages = (pdf) => execFileSync("pdfimages", ["-list", pdf], { encoding: "utf8" }).split("\n").slice(2).map((l) => l.trim().split(/\s+/)).filter((c) => c[2] === "image" && Number(c[3]) > 200 && Number(c[4]) > 150).length; // las fotos (no el halo del nombre de la franja)
const fitSeen = {};

/** o: { kind, fmt, photo: ok|fail|slow|…, type: catalog|store|customer, warr: ""|"f"|"a"|"fa", lang, worst, notice, payments, taxable, use } */
async function run(o) {
  const F = FORMATS[o.kind].find((f) => f[0] === o.fmt)[1];
  const tag = `${o.kind}-${o.fmt}-${o.worst ? "PEOR-" : ""}${o.type}-${o.warr || "sin"}-${o.photo}-${o.lang}${o.notice === false ? "-sinaviso" : ""}${o.payments ? `-${o.payments}pagos` : ""}${o.taxable ? "-impuesto" : ""}${o.color ? "-" + o.color.slice(1) : ""}${o.f24 ? "-f24" : ""}${o.max ? "-240" : ""}${o.name ? "-nombrelargo" : ""}${o.offered === false ? "-sinoferta" : ""}${o.own ? "-propia" : ""}`;
  const st = prepared[o.photo];
  const own = o.own || (o.worst ? "second" : o.type === "customer" ? "only" : "none");
  const doc = buildDoc25({ lang: o.lang, color: o.color || "#FFD84D", age: 47, maker: o.warr.includes("m"), frame: o.warr.includes("f"), ar: o.warr.includes("a"), lenses: o.warr.includes("l"), offered: o.offered ?? true, f24: o.f24, max: o.max, name: o.name, own, offCatalog: o.type === "store", notice: o.notice, photo: URL_OF[o.photo], payments: o.payments, taxable: o.taxable, printer: F.roll === 58 ? "thermal 58mm" : null });
  // lo que devolvió preparePhotos para esa URL
  const swap = (l) => (st.url ? { ...l, image_url: st.url } : { ...l, image_url: null, photo_failed: true });
  doc.lines = doc.lines.map(swap); doc.tickets = doc.tickets.map((tk) => ({ ...tk, line: swap(tk.line) }));
  await page.setViewportSize({ width: PX(F.w), height: PX(F.h) });
  await page.setContent(M.documentPageHtml(doc.sale.number, KIND[o.kind].html(doc, F), KIND[o.kind].css), { waitUntil: "load" });
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
  if (o.kind !== "job") await page.evaluate(`(${M.fitDocument.toString()})(document)`);
  const m = await measure();
  const base = path.join(OUT, tag);
  await page.pdf({ path: `${base}.pdf`, printBackground: true, preferCSSPageSize: !F.roll, ...(F.roll ? { width: `${F.roll}mm`, height: `${Math.ceil(m.height + 4)}mm`, preferCSSPageSize: false } : F.pdf) });
  const { n, size } = pdfPages(`${base}.pdf`);
  execFileSync("pdftoppm", ["-r", o.worst ? "130" : "60", "-png", `${base}.pdf`, base]);
  verify(o, doc, m, { n, size, images: pdfImages(`${base}.pdf`), tag, F });
}

function verify(o, doc, m, r) {
  const T = r.tag, lang = o.lang, isJob = o.kind.startsWith("job"), copies = o.kind.endsWith("duo") ? 2 : 1;
  const nLines = doc.lines.length;
  check(`${T}: ${isJob ? nLines : 1} hoja(s)`, r.n === (isJob ? nLines : 1), `hojas=${r.n}`);
  if (SIZE_PT[o.fmt]?.[o.kind]) check(`${T}: papel ${o.fmt}`, new RegExp(SIZE_PT[o.fmt][o.kind]).test(r.size), r.size);
  check(`${T}: sin claves ni «undefined» a la vista`, !/\badm\.[a-z0-9_]+\.[\w.]+|\bval\.[a-z]+|undefined|NaN/.test(m.text), (m.text.match(/\badm\.[\w.]+|undefined|NaN/) || [""])[0]);
  // fotos
  const nPhotos = copies * nLines, shown = Boolean(prepared[o.photo].url);
  check(`${T}: ${nPhotos} caja(s) de foto`, m.photos.length === nPhotos, m.photos.length);
  if (shown) {
    const want = m.photos.map((_, i) => { const l = doc.lines[o.kind === "job_duo" ? Math.floor(i / 2) : i % nLines]; return CAPTION[l.image_source === "customer_photo" ? "customer" : l.image_source === "store_photo" ? "store" : "catalog"][lang]; });
    check(`${T}: foto visible, cargada y en el PDF`, m.photos.every((p) => p.hasImg && p.loaded) && r.images >= 1, `imgs=${r.images}`);
    check(`${T}: pie de foto según de dónde sale`, m.photos.every((p, i) => p.caption === want[i]), JSON.stringify(m.photos.map((p) => p.caption)));
    check(`${T}: sin deformar (contain)${o.kind === "receipt" ? " y en grises" : " y en color"}`, m.photos.every((p) => p.fit === "contain" && (o.kind === "receipt" ? /grayscale/.test(p.filter) : p.filter === "none")), JSON.stringify(m.photos[0]));
  } else check(`${T}: icono de montura con «Sin foto», sin <img> roto`, m.photos.every((p) => !p.hasImg && p.kind === "none" && p.text === (lang === "es" ? "Sin foto" : "No photo")) && r.images === 0, JSON.stringify(m.photos[0]));
  const [mw, mh] = MIN_PHOTO[o.kind];
  check(`${T}: foto ≥ ${mw} × ${mh} mm`, m.photos.every((p) => p.w >= mw - 0.3 && p.h >= mh - 0.3), m.photos.map((p) => `${p.w.toFixed(1)}x${p.h.toFixed(1)}`).join(" "));
  // aviso
  const ownLines = doc.lines.filter((l) => l.kind === "own_frame").length;
  const wantNotice = doc.own_frame_notice ? (isJob ? copies * ownLines : copies) : 0;
  const title = lang === "es" ? "Montura del cliente" : "Customer's own frame";
  check(`${T}: aviso de montura del cliente × ${wantNotice}`, m.notices.length === wantNotice && m.notices.every((x) => x.text.toLowerCase().startsWith(title.toLowerCase()) && x.text.includes(OWN_NOTICE[lang].slice(-60))), JSON.stringify(m.notices.map((x) => x.text.slice(0, 50))));
  if (wantNotice) check(`${T}: aviso de 7 a 8 pt`, m.notices.every((x) => x.pt >= 6.9 && x.pt <= 8.1), m.notices.map((x) => x.pt.toFixed(2)).join(","));
  // garantías: renglones de precio, zona fija, marcas y suma al centavo (se espera lo que dicen las funciones que normalizan las dos formas)
  const groups = isJob ? doc.lines.flatMap((l) => Array(copies).fill([l])) : Array(copies).fill(doc.lines);
  const notes = M.docWarrantyNotes(doc);
  const c2 = (v) => Math.round(v * 100);
  const paidOf = (l) => M.docLineWarranties(l).filter((w) => !w.included);
  check(`${T}: zona «Garantías» siempre presente × ${groups.length}`, m.zones.length === groups.length, m.zones.length);
  const bad = [];
  groups.forEach((g, i) => {
    const z = m.zones[i]; if (!z) return;
    const e = M.docWarrantyEntries(g, notes), paid = e.filter((x) => !x.included);
    const state = paid.length ? "taken" : e.length ? "included" : doc.warranty_offered === true ? "none" : "nooffer";
    if (z.state !== state) bad.push(`estado ${z.state}≠${state}`);
    if (z.entries.length !== e.length) bad.push(`entradas ${z.entries.length}≠${e.length}`);
    e.forEach((w, k) => { const x = z.entries[k] || ""; if (!x.includes(M.bilingual(w.name, lang)) || !x.includes(M.warrantyDate(w.expires_on, lang)) || (w.included ? !x.startsWith(lang === "es" ? "Incluida" : "Included") : !x.startsWith("✓"))) bad.push(`entrada «${x}»`); });
    const noted = [...paid, ...e.filter((x) => x.included)].filter((x) => x.note).slice(0, 2);
    const wantFines = isJob ? [] : e.filter((x) => noted.includes(x)).map((x) => M.bilingual(x.note, lang).replace(/\s+/g, " ").trim());
    if (JSON.stringify(z.fines.map((f) => f.text)) !== JSON.stringify(wantFines)) bad.push(`letra ${z.fines.length}/${wantFines.length}`);
    if (z.fines.some((f) => f.pt < 6.9 || f.pt > 8.1)) bad.push(`pt ${z.fines.map((f) => f.pt.toFixed(2))}`);
    const more = isJob ? 0 : e.filter((x) => x.note && !noted.includes(x)).length;
    if (Number(z.more) !== more) bad.push(`resumen ${z.more}≠${more}`);
    if (!e.length && z.text.toLowerCase() !== (state === "none" ? (lang === "es" ? "garantías: no contratadas" : "warranties: none purchased") : (lang === "es" ? "sin garantías" : "no warranties"))) bad.push(`texto «${z.text}»`);
    const extra = /no contratada$|not purchased$/i.test(z.text) && /adicional|Additional/i.test(z.text);
    if (extra !== Boolean(e.length && !paid.length && doc.warranty_offered === true)) bad.push(`adicional ${extra}`);
  });
  check(`${T}: contenido de la zona (incluidas, contratadas, vigencia, letra 7–8 pt, resumen)`, bad.length === 0, bad.slice(0, 4).join(" | "));
  if (isJob) {
    const nf = doc.lines.flatMap(paidOf).filter((w) => w.applies_to === "frame").length, na = doc.lines.flatMap(paidOf).filter((w) => w.applies_to === "ar").length;
    check(`${T}: marcas de montura × ${copies * nf} y AR × ${copies * na}`, m.marks.length === copies * nf && m.arMarks.length === copies * na, `${m.marks.length}/${m.arMarks.length}`);
  } else {
    const want = Array(copies).fill(doc.lines.flatMap(paidOf)).flat();
    check(`${T}: un renglón por garantía de pago (${want.length}) con su precio; las incluidas sin renglón`, m.rows.length === want.length && m.rows.every((x, i) => x.kind === want[i].applies_to && x.text.startsWith(`${M.bilingual(want[i].name, lang)} · ${want[i].months}`) && x.text.endsWith(`$${want[i].price.toFixed(2)}`)), JSON.stringify(m.rows.map((x) => x.text)));
    const warrTotal = doc.lines.flatMap(paidOf).reduce((s, w) => s + c2(w.price), 0);
    check(`${T}: suma al centavo: renglones − descuento + impuesto = TOTAL; renglones = subtotal; garantías = sus renglones`, m.chain.length === copies && m.chain.every((c) => c.all - c.disc + c.tax === c.total && c.total === c2(doc.totals.total) && c.all === c2(doc.totals.list) && c.warr === warrTotal), JSON.stringify(m.chain));
  }
  // nombre del paciente grande y edad al lado
  check(`${T}: nombre del paciente × ${groups.length} y edad × ${groups.length}`, m.names.length === groups.length && m.names.every((x) => x.text === doc.customer.name) && m.ages === groups.length, `${m.names.length}/${m.ages}`);
  if (o.kind === "receipt") check(`${T}: nombre en rollo ≥ 11 pt; más de dos renglones solo si ni a 11 pt cabe`, m.names.every((x) => x.pt >= 10.9 && (x.lines <= 2 || x.pt < 11.1)), JSON.stringify(m.names.map((x) => [x.pt, x.lines])));
  else check(`${T}: nombre del paciente ≥ 90 % del de la orden de laboratorio (${LAB_PT} pt)`, m.names.every((x) => x.pt >= 0.9 * LAB_PT), m.names.map((x) => x.pt.toFixed(1)).join(","));
  if (o.kind === "job_duo") check(`${T}: ficha ${o.worst ? "reducida como mucho al 58 %" : "a su tamaño (66 %)"}`, m.jobZoom.every((z) => (o.worst ? z >= 0.579 : z === 0.66)), m.jobZoom.join(","));
  check(`${T}: ningún solape entre cajas`, m.overlaps.length === 0, m.overlaps.slice(0, 4).join(" | "));
  check(`${T}: nada se corta ni se sale`, m.outside.length === 0 && m.over.every((v) => v <= 1) && m.wide <= 1, `${m.outside.slice(0, 4).join(" | ")} over=${m.over} wide=${m.wide}`);
  if (o.kind === "receipt_duo") { fitSeen[`${o.fmt} ${o.worst ? "peor" : "normal"}`] ||= new Set(); m.fit.forEach((f) => fitSeen[`${o.fmt} ${o.worst ? "peor" : "normal"}`].add(f)); check(`${T}: ${o.worst ? "reducción de la media hoja ≤ 16 % (márgenes seguros de impresora; 20 mm a la derecha, 30-dic-2026)" : "no hubo que reducir la media hoja"}`, m.fit.every((f) => (o.worst ? !/z0\.[0-7]|z0\.8[0-3]/.test(f) : !/z/.test(f))), m.fit.join(",")); }
}

const kinds = Object.keys(FORMATS).filter((k) => !ONLY || ONLY.includes(k));
for (const kind of kinds) for (const [fmt] of FORMATS[kind]) {
  if (!A.worst) for (const photo of ["ok", "fail", "slow"]) for (const type of ["catalog", "store", "customer"]) for (const warr of type === "customer" ? ["", "a"] : type === "store" ? ["", "fa"] : ["", "m", "mf", "mfa"]) for (const lang of ["es", "en"]) await run({ kind, fmt, photo, type, warr, lang });
  for (const lang of ["es", "en"]) {
    for (const photo of ["ok", "fail"]) for (const payments of [3, 4]) await run({ kind, fmt, photo, type: "catalog", warr: "mfa", lang, worst: true, payments, max: true });
    // el peor de todos: montura del cliente en la 2.ª línea (aviso), tres garantías + la de lentes con nombres de 40 y letra de 240, impuesto
    await run({ kind, fmt, photo: "portrait", type: "store", warr: "mfal", lang, worst: true, payments: 3, taxable: true, max: true });
    await run({ kind, fmt, photo: "ok", type: "catalog", warr: "fa", lang, worst: true, payments: 4, max: true });
    await run({ kind, fmt, photo: "nocors", type: "customer", warr: "a", lang, notice: false });
    await run({ kind, fmt, photo: "ok", type: "catalog", warr: "fa", lang, worst: true, payments: 3, color: "#111111", notice: false });
    await run({ kind, fmt, photo: "ok", type: "catalog", warr: "", lang, offered: false });
    await run({ kind, fmt, photo: "ok", type: "catalog", warr: "", lang, f24: true });
    await run({ kind, fmt, photo: "ok", type: "catalog", warr: "f", lang, f24: true, worst: true, payments: 3 });
    await run({ kind, fmt, photo: "ok", type: "catalog", warr: "mfa", lang, max: true, name: "María de los Ángeles Guadalupe Fernández-Villaverde de la Santísima Trinidad" });
    await run({ kind, fmt, photo: "ok", type: "customer", warr: "a", lang, own: "only", max: true });
  }
}
check("rollo: 58 mm si la impresora lo dice; 80 mm en lo demás", M.rollWidth("thermal 58mm") === 58 && M.rollWidth("POS-58 MM") === 58 && M.rollWidth("thermal 80mm") === 80 && M.rollWidth(null) === 80);
// sin CORS de verdad (sin rutas de Playwright): dos servidores locales; el del almacén no manda cabeceras CORS
{
  const http = await import("node:http");
  const listen = (h) => new Promise((r) => { const srv = http.createServer(h); srv.listen(0, "127.0.0.1", () => r(srv)); });
  const got = [];
  const store = await listen((q, res) => { got.push(q.url); res.writeHead(200, { "content-type": "image/jpeg" }); res.end(IMG); });
  const panel = await listen((q, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end("<!doctype html><title>x</title>"); });
  const b2 = await chromium.launch();
  const p2 = await b2.newPage();
  await p2.goto(`http://127.0.0.1:${panel.address().port}/`);
  await p2.addScriptTag({ path: path.join(work, "photos.js") });
  const url = `http://127.0.0.1:${store.address().port}/a.jpg`;
  const r = await p2.evaluate(async (u) => { const d = await window.DP.preparePhotos({ lines: [{ image_url: u }] }); const img = new Image(); img.src = d.lines[0].image_url; await img.decode(); return { url: d.lines[0].image_url, w: img.naturalWidth }; }, url);
  check("fotos: servidor real sin cabeceras CORS → la foto se conserva por <img> y se decodifica", r.url === url && r.w === 1280 && got.length >= 1, JSON.stringify([r, got.length]));
  await b2.close(); store.close(); panel.close();
}
await browser.close();
const summary = { total: results.length, failed: bad, fit: Object.fromEntries(Object.entries(fitSeen).map(([k, v]) => [k, [...v]])), results };
fs.writeFileSync(path.join(OUT, "resultado.json"), JSON.stringify(summary, null, 1));
console.log(`\nf25-tickets: ${results.length - bad}/${results.length} comprobaciones ok · ${bad} con falla · ajustes del recibo doble: ${JSON.stringify(summary.fit)}`);
process.exit(bad ? 1 : 0);
