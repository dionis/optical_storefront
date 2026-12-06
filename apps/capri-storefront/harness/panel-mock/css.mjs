import fs from "node:fs"; import path from "node:path";
import { code, css, read, SRC, deps } from "./graph.mjs";
const corpus = code.map(read).join("\n") + fs.readFileSync("/home/claude/store/apps/capri-storefront/index.html","utf8");
const adminCss = css.filter(f=>f.includes("/admin/")||f.includes("admin-auth")||f.includes("finance")||f.includes("pricing"));
const importers = {}; for (const [f,ds] of Object.entries(deps)) for (const d of ds) if (d.endsWith(".css")) (importers[d] ||= []).push(path.relative(SRC,f));
const rows=[]; let totUnused=0;
for (const f of adminCss) { const s = read(f); const noc = s.replace(/\/\*[\s\S]*?\*\//g,""); const classes = new Set([...noc.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map(m=>m[1]).filter(c=>!/^\d/.test(c)));
  const unused=[...classes].filter(c=>!corpus.includes(c)); 
  rows.push({f:path.relative(SRC,f), bytes:s.length, lines:s.split("\n").length, important:(noc.match(/!important/g)||[]).length, classes:classes.size, unused:unused.length, unusedList:unused.slice(0,12), imp:(importers[f]||[]).join(", ")}); totUnused+=unused.length; }
rows.sort((a,b)=>b.bytes-a.bytes); fs.writeFileSync("css.json", JSON.stringify(rows,null,1));
for (const r of rows) console.log([r.f,r.bytes,r.lines,"imp!"+r.important,"cls"+r.classes,"unused"+r.unused,"<-"+r.imp].join(" | "));
console.log("total unused", totUnused, "total important", rows.reduce((a,r)=>a+r.important,0));
