// Vuelca el texto de cada pantalla (BASE=antes|despues) contra el MISMO mock, para la tabla antes/después de F4.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import fs from "node:fs";
const BASE = process.env.BASE, out = process.env.OUT; fs.mkdirSync(out, { recursive: true });
const tabs = (process.argv[2] || "storecosts,costs,statement,salesboard,sellers,stores,exec").split(",");
mode.role = "owner";
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-US" });
await install(ctx, { delay: 20, respondFn: respond, calls: [] });
await ctx.addInitScript(([s, F, T]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: F, to: T, explicit: true })); localStorage.setItem("oer_admin_briefing", "1"); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), process.env.FROM || "2026-11-01", process.env.TO || "2026-11-30"]);
const page = await ctx.newPage();
for (const t of tabs) {
  await page.goto(BASE + "/admin?tab=" + t, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2500);
  const c = page.locator(".sm-close").first(); if (await c.count()) await c.click().catch(() => {});
  if (process.env.CLICK) { await page.getByRole("button", { name: process.env.CLICK, exact: true }).first().click().catch(() => {}); await page.waitForTimeout(1800); }
  const txt = await page.evaluate(() => (document.querySelector("main") || document.body).innerText);
  fs.writeFileSync(`${out}/${t}.txt`, txt);
  if (process.env.SHOT) { await page.setViewportSize({ width: 1440, height: 1800 }); await page.screenshot({ path: `${process.env.SHOT}/${t}-1440.png` }); await page.setViewportSize({ width: 1440, height: 900 }); }
}
await b.close();
