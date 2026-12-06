import fs from "node:fs";
const D="dist/assets/"; const files=fs.readdirSync(D).filter(f=>f.endsWith(".js"));
const st={}; for(const f of files){ const s=fs.readFileSync(D+f,"utf8"); st[f]=[...new Set([...s.matchAll(/(?:^|[;}])import(?:\{[^}]*\}|[\w$*\s,{}]*?)from"\.\/([^"]+)"/g)].map(m=>m[1]).concat([...s.matchAll(/^import"\.\/([^"]+)"/gm)].map(m=>m[1])))]; }
const size=f=>fs.statSync(D+f).size;
function clos(root){const seen=new Set();const s=[root];while(s.length){const f=s.pop();if(seen.has(f)||!st[f])continue;seen.add(f);st[f].forEach(x=>s.push(x));}return seen;}
const ap=files.find(f=>f.startsWith("AdminPage-")); const c=clos(ap);
let tot=0; for(const f of c){tot+=size(f);} console.log("AdminPage eager closure:",[...c].map(f=>f.replace(/-[\w-]{8}\.js/,"")+"("+(size(f)/1024|0)+"k)").join(", "),"TOTAL",(tot/1024|0)+"k");
// each tab chunk eager extra over AdminPage closure
for(const f of files.filter(f=>/^(ExecutiveHub|PricingPanel|PosSale|StoreStatement|Costs|Stores|SalesBoard|Referrals|CatalogSync|AiUsage)-/.test(f))){const cl=clos(f);const extra=[...cl].filter(x=>!c.has(x));console.log(f,"extra:",extra.map(x=>x.replace(/-[\w-]{8}\.js/,"")+"("+(size(x)/1024|0)+"k)").join(", "));}
