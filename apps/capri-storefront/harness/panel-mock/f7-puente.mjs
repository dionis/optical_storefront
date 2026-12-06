// F7: puente entre la app REAL (dist, servida con serve.mjs) y el servidor simulado de «Productos y precios».
// Ese simulador (harness/matrix-mock.js + el fetch de harness/exec.jsx y harness/finance.jsx) vive en un archivo de
// navegador, con estado (lo que se edita queda). En lugar de reescribirlo, una página auxiliar (finance.html servida por
// Vite) lo ejecuta y este puente le pasa las peticiones /medusa/admin/pricing/*, /catalog/* y /finance/rules* de la app.
//   const stop = await puente(ctx, { ayuda: "http://127.0.0.1:5420" })
// Sin servidores reales: todo es 127.0.0.1.
const RUTAS = [/^\/admin\/pricing\//, /^\/admin\/store-assortment\//, /^\/admin\/catalog\//, /^\/admin\/finance\/rules/, /^\/admin\/products(\/|$)/];
export async function puente(ctx, { ayuda = "http://127.0.0.1:5420", store = "all", lag = 0, fallar = null } = {}) {
  // F11: `lag` = retardo artificial (ms) en CADA respuesta; `fallar(method, path)` devuelve un estado HTTP (p. ej. 500) para simular un error.
  const page = await ctx.newPage();
  await page.goto(`${ayuda}/harness/finance.html?tab=products&sub=rules&lang=es&store=${store}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  await ctx.route(/\/medusa\//, async (route) => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname.replace(/^.*\/medusa(-staging)?/, "");
    if (req.method() === "OPTIONS" || !RUTAS.some((r) => r.test(p))) return route.fallback();
    if (fallar) { const st = fallar(req.method(), p); if (st) { await new Promise((r) => setTimeout(r, 30 + lag)); return route.fulfill({ status: st, contentType: "application/json", body: JSON.stringify({ message: "simulated" }) }); } }
    const out = await page.evaluate(async ([url, method, body]) => {
      const r = await fetch(url, { method, body: body || undefined, headers: { "content-type": "application/json" } });
      return { status: r.status, body: await r.text() };
    }, [`/medusa${p}${u.search}`, req.method(), req.postData()]);
    await new Promise((r) => setTimeout(r, 30 + lag));
    return route.fulfill({ status: out.status, contentType: "application/json", body: out.body });
  });
  return { page, close: () => page.close() };
}
