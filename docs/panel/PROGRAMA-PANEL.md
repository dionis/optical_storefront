# Programa «Panel de premio» — revisión pantalla a pantalla del panel de administración

Encargo del dueño (5-dic-2026): analizar el panel pantalla a pantalla (estilo, uso del espacio, reutilización y optimización del código y,
sobre todo, COMPLETITUD de la contabilidad y las finanzas); dejarlo con un visual y una experiencia de usuario de nivel premio, rápido y
operativo; comentar todo el código y documentarlo en detalle; todo actualizado en local, GitHub y despliegue.

Repos de trabajo (contenedor): panel `/home/claude/store/apps/capri-storefront` (src/admin, src/pages/AdminPage.jsx, src/i18n panel) ·
servidor `/home/claude/bk/apps/backend`.

## Reglas permanentes (todas las fases)
1. NO git, NO migraciones salvo que la fase lo diga, NO escribir datos, NO package.json/lockfiles, NO peticiones a servidores reales.
   Conservar CRLF (editar esos archivos por bytes). No tocar la tienda pública salvo lo compartido imprescindible.
2. Ningún número, permiso ni comportamiento de escritura cambia sin estar pedido. La cascada contable es la de
   `/home/claude/store/SPEC-T18-cuadre-financiero.md` (+ T19, T21). Cuadre al centavo entre pantallas; `GET /admin/finance/reconcile` es el juez.
3. Sin ceros mientras carga; dato anterior atenuado al refrescar; error con «Reintentar» (patrón T20, `adminCache.js`).
4. i18n es/en con las mismas claves. Accesible por teclado. Responsive 390–1920.
5. Antes de entregar SIEMPRE: `./node_modules/.bin/vite build`; eslint no-undef a src
   (`npx eslint --no-config-lookup -c /tmp/claude-0/-home-claude/033d650d-3964-59e7-bbc3-968cfcd596d8/scratchpad/eslint.undef.mjs src | grep no-undef`,
   solo se admite `DecompressionStream`); servidor: `npx tsc --noEmit -p .`, `npm run lint` (0 errores) y `npx jest` (3 suites conocidas
   no arrancan); Playwright con API simulada recorriendo TODAS las pestañas (ninguna revienta) y capturas propias revisadas a 390 y 1440.
6. Hitos cortos: cada fase entrega algo que se puede subir solo. Informe final breve y honesto: qué se hizo, qué se verificó, qué no.

## Fases
- F1 Auditoría (solo lectura + documentos): inventario, hallazgos por pantalla, sistema de diseño propuesto, mapa contable, plan de lotes.
- F2 Cimientos: sistema de diseño (tokens + componentes compartidos) y capa común (tablas, tarjetas KPI, cabeceras, filtros, estados).
- F3..Fn Lotes de 4–6 pantallas: migrar al sistema de diseño, limpiar duplicados, comentar el código, capturas antes/después.
- FC Contabilidad: cerrar los huecos del mapa contable que no requieran decisión del dueño; los demás, propuestos.
- FD Documentación: `docs/panel/` (arquitectura, pantallas, datos, contabilidad, diseño, operación) y cabeceras/JSDoc en cada módulo.

## Añadido a la regla 5 (6-dic-2026)
Antes de entregar ejecutar también, desde `/home/claude/store`: `node scripts/check-i18n.mjs` (es el mismo que corre en GitHub: falla si
un archivo de `src` cita una clave i18n que no existe, INCLUSO dentro de un comentario o ejemplo; usar solo claves reales en los ejemplos)
y `node scripts/check-vercel-config.mjs`.

## Añadido a la regla 5 (6-dic-2026, tras un fallo en producción)
Pasar también el control de «uso antes de declarar» (TDZ), que el build NO detecta y revienta la pantalla al pintarse:
`npx eslint --no-config-lookup -c /tmp/claude-0/-home-claude/033d650d-3964-59e7-bbc3-968cfcd596d8/scratchpad/eslint.tdz.mjs src | grep no-use-before-define` → debe salir vacío.
Y el recorrido de TODAS las pestañas con Playwright se repite DESPUÉS del último cambio, no antes.
