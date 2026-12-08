# Afiliados (F18 · F19)

Programa de promotores con enlace propio. Fuente de verdad: `SPEC-F18-afiliados.md` y `INFORME-F18-servidor.md`.

## Flujo
1. El dueño crea un promotor (4 campos) o comparte `/afiliados` para que cualquiera pida serlo. Cada solicitud llega a la pestaña **Solicitudes**; el dueño la aprueba (con comisión y descuento) o la rechaza, salvo que active la aprobación automática.
2. Cada promotor tiene un enlace corto `/r/CÓDIGO` y un enlace por canal `/r/CÓDIGO/<canal>` (facebook, instagram, tiktok, youtube, whatsapp, x, telegram, email, other; alias fb, ig, tt, yt, wa, tw, tg, mail). Sin canal = «Enlace directo».
3. La tienda guarda el código y el canal (localStorage `rl_ref`), los manda a `track` y los escribe en la metadata del carrito (`seller_code`, `referral_source`, `seller_source`).
4. El promotor entra en `/promotor` con email y contraseña (o con su enlace antiguo `?t=`), ve clics, compras, ventas, ganado, por cobrar y por canal, con filtro de fechas. No ve datos de clientes.

## Reglas
- La comisión y el descuento los decide el servidor; el cliente nunca los manda.
- El descuento al cliente está apagado por defecto en el servidor: la tienda no lo anuncia mientras `discount_pct` sea 0.
- La contraseña solo viaja en el cuerpo de un POST; el token de la promotora vive solo en `sessionStorage`.
- Las filas por canal deben sumar el total del período; si no, el panel lo avisa.

## Archivos
Panel: `src/admin/Referrals.jsx`, `ReferralsParts.jsx`, `ReferralDetailPanel.jsx`, `adminReferrals.js`, `f18-affiliates.css`. Tienda: `src/data/referral.js`, `affiliates.js`, `src/pages/Affiliates.jsx`, `AffiliatePassword.jsx`, `PromoterPortal.jsx`. Textos: `src/i18n/parts/f18-affiliates.js` (panel) y `f18-affiliates-store.js` (tienda). Pruebas: `harness/panel-mock/f18-afiliados.mjs`, `routes18.mjs`.

## Pagos automáticos (F19)
Fuente de verdad: `SPEC-F19-pagos-automaticos-afiliados.md`. Los pagos salen por Stripe Connect y **los calcula siempre el servidor**; el panel solo los pide y los pinta.
- **Antes de empezar:** quien administra el sistema configura Stripe (Connect y el webhook). Mientras no esté configurado, el interruptor «Pagar automáticamente» está apagado y dice por qué.
- **La afiliada** elige cuándo cobrar (mensual día 1–28, semanal, o al juntar un monto) en `/afiliados` y puede cambiarlo en `/promotor → Mis pagos`; conecta su cuenta con «Conectar con Stripe» **después** de ser aprobada. Nadie le pide datos bancarios aquí.
- **El dueño** ve en Referidos la tarjeta «Pagos automáticos» (reglas: días de espera, mínimo, topes por pago y por día, correos de aviso) y la pestaña **Pagos**: «Próxima corrida» (a quién se paga hoy y a quién no, con el motivo), «Pagar ahora» (siempre pide confirmación con el total y las afiliadas) e historial.
- **Si un pago falla:** aparece el aviso rojo «Pagos a afiliados sin realizar» (Estado de tienda, Ejecutivo y el número en el menú). Opciones: **Reintentar** (el servidor repite el mismo pago), **Marcar pagado a mano** (el servidor cierra el pago como pagado a mano; pide confirmación) o **Descartar** (cierra el pago sin pagar; la comisión sigue pendiente). Un fallo nunca se muestra como pagado.
- **Estado de cuenta de la tienda en línea:** bloque «Afiliados» (devengado, pagado, pendiente al cierre, fallidos, por afiliada).
- **Archivos:** panel `src/admin/AutoPayoutsCard.jsx`, `PayoutsTab.jsx`, `AffiliateFailedAlert.jsx`, `AffiliatesStatement.jsx`, `payoutParts.jsx`, `adminPayouts.js`, `useFailedPayouts.js`, `f19-payouts.css`; tienda `src/pages/PromoterPayouts.jsx`, `src/components/PayoutPrefPicker.jsx`, `src/data/affiliatePayouts.js`, `src/styles/f19-payouts.css`; textos `src/i18n/parts/f19-payouts.js` y `f19-payouts-store.js`.

