// Símbolos extra del Centro de políticas, dibujados con la misma mano que el
// juego de iconos del dueño (MaterialArt.jsx): rejilla de 36 × 34, trazo
// redondeado de 2.05 que hereda el <g> de Glyph/Badge. Viven aparte para no
// engordar MaterialArt; ese archivo los mezcla en su tabla SYMBOLS, así que
// se usan igual: <Badge name="camion" /> o <Glyph name="candado" />.
// Los puntos rellenos usan fill="currentColor" stroke="none".
export const EXTRA_SYMBOLS = {
  camion: <><path d="M3 8h17v16M20 13h6l5 5v6M3 24h4m6 0h10m6 0h2" /><circle cx="10" cy="24" r="3" /><circle cx="26" cy="24" r="3" /></>,
  caja: <path d="M18 4 31 10v14l-13 6-13-6V10Zm-13 6 13 6 13-6M18 16v14" />,
  candado: <><rect x="7" y="15" width="22" height="15" rx="3.5" /><path d="M11 15v-4a7 7 0 0 1 14 0v4M18 21.5V25" /></>,
  documento: <path d="M9 3h13l7 7v21H9ZM22 3v7h7M14 17h11M14 22h11M14 27h6" />,
  galleta: <><path d="M18 4a13 13 0 1 0 13 13 6 6 0 0 1-7-6 6 6 0 0 1-6-7Z" /><circle cx="12" cy="14" r="1.4" fill="currentColor" stroke="none" /><circle cx="14" cy="23" r="1.4" fill="currentColor" stroke="none" /><circle cx="22" cy="24" r="1.4" fill="currentColor" stroke="none" /><circle cx="19" cy="16" r="1.4" fill="currentColor" stroke="none" /></>,
  reloj: <><circle cx="18" cy="17" r="12" /><path d="M18 10v7l5 3" /></>,
  calendario: <><rect x="5" y="7" width="26" height="22" rx="3" /><path d="M5 14h26M12 4v6M24 4v6" /></>,
  tarjeta: <><rect x="3" y="7" width="30" height="20" rx="3.5" /><path d="M3 14h30M8 21h7" /></>,
  correo: <><rect x="3" y="7" width="30" height="20" rx="3" /><path d="m4 10 14 10 14-10" /></>,
  camara: <><path d="M3 12h6l3-4h12l3 4h6v16H3Z" /><circle cx="18" cy="20" r="5" /></>,
  chat: <path d="M4 6h28v18H16l-7 6v-6H4ZM11 12h14M11 17h9" />,
  matraz: <path d="M14 4h8M15 4v9L7 27a2 2 0 0 0 2 3h18a2 2 0 0 0 2-3l-8-14V4M11 22h14" />,
  aviso: <path d="M18 4 33 29H3ZM18 13v8M18 25v.5" />,
  equis: <path d="m10 9 16 16M26 9 10 25" strokeWidth="3.2" />,
  info: <><circle cx="18" cy="17" r="12" /><path d="M18 16v7M18 11v.5" /></>,
  reembolso: <path d="M29 14A12 12 0 0 0 8 10M7 4v7h7M7 20a12 12 0 0 0 21 4M29 30v-7h-7" />,
  pin: <><path d="M18 31S8 22 8 14a10 10 0 0 1 20 0c0 8-10 17-10 17Z" /><circle cx="18" cy="14" r="3.5" /></>,
  cruz: <path d="M14 4h8v10h10v8H22v10h-8V22H4v-8h10Z" />,
  ajustes: <><path d="M5 10h4m7 0h15M5 24h14m7 0h5" /><circle cx="12.5" cy="10" r="3.2" /><circle cx="22.5" cy="24" r="3.2" /></>,
  globo: <><circle cx="18" cy="17" r="12" /><path d="M6 17h24M18 5c-5 5-5 19 0 24M18 5c5 5 5 19 0 24" /></>,
  dolar: <><circle cx="18" cy="17" r="12" /><path d="M22 12h-6a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6h-7M18 8.5V12m0 12v3.5" /></>,
  usuario: <><circle cx="18" cy="11" r="5.5" /><path d="M6 30a12 12 0 0 1 24 0" /></>,
  recibo: <path d="M8 3h20v28l-3.3-2.4L21.3 31 18 28.6 14.7 31l-3.4-2.4L8 31ZM13 11h10M13 17h10M13 23h5" />,
  carrito: <><path d="M3 5h5l3.5 17h16L31 10H9.5" /><circle cx="14" cy="28" r="2" /><circle cx="26" cy="28" r="2" /></>,
  flecha: <path d="M6 17h22M20 8l9 9-9 9" />,
  almacen: <><ellipse cx="18" cy="8" rx="12" ry="4" /><path d="M6 8v18c0 2.2 5.4 4 12 4s12-1.8 12-4V8M6 17c0 2.2 5.4 4 12 4s12-1.8 12-4" /></>,
  navegador: <><rect x="3" y="6" width="30" height="22" rx="3" /><path d="M3 13h30M8 9.5h.5M12 9.5h.5" /></>,
  pestana: <path d="M3 28V10a3 3 0 0 1 3-3h7l3 4h14a3 3 0 0 1 3 3v14Z" />,
  foto: <><rect x="4" y="6" width="28" height="22" rx="3" /><circle cx="12" cy="14" r="2.5" /><path d="m4 25 9-8 6 5 5-4 8 7" /></>,
  estrella: <path d="m18 4 4.2 8.6 9.5 1.3-6.9 6.7 1.7 9.4L18 25.5 9.5 30l1.7-9.4-6.9-6.7 9.5-1.3Z" />,
  enlace: <path d="M15 21a5 5 0 0 0 7 0l5-5a5 5 0 0 0-7-7l-1.5 1.5M21 13a5 5 0 0 0-7 0l-5 5a5 5 0 0 0 7 7l1.5-1.5" />,
  corazon: <path d="M18 30 6 18a7 7 0 0 1 12-8 7 7 0 0 1 12 8Z" />,
  sonido: <path d="M5 13h6l8-6v20l-8-6H5ZM24 12a8 8 0 0 1 0 10M28 8a14 14 0 0 1 0 18" />,
  llave: <><circle cx="11" cy="22" r="6" /><path d="m15.5 17.5 14-14M24 9l4 4M20 13l3 3" /></>,
  idioma: <path d="M4 7h16M12 4v3M7 7c1 6 5 10 11 12M17 7c-1 6-5 10-11 12M20 30l6-15 6 15M22 25h8" />,
};
