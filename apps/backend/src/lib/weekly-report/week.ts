/**
 * F20 · weeks and days in the TENANT's time zone (config.ts). Pure. A week is Monday 00:00 → Sunday 23:59.
 * Dates are `YYYY-MM-DD` strings; they are added with UTC arithmetic so a daylight-saving change never shifts a day.
 */
export const DAY_MS = 86_400_000;

/** The calendar date of an instant in `tz`. */
export function localDate(d: Date, tz: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}`;
}

/** Weekday (0 = Sunday … 6 = Saturday) and hour (0–23) in `tz`. */
export function localDowHour(d: Date, tz: string): { dow: number; hour: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", hour12: false })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  return { dow: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday), hour: Number(p.hour) % 24 };
}

export const isDateStr = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** The Monday of the week that contains `date`. */
export function mondayOf(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((dow + 6) % 7));
}

export interface WeekRange {
  start: string;
  end: string;
}

export const weekOf = (start: string): WeekRange => ({ start, end: addDays(start, 6) });

/** The week before the one that holds `now`. */
export function previousWeekStart(now: Date, tz: string): string {
  return addDays(mondayOf(localDate(now, tz)), -7);
}

export const daysOf = (w: WeekRange): string[] => Array.from({ length: 7 }, (_, i) => addDays(w.start, i));

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** `2026-12-07` → `7 dic 2026`. */
export function prettyDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** `7 – 13 dic 2026`, or `28 nov – 4 dic 2026`. */
export function weekLabel(w: WeekRange): string {
  const [y1, m1, d1] = w.start.split("-").map(Number);
  const [y2, m2, d2] = w.end.split("-").map(Number);
  if (y1 === y2 && m1 === m2) return `${d1} – ${d2} ${MONTHS[m2 - 1]} ${y2}`;
  if (y1 === y2) return `${d1} ${MONTHS[m1 - 1]} – ${d2} ${MONTHS[m2 - 1]} ${y2}`;
  return `${prettyDate(w.start)} – ${prettyDate(w.end)}`;
}

/** Offset (ms) of `tz` from UTC at the instant `at`. */
export function zoneOffsetMs(at: Date, tz: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(at)
      .map((x) => [x.type, x.value])
  );
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant a local calendar day begins (00:00 in `tz`). */
export function localMidnight(date: string, tz: string): Date {
  const guess = Date.parse(`${date}T00:00:00Z`);
  let t = guess - zoneOffsetMs(new Date(guess), tz);
  t = guess - zoneOffsetMs(new Date(t), tz);
  return new Date(t);
}
