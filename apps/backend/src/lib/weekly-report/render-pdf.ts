/**
 * F20 · `renderWeeklyReportPdf(report, { audience })` → the PDF as a Buffer. Deterministic: the same report gives the same
 * bytes. Drawn with src/lib/pdf-lite.ts (no dependencies). Every name, label and colour comes from `report.tenant` /
 * `report.sites` — nothing of a client is written here (Principle 7).
 *
 * Design: a cover with a band in the tenant's primary colour and a thin accent rule, one section per platform with its
 * purpose as subtitle, figure cards, striped tables, bar charts made of rectangles, and a footer «página n de N». A block
 * without a source is a grey box «Sin datos esta semana» with the reason. A sample report gets the diagonal watermark.
 */
import { PdfDoc, PdfPage, fitText, textWidth, wrapText, type FontKey } from "../pdf-lite";
import { forAudience } from "./build";
import type { AreaRow, Block, Counted, KeyFigure, VisitsData, WeeklyReport } from "./types";
import { prettyDate } from "./week";

export const WATERMARK = "MUESTRA · DATOS DE EJEMPLO";

const M = 40; // margin
const W = 612 - 2 * M; // content width
const TOP = 62; // below the running header
const BOTTOM = 790 - 52; // above the footer

const INK = "#1f2937";
const MUTED = "#6b7280";
const SOFT = "#f3f4f6";
const STRIPE = "#f8fafc";
const LINE = "#d1d5db";
const GOOD = "#15803d";
const BAD = "#b91c1c";

/** Mix `hex` with white by `t` (0 = hex, 1 = white). */
function tint(hex: string, t: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  const c = (v: number) => Math.round(v + (255 - v) * t).toString(16).padStart(2, "0");
  return `#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}`;
}

const ROLE: Record<string, string> = { owner: "Dueño", superadmin: "Superadministrador", supervisor: "Supervisor", manager: "Encargado", seller: "Vendedor" };
const KIND: Record<string, string> = { whatsapp: "WhatsApp", call: "Llamar", map: "Cómo llegar", book: "Reservar", store: "Ver tienda", booking: "Citas", contact: "Mensajes", subscribe: "Suscripciones" };
const DEVICE: Record<string, string> = { mobile: "Móvil", desktop: "Computadora", tablet: "Tableta", bot: "Robots" };
const LANG: Record<string, string> = { es: "Español", en: "Inglés", fr: "Francés", pt: "Portugués" };

const label = (m: Record<string, string>, k: string) => m[k] ?? (k === "—" ? "Sin dato" : k.charAt(0).toUpperCase() + k.slice(1));

class Ctx {
  page: PdfPage;
  y = TOP;
  constructor(
    readonly doc: PdfDoc,
    readonly r: WeeklyReport
  ) {
    this.page = doc.addPage();
  }
  get primary() {
    return this.r.tenant.colors.primary;
  }
  get accent() {
    return this.r.tenant.colors.accent;
  }
  newPage(): void {
    this.page = this.doc.addPage();
    this.y = TOP;
  }
  ensure(h: number): void {
    if (this.y + h > BOTTOM) this.newPage();
  }
  gap(h: number): void {
    this.y += h;
  }
  money(cents: number): string {
    return fmtMoney(cents / 100, this.r.tenant.currency);
  }
}

const fmtInt = (n: number) => new Intl.NumberFormat("en-US").format(Math.round(n));
const fmtMoney = (v: number, cur: string) => {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: cur.toUpperCase(), currencyDisplay: "narrowSymbol" }).format(v).replace(/[^\x20-\x7e\xa0-\xff€]/g, "");
  } catch {
    return `${v.toFixed(2)} ${cur.toUpperCase()}`;
  }
};
const fmtPct = (n: number | null, d = 1) => (n === null ? "—" : `${n.toFixed(d)} %`);

function fmtTime(iso: string | null, tz: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${prettyDate(`${p.year}-${p.month}-${p.day}`)} ${p.hour}:${p.minute}`;
}

// ── building blocks ──────────────────────────────────────────────────────────

function sectionTitle(c: Ctx, title: string, purpose: string): void {
  c.ensure(70);
  c.page.rect(M, c.y, 5, 34, { fill: c.accent });
  c.page.text(title, M + 14, c.y + 15, { font: "bold", size: 18, color: c.primary });
  c.page.text(purpose, M + 14, c.y + 31, { font: "italic", size: 10.5, color: MUTED });
  c.y += 52;
}

function heading(c: Ctx, text: string, cov?: Block<unknown>["coverage"]): void {
  c.ensure(104); // keep the heading with the first thing under it
  c.y += 8;
  c.page.text(text, M, c.y + 10, { font: "bold", size: 12, color: c.primary });
  c.page.line(M, c.y + 15, M + W, c.y + 15, { color: tint(c.primary, 0.7), width: 0.8 });
  c.y += 24;
  if (cov?.note) {
    const lines = wrapText(cov.note, "italic", 8.5, W);
    for (const l of lines) {
      c.page.text(l, M, c.y + 8, { font: "italic", size: 8.5, color: "#9a6700" });
      c.y += 11;
    }
    c.y += 2;
  }
}

function noData(c: Ctx, reason: string): void {
  const lines = wrapText(reason, "regular", 9, W - 28);
  const h = 30 + lines.length * 12;
  c.ensure(h + 6);
  c.page.rect(M, c.y, W, h, { fill: SOFT, stroke: LINE, lineWidth: 0.6 });
  c.page.text("Sin datos esta semana", M + 14, c.y + 17, { font: "bold", size: 10.5, color: MUTED });
  lines.forEach((l, i) => c.page.text(l, M + 14, c.y + 32 + i * 12, { size: 9, color: MUTED }));
  c.y += h + 8;
}

/** Draws `fn` when the block has data, the grey box otherwise. */
function withBlock<T>(c: Ctx, title: string, b: Block<T>, fn: (data: T) => void): void {
  heading(c, title, b.available ? b.coverage : undefined);
  if (!b.available || b.data === null) noData(c, b.reason ?? "Sin datos.");
  else fn(b.data);
}

interface Card {
  label: string;
  value: string;
  sub?: string | null;
  subColor?: string;
  muted?: boolean;
}

function cards(c: Ctx, items: Card[], cols = 4, h = 58): void {
  const gapX = 10;
  const w = (W - gapX * (cols - 1)) / cols;
  for (let i = 0; i < items.length; i += cols) {
    c.ensure(h + 8);
    items.slice(i, i + cols).forEach((it, j) => {
      const x = M + j * (w + gapX);
      c.page.rect(x, c.y, w, h, { fill: SOFT });
      c.page.rect(x, c.y, w, 2.5, { fill: c.accent });
      c.page.text(fitText(it.label, "regular", 8, w - 14), x + 8, c.y + 16, { size: 8, color: MUTED });
      c.page.text(fitText(it.value, "bold", it.muted ? 12 : 17, w - 14), x + 8, c.y + 38, { font: "bold", size: it.muted ? 12 : 17, color: it.muted ? MUTED : c.primary });
      if (it.sub) c.page.text(fitText(it.sub, "regular", 7.5, w - 14), x + 8, c.y + 51, { size: 7.5, color: it.subColor ?? MUTED });
    });
    c.y += h + 8;
  }
}

interface Col {
  label: string;
  w: number;
  align?: "left" | "right" | "center";
}

function table(c: Ctx, cols: Col[], rows: string[][], opts: { total?: string[]; empty?: string } = {}): void {
  const rh = 17;
  const total = cols.reduce((a, x) => a + x.w, 0);
  const scale = W / total;
  const widths = cols.map((x) => x.w * scale);
  const drawHead = () => {
    c.page.rect(M, c.y, W, rh + 1, { fill: c.primary });
    let x = M;
    cols.forEach((col, i) => {
      const w = widths[i];
      const ax = col.align === "right" ? x + w - 6 : col.align === "center" ? x + w / 2 : x + 6;
      c.page.text(fitText(col.label, "bold", 8.5, w - 10), ax, c.y + 12, { font: "bold", size: 8.5, color: "#ffffff", align: col.align ?? "left" });
      x += w;
    });
    c.y += rh + 1;
  };
  c.ensure(rh * 3);
  drawHead();
  if (!rows.length) {
    c.page.rect(M, c.y, W, rh, { fill: STRIPE });
    c.page.text(opts.empty ?? "Sin registros esta semana.", M + 6, c.y + 12, { font: "italic", size: 8.5, color: MUTED });
    c.y += rh;
  }
  const all = opts.total ? [...rows, opts.total] : rows;
  all.forEach((row, ri) => {
    if (c.y + rh > BOTTOM) {
      c.newPage();
      drawHead();
    }
    const isTotal = opts.total !== undefined && ri === all.length - 1;
    if (isTotal) c.page.rect(M, c.y, W, rh, { fill: tint(c.primary, 0.88) });
    else if (ri % 2 === 1) c.page.rect(M, c.y, W, rh, { fill: STRIPE });
    let x = M;
    cols.forEach((col, i) => {
      const w = widths[i];
      const font: FontKey = isTotal ? "bold" : "regular";
      const ax = col.align === "right" ? x + w - 6 : col.align === "center" ? x + w / 2 : x + 6;
      c.page.text(fitText(row[i] ?? "", font, 8.5, w - 12), ax, c.y + 12, { font, size: 8.5, color: INK, align: col.align ?? "left" });
      x += w;
    });
    c.y += rh;
  });
  c.page.line(M, c.y, M + W, c.y, { color: LINE, width: 0.6 });
  c.y += 10;
}

/** Vertical bars, one per day. */
function dayBars(c: Ctx, points: Array<{ label: string; value: number }>, title: string, color?: string): void {
  const h = 118;
  c.ensure(h + 14);
  c.page.text(title, M, c.y + 9, { font: "bold", size: 9, color: INK });
  const top = c.y + 22;
  const base = c.y + h - 18;
  const max = Math.max(1, ...points.map((p) => p.value));
  const bw = (W - 20) / points.length;
  c.page.line(M, base, M + W, base, { color: LINE, width: 0.8 });
  points.forEach((p, i) => {
    const bh = Math.round(((base - top - 12) * p.value) / max);
    const x = M + 10 + i * bw + bw * 0.18;
    c.page.rect(x, base - bh, bw * 0.64, Math.max(bh, p.value > 0 ? 1 : 0), { fill: color ?? c.primary });
    c.page.text(fmtInt(p.value), x + (bw * 0.64) / 2, base - bh - 3, { size: 8, color: INK, align: "center" });
    c.page.text(p.label, x + (bw * 0.64) / 2, base + 11, { size: 8, color: MUTED, align: "center" });
  });
  c.y += h + 6;
}

/** Horizontal bars with the label at the left and the value at the right. */
function hBars(c: Ctx, title: string, rows: Array<{ label: string; value: number; extra?: string }>, opts: { x?: number; w?: number; color?: string; max?: number } = {}): number {
  const x0 = opts.x ?? M;
  const w0 = opts.w ?? W;
  const rh = 17;
  const labelW = Math.min(110, w0 * 0.34);
  const valW = 56;
  const barMax = w0 - labelW - valW - 8;
  const max = opts.max ?? Math.max(1, ...rows.map((r) => r.value));
  c.page.text(title, x0, c.y + 9, { font: "bold", size: 9, color: INK });
  let y = c.y + 16;
  if (!rows.length) {
    c.page.text("Sin registros.", x0, y + 11, { font: "italic", size: 8.5, color: MUTED });
    return 30;
  }
  for (const r of rows) {
    c.page.text(fitText(r.label, "regular", 8.5, labelW - 6), x0, y + 11, { size: 8.5, color: INK });
    c.page.rect(x0 + labelW, y + 2, barMax, 11, { fill: SOFT });
    c.page.rect(x0 + labelW, y + 2, Math.max(r.value > 0 ? 1.5 : 0, (barMax * r.value) / max), 11, { fill: opts.color ?? c.primary });
    c.page.text(r.extra ?? fmtInt(r.value), x0 + w0, y + 11, { size: 8.5, color: INK, align: "right", font: "bold" });
    y += rh;
  }
  return y - c.y + 4;
}

/** Two bar groups side by side; moves the cursor by the taller one. */
function twoBars(c: Ctx, a: { title: string; rows: Array<{ label: string; value: number; extra?: string }> }, b: { title: string; rows: Array<{ label: string; value: number; extra?: string }> }): void {
  const colW = (W - 24) / 2;
  const need = 16 + Math.max(a.rows.length, b.rows.length, 1) * 17 + 8;
  c.ensure(need);
  const ha = hBars(c, a.title, a.rows, { x: M, w: colW });
  const hb = hBars(c, b.title, b.rows, { x: M + colW + 24, w: colW });
  c.y += Math.max(ha, hb) + 6;
}

function rows(list: Counted[], labels: Record<string, string>, field: "events" | "visitors" = "events") {
  return list.slice(0, 8).map((x) => ({ label: label(labels, x.key), value: x[field] }));
}

function figureCard(c: Ctx, f: KeyFigure): Card {
  if (f.value === null) return { label: f.label, value: "Sin datos", sub: "No hay registro suficiente", muted: true };
  const value = f.unit === "usd" ? fmtMoney(f.value, c.r.tenant.currency) : f.unit === "pct" ? fmtPct(f.value, 2) : fmtInt(f.value);
  if (f.delta_pct !== null) {
    const up = f.delta_pct >= 0;
    return { label: f.label, value, sub: `${up ? "+" : "-"}${Math.abs(f.delta_pct).toFixed(1)} % vs. semana anterior`, subColor: up ? GOOD : BAD };
  }
  return { label: f.label, value, sub: "Sin comparación con la semana anterior" };
}

// ── pages ────────────────────────────────────────────────────────────────────

function cover(c: Ctx): void {
  const r = c.r;
  const p = c.page;
  p.rect(0, 0, 612, 232, { fill: c.primary });
  p.rect(0, 232, 612, 4, { fill: c.accent });
  p.text(r.tenant.name.toUpperCase(), M, 74, { font: "bold", size: 12, color: c.accent });
  p.text("Reporte semanal", M, 128, { font: "bold", size: 38, color: "#ffffff" });
  p.text(r.week.label, M, 160, { size: 18, color: "#ffffff" });
  const sites = r.sites.map((s) => s.label).join("  ·  ");
  c.page.paragraph(`Interacciones con ${sites}`, M, 192, { width: W, size: 10.5, color: tint(c.primary, 0.78), lineHeight: 14 });
  c.y = 262;
  const when = fmtTime(r.generated_at, r.tenant.timezone);
  p.text(`Emitido el ${when} (hora de ${r.tenant.timezone})`, M, c.y + 8, { size: 9, color: MUTED });
  p.text(`Versión del servidor: ${r.server.commit ?? "no informada"}  ·  Migraciones: ${r.server.migrations === "ok" ? "al día" : r.server.migrations === "failed" ? "con error" : "sin informar"}`, M, c.y + 21, { size: 9, color: MUTED });
  c.y += 34;
  if (r.partial) {
    c.page.rect(M, c.y, W, 24, { fill: "#fff7e0", stroke: "#e5c46a", lineWidth: 0.6 });
    c.page.text("Semana en curso: las cifras llegan hasta el momento de la emisión y todavía no son definitivas.", M + 10, c.y + 15, { size: 9, color: "#7a5a00" });
    c.y += 32;
  }
  c.y += 6;
  c.page.text("Cifras clave", M, c.y + 12, { font: "bold", size: 14, color: c.primary });
  c.y += 24;
  cards(c, r.summary.figures.map((f) => figureCard(c, f)), 4, 66);
  c.y += 4;
  // What each platform is for.
  c.page.text("Qué mide cada plataforma", M, c.y + 12, { font: "bold", size: 11, color: c.primary });
  c.y += 22;
  for (const s of r.sites) {
    c.page.rect(M, c.y + 2, 4, 26, { fill: c.accent });
    c.page.text(s.label, M + 12, c.y + 13, { font: "bold", size: 10.5, color: INK });
    c.page.text(s.purpose, M + 12, c.y + 26, { size: 9, color: MUTED });
    c.y += 34;
  }
  c.y += 4;
  const note = "Todas las cifras salen de registros reales del sistema. Cuando una cifra no se registra, o se empezó a registrar a mitad de la semana, el informe lo dice; nunca se estima ni se rellena. Las comparaciones aparecen solo cuando las dos semanas tienen datos completos.";
  const lines = wrapText(note, "italic", 8.5, W);
  lines.forEach((l, i) => c.page.text(l, M, c.y + 10 + i * 11, { font: "italic", size: 8.5, color: MUTED }));
  c.y += lines.length * 11 + 10;
}

function visitsSection(c: Ctx, b: Block<VisitsData>, noun: string): void {
  withBlock(c, "Visitas", b, (d) => {
    cards(c, [
      { label: "Páginas vistas", value: fmtInt(d.pageviews) },
      { label: "Visitantes únicos (suma diaria)", value: fmtInt(d.visitors), sub: "Una persona cuenta una vez por día" },
      { label: "Visitas de robots (aparte)", value: fmtInt(d.bot_pageviews), sub: "Buscadores y programas automáticos" },
    ], 3);
    dayBars(c, d.by_day.map((p) => ({ label: p.day.slice(8), value: p.visitors })), `Visitantes por día (${noun})`);
    twoBars(c, { title: "Por dispositivo (visitantes)", rows: rows(d.by_device, DEVICE, "visitors") }, { title: "Por idioma (visitantes)", rows: rows(d.by_lang, LANG, "visitors") });
    hBarsBlock(c, "De dónde llegan (visitantes)", rows(d.by_source, { direct: "Directo", search: "Buscador", other: "Otro sitio" }, "visitors"));
  });
}

function hBarsBlock(c: Ctx, title: string, r: Array<{ label: string; value: number }>): void {
  c.ensure(16 + Math.max(r.length, 1) * 17 + 8);
  c.y += hBars(c, title, r) + 6;
}

function storePage(c: Ctx): void {
  const s = c.r.store;
  const site = c.r.sites[0];
  c.newPage();
  sectionTitle(c, site.label, `${site.purpose} · tienda en línea`);
  visitsSection(c, s.visits, site.label);
  withBlock(c, "Qué se mira", s.content, (d) => {
    table(c, [{ label: "Página", w: 5 }, { label: "Vistas", w: 1.4, align: "right" }, { label: "Visitantes", w: 1.4, align: "right" }], d.top_pages.map((x) => [x.key, fmtInt(x.events), fmtInt(x.visitors)]), { empty: "Sin páginas registradas." });
    if (d.top_products) table(c, [{ label: "Producto más visto", w: 5 }, { label: "Vistas", w: 1.4, align: "right" }, { label: "Visitantes", w: 1.4, align: "right" }], d.top_products.map((x) => [x.title ? `${x.title}` : x.key, fmtInt(x.events), fmtInt(x.visitors)]), { empty: "Aún no hay vistas de producto registradas." });
  });
  withBlock(c, "Del visitante al pedido", s.funnel, (d) => {
    c.ensure(d.steps.length * 24 + 30);
    const labelW = 150;
    const barMax = W - labelW - 175;
    const top = Math.max(1, ...d.steps.map((x) => x.value ?? 0));
    for (const st of d.steps) {
      c.page.text(st.label, M, c.y + 13, { size: 9, color: INK });
      if (st.value === null) {
        c.page.text(st.since ? `Se mide desde el ${prettyDate(st.since)}` : "Sin datos (aún no se mide)", M + labelW, c.y + 13, { font: "italic", size: 8.5, color: MUTED });
      } else {
        c.page.rect(M + labelW, c.y + 3, barMax, 14, { fill: SOFT });
        c.page.rect(M + labelW, c.y + 3, Math.max(st.value > 0 ? 2 : 0, (barMax * st.value) / top), 14, { fill: c.primary });
        c.page.text(fmtInt(st.value), M + labelW + barMax + 8, c.y + 14, { font: "bold", size: 9, color: INK });
        if (st.rate_pct !== null) c.page.text(`${st.rate_pct.toFixed(1)} % del paso anterior`, M + W, c.y + 14, { size: 8, color: MUTED, align: "right" });
      }
      c.y += 24;
    }
    c.y += 2;
    c.y = c.page.paragraph(d.note, M, c.y + 8, { width: W, size: 8.5, font: "italic", color: MUTED, lineHeight: 11 }) + 4;
  });
  withBlock(c, "Ventas web", s.sales, (d) => {
    cards(c, [
      { label: "Pedidos", value: fmtInt(d.orders) },
      { label: "Importe", value: c.money(d.amount_cents) },
      { label: "Ticket medio", value: d.avg_ticket_cents === null ? "—" : c.money(d.avg_ticket_cents) },
      { label: "Cancelados", value: fmtInt(d.canceled_orders), sub: d.canceled_orders ? c.money(d.canceled_amount_cents) : null },
    ]);
    c.y = c.page.paragraph(d.refunds_note, M, c.y + 6, { width: W, size: 8.5, font: "italic", color: MUTED, lineHeight: 11 }) + 2;
  });
  withBlock(c, "Solicitudes sin conexión", s.offline, (d) => cards(c, [{ label: "Recibidas", value: fmtInt(d.received) }, { label: "Atendidas", value: fmtInt(d.resolved) }], 4));
  withBlock(c, "Programa de afiliadas", s.affiliates, (d) =>
    cards(c, [
      { label: "Clics en enlaces", value: fmtInt(d.clicks), sub: `${fmtInt(d.unique_clicks)} únicos por día` },
      { label: "Solicitudes nuevas", value: fmtInt(d.new_applications) },
      { label: "Ventas atribuidas", value: fmtInt(d.attributed_orders) },
      { label: "Importe atribuido", value: c.money(d.attributed_amount_cents) },
      { label: "Comisión devengada", value: c.money(d.commission_cents) },
    ], 4)
  );
  withBlock(c, "Seguridad de la tienda", s.security, (d) =>
    cards(c, [
      { label: "Accesos fallidos (afiliadas)", value: fmtInt(d.affiliate_login_fail) },
      { label: "Cuentas bloqueadas", value: fmtInt(d.affiliate_locked) },
      { label: "Robots en formularios", value: fmtInt(d.affiliate_honeypot) },
      { label: "Rechazos por límite", value: fmtInt(d.rate_limited_store) },
      { label: "Eventos descartados", value: fmtInt(d.telemetry_dropped) },
    ], 4)
  );
}

function landingPage(c: Ctx): void {
  const l = c.r.landing;
  const site = c.r.sites[1];
  c.newPage();
  sectionTitle(c, site.label, `${site.purpose} · página del negocio`);
  visitsSection(c, l.visits, site.label);
  withBlock(c, "Qué se mira", l.content, (d) => {
    table(c, [{ label: "Página", w: 5 }, { label: "Vistas", w: 1.4, align: "right" }, { label: "Visitantes", w: 1.4, align: "right" }], d.top_pages.map((x) => [x.key, fmtInt(x.events), fmtInt(x.visitors)]), { empty: "Sin páginas registradas." });
    if (d.sections) table(c, [{ label: "Sección que entró en pantalla", w: 5 }, { label: "Veces", w: 1.4, align: "right" }], d.sections.map((x) => [x.key, fmtInt(x.events)]), { empty: "Sin secciones registradas." });
  });
  const kindCols = (kinds: string[]): Col[] => [{ label: "Sucursal", w: 3 }, ...kinds.map((k) => ({ label: label(KIND, k), w: 1.5, align: "right" as const })), { label: "Total", w: 1.3, align: "right" as const }];
  const branchTable = (d: NonNullable<typeof l.actions.data>, kinds: string[]) => {
    const body = d.rows.map((r) => [r.name, ...kinds.map((k) => fmtInt(r.by_kind[k] ?? 0)), fmtInt(r.total)]);
    const un = Object.values(d.unassigned).reduce((a, b) => a + b, 0);
    if (un > 0) body.push(["Sin sucursal", ...kinds.map((k) => fmtInt(d.unassigned[k] ?? 0)), fmtInt(un)]);
    table(c, kindCols(kinds), body, { empty: "No hay sucursales configuradas." });
  };
  withBlock(c, "Acciones de los visitantes, por sucursal", l.actions, (d) => branchTable(d, ["whatsapp", "call", "map", "book", "store"]));
  withBlock(c, "Contactos generados, por sucursal", l.leads, (d) => branchTable(d, ["booking", "contact", "subscribe"]));
  withBlock(c, "De la visita al contacto", l.conversion, (d) =>
    cards(c, [
      { label: "Visitantes (suma diaria)", value: fmtInt(d.visitors) },
      { label: "Hicieron una acción", value: fmtInt(d.acted), sub: d.acted_pct === null ? null : `${fmtPct(d.acted_pct)} de los visitantes` },
      { label: "Dejaron un contacto", value: fmtInt(d.leads), sub: d.leads_pct === null ? null : `${fmtPct(d.leads_pct)} de los visitantes` },
    ], 3)
  );
}

function panelPage(c: Ctx): void {
  const p = c.r.panel;
  const site = c.r.sites[2];
  c.newPage();
  sectionTitle(c, site.label, `${site.purpose} · accesos y actividad del personal`);
  withBlock(c, "Accesos", p.access, (d) => {
    cards(c, [
      { label: "Accesos del personal", value: fmtInt(d.total_logins), sub: `${fmtInt(d.people.length)} personas distintas` },
      { label: "Intentos fallidos", value: fmtInt(d.failed_total) },
      { label: "Bloqueos por intentos", value: fmtInt(d.blocked) },
      { label: "Sesiones cerradas", value: fmtInt(d.sessions_revoked) },
      { label: "Contraseñas restablecidas", value: fmtInt(d.passwords_reset) },
    ], 4);
    tableOrNote(c, [{ label: "Persona", w: 3.2 }, { label: "Rol", w: 2, align: "left" }, { label: "Accesos", w: 1.2, align: "right" }, { label: "Días activo", w: 1.4, align: "right" }, { label: "Último acceso", w: 2.6 }], d.people.map((x) => [x.name, x.role ? label(ROLE, x.role) : "—", fmtInt(x.logins), fmtInt(x.active_days), fmtTime(x.last_login, c.r.tenant.timezone)]), "Nadie inició sesión esta semana.");
    if (d.failed_by_email.length) table(c, [{ label: "Correo tecleado en un intento fallido", w: 4 }, { label: "Intentos", w: 1.2, align: "right" }, { label: "Último intento", w: 2.6 }], d.failed_by_email.map((x) => [x.email, fmtInt(x.attempts), fmtTime(x.last, c.r.tenant.timezone)]));
  });
  withBlock(c, "Actividad por área", p.activity, (d) => {
    const total = d.areas.reduce((a, x: AreaRow) => a + x.events, 0);
    table(c, [{ label: "Área", w: 4 }, { label: "Acciones", w: 1.4, align: "right" }, { label: "Personas", w: 1.4, align: "right" }], d.areas.map((x) => [x.label, fmtInt(x.events), fmtInt(x.people)]), { total: ["Total", fmtInt(total), ""], empty: "Sin acciones registradas." });
  });
  withBlock(c, "Operación de las tiendas", p.operation, (d) => {
    cards(c, [
      { label: "Tickets atrasados", value: fmtInt(d.late_tickets), sub: "Prometidos esta semana, sin entregar a tiempo" },
      { label: "Anulaciones pedidas", value: fmtInt(d.void_requested) },
      { label: "Anulaciones aprobadas", value: fmtInt(d.voided) },
      { label: "Descuentos aprobados", value: fmtInt(d.discounts_approved), sub: `${fmtInt(d.discounts_rejected)} rechazados` },
    ], 4);
    tableOrNote(c, [{ label: "Ventas de mostrador por tienda", w: 4 }, { label: "Ventas", w: 1.4, align: "right" }, { label: "Importe", w: 2, align: "right" }], d.counter_sales.map((x) => [x.name, fmtInt(x.sales), c.money(x.amount_cents)]), "Sin ventas de mostrador esta semana.");
  });
  withBlock(c, "Cambios sensibles", p.sensitive, (d) => {
    table(c, [{ label: "Fecha", w: 2.4 }, { label: "Persona", w: 2.4 }, { label: "Qué hizo", w: 4.2 }], d.items.map((x) => [fmtTime(x.at, c.r.tenant.timezone), x.person, x.what]), { empty: "No hubo cambios sensibles esta semana." });
    if (d.total > d.items.length) c.page.text(`Se muestran los ${d.items.length} más recientes de ${fmtInt(d.total)}.`, M, c.y + 2, { font: "italic", size: 8.5, color: MUTED });
    if (d.total > d.items.length) c.y += 14;
  });
}

function tableOrNote(c: Ctx, cols: Col[], body: string[][], empty: string): void {
  table(c, cols, body, { empty });
}

function securityPage(c: Ctx): void {
  const s = c.r.security;
  c.newPage();
  sectionTitle(c, "Seguridad y disponibilidad", "Que el servidor responda y que nada se rompa en silencio");
  withBlock(c, "Disponibilidad del servidor", s.availability, (d) => {
    cards(c, [
      { label: "Disponibilidad", value: fmtPct(d.uptime_pct, 2) },
      { label: "Tiempo caído", value: `${fmtInt(d.down_minutes)} min`, sub: `de ${fmtInt(d.measured_minutes)} min medidos` },
      { label: "Latidos recibidos", value: fmtInt(d.received_beats), sub: `de ${fmtInt(d.expected_beats)} esperados` },
      { label: "Caídas", value: fmtInt(d.outages.length) },
    ], 4);
    if (d.outages.length) table(c, [{ label: "Caída desde", w: 3 }, { label: "Hasta", w: 3 }, { label: "Duración", w: 1.4, align: "right" }], d.outages.slice(0, 12).map((o) => [fmtTime(o.from, c.r.tenant.timezone), fmtTime(o.to, c.r.tenant.timezone), `${fmtInt(o.minutes)} min`]));
    c.y = c.page.paragraph(d.note, M, c.y + 4, { width: W, size: 8.5, font: "italic", color: MUTED, lineHeight: 11 }) + 2;
  });
  withBlock(c, "Errores del servidor y límites", s.errors, (d) => {
    cards(c, [
      { label: "Errores 5xx", value: fmtInt(d.total) },
      { label: "En el panel", value: fmtInt(d.by_group.admin) },
      { label: "En la tienda", value: fmtInt(d.by_group.store) },
      { label: "Rechazos por límite", value: fmtInt(d.rate_limited) },
    ], 4);
    dayBars(c, d.by_day.map((x) => ({ label: x.day.slice(8), value: x.total })), "Errores 5xx por día", c.accent);
  });
  withBlock(c, "Versión desplegada", s.deploys, (d) => {
    cards(c, [{ label: "Versión actual", value: d.current_commit ?? "no informada" }, { label: "Despliegues de la semana", value: fmtInt(d.changes.length) }], 4);
    if (d.changes.length) table(c, [{ label: "Cuándo", w: 3 }, { label: "De", w: 2 }, { label: "A", w: 2 }], d.changes.map((x) => [fmtTime(x.at, c.r.tenant.timezone), x.from ?? "—", x.to]));
  });
}

function internalPage(c: Ctx): void {
  const i = c.r.internal;
  if (!i) return;
  c.newPage();
  sectionTitle(c, "Solo copia interna", `Para ${c.r.tenant.provider}: no se incluye en la copia del cliente`);
  withBlock(c, "Consumo de IA de la semana", i.ai_usage, (d) => {
    cards(c, [{ label: "Llamadas", value: fmtInt(d.total_calls) }, { label: "Costo estimado", value: `US$ ${d.total_cost_usd.toFixed(2)}` }], 4);
    table(c, [{ label: "Proveedor", w: 3 }, { label: "Actividad", w: 3 }, { label: "Llamadas", w: 1.4, align: "right" }, { label: "Costo (US$)", w: 1.6, align: "right" }], d.rows.map((r) => [r.provider, r.activity, fmtInt(r.calls), r.cost_usd.toFixed(2)]), { empty: "Sin consumo de IA esta semana." });
  });
  withBlock(c, "Filas de medición", i.telemetry_rows, (d) => cards(c, [{ label: "Eventos guardados", value: fmtInt(d.total) }, { label: "De la tienda", value: fmtInt(d.store) }, { label: "De la página", value: fmtInt(d.landing) }, { label: "De robots", value: fmtInt(d.bots) }], 4));
}

function measurePage(c: Ctx): void {
  c.newPage();
  sectionTitle(c, "Cómo se mide", "Qué significa cada cifra y desde cuándo se registra");
  for (const m of c.r.measure) {
    const lines = wrapText(m.definition, "regular", 9, W - 8);
    const h = 14 + lines.length * 12 + (m.since ? 12 : 0) + 8;
    c.ensure(h);
    c.page.text(m.title, M, c.y + 10, { font: "bold", size: 10, color: c.primary });
    lines.forEach((l, k) => c.page.text(l, M + 8, c.y + 23 + k * 12, { size: 9, color: INK }));
    if (m.since) c.page.text(`Se registra desde el ${prettyDate(m.since)}.`, M + 8, c.y + 23 + lines.length * 12 + 1, { font: "italic", size: 8.5, color: MUTED });
    c.y += h;
  }
}

/** The report as a PDF. `audience: "client"` never draws the internal block, whatever the report holds. */
export function renderWeeklyReportPdf(input: WeeklyReport, opts: { audience: "client" | "internal"; lang?: "es" }): Buffer {
  const r = forAudience(input, opts.audience);
  const doc = new PdfDoc({
    title: `Reporte semanal · ${r.tenant.name} · ${r.week.label}`,
    author: r.tenant.provider,
    subject: `Reporte semanal ${r.week.start} a ${r.week.end}`,
    creator: r.tenant.provider,
    created: new Date(r.generated_at),
  });
  const c = new Ctx(doc, r);
  cover(c);
  storePage(c);
  landingPage(c);
  panelPage(c);
  securityPage(c);
  internalPage(c);
  measurePage(c);

  doc.onRender((page, index, total) => {
    if (index > 0) {
      page.text(r.tenant.name, M, 36, { font: "bold", size: 8.5, color: c.primary });
      page.text(`Reporte semanal · ${r.week.label}`, M + W, 36, { size: 8.5, color: MUTED, align: "right" });
      page.line(M, 42, M + W, 42, { color: c.accent, width: 1 });
    }
    page.line(M, 752, M + W, 752, { color: LINE, width: 0.6 });
    page.text(`${r.tenant.provider}  ·  Reporte semanal ${r.week.start} a ${r.week.end}`, M, 768, { size: 8, color: MUTED });
    page.text(`Página ${index + 1} de ${total}`, M + W, 768, { size: 8, color: MUTED, align: "right" });
    if (r.sample) page.text(WATERMARK, 306, 420, { font: "bold", size: 34, color: "#b42318", rotate: 52, align: "center", opacity: 0.14 });
  });
  void textWidth;
  return doc.render();
}
