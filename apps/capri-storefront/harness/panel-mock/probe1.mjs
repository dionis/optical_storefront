import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { install, respond } from "./mockf1.mjs";
import fs from "node:fs";
const BASE="http://127.0.0.1:5311";
const tabs = (process.argv[2]||"posconfig sellers referrals catalogsync security aiusage finreport patients offreq promotions team audit oplog alerts setup products mysales approvals stores cash possales pos statement").split(/[ ,]/);
const b = await chromium.launch();
const jwt = "x." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url") + ".y";
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); const calls=[]; let cur="boot";
await install(ctx, { delay: 20, respondFn: respond, calls });
await ctx.addInitScript(([s]) => { try { sessionStorage.setItem("oer_admin_session", s); localStorage.setItem("oer_lang", "es"); } catch {} }, [JSON.stringify({ user: "d@e.com", token: jwt, exp: Date.now() + 864e5 })]);
const page = await ctx.newPage(); const errs=[]; page.on("pageerror",e=>errs.push(cur+": "+String(e).slice(0,200)));
const out={};
for (const t of tabs) { cur=t; const n0=calls.length; await page.goto(BASE+"/admin?tab="+t,{waitUntil:"domcontentloaded"}); await page.waitForTimeout(1500); out[t]=calls.slice(n0).map(c=>c.m+" "+c.p+c.q); }
fs.writeFileSync("calls1.json", JSON.stringify({out,errs},null,1)); console.log(errs); for (const [k,v] of Object.entries(out)) console.log(k, v.length);
await b.close();
