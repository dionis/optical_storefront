import { inflateSync } from "node:zlib";

/** Every text string drawn in a PDF written by lib/pdf-lite.ts (Flate streams, WinAnsi literals), as latin1 text. Test helper. */
export function pdfText(pdf: Buffer): string {
  const raw = pdf.toString("latin1");
  const out: string[] = [];
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const start = m.index + m[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    try {
      const body = inflateSync(pdf.subarray(start, end).subarray(0, end - start));
      out.push(body.toString("latin1"));
    } catch {
      /* not a Flate stream */
    }
    re.lastIndex = end + "endstream".length;
  }
  return out.join("\n");
}

/** The literal strings `( ... ) Tj` joined with newlines, unescaped. */
export function drawnStrings(pdf: Buffer): string[] {
  const res: string[] = [];
  const re = /\(((?:\\.|[^\\()])*)\)\s*Tj/g;
  const content = pdfText(pdf);
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) res.push(m[1].replace(/\\([()\\])/g, "$1").replace(/\\(\d{3})/g, (_x, o) => String.fromCharCode(parseInt(o, 8))));
  return res;
}
