/**
 * F25 · «Montura del cliente»: the disclaimer printed on every document of a sale with a frame the customer brought, and read to
 * them at the till. The store's text is `pos_setting.own_frame_notice` = `{ text: { es, en } }` (null = the default below).
 * Pure; no I/O.
 */

export const OWN_FRAME_NOTICE_MAX = 500;

export interface OwnFrameNotice {
  text: { es: string; en: string };
}

export const DEFAULT_OWN_FRAME_NOTICE: OwnFrameNotice = {
  text: {
    es: "Montura del cliente: nuestro equipo es profesional y trabaja con el mayor cuidado; normalmente no ocurre ningún problema, pero puede pasar, sobre todo con monturas usadas. La óptica no asume responsabilidad material por la montura que trae el cliente, ni por roturas, defectos o daños que ya tenga o que se produzcan durante el montaje.",
    en: "Customer's own frame: our team is professional and works with the greatest care; problems are rare, but they can happen, especially with used frames. The store assumes no material liability for the frame the customer brings, or for breakage, defects or damage it already has or that occurs during mounting.",
  },
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const valid = (v: unknown): v is string => typeof v === "string" && Boolean(v.trim()) && v.length <= OWN_FRAME_NOTICE_MAX;

/** The setting as stored (or absent) → a clean one. */
export function normalizeOwnFrameNotice(raw: unknown): OwnFrameNotice {
  const t = obj(obj(raw).text);
  const d = DEFAULT_OWN_FRAME_NOTICE.text;
  return { text: { es: valid(t.es) ? t.es : d.es, en: valid(t.en) ? t.en : d.en } };
}

/** The owner's edit: `bad_own_frame_notice` or null. Only what is sent is checked. */
export function ownFrameNoticeDenied(raw: unknown): "bad_own_frame_notice" | null {
  const bad = "bad_own_frame_notice";
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad;
  const text = (raw as Record<string, unknown>).text;
  if (text === undefined) return null;
  if (!text || typeof text !== "object" || Array.isArray(text)) return bad;
  for (const k of ["es", "en"] as const) {
    const v = (text as Record<string, unknown>)[k];
    if (v !== undefined && !valid(v)) return bad;
  }
  return null;
}
