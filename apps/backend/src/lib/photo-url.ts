/**
 * F25 · from a stored image reference to a URL that can be printed, or the reason there is none. Pure; no I/O.
 *
 * A reference is a bare bucket key (`products/x/x_00.webp`), or an absolute URL (supplier photos, catalog uploads, the photo
 * of a store frame). Nothing is ever built from an empty or `undefined` base, and nothing from a key that is not one.
 */

export type ImageRefReason = "asset_base_missing" | "bad_image_reference";
export type ImageRef = { url: string; reason: null } | { url: null; reason: ImageRefReason };

const bad: ImageRef = { url: null, reason: "bad_image_reference" };
const noBase: ImageRef = { url: null, reason: "asset_base_missing" };

/** A path segment an unset variable leaves behind: `undefined/key`, `https://host/undefined/key`. */
const unsetSegment = (path: string): boolean => path.split("/").some((s) => s === "undefined" || s === "null");

/** The URL parsed, when it is http(s) with a real host (a name with a dot, an IP, localhost). */
function parsed(value: string): URL | null {
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname.includes(".") || u.hostname === "localhost" ? u : null;
  } catch {
    return null;
  }
}

export function imageRefUrl(value: unknown, base: string): ImageRef {
  if (typeof value !== "string") return bad;
  const v = value.trim();
  if (!v || v === "undefined" || v === "null") return bad;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(v)?.[1]?.toLowerCase();
  if (scheme || v.startsWith("//")) {
    if (scheme && scheme !== "http" && scheme !== "https") return bad;
    const u = parsed(v.startsWith("//") ? `https:${v}` : v);
    if (!u) return /^(https?:)?\/\/(undefined|null)([/:?#]|$)/i.test(v) ? noBase : bad;
    return unsetSegment(u.pathname) ? noBase : { url: u.href, reason: null };
  }
  const key = v.replace(/^\/+/, "");
  if (unsetSegment(key)) return noBase;
  // A path of the panel's own origin (brand logos) is not a key of the bucket.
  if (!key || key.startsWith("brands/") || key.split("/").includes("..")) return bad;
  const root = String(base ?? "").trim().replace(/\/+$/, "");
  const b = parsed(root);
  if (!b || unsetSegment(b.pathname)) return noBase;
  const u = parsed(`${root}/${key.replace(/#/g, "%23").replace(/\?/g, "%3F")}`);
  return u ? { url: u.href, reason: null } : bad;
}
