# Reporte semanal automático (F20)

Cada semana, sin que nadie lo pida, el servidor arma un **PDF detallado** de las tres plataformas del negocio (tienda en línea, página del negocio y panel administrativo, más seguridad y disponibilidad) y lo manda por correo a los destinatarios elegidos. Lo arma código, no una IA: la misma semana da el mismo PDF (salvo la hora de emisión). Pantalla: **Administración → Reporte semanal** (solo dueño y administrador).

## Cómo se enciende
1. Entra en Administración → Reporte semanal.
2. Añade los destinatarios (hasta 6). Marca «Copia interna» en quien deba recibir también el consumo de IA y los conteos de la medición; la copia del cliente nunca los lleva.
3. Elige día y hora de envío (la zona horaria de la tienda se muestra junto a la hora) y pulsa «Guardar destinatarios y horario».
4. Antes de encender, pulsa «Enviar prueba a…» en una semana: pide el correo y una confirmación, y manda **un solo** correo con asunto «[PRUEBA]». La prueba no cuenta como el envío semanal.
5. Enciende «Enviar el reporte cada semana». Está **apagado de serie**: hasta ese momento no sale ningún correo. El interruptor no se puede encender sin destinatarios guardados.
«Ver muestra» abre un PDF con datos de ejemplo y marca de agua para ver cómo queda.

## Qué hay en la pantalla
- **Semana en curso:** lo registrado hasta ahora. Es parcial y **no se compara** con la semana anterior.
- **Semana anterior:** completa. Las variaciones frente a la semana previa solo aparecen si ambas semanas son completas.
- **Cada plataforma** trae su nota de cobertura (completa o parcial, el rango y, si hace falta, «se mide desde…»). Un bloque que el servidor no puede medir dice **«Sin datos»** con su motivo; la pantalla nunca rellena con ceros ni estima. Un cero real sí se muestra como cero.
- **Descargar PDF (cliente / interno)** de cualquiera de las dos semanas, y el **historial de 26 semanas** (enviado, falló, omitido, armado sin enviar) con descarga de cada PDF.

## Qué mide cada cifra
Las definiciones completas están en la última página del PDF («Cómo se mide»). En resumen:
- **Visitantes únicos:** por día, con una huella `sha256(sal del día + IP + navegador)`; la sal se borra al cambiar el día y la IP no se guarda. La cifra semanal es la **suma de los únicos de cada día** (una persona que vuelve otro día cuenta otra vez).
- **Páginas vistas, productos vistos, carritos, inicio de pago, búsquedas:** eventos que manda el navegador (`/telemetry/collect`). Los pasos del embudo por evento se miden desde el despliegue de F20; antes no existen y el PDF lo dice.
- **Pedidos y ventas web, solicitudes sin conexión, afiliados:** salen de la base (ventas y pedidos reales), no de la medición.
- **Acciones y contactos de la página del negocio:** clics (WhatsApp, llamar, cómo llegar, reservar, ver tienda) y contactos generados (citas, mensajes, suscripciones), por sucursal; los contactos se cuentan solo cuando el servidor confirmó el envío.
- **Panel:** accesos, intentos fallidos, bloqueos, actividad por área y cambios sensibles, del registro de auditoría. El personal aparece por nombre.
- **Disponibilidad:** por latidos del servidor cada 5 minutos; mide al servidor, no la red de quien visita.

## Privacidad
Sin cookies ni identificadores persistentes en el navegador. No se guarda la IP. Se respeta «No rastrear» (y Global Privacy Control). No se miden `/admin`, ni los portales de personal, y los eventos nunca llevan nombres, correos, teléfonos, recetas ni lo escrito en formularios o en el buscador. El reporte no contiene datos de pacientes.

## Qué hacer si no llega
1. ¿Está **encendido** el interruptor y hay destinatarios? Mira el estado de la semana en el historial.
2. Estado **Falló** con «El servidor no tiene proveedor de correo configurado»: hay que configurar el correo en el servidor. Mientras tanto descarga el PDF desde la pantalla.
3. Estado **Armado, sin enviar**: la hora de envío aún no llegó o el envío está apagado.
4. Estado **Omitido**: esa semana no se emitió (servidor apagado a esa hora, sin datos suficientes…); descarga el PDF desde el historial si el servidor lo puede rearmar.
5. Revisa la carpeta de correo no deseado y haz una **prueba** al mismo correo.
6. Si la pantalla dice que el servidor todavía no tiene el reporte semanal, falta desplegar la actualización (F20).

## Para replicar en otro cliente
Nada del cliente está escrito en el código nuevo. Para otra óptica hay que configurar:

**Servidor** (lo define `SPEC-F20` Parte S; ver `INFORME-F20-servidor.md` para los nombres exactos)
- Nombre comercial del inquilino y, **por sitio** (`store`, `landing`, `panel`), su nombre (`sites[].label`: el nombre o el dominio que configuró el cliente).
- Orígenes permitidos de la tienda y de la página del negocio (el recolector descarta los demás).
- Lista de **sucursales** (identificador + nombre); `branch` en los eventos se valida contra esa lista.
- Zona horaria, moneda, colores de marca del PDF y el proveedor del pie.
- Destinatarios, día y hora (se configuran desde esta pantalla), proveedor de correo y su remitente.

**Tienda y panel (`apps/capri-storefront`)**
- Nada nuevo que escribir: la dirección del recolector sale de la misma configuración que el resto de la tienda (`VITE_BACKEND_PROXY` / `VITE_MEDUSA_URL`).
- Los nombres que muestra la pantalla vienen del **modelo JSON** del servidor: `report.sites[{key,label,purpose}]` (nombre de cada sitio), `actions.data.rows[]` / `leads.data.rows[]` (cada fila trae `branch` y `name`: de ahí salen las sucursales), `report.tenant.currency` y la zona horaria (`timezone` de los ajustes). Si el modelo no trae un nombre, la pantalla usa palabras genéricas («Tienda en línea», «Página del negocio»), nunca un nombre propio.
- `VITE_TELEMETRY_DEV=true` solo para probar la medición en localhost.
- Comprobación: `MOCK_F20_TENANT=b` en el simulador sirve otra marca con tres sucursales; `harness/panel-mock/f20-reporte.mjs` verifica que la pantalla no muestra ningún nombre del primer cliente.
