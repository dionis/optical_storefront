// Recuperar contraseña desde el login del panel (HU-03, AdminPage.jsx Login):
// «¿Olvidaste tu contraseña?» → correo → enlace de 15 minutos y un solo uso
// (Medusa /auth/user/emailpass/reset-password y /update) → nueva contraseña.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 21 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            adm.auth.* (20), adm.audit.* (1).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: pages/AdminPage.jsx, adminAuth.js, BrandEditor.jsx, adminApi.js
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "adm.auth.forgot": "¿Olvidaste tu contraseña?",
    "adm.auth.forgotTitle": "Recuperar contraseña",
    "adm.auth.forgotSub": "Escribe el correo con el que entras al panel y te enviaremos un enlace para elegir una nueva.",
    "adm.auth.send": "Enviarme el enlace",
    "adm.auth.sending": "Enviando…",
    "adm.auth.sentTitle": "Revisa tu correo",
    "adm.auth.sent": "Si el correo existe, te enviamos un enlace. Vale 15 minutos y solo una vez; si no llega, mira en «no deseados».",
    "adm.auth.backToLogin": "Volver a entrar",
    "adm.auth.resetTitle": "Nueva contraseña",
    "adm.auth.resetSub": "Elige la nueva contraseña de {email}.",
    "adm.auth.newPass": "Nueva contraseña (mín. 8)",
    "adm.auth.again": "Repite la nueva contraseña",
    "adm.auth.save": "Guardar contraseña",
    "adm.auth.saving": "Guardando…",
    "adm.auth.resetOk": "Contraseña cambiada. Entra con la nueva.",
    "adm.auth.linkExpired": "El enlace caducó o ya se usó. Pide uno nuevo.",
    "adm.auth.badLink": "El enlace no es válido. Pide uno nuevo.",
    "adm.auth.tooMany": "Demasiados intentos. Espera unos minutos y vuelve a probar.",
    "adm.auth.needEmail": "Escribe tu correo.",
    "adm.auth.requestNew": "Pedir otro enlace",
    "adm.audit.action.password.reset_requested": "Recuperación de contraseña pedida (enlace por correo)",
  },
  en: {
    "adm.auth.forgot": "Forgot your password?",
    "adm.auth.forgotTitle": "Reset your password",
    "adm.auth.forgotSub": "Enter the email you sign in with and we will send you a link to choose a new one.",
    "adm.auth.send": "Send me the link",
    "adm.auth.sending": "Sending…",
    "adm.auth.sentTitle": "Check your email",
    "adm.auth.sent": "If the email exists, we sent you a link. It lasts 15 minutes and works once; if it does not arrive, check your spam folder.",
    "adm.auth.backToLogin": "Back to sign in",
    "adm.auth.resetTitle": "New password",
    "adm.auth.resetSub": "Choose the new password for {email}.",
    "adm.auth.newPass": "New password (min. 8)",
    "adm.auth.again": "Repeat the new password",
    "adm.auth.save": "Save password",
    "adm.auth.saving": "Saving…",
    "adm.auth.resetOk": "Password changed. Sign in with the new one.",
    "adm.auth.linkExpired": "The link expired or was already used. Request a new one.",
    "adm.auth.badLink": "The link is not valid. Request a new one.",
    "adm.auth.tooMany": "Too many attempts. Wait a few minutes and try again.",
    "adm.auth.needEmail": "Enter your email.",
    "adm.auth.requestNew": "Request another link",
    "adm.audit.action.password.reset_requested": "Password recovery requested (link by email)",
  },
};
