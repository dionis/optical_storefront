# Afiliados (F18)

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
