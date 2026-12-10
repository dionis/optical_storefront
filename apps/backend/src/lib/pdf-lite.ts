/**
 * F20 · a small PDF 1.4 writer with no dependency (only Node's `zlib`).
 *
 * What it does: Letter pages; the standard fonts Helvetica / Helvetica-Bold / Helvetica-Oblique with WinAnsiEncoding
 * (á é í ó ú ñ ü ¿ ¡ € • – — “ ” … print right); text measured with the fonts' own AFM widths, wrapped and aligned;
 * rectangles, lines and rotated, translucent text (watermark) in RGB colours; Flate-compressed content streams; a
 * proper cross-reference table. No images, no embedded fonts, no JavaScript, no links.
 *
 * Coordinates: points, ORIGIN AT THE TOP-LEFT of the page, `y` growing downwards (the writer flips them). Text `y` is its
 * baseline. Output is deterministic: the same calls give the same bytes (the only date is the one the caller passes).
 */
import { deflateSync } from "node:zlib";

export const PAGE_W = 612;
export const PAGE_H = 792;

export type FontKey = "regular" | "bold" | "italic";
const FONT_NAME: Record<FontKey, { res: string; base: string }> = {
  regular: { res: "F1", base: "Helvetica" },
  bold: { res: "F2", base: "Helvetica-Bold" },
  italic: { res: "F3", base: "Helvetica-Oblique" },
};

// ── AFM widths (per 1000 em) of the printable ASCII range 32..126, then a few WinAnsi extras ─────────────────────────
const W_REG = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const W_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];
/** WinAnsi byte → width, for the non-ASCII characters we use (same table for regular and oblique). */
const EXTRA_REG: Record<number, number> = {
  0x80: 556, 0x85: 1000, 0x91: 222, 0x92: 222, 0x93: 333, 0x94: 333, 0x95: 350, 0x96: 556, 0x97: 1000, 0x99: 1000,
  0xa0: 278, 0xa1: 333, 0xa2: 556, 0xa3: 556, 0xa7: 556, 0xa9: 737, 0xab: 556, 0xae: 737, 0xb0: 400, 0xb1: 584, 0xb7: 278, 0xbb: 556, 0xbf: 611, 0xd7: 584,
  0xc0: 667, 0xc1: 667, 0xc2: 667, 0xc3: 667, 0xc4: 667, 0xc5: 667, 0xc7: 722, 0xc8: 667, 0xc9: 667, 0xca: 667, 0xcb: 667,
  0xcc: 278, 0xcd: 278, 0xce: 278, 0xcf: 278, 0xd1: 722, 0xd2: 778, 0xd3: 778, 0xd4: 778, 0xd5: 778, 0xd6: 778, 0xd9: 722, 0xda: 722, 0xdb: 722, 0xdc: 722,
  0xe0: 556, 0xe1: 556, 0xe2: 556, 0xe3: 556, 0xe4: 556, 0xe5: 556, 0xe7: 500, 0xe8: 556, 0xe9: 556, 0xea: 556, 0xeb: 556,
  0xec: 278, 0xed: 278, 0xee: 278, 0xef: 278, 0xf1: 556, 0xf2: 556, 0xf3: 556, 0xf4: 556, 0xf5: 556, 0xf6: 556, 0xf9: 556, 0xfa: 556, 0xfb: 556, 0xfc: 556,
};
const EXTRA_BOLD: Record<number, number> = {
  ...EXTRA_REG,
  0x91: 278, 0x92: 278, 0x93: 500, 0x94: 500, 0xa1: 333, 0xbf: 611,
  0xe7: 556, 0xf2: 611, 0xf3: 611, 0xf4: 611, 0xf5: 611, 0xf6: 611, 0xf9: 611, 0xfa: 611, 0xfb: 611, 0xfc: 611, 0xf1: 611,
  0xe0: 556, 0xe1: 556, 0xe2: 556, 0xe3: 556, 0xe4: 556, 0xe5: 556, 0xe8: 556, 0xe9: 556, 0xea: 556, 0xeb: 556,
};

const CP1252: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a,
  0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
  0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
  // typographic look-alikes that have no WinAnsi code
  0x2212: 0x2d, 0x2192: 0x3e, 0x2191: 0x5e, 0x2193: 0x76, 0x2265: 0x3e, 0x2264: 0x3c,
};

/** The byte of a character in WinAnsiEncoding; `?` when the font cannot print it. */
export function winAnsiByte(ch: string): number {
  const cp = ch.codePointAt(0) ?? 63;
  if (cp === 0xa0) return 0x20;
  if (cp >= 0x20 && cp <= 0x7e) return cp;
  if (cp >= 0xa1 && cp <= 0xff) return cp;
  if (CP1252[cp] !== undefined) return CP1252[cp];
  return 63;
}

/** The text as WinAnsi bytes (a latin1 string whose char codes are the bytes). */
export function toWinAnsi(text: string): string {
  let out = "";
  for (const ch of text) out += String.fromCharCode(winAnsiByte(ch));
  return out;
}

/** Width of one WinAnsi byte in 1/1000 em. */
function byteWidth(b: number, font: FontKey): number {
  if (b >= 32 && b <= 126) return (font === "bold" ? W_BOLD : W_REG)[b - 32];
  return ((font === "bold" ? EXTRA_BOLD : EXTRA_REG)[b] ?? 556);
}

/** Width in points of `text` in `font` at `size`. */
export function textWidth(text: string, font: FontKey, size: number): number {
  let w = 0;
  for (const ch of text) w += byteWidth(winAnsiByte(ch), font);
  return (w * size) / 1000;
}

/** Breaks `text` into lines no wider than `maxWidth` (words, then hard-cut a word longer than a line). `\n` forces a break. */
export function wrapText(text: string, font: FontKey, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of String(text).split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push("");
      continue;
    }
    let line = "";
    for (let word of words) {
      while (textWidth(word, font, size) > maxWidth) {
        // A word wider than the line: cut it where it fits.
        let cut = word.length;
        while (cut > 1 && textWidth(word.slice(0, cut), font, size) > maxWidth) cut--;
        if (line) {
          lines.push(line);
          line = "";
        }
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, font, size) > maxWidth) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

/** Shortens `text` with an ellipsis until it fits `maxWidth`. */
export function fitText(text: string, font: FontKey, size: number, maxWidth: number): string {
  if (textWidth(text, font, size) <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && textWidth(`${s}…`, font, size) > maxWidth) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

// ── colours ──────────────────────────────────────────────────────────────────

/** `#rrggbb` → "r g b" with components 0..1 (3 decimals). Anything else is black. */
export function rgb(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  const n = m ? parseInt(m[1], 16) : 0;
  const c = (v: number) => (v / 255).toFixed(3).replace(/\.?0+$/, "") || "0";
  return `${c((n >> 16) & 255)} ${c((n >> 8) & 255)} ${c(n & 255)}`;
}

const num = (n: number) => (Math.round(n * 100) / 100).toString();
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

export interface TextOpts {
  font?: FontKey;
  size?: number;
  color?: string;
  align?: "left" | "center" | "right";
  /** Rotation in degrees counter-clockwise, around (x, y). */
  rotate?: number;
  /** 0..1 opacity (uses an ExtGState). */
  opacity?: number;
}

export class PdfPage {
  readonly ops: string[] = [];
  /** Opacities used on this page, to declare their graphics states. */
  readonly alphas = new Set<number>();
  constructor(
    readonly width = PAGE_W,
    readonly height = PAGE_H
  ) {}

  private fy(y: number): number {
    return this.height - y;
  }

  rect(x: number, y: number, w: number, h: number, o: { fill?: string; stroke?: string; lineWidth?: number } = {}): void {
    if (!o.fill && !o.stroke) return;
    const parts: string[] = [];
    if (o.fill) parts.push(`${rgb(o.fill)} rg`);
    if (o.stroke) parts.push(`${rgb(o.stroke)} RG ${num(o.lineWidth ?? 0.5)} w`);
    parts.push(`${num(x)} ${num(this.fy(y + h))} ${num(w)} ${num(h)} re ${o.fill && o.stroke ? "B" : o.fill ? "f" : "S"}`);
    this.ops.push(`q ${parts.join(" ")} Q`);
  }

  line(x1: number, y1: number, x2: number, y2: number, o: { color?: string; width?: number; dash?: number[] } = {}): void {
    const dash = o.dash?.length ? `[${o.dash.join(" ")}] 0 d ` : "";
    this.ops.push(`q ${rgb(o.color ?? "#000000")} RG ${num(o.width ?? 0.5)} w ${dash}${num(x1)} ${num(this.fy(y1))} m ${num(x2)} ${num(this.fy(y2))} l S Q`);
  }

  /** One line of text; `y` is the baseline. Returns its width. */
  text(text: string, x: number, y: number, o: TextOpts = {}): number {
    const font = o.font ?? "regular";
    const size = o.size ?? 10;
    const w = textWidth(text, font, size);
    const left = o.align === "right" ? x - w : o.align === "center" ? x - w / 2 : x;
    const color = rgb(o.color ?? "#000000");
    let gs = "";
    if (o.opacity !== undefined && o.opacity < 1) {
      this.alphas.add(o.opacity);
      gs = `/GS${Math.round(o.opacity * 100)} gs `;
    }
    const tm = (() => {
      if (!o.rotate) return `1 0 0 1 ${num(left)} ${num(this.fy(y))} Tm`;
      const r = (o.rotate * Math.PI) / 180;
      const c = Math.cos(r);
      const s = Math.sin(r);
      // Rotate around the anchor (x, y) as if the text started at `left`.
      const dx = left - x;
      return `${c.toFixed(4)} ${s.toFixed(4)} ${(-s).toFixed(4)} ${c.toFixed(4)} ${num(x + dx * c)} ${num(this.fy(y) + dx * s)} Tm`;
    })();
    this.ops.push(`q ${gs}${color} rg BT /${FONT_NAME[font].res} ${num(size)} Tf ${tm} (${esc(toWinAnsi(text))}) Tj ET Q`);
    return w;
  }

  /** A wrapped paragraph; returns the `y` just below its last line. */
  paragraph(text: string, x: number, y: number, o: TextOpts & { width: number; lineHeight?: number }): number {
    const size = o.size ?? 10;
    const lh = o.lineHeight ?? size * 1.35;
    const lines = wrapText(text, o.font ?? "regular", size, o.width);
    const ax = o.align === "right" ? x + o.width : o.align === "center" ? x + o.width / 2 : x;
    let cy = y;
    for (const l of lines) {
      if (l) this.text(l, ax, cy, o);
      cy += lh;
    }
    return cy;
  }
}

export interface PdfInfo {
  title: string;
  author?: string;
  subject?: string;
  creator?: string;
  /** The only date in the file. */
  created: Date;
}

const pdfDate = (d: Date) => `D:${d.toISOString().replace(/[-:T]/g, "").slice(0, 14)}Z`;

export class PdfDoc {
  readonly pages: PdfPage[] = [];
  private finishers: Array<(page: PdfPage, index: number, total: number) => void> = [];
  constructor(readonly info: PdfInfo) {}

  addPage(): PdfPage {
    const p = new PdfPage();
    this.pages.push(p);
    return p;
  }

  /** Runs on every page when the file is rendered, knowing the final page count (footers, watermark). */
  onRender(fn: (page: PdfPage, index: number, total: number) => void): void {
    this.finishers.push(fn);
  }

  render(): Buffer {
    if (!this.pages.length) this.addPage();
    const total = this.pages.length;
    this.pages.forEach((p, i) => this.finishers.forEach((f) => f(p, i, total)));

    const objs: Buffer[] = []; // index i → object number i + 1
    const add = (body: string | Buffer): number => {
      objs.push(Buffer.isBuffer(body) ? body : Buffer.from(body, "latin1"));
      return objs.length;
    };
    const catalogNo = add("");
    const pagesNo = add("");
    const fontNos = (Object.keys(FONT_NAME) as FontKey[]).map((k) =>
      add(`<< /Type /Font /Subtype /Type1 /BaseFont /${FONT_NAME[k].base} /Encoding /WinAnsiEncoding >>`)
    );
    const pageNos: number[] = [];
    for (const page of this.pages) {
      const content = deflateSync(Buffer.from(toStream(page.ops), "latin1"), { level: 9 });
      const contentNo = add(Buffer.concat([Buffer.from(`<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`, "latin1"), content, Buffer.from("\nendstream", "latin1")]));
      const alphaList = [...page.alphas].sort((a, b) => a - b);
      const gsDict = alphaList.length
        ? ` /ExtGState << ${alphaList.map((a) => `/GS${Math.round(a * 100)} << /Type /ExtGState /ca ${a} /CA ${a} >>`).join(" ")} >>`
        : "";
      pageNos.push(
        add(
          `<< /Type /Page /Parent ${pagesNo} 0 R /MediaBox [0 0 ${page.width} ${page.height}] /Contents ${contentNo} 0 R /Resources << /Font << ${(Object.keys(FONT_NAME) as FontKey[])
            .map((k, i) => `/${FONT_NAME[k].res} ${fontNos[i]} 0 R`)
            .join(" ")} >>${gsDict} >> >>`
        )
      );
    }
    const infoNo = add(
      `<< /Title (${esc(toWinAnsi(this.info.title))}) /Author (${esc(toWinAnsi(this.info.author ?? ""))}) /Subject (${esc(toWinAnsi(this.info.subject ?? ""))}) /Creator (${esc(toWinAnsi(this.info.creator ?? "pdf-lite"))}) /Producer (pdf-lite) /CreationDate (${pdfDate(this.info.created)}) >>`
    );
    objs[catalogNo - 1] = Buffer.from(`<< /Type /Catalog /Pages ${pagesNo} 0 R >>`, "latin1");
    objs[pagesNo - 1] = Buffer.from(`<< /Type /Pages /Kids [${pageNos.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageNos.length} >>`, "latin1");

    const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
    const offsets: number[] = [];
    let pos = chunks[0].length;
    objs.forEach((body, i) => {
      offsets.push(pos);
      const head = Buffer.from(`${i + 1} 0 obj\n`, "latin1");
      const tail = Buffer.from("\nendobj\n", "latin1");
      chunks.push(head, body, tail);
      pos += head.length + body.length + tail.length;
    });
    const xrefAt = pos;
    let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) xref += `${String(o).padStart(10, "0")} 00000 n \n`;
    xref += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogNo} 0 R /Info ${infoNo} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
    chunks.push(Buffer.from(xref, "latin1"));
    return Buffer.concat(chunks);
  }
}

const toStream = (ops: string[]) => ops.join("\n");
