// F9: lanza el barrido (f9-barrido.mjs) para la matriz completa: 4 roles × 4 anchos × claro/oscuro (+ en inglés). Dos procesos a la vez.
//   BASE=http://127.0.0.1:5601 node f9-matriz.mjs out=/ruta/carpeta [shots=0|1] [conc=2] [only=owner,seller]
import { spawn } from "node:child_process"; import fs from "node:fs";
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)]; }));
const OUT = args.out; fs.mkdirSync(OUT, { recursive: true }); const conc = Number(args.conc || 2);
const roles = (args.only || "owner,supervisor,manager,seller").split(",");
const jobs = [];
for (const role of roles) for (const w of [390, 768, 1440, 1920]) for (const mode of ["light", "dark"]) jobs.push({ role, w, mode, lang: "es" });
for (const role of roles.slice(0, 1)) for (const [w, mode] of [[390, "light"], [1440, "light"], [1440, "dark"]]) jobs.push({ role, w, mode, lang: "en" });
let run = 0, done = 0;
const next = () => { const j = jobs.shift(); if (!j) return; run++;
  const tag = `${j.role}-${j.w}-${j.mode}-${j.lang}`; const shots = args.shots === "1" && (j.w === 390 || j.w === 1440 || j.mode === "light") ? ["shots=" + OUT + "/shots"] : [];
  const p = spawn("node", ["f9-barrido.mjs", `role=${j.role}`, `w=${j.w}`, `mode=${j.mode}`, `lang=${j.lang}`, `out=${OUT}/${tag}.json`, "focus=1", "rm=1", ...shots], { cwd: new URL(".", import.meta.url).pathname, env: process.env, stdio: ["ignore", fs.openSync(`${OUT}/${tag}.log`, "w"), "inherit"] });
  p.on("exit", () => { done++; console.log(`[${done}] ${tag}`); next(); }); };
for (let i = 0; i < conc; i++) next();
