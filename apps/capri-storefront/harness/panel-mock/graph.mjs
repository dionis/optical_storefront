import fs from "node:fs"; import path from "node:path";
const SRC = "/home/claude/store/apps/capri-storefront/src";
const all = []; (function walk(d){ for (const f of fs.readdirSync(d,{withFileTypes:true})) { const p=path.join(d,f.name); f.isDirectory()?walk(p):all.push(p);} })(SRC);
const code = all.filter(f=>/\.(jsx?|mjs)$/.test(f)); const css = all.filter(f=>f.endsWith(".css"));
const read = f => fs.readFileSync(f,"utf8");
const resolve = (from, spec) => { if(!spec.startsWith(".")) return null; let p = path.resolve(path.dirname(from), spec.split("?")[0]); for (const c of [p, p+".js", p+".jsx", p+".mjs", p+"/index.js", p+"/index.jsx"]) if (fs.existsSync(c)&&fs.statSync(c).isFile()) return c; return p; };
const IMP = /(?:import\s+(?:[^'"]*?from\s*)?|import\(\s*|export\s+[^'"]*?from\s*)["']([^"']+)["']/g;
const deps = {}; for (const f of [...code,...css]) { const s = read(f); const set = new Set(); if (f.endsWith(".css")) { for (const m of s.matchAll(/@import\s+(?:url\()?["']([^"')]+)/g)) { const r=resolve(f,m[1]); if(r) set.add(r);} } else for (const m of s.matchAll(IMP)) { const r = resolve(f,m[1]); if (r) set.add(r); } deps[f]=[...set]; }
export { deps, code, css, read, SRC, resolve };
if (process.argv[2]==="dead") {
  const seen=new Set(); const st=[path.join(SRC,"main.jsx")]; while(st.length){const f=st.pop(); if(seen.has(f))continue; seen.add(f); for(const d of deps[f]||[]) st.push(d);} 
  const dead = [...code,...css].filter(f=>!seen.has(f)); console.log(dead.map(f=>path.relative(SRC,f)).join("\n"));
}
