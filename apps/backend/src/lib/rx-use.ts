/**
 * «PARA QUÉ SE HACEN LOS LENTES» — F17 (dueño, 7-dic-2026). Pure; no I/O.
 *
 * With a MULTIFOCAL prescription (an ADD in at least one eye) the customer can ask for lenses only for distance
 * or only for near. The prescription is ALWAYS stored whole, as it was written; what changes, per sale, is
 * `pos_sale.rx_use`:
 *   "full"      (default) the prescription as written: bifocal / progressive lenses.
 *   "distance"  sphere, cylinder and axis for distance; no ADD; single-vision lenses.
 *   "near"      near sphere = sphere + ADD of THAT eye; same cylinder and axis; no ADD; single-vision lenses.
 *
 * `workingRx(rx, use)` is the «graduación a fabricar»: what the lab cuts and what the ticket prints. It is
 * calculated on every read, never stored. The panel has a twin (apps/capri-storefront/src/admin/pos/rxUse.js)
 * and BOTH are tested against the same cases (tests/fixtures/rx-use-cases.json and
 * src/admin/pos/rx-use-cases.json: identical files, checked by scripts/check-rx-use-cases.mjs).
 *
 * Rules (owner's request, SPEC-F17):
 *  - The prescription's validation is NOT relaxed: the whole prescription is validated as a multifocal.
 *  - A use other than "full" on a prescription with no ADD (single vision) is normalised to "full" (not an error)
 *    — except "near", which asks for an ADD that is not there: `rx_use_near_needs_add`.
 *  - An unknown value is `invalid_rx_use` (400).
 *  - With the store's switch off (`pos_setting.rx_use.enabled = false`) the server forces "full".
 */

export const RX_USES = ["full", "distance", "near"] as const;
export type RxUse = (typeof RX_USES)[number];
export const DEFAULT_RX_USE: RxUse = "full";

/** The store's setting (pos_setting.rx_use): the switch and the use a multifocal sale starts with. */
export interface RxUseSetting {
  enabled: boolean;
  default: RxUse;
}
export const DEFAULT_RX_USE_SETTING: RxUseSetting = { enabled: true, default: "full" };

export const isRxUse = (v: unknown): v is RxUse => typeof v === "string" && (RX_USES as readonly string[]).includes(v);

/** The setting as stored (or absent) → a clean one. Unknown or broken values fall back to the defaults. */
export function normalizeRxUseSetting(raw: unknown): RxUseSetting {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : DEFAULT_RX_USE_SETTING.enabled,
    default: isRxUse(r.default) ? r.default : DEFAULT_RX_USE_SETTING.default,
  };
}

/** The owner's edit of the setting: the reason it is refused, or null. */
export function rxUseSettingDenied(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "bad_rx_use_setting";
  const r = raw as Record<string, unknown>;
  if (r.enabled !== undefined && typeof r.enabled !== "boolean") return "bad_rx_use_setting";
  if (r.default !== undefined && !isRxUse(r.default)) return "bad_rx_use_setting";
  return null;
}

interface EyeLike {
  sph?: unknown;
  cyl?: unknown;
  axis?: unknown;
  add?: unknown;
  prism?: unknown;
  base?: unknown;
}
/** A prescription as the till sends it or the database holds it: numbers, numeric strings or null. */
export interface RxLike {
  od?: EyeLike | null;
  os?: EyeLike | null;
  pd?: unknown;
  pd_od?: unknown;
  pd_os?: unknown;
  /** Near PD, when the prescription carries it (no form captures it yet). */
  pd_near_od?: unknown;
  pd_near_os?: unknown;
  seg_height?: unknown;
}

/** A number, or null when the value is empty or not numeric ("+2.50" counts). */
const nn = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const x = Number(String(v).replace(/^\+/, ""));
  return Number.isFinite(x) ? x : null;
};
const r2 = (x: number): number => Math.round(x * 100) / 100;

/** The ADD of an eye when it is a real one (> 0), else null. */
const addOf = (e: EyeLike | null | undefined): number | null => {
  const a = nn(e?.add);
  return a !== null && a > 0 ? a : null;
};

/** True when the prescription is multifocal: an ADD above zero in at least one eye. */
export const isMultifocalRx = (rx: RxLike | null | undefined): boolean => addOf(rx?.od) !== null || addOf(rx?.os) !== null;

export interface WorkingEye {
  sph: number | null;
  cyl: number | null;
  axis: number | null;
  add: number | null;
  prism: number | null;
  base: string | null;
}

export interface WorkingRx {
  /** The use this was calculated for. */
  use: RxUse;
  od: WorkingEye;
  os: WorkingEye;
  pd: number | null;
  pd_od: number | null;
  pd_os: number | null;
  seg_height: number | null;
  /** "far_pd_for_near": only the distance PD is known; the ticket says to adjust it for near. */
  pd_note: "far_pd_for_near" | null;
  /** "near_needs_add": `near` was asked for a prescription with no ADD at all (invalid). */
  error: "near_needs_add" | null;
}

const eyeOf = (e: EyeLike | null | undefined, use: RxUse): WorkingEye => {
  const sph = nn(e?.sph);
  const add = addOf(e);
  const base = { cyl: nn(e?.cyl), axis: nn(e?.axis), prism: nn(e?.prism), base: typeof e?.base === "string" && e.base ? e.base : null };
  if (use === "full") return { sph, ...base, add: nn(e?.add) };
  // Distance and near are single-vision: the ADD is gone from the working prescription.
  if (use === "near" && sph !== null) return { sph: r2(sph + (add ?? 0)), ...base, add: null };
  return { sph, ...base, add: null };
};

/**
 * The prescription to MAKE for a use. `full` is the prescription as written (numbers normalised); `distance`
 * drops the ADD and the fitting height; `near` adds each eye's own ADD to its sphere (−2.00 +2.50 → +0.50;
 * an eye with no ADD keeps its sphere). PD for near: the near PD when the prescription has it; otherwise the
 * distance PD stays and `pd_note` says it must be adjusted (no figure is invented).
 */
export function workingRx(rx: RxLike | null | undefined, use: RxUse = "full"): WorkingRx {
  const u: RxUse = isRxUse(use) ? use : "full";
  const od = eyeOf(rx?.od, u);
  const os = eyeOf(rx?.os, u);
  let pd = nn(rx?.pd);
  let pd_od = nn(rx?.pd_od);
  let pd_os = nn(rx?.pd_os);
  let pd_note: WorkingRx["pd_note"] = null;
  if (u === "near") {
    const nearOd = nn(rx?.pd_near_od);
    const nearOs = nn(rx?.pd_near_os);
    if (nearOd !== null || nearOs !== null) {
      pd_od = nearOd ?? pd_od;
      pd_os = nearOs ?? pd_os;
      pd = pd_od !== null && pd_os !== null ? r2(pd_od + pd_os) : null;
    } else if (pd !== null || pd_od !== null || pd_os !== null) {
      pd_note = "far_pd_for_near";
    }
  }
  return {
    use: u,
    od,
    os,
    pd,
    pd_od,
    pd_os,
    seg_height: u === "full" ? nn(rx?.seg_height) : null,
    pd_note,
    error: u === "near" && !isMultifocalRx(rx) ? "near_needs_add" : null,
  };
}

export type RxUseProblem = "invalid_rx_use" | "rx_use_near_needs_add";

/**
 * What a sale's `rx_use` really is, given what the till sent, the prescription and the store's setting.
 *  - absent / null → the store's default when it is on and the prescription is multifocal, else "full";
 *  - unknown value → `invalid_rx_use`;
 *  - switch off, no prescription, or single vision → "full" (normalised, not an error);
 *  - "near" with a single-vision prescription → `rx_use_near_needs_add`.
 */
export function resolveRxUse(raw: unknown, rx: RxLike | null | undefined, setting: RxUseSetting = DEFAULT_RX_USE_SETTING): { use: RxUse } | { reason: RxUseProblem } {
  if (raw !== undefined && raw !== null && !isRxUse(raw)) return { reason: "invalid_rx_use" };
  const multi = isMultifocalRx(rx);
  if (raw === "near" && rx && !multi && setting.enabled) return { reason: "rx_use_near_needs_add" };
  if (!setting.enabled || !rx || !multi) return { use: "full" };
  return { use: isRxUse(raw) ? raw : setting.default };
}

/** The lens-design category a prescription is bought as: multifocal only with `full`; else single vision. */
export const effectiveRxType = (rx: RxLike | null | undefined, use: RxUse): "multifocal" | "sv" => (isMultifocalRx(rx) && use === "full" ? "multifocal" : "sv");
