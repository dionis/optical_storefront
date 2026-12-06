/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: medición y adelgazado de las respuestas de /admin (T20), sin dependencias nuevas. `serverTiming` pone la cabecera Server-Timing en
 *   cada respuesta de /admin (visible en la pestaña Red del navegador y, por Timing-Allow-Origin, en performance); `jsonCompression`
 *   comprime con gzip o brotli (node:zlib) las respuestas JSON de GET de 1 KB o más.
 * Se monta en api/middlewares.ts. No cambia el contenido de ninguna respuesta. Prueba: tests/admin-http-perf.test.ts.
 */
import { brotliCompress, constants as zc, gzip } from "node:zlib";
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http";

/**
 * T20: measuring and slimming the /admin responses, with no new dependency.
 *
 *  - `serverTiming`: a `Server-Timing` header on every /admin answer (`total` = the time from the request
 *    reaching Express to the headers leaving, plus the segments `timed()` marks, e.g. `guard`). Visible in
 *    the browser's network tab and, because of `Timing-Allow-Origin`, in `performance.getEntriesByType
 *    ("resource")[i].serverTiming` even when the panel calls the API directly from another origin. No database
 *    segment: nothing in this project wraps the ORM's queries, and adding that hook is not "cheap".
 *  - `jsonCompression`: gzip / brotli for JSON answers of GET requests (>= 1 KB). Medusa 2.17 declares an
 *    `http.compression` option and ships its `compression` helper, but nothing in its HTTP loader applies it,
 *    and `compression` itself is not a dependency we can import under pnpm. `node:zlib` is built in.
 *
 * Three-argument middlewares on purpose (tests/middleware-arity.test.ts).
 */

type Marks = Array<[string, number]>;
const MARKS = Symbol.for("eyewear.serverTimingMarks");
type WithMarks = MedusaRequest & { [MARKS]?: Marks };

const ms = (start: bigint, end: bigint = process.hrtime.bigint()): number => Number(end - start) / 1e6;
const fmt = (n: number): string => (Math.round(n * 10) / 10).toString();

export function serverTiming(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction): void {
  try {
    const start = process.hrtime.bigint();
    const marks: Marks = [];
    (req as WithMarks)[MARKS] = marks;
    const writeHead = res.writeHead;
    res.writeHead = function patchedWriteHead(this: MedusaResponse, ...args: unknown[]) {
      try {
        if (!this.headersSent && !this.hasHeader("Server-Timing")) {
          const parts = [`total;dur=${fmt(ms(start))}`, ...marks.map(([name, dur]) => `${name};dur=${fmt(dur)}`)];
          this.setHeader("Server-Timing", parts.join(", "));
          if (!this.hasHeader("Timing-Allow-Origin")) this.setHeader("Timing-Allow-Origin", "*");
        }
      } catch {
        /* never let a measuring header break an answer */
      }
      return (writeHead as (...a: unknown[]) => MedusaResponse).apply(this, args);
    } as typeof res.writeHead;
  } catch {
    /* noop */
  }
  next();
}

/** Wraps a middleware so its duration shows up as a `Server-Timing` segment called `name`. Keeps the 3 arguments. */
export function timed<T extends (req: never, res: never, next: MedusaNextFunction) => unknown>(name: string, mw: T): T {
  const wrapped = function timedMiddleware(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction): unknown {
    const t0 = process.hrtime.bigint();
    return (mw as unknown as (r: MedusaRequest, s: MedusaResponse, n: MedusaNextFunction) => unknown)(req, res, (err?: unknown) => {
      try { (req as WithMarks)[MARKS]?.push([name, ms(t0)]); } catch { /* noop */ }
      (next as (e?: unknown) => void)(err);
    });
  };
  return wrapped as unknown as T;
}

const MIN_BYTES = 1024;

/** Best encoding the client accepts among the ones we serve (brotli first), or null. */
export function pickEncoding(header: string | string[] | undefined): "br" | "gzip" | null {
  const h = (Array.isArray(header) ? header.join(",") : header || "").toLowerCase();
  if (!h) return null;
  const q = (name: string): number => {
    const m = h.split(",").map((s) => s.trim()).find((s) => s === name || s.startsWith(`${name};`));
    if (!m) return h.split(",").some((s) => s.trim().startsWith("*")) ? 0.5 : 0;
    const v = /q=([0-9.]+)/.exec(m);
    return v ? Number(v[1]) : 1;
  };
  const br = q("br");
  const gz = q("gzip");
  if (br > 0 && br >= gz) return "br";
  if (gz > 0) return "gzip";
  return null;
}

export function jsonCompression(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction): void {
  try {
    // Off unless ADMIN_JSON_COMPRESSION=1: the Vercel proxy in front already compresses, so this only matters
    // once the panel talks to the API directly. Turn it on then, after trying it on staging.
    if (process.env.ADMIN_JSON_COMPRESSION !== "1") return next();
    if (req.method !== "GET" || req.headers["x-no-compression"]) return next();
    res.vary("Accept-Encoding");
    const enc = pickEncoding(req.headers["accept-encoding"]);
    if (!enc) return next();

    let streamed = false;
    const write = res.write;
    res.write = function patchedWrite(this: MedusaResponse, ...args: unknown[]) {
      streamed = true; // a streamed answer is never touched
      return (write as (...a: unknown[]) => boolean).apply(this, args);
    } as typeof res.write;

    const end = res.end;
    res.end = function patchedEnd(this: MedusaResponse, ...args: unknown[]) {
      // eslint-disable-next-line @typescript-eslint/no-this-alias -- patched res.end: `this` is the response, used in callbacks below
      const self = this;
      const passThrough = () => (end as (...a: unknown[]) => MedusaResponse).apply(self, args);
      try {
        res.end = end; // never wrap twice
        let [chunk, encoding, cb] = args as [unknown, unknown, unknown];
        if (typeof chunk === "function") { cb = chunk; chunk = undefined; encoding = undefined; }
        else if (typeof encoding === "function") { cb = encoding; encoding = undefined; }
        const status = self.statusCode;
        const type = String(self.getHeader("Content-Type") ?? "");
        if (
          streamed || self.headersSent || status < 200 || status === 204 || status === 205 || status === 304 ||
          !/json/i.test(type) || self.getHeader("Content-Encoding") || self.getHeader("Content-Range") ||
          !(typeof chunk === "string" || Buffer.isBuffer(chunk))
        ) return passThrough();
        const buf = typeof chunk === "string" ? Buffer.from(chunk, (typeof encoding === "string" ? encoding : "utf8") as BufferEncoding) : chunk;
        if (buf.length < MIN_BYTES) return passThrough();
        const done = (err: Error | null, out?: Buffer) => {
          if (err || !out || out.length >= buf.length) { passThrough(); return; }
          try {
            self.setHeader("Content-Encoding", enc);
            self.setHeader("Content-Length", String(out.length));
            (end as (...a: unknown[]) => MedusaResponse).call(self, out, typeof cb === "function" ? cb : undefined);
          } catch {
            passThrough();
          }
        };
        if (enc === "br") brotliCompress(buf, { params: { [zc.BROTLI_PARAM_QUALITY]: 4, [zc.BROTLI_PARAM_SIZE_HINT]: buf.length } }, done);
        else gzip(buf, { level: 5 }, done);
        return self;
      } catch {
        return passThrough();
      }
    } as typeof res.end;
  } catch {
    /* noop */
  }
  next();
}
