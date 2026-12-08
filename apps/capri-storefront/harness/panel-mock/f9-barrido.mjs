// F9 «Pulido global»: barrido de TODAS las pestañas que ve un rol, a un ancho, en claro u oscuro, en es o en.
// Mide en la página real (API simulada): desborde horizontal, altura, claves sin traducir, pantalla de error, textos < 12 px,
// contraste (WCAG) de los textos pintados, objetivos táctiles < 40 px en teléfono, foco visible y animaciones con
// prefers-reduced-motion. Guarda JSON y (opcional) capturas.
//   BASE=http://127.0.0.1:5601 node f9-barrido.mjs role=owner w=390 mode=light lang=es out=/ruta/informe.json [shots=/ruta] [tabs=a,b] [rm=1] [focus=1] [wait=1300]
// Los roles son los del simulador: owner, supervisor, manager (encargado), seller (vendedor).
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const BASE = process.env.BASE || "http://127.0.0.1:5601";
const role = args.role || "owner", W = Number(args.w || 1440), MODE = args.mode || "light", LANG = args.lang || "es";
const H0 = Number(args.h || (Number(args.w || 1440) > 900 ? 900 : 844));
const SHOTS = args.shots || "", WAIT = Number(args.wait || 1300);
mode.role = role;
const ALL = "exec reconcile receivablesaging discountsvoids journal storestatus salesboard pos possales cash mysales pendingbalances approvals stores storecosts finreport statement posconfig orders offreq patients products costs promotions sellers referrals setup team catalogsync alerts logbook security aiusage storeorders profile".split(" ");
const tabs = args.tabs ? args.tabs.split(",") : ALL;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch();
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: W, height: H0 }, locale: LANG === "en" ? "en-US" : "es-US", timezoneId: "America/Chicago", hasTouch: W <= 768 });
await install(ctx, { delay: 15, respondFn: respond, calls: [] });
await ctx.addInitScript(([s, l, m]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_color_mode", m); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); const o = {}; for (const k of ["u_owner", "u_1", "u_2", "u_3", "u_4", "u_supervisor", "u_manager", "u_seller"]) o[k] = day; localStorage.setItem("adm.welcome.seen", JSON.stringify(o)); } catch {} }, [JSON.stringify({ user: "x@y.com", token: jwt, exp: Date.now() + 864e5 }), LANG, MODE]);
const page = await ctx.newPage(); let errs = [];
page.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));

const measure = ({ phone, doFocus }) => {
  const out = { sw: document.documentElement.scrollWidth, iw: innerWidth, ih: innerHeight, sh: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) };
  const txt = document.body.innerText; out.boundary = /Algo salió mal|Something went wrong|no se pudo mostrar|could not be shown/i.test(txt); out.raw = (txt.match(/\badm\.[a-z0-9_.]+/gi) || []).slice(0, 3); out.len = txt.length;
  const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return null; const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none") return null; return r; };
  const sel = (el) => el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "");
  const root = document.querySelector(".adm-shell") || document.body;
  // 1) tamaño de letra < 12 px
  const small = new Map(); const textEls = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode()); ) { if (!n.nodeValue.trim()) continue; const el = n.parentElement; if (!el || ["SCRIPT", "STYLE", "NOSCRIPT"].includes(el.tagName)) continue; if (el.closest("svg")) continue; const r = vis(el); if (!r) continue; textEls.push(el); const fs_ = parseFloat(getComputedStyle(el).fontSize); if (fs_ < 11.95) { const k = sel(el) + " " + fs_ + "px"; small.set(k, (small.get(k) || 0) + 1); } }
  out.small = [...small.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12); out.smallN = [...small.values()].reduce((a, c) => a + c, 0);
  // 2) contraste
  const parse = (c) => { let m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; } m = c.match(/color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ \/]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] ?? 1]; } return null; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const bgOf = (el) => { let layers = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage && cs.backgroundImage !== "none" && !/^url/.test(cs.backgroundImage) === false) return null; if (cs.backgroundImage !== "none") return null; const c = parse(cs.backgroundColor); if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; } } let base = [255, 255, 255]; for (let i = layers.length - 1; i >= 0; i--) { const l = layers[i]; base = base.map((v, k) => l[k] * l[3] + v * (1 - l[3])); } return base; };
  const low = new Map(); let checked = 0; const seen = new Set();
  for (const el of textEls) { if (seen.has(el)) continue; seen.add(el); if (checked > 900) break; const cs = getComputedStyle(el); let col = parse(cs.color); if (!col) continue; const bg = bgOf(el); if (!bg) continue; let op = 1; for (let e = el; e && e !== document.body; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity); const fg = [0, 1, 2].map((k) => col[k] * col[3] * op + bg[k] * (1 - col[3] * op)); const L1 = lum(fg), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); checked++; const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 700; const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5; if (ratio < need && !el.closest("[disabled],[aria-disabled=true]") && !(op < 0.95)) { const k = sel(el) + " " + ratio.toFixed(2) + ":" + need + " «" + el.textContent.trim().slice(0, 24) + "»"; low.set(k, (low.get(k) || 0) + 1); } }
  out.low = [...low.entries()].slice(0, 14); out.lowN = low.size; out.contrastChecked = checked;
  // 3) objetivos táctiles
  if (phone) { const bad = new Map(); const q = root.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=menuitem], summary, [tabindex]:not([tabindex='-1'])"); let n = 0; for (const el of q) { const r = vis(el); if (!r) continue; if (el.matches("input[type=checkbox],input[type=radio]") && el.closest("label")) { const lr = el.closest("label").getBoundingClientRect(); if (lr.height >= 40) continue; } if (el.tagName === "A" && el.closest("p, li, td, span.muted, .ux-help") && !el.closest("nav,.adm-nav,.ux-tabs") && r.height < 40 && getComputedStyle(el).display === "inline") continue; if (el.tagName === "SELECT" || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || r.height < 39.5 || r.width < 39.5) { if (r.height >= 39.5 && r.width >= 39.5) continue; { const pe = ["::after", "::before"].map((p) => getComputedStyle(el, p)).find((c) => c.content !== "none" && c.position === "absolute" && parseFloat(c.width) >= 39.5 && parseFloat(c.height) >= 39.5); if (pe) continue; } if (r.height >= 39.5 && r.width < 39.5) { const pe2 = ["::after", "::before"].map((p) => getComputedStyle(el, p)).find((c) => c.content !== "none" && c.position === "absolute" && parseFloat(c.width) >= 39.5); if (pe2) continue; } const k = sel(el) + " " + Math.round(r.width) + "×" + Math.round(r.height) + (el.getAttribute("aria-label") ? " [" + el.getAttribute("aria-label").slice(0, 18) + "]" : el.textContent.trim() ? " «" + el.textContent.trim().slice(0, 18) + "»" : ""); bad.set(k, (bad.get(k) || 0) + 1); n++; } } out.touch = [...bad.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14); out.touchN = n; }
  // 4) foco visible
  if (doFocus) { const noRing = new Map(); const q = [...root.querySelectorAll("button, a[href], input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea, [role=tab], summary, [role=button], [tabindex='0']")].filter((e) => vis(e)); const step = Math.max(1, Math.floor(q.length / 40)); const props = ["outlineStyle", "outlineWidth", "outlineColor", "boxShadow", "borderTopColor", "backgroundColor", "color", "textDecorationLine", "backgroundImage", "filter"]; let tested = 0; const snap = (e) => { const cs = getComputedStyle(e); return props.map((p) => cs[p]).join("|"); }; for (let i = 0; i < q.length; i += step) { const el = q[i]; el.blur(); const a = snap(el); el.focus({ focusVisible: true }); const b2 = snap(el); tested++; if (document.activeElement === el && a === b2) { const k = sel(el) + (el.getAttribute("aria-label") ? " [" + el.getAttribute("aria-label").slice(0, 18) + "]" : el.textContent.trim() ? " «" + el.textContent.trim().slice(0, 18) + "»" : ""); noRing.set(k, (noRing.get(k) || 0) + 1); } el.blur(); } out.noRing = [...noRing.entries()].slice(0, 10); out.noRingN = noRing.size; out.focusTested = tested; }
  return out;
};
const motion = () => { const bad = new Map(); for (const el of document.querySelectorAll(".adm-shell, .adm-shell *, .ux-overlay, .ux-overlay *")) { const cs = getComputedStyle(el); const secs = (d) => parseFloat(d) * (d.trim().endsWith("ms") ? 0.001 : 1); const tr = cs.transitionDuration.split(",").some((d) => secs(d) > 0.02); const an = cs.animationName !== "none" && cs.animationDuration.split(",").some((d) => secs(d) > 0.02); if (tr || an) { const k = el.tagName.toLowerCase() + "." + (typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "") + (an ? " anim:" + cs.animationName : " trans"); bad.set(k, (bad.get(k) || 0) + 1); } } return [...bad.entries()].slice(0, 12); };

// pestañas visibles para el rol (lee el menú real)
await page.goto(`${BASE}/admin`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2200);
const close0 = page.locator(".sm-close").first(); if (await close0.count()) await close0.click().catch(() => {});
const report = { role, W, MODE, LANG, tabs: {} };
for (const t of tabs) {
  errs = [];
  await page.goto(`${BASE}/admin?tab=${t}`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(WAIT);
  const close = page.locator(".sm-close").first(); if (await close.count()) { await close.click().catch(() => {}); await page.waitForTimeout(250); }
  // ¿la pestaña existe para este rol? (si no, el panel muestra otra: lo anotamos con la URL final)
  if (SHOTS) { const sh0 = await page.evaluate(() => document.documentElement.scrollHeight); const H = Math.max(H0, Math.min(sh0, W > 900 ? 2400 : 3000)); if (H !== H0) { await page.setViewportSize({ width: W, height: H }); await page.waitForTimeout(250); } await page.screenshot({ path: `${SHOTS}/${t}-${role}-${W}-${MODE}-${LANG}.png` }); await page.setViewportSize({ width: W, height: H0 }); }
  const m = await page.evaluate(measure, { phone: W <= 768, doFocus: args.focus === "1" });
  m.active = await page.evaluate(() => { const a = document.querySelector(".adm-nav-item.on"); return a ? a.textContent.trim().slice(0, 40) : ""; });
  m.errs = errs.slice(0, 3);
  if (args.rm === "1") { await page.emulateMedia({ reducedMotion: "reduce" }); await page.waitForTimeout(120); m.motion = await page.evaluate(motion); await page.emulateMedia({ reducedMotion: "no-preference" }); }
  report.tabs[t] = m;
  const flags = [m.sw > m.iw + 1 ? "OVERFLOW-X " + m.sw : "", m.boundary ? "BOUNDARY" : "", m.raw.length ? "KEYS:" + m.raw.join(",") : "", m.errs.length ? "ERR:" + m.errs[0] : ""].filter(Boolean).join(" ");
  console.log(t.padEnd(16), String(m.sh).padStart(6), "small", String(m.smallN).padStart(3), "low", String(m.lowN).padStart(3), W <= 768 ? "touch " + String(m.touchN).padStart(3) : "", args.focus === "1" ? "noRing " + m.noRingN : "", "win", (m.sh / m.ih).toFixed(2), flags);
}
fs.writeFileSync(args.out || `f9-${role}-${W}-${MODE}-${LANG}.json`, JSON.stringify(report, null, 1));
await b.close();
