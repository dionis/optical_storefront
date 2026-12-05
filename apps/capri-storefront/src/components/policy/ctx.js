// Contexto mínimo del Centro de políticas: las páginas son dueñas de la ventana
// de contacto (FooterInfo) y cualquier enlace «[…](#contact)» de un texto la abre.
import { createContext, useContext } from "react";

export const PolicyCtx = createContext({ openContact: () => {} });
export const usePolicyCtx = () => useContext(PolicyCtx);
