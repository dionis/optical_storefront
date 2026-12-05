process.env.ADMIN_JSON_COMPRESSION = "1";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { jsonCompression, pickEncoding, serverTiming, timed } from "../src/lib/admin-http-perf";

// T20: Server-Timing + JSON compression on /admin, with no new dependency.
const BIG = { rows: Array.from({ length: 400 }, (_, i) => ({ id: `row_${i}`, name: `Cliente número ${i}`, total: i * 1.5 })) };
const SMALL = { ok: true };

type Handler = (req: http.IncomingMessage, res: http.ServerResponse) => void;
const jsonOut = (res: http.ServerResponse, body: unknown, status = 200): void => {
  const text = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", String(Buffer.byteLength(text)));
  res.end(text);
};
const routes: Record<string, Handler> = {
  "GET /big": (_req, res) => jsonOut(res, BIG),
  "POST /big": (_req, res) => jsonOut(res, BIG),
  "GET /small": (_req, res) => jsonOut(res, SMALL),
  "GET /text": (_req, res) => { res.setHeader("Content-Type", "text/plain"); res.end("x".repeat(5000)); },
  "GET /stream": (_req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.write('{"a":"' + "y".repeat(3000));
    res.end('"}');
  },
  "GET /err": (_req, res) => jsonOut(res, { message: "z".repeat(3000) }, 500),
  "GET /guarded": (_req, res) => jsonOut(res, SMALL),
};
const guard = timed("guard", ((_req: never, _res: never, next: () => void) => { setTimeout(next, 15); }) as never) as unknown as (req: unknown, res: unknown, next: () => void) => void;

/** Express' `res.vary`, which the middleware uses, is all the shim has to add to a bare http response. */
function withVary(res: http.ServerResponse): void {
  (res as unknown as { vary: (h: string) => void }).vary = (h: string) => {
    const cur = String(res.getHeader("Vary") ?? "");
    if (!cur.toLowerCase().includes(h.toLowerCase())) res.setHeader("Vary", cur ? `${cur}, ${h}` : h);
  };
}
function appWith(): http.RequestListener {
  return (req, res) => {
    withVary(res);
    serverTiming(req as never, res as never, () => {
      jsonCompression(req as never, res as never, () => {
        const run = () => (routes[`${req.method} ${req.url}`] ?? ((_q, r) => jsonOut(r, { nope: true }, 404)))(req, res);
        if (req.url === "/guarded") guard(req, res, run);
        else run();
      });
    });
  };
}

let server: http.Server;
let port = 0;
beforeAll(async () => {
  server = http.createServer(appWith());
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

function get(path: string, headers: Record<string, string> = {}, method = "GET") {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("pickEncoding", () => {
  it("prefers brotli, then gzip, honours q=0 and refuses when nothing matches", () => {
    expect(pickEncoding("gzip, deflate, br")).toBe("br");
    expect(pickEncoding("gzip")).toBe("gzip");
    expect(pickEncoding("br;q=0, gzip")).toBe("gzip");
    expect(pickEncoding("gzip;q=0.2, br;q=0.8")).toBe("br");
    expect(pickEncoding("identity")).toBeNull();
    expect(pickEncoding(undefined)).toBeNull();
  });
});

describe("jsonCompression", () => {
  const plain = JSON.stringify(BIG);

  it("compresses a big JSON GET with gzip and the body round-trips identically", async () => {
    const r = await get("/big", { "accept-encoding": "gzip" });
    expect(r.status).toBe(200);
    expect(r.headers["content-encoding"]).toBe("gzip");
    expect(String(r.headers.vary)).toMatch(/Accept-Encoding/i);
    expect(Number(r.headers["content-length"])).toBe(r.body.length);
    expect(r.body.length).toBeLessThan(plain.length / 3);
    expect(gunzipSync(r.body).toString("utf8")).toBe(plain);
  });

  it("uses brotli when the client accepts it", async () => {
    const r = await get("/big", { "accept-encoding": "gzip, deflate, br" });
    expect(r.headers["content-encoding"]).toBe("br");
    expect(brotliDecompressSync(r.body).toString("utf8")).toBe(plain);
  });

  it("leaves everything else exactly as it was", async () => {
    const none = await get("/big");
    expect(none.headers["content-encoding"]).toBeUndefined();
    expect(none.body.toString("utf8")).toBe(plain);
    expect(none.headers.vary).toMatch(/Accept-Encoding/i);

    const small = await get("/small", { "accept-encoding": "gzip" });
    expect(small.headers["content-encoding"]).toBeUndefined();
    expect(JSON.parse(small.body.toString())).toEqual(SMALL);

    const text = await get("/text", { "accept-encoding": "gzip" });
    expect(text.headers["content-encoding"]).toBeUndefined();
    expect(text.body.length).toBe(5000);

    const optOut = await get("/big", { "accept-encoding": "gzip", "x-no-compression": "1" });
    expect(optOut.headers["content-encoding"]).toBeUndefined();

    const post = await get("/big", { "accept-encoding": "gzip" }, "POST");
    expect(post.headers["content-encoding"]).toBeUndefined();
    expect(post.body.toString("utf8")).toBe(plain);
  });

  it("never touches a streamed answer", async () => {
    const r = await get("/stream", { "accept-encoding": "gzip" });
    expect(r.headers["content-encoding"]).toBeUndefined();
    expect(JSON.parse(r.body.toString()).a.length).toBe(3000);
  });

  it("compresses error JSON too, keeping the status", async () => {
    const r = await get("/err", { "accept-encoding": "gzip" });
    expect(r.status).toBe(500);
    expect(JSON.parse(gunzipSync(r.body).toString()).message.length).toBe(3000);
  });
});

describe("serverTiming", () => {
  it("adds total (and timed segments) to the answer, with Timing-Allow-Origin", async () => {
    const r = await get("/guarded");
    const st = String(r.headers["server-timing"]);
    expect(st).toMatch(/^total;dur=[0-9.]+, guard;dur=[0-9.]+$/);
    const guard = Number(/guard;dur=([0-9.]+)/.exec(st)?.[1]);
    const total = Number(/total;dur=([0-9.]+)/.exec(st)?.[1]);
    expect(guard).toBeGreaterThanOrEqual(10);
    expect(total).toBeGreaterThanOrEqual(guard);
    expect(r.headers["timing-allow-origin"]).toBe("*");
  });

  it("is present on a compressed answer as well", async () => {
    const r = await get("/big", { "accept-encoding": "gzip" });
    expect(r.headers["server-timing"]).toMatch(/total;dur=/);
  });
});
