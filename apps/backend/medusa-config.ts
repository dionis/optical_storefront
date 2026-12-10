import { loadEnv, defineConfig } from "@medusajs/framework/utils";

loadEnv(process.env.NODE_ENV || "development", process.cwd());

// Storage keys pasted with quotes or half of the `<key>` template (`3fe…04>`)
// fail every upload with a bare 403 that names nothing. Real keys never contain
// these characters, so trim them once here, where both this file and
// src/lib/s3.ts read the same process.env. The scraper does the same
// (`_env_secret` in apps/scraper/scraper/config.py).
for (const name of ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]) {
  const raw = process.env[name]?.trim();
  if (!raw || (raw.startsWith("<") && raw.endsWith(">"))) continue;
  const cleaned = raw.replace(/^["'`<>]+|["'`<>]+$/g, "").trim();
  if (cleaned !== process.env[name]) {
    if (cleaned !== raw) {
      console.warn(`[file] ${name} had quotes or '<'/'>' at its ends — trimmed. Fix the value where it is set.`);
    }
    process.env[name] = cleaned;
  }
}

// The S3 provider throws from its constructor when credentials are absent,
// which takes the whole server down at boot rather than degrading. Register it
// only when it can actually work, so a deployment without R2 still starts.
const hasR2Credentials = Boolean(
  process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY
);

if (!hasR2Credentials) {
  console.warn(
    "[file] R2 credentials missing — falling back to local disk storage. " +
      "Uploads do not survive a redeploy, and prescription images would not " +
      "land in the private bucket they require. Set R2_ACCESS_KEY_ID and " +
      "R2_SECRET_ACCESS_KEY before enabling the prescription flow."
  );
}

// Same reasoning for email: the Resend provider validates its options at boot
// and throws when they are missing. Fall back to the logging provider so a
// deployment without mail credentials still starts — order confirmations then
// show up in the server log instead of an inbox.
const hasResendCredentials = Boolean(
  process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL
);

// SMS via Twilio. Same reasoning as Resend: only register the real provider
// when its credentials are present; otherwise the SMS channel falls back to the
// logging provider so a deployment without Twilio still boots and order.placed
// SMS attempts are logged instead of crashing.
const hasTwilioCredentials = Boolean(
  process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER
);

// WhatsApp via Twilio: same account, but a WhatsApp-enabled sender is a SEPARATE
// number/config from the SMS one above (Twilio's sandbox number, or an approved
// Business sender). Reuses the same TwilioNotificationService class — Twilio's
// Messages API takes SMS and WhatsApp through the same endpoint, distinguished only
// by the `whatsapp:` prefix the caller puts on `to`/`from` (see the notify route).
const hasTwilioWhatsAppCredentials = Boolean(
  process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_WHATSAPP_FROM_NUMBER
);

if (!hasResendCredentials) {
  console.warn(
    "[notification] Resend credentials missing — emails will be logged, not sent. " +
      "Set RESEND_API_KEY and RESEND_FROM_EMAIL to deliver order confirmations."
  );
}
if (!hasTwilioCredentials) {
  console.warn(
    "[notification] Twilio credentials missing — SMS will be logged, not sent. " +
      "Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER to deliver SMS."
  );
}
if (!hasTwilioWhatsAppCredentials) {
  console.warn(
    "[notification] Twilio WhatsApp sender missing — WhatsApp messages will be logged, not sent. " +
      "Set TWILIO_WHATSAPP_FROM_NUMBER (e.g. whatsapp:+14155238886) alongside the " +
      "existing Twilio SMS credentials to deliver WhatsApp."
  );
}

// One provider per channel. Real providers take their channel when configured;
// a single logging provider covers whatever real provider is absent, so every
// channel the subscribers use (email, sms) always resolves.
const notificationProviders: Array<Record<string, unknown>> = [];

if (hasResendCredentials) {
  notificationProviders.push({
    resolve: "./src/modules/notification-resend",
    id: "resend",
    options: {
      channels: ["email"],
      api_key: process.env.RESEND_API_KEY,
      from: process.env.RESEND_FROM_EMAIL,
    },
  });
}

if (hasTwilioCredentials) {
  notificationProviders.push({
    resolve: "./src/modules/notification-twilio",
    id: "twilio",
    options: {
      channels: ["sms"],
      account_sid: process.env.TWILIO_ACCOUNT_SID,
      auth_token: process.env.TWILIO_AUTH_TOKEN,
      from: process.env.TWILIO_FROM_NUMBER,
    },
  });
}

if (hasTwilioWhatsAppCredentials) {
  notificationProviders.push({
    resolve: "./src/modules/notification-twilio",
    id: "twilio-whatsapp",
    options: {
      channels: ["whatsapp"],
      account_sid: process.env.TWILIO_ACCOUNT_SID,
      auth_token: process.env.TWILIO_AUTH_TOKEN,
      from: process.env.TWILIO_WHATSAPP_FROM_NUMBER,
    },
  });
}

const fallbackChannels: string[] = [];
if (!hasResendCredentials) fallbackChannels.push("email");
if (!hasTwilioCredentials) fallbackChannels.push("sms");
if (!hasTwilioWhatsAppCredentials) fallbackChannels.push("whatsapp");
if (fallbackChannels.length) {
  notificationProviders.push({
    resolve: "@medusajs/medusa/notification-local",
    id: "local",
    options: {
      channels: fallbackChannels,
    },
  });
}

const fileProviders = hasR2Credentials
  ? [
      {
        resolve: "@medusajs/medusa/file-s3",
        id: "s3",
        options: {
          file_url: process.env.R2_PUBLIC_URL,
          access_key_id: process.env.R2_ACCESS_KEY_ID,
          secret_access_key: process.env.R2_SECRET_ACCESS_KEY,
          region: process.env.R2_REGION ?? "auto",
          bucket: process.env.R2_BUCKET ?? "eyewear-assets",
          endpoint: process.env.R2_ENDPOINT,
          // Omit the ACL header entirely. Left unset, the provider defaults to
          // sending `public-read`/`private` on every upload, and none of the
          // backends we target implement S3 ACLs — R2 and Supabase Storage manage
          // visibility per bucket instead.
          acl: false,
          additional_client_config: {
            // See the comment in src/lib/s3.ts — bucket-as-subdomain has no
            // certificate on Supabase Storage, and path-style works everywhere.
            forcePathStyle: true,
          },
        },
      },
    ]
  : [
      {
        resolve: "@medusajs/medusa/file-local",
        id: "local",
      },
    ];

// ── Guardia de secretos en producción ────────────────────────────────────────
// Con el JWT/cookie secret en su valor por defecto se pueden FORJAR sesiones de
// administrador. En producción: si falta o vale el default se grita un banner
// CRITICAL en el arranque; con SECURITY_STRICT=1 el proceso directamente no
// arranca (opt-in para no tumbar un despliegue existente sin aviso).
if (process.env.NODE_ENV === "production") {
  const weak: string[] = [];
  for (const name of ["JWT_SECRET", "COOKIE_SECRET", "ORDER_ACCESS_SECRET"]) {
    const v = (process.env[name] || "").trim();
    if (!v || v === "change-me-in-production" || v.length < 16) weak.push(name);
  }
  if (!process.env.R2_PRESCRIPTION_BUCKET) weak.push("R2_PRESCRIPTION_BUCKET");
  if (!process.env.VISION_INTERNAL_SECRET) weak.push("VISION_INTERNAL_SECRET");
  if (weak.length) {
    const banner = `[SECURITY] CRITICAL: weak or missing in production: ${weak.join(", ")}. ` +
      `Admin JWTs can be forged / health data may be exposed until these are set.`;
    console.error("=".repeat(100));
    console.error(banner);
    console.error("=".repeat(100));
    if (process.env.SECURITY_STRICT === "1") {
      throw new Error(banner);
    }
  }
}

export default defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    redisUrl: process.env.REDIS_URL,
    http: {
      storeCors: process.env.STORE_CORS ?? "http://localhost:3000",
      adminCors: process.env.ADMIN_CORS ?? "http://localhost:9000",
      authCors: process.env.AUTH_CORS ?? "http://localhost:9000",
      jwtSecret: process.env.JWT_SECRET ?? "change-me-in-production",
      cookieSecret: process.env.COOKIE_SECRET ?? "change-me-in-production",
    },
  },
  admin: {
    backendUrl: process.env.BACKEND_URL || "/",
  },
  modules: [
    // File storage: Cloudflare R2 via S3-compatible API, local disk otherwise
    {
      resolve: "@medusajs/medusa/file",
      options: {
        providers: fileProviders,
      },
    },
    // Notifications: transactional email via Resend, logger otherwise
    {
      resolve: "@medusajs/medusa/notification",
      options: {
        providers: notificationProviders,
      },
    },
    // Payment: Stripe + PayPal + Square
    {
      resolve: "@medusajs/medusa/payment",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/payment-stripe",
            id: "stripe",
            options: {
              apiKey: process.env.STRIPE_SECRET_KEY,
              webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
              // Charge the customer on confirmation instead of only holding the
              // funds. Without this the provider defaults to
              // `capture_method: "manual"`, so every intent lands on Stripe as
              // "Uncaptured" — money authorized but never taken, and the
              // authorization expires after ~7 days. Nothing in this codebase
              // captures afterwards (see src/subscribers/order-placed.ts), so
              // automatic capture is the only correct setting here: we ship a
              // physical product and the order is final once placed.
              capture: true,
            },
          },
          {
            resolve: "./src/modules/payment-paypal",
            id: "paypal",
            options: {
              client_id: process.env.PAYPAL_CLIENT_ID,
              client_secret: process.env.PAYPAL_CLIENT_SECRET,
              environment: process.env.PAYPAL_ENVIRONMENT ?? "sandbox",
              webhook_id: process.env.PAYPAL_WEBHOOK_ID,
            },
          },
          {
            resolve: "./src/modules/payment-square",
            id: "square",
            options: {
              access_token: process.env.SQUARE_ACCESS_TOKEN,
              location_id: process.env.SQUARE_LOCATION_ID,
              environment: process.env.SQUARE_ENVIRONMENT ?? "sandbox",
              webhook_signature_key: process.env.SQUARE_WEBHOOK_SIGNATURE_KEY,
            },
          },
          // Manual / test payment — always available, no credentials needed.
          // Lets the owner test checkout + email flow end-to-end, or accept
          // cash-on-delivery / bank-transfer orders.
          {
            resolve: "./src/modules/payment-manual",
            id: "manual",
          },
        ],
      },
    },
    // Custom modules
    {
      resolve: "./src/modules/lens-config",
    },
    {
      resolve: "./src/modules/prescription",
    },
    {
      resolve: "./src/modules/ocr-config",
    },
    {
      resolve: "./src/modules/store-settings",
    },
    {
      resolve: "./src/modules/product-review",
    },
    {
      resolve: "./src/modules/frame-media",
    },
    // Vendedores con enlace de referido (configuración, nunca se purga).
    {
      resolve: "./src/modules/seller",
    },
    // Ficha de costo por venta: reglas de costo (configuración, nunca se purga).
    {
      resolve: "./src/modules/costing",
    },
    // Roles del panel (dueño, superadmin, supervisor, encargado, vendedor) por
    // usuario y, desde la fase 1, por establecimiento. Configuración, nunca se purga.
    {
      resolve: "./src/modules/staff",
    },
    // Tiendas físicas (Op1, Op2…), cada una con su canal de venta. Configuración.
    {
      resolve: "./src/modules/establishment",
    },
    // Reglas de precio: precio global del dueño y ajuste/precio exacto por tienda.
    {
      resolve: "./src/modules/store-pricing",
    },
    // Surtido por tienda: marcas/modelos que una tienda NO expone (por defecto, todo). Configuración.
    {
      resolve: "./src/modules/store-assortment",
    },
    // Punto de venta: formas de pago (configuración), ventas y sus pagos (datos
    // de pedido, se purgan con los pedidos) y el contador de venta por tienda.
    {
      resolve: "./src/modules/pos",
    },
    // Registro de auditoría: solo inserción (precios, roles, descuentos, anulaciones…). Nunca se purga.
    {
      resolve: "./src/modules/audit",
    },
    // Reglas de alerta por email y su historial de envíos (E7). Las reglas son
    // configuración; el historial se purga con los pedidos.
    {
      resolve: "./src/modules/sales-alert",
    },
    // Proyección de líneas vendidas para los paneles (sale_fact). Se purga con los pedidos.
    {
      resolve: "./src/modules/sales-analytics",
    },
    // Costos fijos, variables y compartidos por tienda (E13). Configuración, nunca se purga.
    {
      resolve: "./src/modules/store-cost",
    },
    // Corridas del scraper de catálogo (mensual y a demanda) y su programación. Configuración e historial, nunca se purga.
    {
      resolve: "./src/modules/catalog-sync",
    },
    // Consumo de IA por actividad, recargas del dueño y alertas de saldo bajo. Historial y configuración, nunca se purga.
    {
      resolve: "./src/modules/ai-usage",
    },
    // Perfil de la óptica que edita el dueño y quién es el dueño (multi-tenant). Configuración, nunca se purga.
    {
      resolve: "./src/modules/tenant-profile",
    },
    // Solicitudes de pedido dejadas sin conexión con el servidor (T14b). No son pedidos ni ventas; el personal las atiende. Nunca se borran.
    {
      resolve: "./src/modules/offline-request",
    },
    // Depósitos bancarios del efectivo contado en cada cierre de caja (FC-6). Solo registro: no mueve las cifras de la caja. Nunca se borran; se anulan con motivo.
    {
      resolve: "./src/modules/cash-deposit",
    },
    // F20 · medición anónima de los sitios, latidos, contadores y reporte semanal. Va después de seller y audit: su migración
    // reemplaza la lista de tablas que el registro de operaciones no copia. Historial y configuración, nunca se purga.
    {
      resolve: "./src/modules/site-telemetry",
    },
  ],
});
