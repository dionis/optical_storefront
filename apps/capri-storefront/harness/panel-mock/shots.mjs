import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond, mode } from "./mockf1.mjs";
import { f3 } from "./routes4.mjs";
import fs from "node:fs";
const BASE = process.env.BASE || "http://127.0.0.1:5311";
const args = process.argv.slice(2); const widths = (args.find(a=>a.startsWith("w="))||"w=1440,390").slice(2).split(",").map(Number);
const tabsArg = args.find(a=>a.startsWith("t=")); const lang=(args.find(a=>a.startsWith("lang="))||"lang=es").slice(5); const dir=(args.find(a=>a.startsWith("dir="))||"dir=/home/claude/store/panel/capturas").slice(4);
const ALL = "exec receivablesaging discountsvoids journal storestatus salesboard pos possales cash mysales pendingbalances approvals stores storecosts finreport statement posconfig orders offreq patients products costs promotions sellers referrals setup team catalogsync alerts audit oplog security aiusage storeorders profile".split(" ");
const role=(args.find(a=>a.startsWith("role="))||"role=owner").slice(5); mode.role=role; f3.recon=(args.find(a=>a.startsWith("recon="))||"recon=ok").slice(6); const tag=role==="owner"?"":"-"+role;
const tabs = tabsArg ? tabsArg.slice(2).split(",") : ALL;
const b = await chromium.launch(); const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const report = {};
for (const w of widths) {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 900 ? 900 : 844 }, locale: "es-US", deviceScaleFactor: 1 });
  const calls = []; await install(ctx, { delay: 30, respondFn: respond, calls });
  await ctx.addInitScript(([s, l]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", l); localStorage.setItem("adm_period", JSON.stringify({ period: "range", from: "2026-11-01", to: "2026-12-05", explicit: true })); localStorage.setItem("adm_briefing_seen", String(Date.now())); localStorage.setItem("oer_admin_briefing", "1"); const d = new Date(); const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); localStorage.setItem("adm.welcome.seen", JSON.stringify({ u_owner: day, u_supervisor: day, u_manager: day, u_seller: day, u_1: day })); } catch {} }, [JSON.stringify({ user: "dueno@opticaelrancho.com", token: jwt, exp: Date.now() + 864e5 }), lang]);
  const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(String(e).slice(0, 200))); page.on("console", m => { if (m.type()==="error") { if (!/ERR_FAILED|404/.test(m.text())) errs.push("console: "+m.text().slice(0,160)); }; });
  for (const t of tabs) {
    const n0 = calls.length, e0 = errs.length;
    await page.goto(BASE + "/admin?tab=" + t, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2200);
    // cerrar saludo diario si aparece
    const close = page.locator(".sm-close").first(); if (await close.count()) { if (t==="exec" && !args.includes("nobrief")) await page.screenshot({ path: `${dir}/bienvenida-${w}.png` }); await close.click().catch(()=>{}); await page.waitForTimeout(400); }
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, text: document.body.innerText.length, boundary: /Something went wrong|Algo salió mal/i.test(document.body.innerText), keys: (document.body.innerText.match(/\badm\.[a-z0-9_.]+/gi) || []).slice(0, 5), zero: (document.body.innerText.match(/\$0\.00/g) || []).length }));
    const H = Math.max(w > 900 ? 900 : 844, Math.min(m.sh, w > 900 ? 2600 : 3600));
    if (H !== (w > 900 ? 900 : 844)) { await page.setViewportSize({ width: w, height: H }); await page.waitForTimeout(350); }
    await page.screenshot({ path: `${dir}/${t}${tag}-${w}.png` });
    await page.setViewportSize({ width: w, height: w > 900 ? 900 : 844 });
    report[`${t}${tag}-${w}`] = { ...m, calls: calls.length - n0, errs: errs.slice(e0) };
    console.log(t.padEnd(14), w, "h", m.sh, m.sw > m.iw + 1 ? "OVERFLOW-X " + m.sw : "", m.boundary ? "BOUNDARY" : "", m.keys.length ? "KEYS:" + m.keys.join(",") : "", "calls", calls.length - n0, errs.slice(e0).join("|"));
  }
  await ctx.close();
}
fs.writeFileSync(`report-${widths.join("_")}-${lang}${tag}.json`, JSON.stringify(report, null, 1)); await b.close();
