import fs from "node:fs"; import path from "node:path";
import { deps, read, SRC, code } from "./graph.mjs";
const dash = path.join(SRC,"admin/AdminDashboard.jsx"); const ds = read(dash);
const map = {}; for (const m of ds.matchAll(/^\s+(\w+): \(\) => import\("\.\/([\w.]+)"\)/gm)) map[m[1]] = path.join(SRC,"admin",m[2]);
map.orders = dash; map.profile = path.join(SRC,"admin/StaffProfile.jsx");
// "shell" set = closure of AdminDashboard static imports only (non-dynamic)
const staticImp = f => { const s=read(f); const set=new Set(); for (const m of s.matchAll(/(?:^|\n)\s*import\s+(?:[^'"\n;]*?from\s*)?["']([^"']+)["']/g)) { if(m[1].startsWith(".")) { const r=deps[f].find(d=>d.includes(path.basename(m[1]).split("?")[0].replace(/\.(jsx?|css)$/,""))); if(r) set.add(r);} } return [...set]; };
function closure(roots, stat=true, stop=new Set()) { const seen=new Set(); const st=[...roots]; while(st.length){const f=st.pop(); if(seen.has(f)||stop.has(f))continue; seen.add(f); const ds = stat? staticImp(f): deps[f]||[]; for(const d of ds) st.push(d);} return seen; }
const shell = closure([dash, path.join(SRC,"pages/AdminPage.jsx")], true);
const api = f => { const s=read(f); const set=new Set(); for (const m of s.matchAll(/["'`](\/(?:admin|store)\/[A-Za-z0-9_\/${}.:-]*)/g)) set.add(m[1].replace(/\$\{[^}]*\}/g,":x").replace(/\/$/,"")); return set; };
const rows=[];
for (const [tab,f] of Object.entries(map)) { const own = closure([f], true, shell); if (tab!=="orders") {} const files=[...own].filter(x=>x!==f && !shell.has(x)); const jsFiles=[f,...files].filter(x=>/\.jsx?$/.test(x)); const cssFiles=files.filter(x=>x.endsWith(".css")); const apis=new Set(); for(const x of jsFiles) for(const a of api(x)) apis.add(a);
  rows.push({tab, file:path.relative(SRC,f), lines:read(f).split("\n").length, ownFiles:jsFiles.map(x=>path.relative(SRC,x)+":"+read(x).split("\n").length), css:cssFiles.map(x=>path.relative(SRC,x)), apis:[...apis].sort()}); }
fs.writeFileSync("tabs.json", JSON.stringify({rows, shell:[...shell].map(x=>path.relative(SRC,x))},null,1));
console.log("shell files", shell.size); for (const r of rows) console.log(r.tab, r.file, r.lines, "own:", r.ownFiles.length, "css:", r.css.length, "api:", r.apis.length);
