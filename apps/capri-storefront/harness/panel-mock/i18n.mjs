import fs from "node:fs"; import path from "node:path";
import { code, read, SRC } from "./graph.mjs";
const base = "/home/claude/store/apps/capri-storefront/src/i18n/";
const { T } = await import(base + "translations.js"); 
const before = new Set(Object.keys(T.es));
await import(base + "adminDict.js");
const adm = Object.keys(T.es).filter(k=>!before.has(k) || k.startsWith("adm.")|| true);
const ks = Object.keys(T.es); const ke = new Set(Object.keys(T.en));
console.log("total es", ks.length, "en", ke.size, "added by admin", Object.keys(T.es).length - before.size);
const adminKeys = Object.keys(T.es).filter(k=>!before.has(k));
// parity
const onlyEs = Object.keys(T.es).filter(k=>!(k in T.en)); const onlyEn = Object.keys(T.en).filter(k=>!(k in T.es));
console.log("admin keys", adminKeys.length, "onlyEs", onlyEs.length, onlyEs.slice(0,20), "onlyEn", onlyEn.length, onlyEn.slice(0,20));
// usage corpus: all code outside i18n dir
const corpus = code.filter(f=>!f.includes("/i18n/")).map(read).join("\n");
// also include keys referenced inside i18n files? skip
const dynPrefixes = new Set(); for (const m of corpus.matchAll(/["'`]((?:adm|pos|ex|fin|sale|sms)[A-Za-z0-9_.-]*\.)(?:\$\{|["'`])/g)) dynPrefixes.add(m[1]);
for (const m of corpus.matchAll(/["'`]([A-Za-z0-9_.-]+\.)\$\{/g)) dynPrefixes.add(m[1]);
const used = new Set(), dyn = new Set(), unused=[]; for (const p of [...dynPrefixes]) if (p.split(".").filter(Boolean).length<2) dynPrefixes.delete(p);
for (const k of adminKeys) { if (corpus.includes('"'+k+'"')||corpus.includes("'"+k+"'")||corpus.includes("`"+k+"`")) used.add(k); else if ([...dynPrefixes].some(p=>k.startsWith(p))) dyn.add(k); else unused.push(k); }
console.log("used",used.size,"dyn-prefix",dyn.size,"unused",unused.length);
// by file origin
fs.writeFileSync("i18n-unused.json", JSON.stringify({unused, dynPrefixes:[...dynPrefixes].sort(), onlyEs, onlyEn}, null, 1));
const byPrefix={}; for(const k of unused){const p=k.split(".").slice(0,3).join("."); byPrefix[p]=(byPrefix[p]||0)+1}
console.log(Object.entries(byPrefix).sort((a,b)=>b[1]-a[1]).slice(0,25));
