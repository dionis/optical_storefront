import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const [dir, port] = [process.argv[2], Number(process.argv[3])];
const T = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2" };
http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split("?")[0]); let f = path.join(dir, u);
  if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dir, "index.html");
  r.writeHead(200, { "content-type": T[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(r);
}).listen(port, "127.0.0.1");
