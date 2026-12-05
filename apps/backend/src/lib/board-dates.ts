import { zonedInstant } from "./sale-date";
import { tenant } from "./tenant";

/**
 * Accept a plain `YYYY-MM-DD` and widen it to cover the whole day OF THE STORE.
 *
 * The owner picks a day, not an instant. Passing the bare date through would
 * make `to=2026-03-10` mean "up to midnight", silently dropping every order
 * placed during that day — the single most confusing thing a date filter can do.
 *
 * The day is the store's calendar day (`tenant().timezone`, America/Chicago),
 * the same one `sale_fact.sold_date_local`, the cash report and the statement
 * cut on — NOT the server's (UTC): a sale made at 7 pm in Texas belongs to that
 * day, although UTC already calls it the next one (T11). `start` is the day's
 * first instant and `end` its last millisecond (the instant before the next
 * local midnight, so a daylight-saving day of 23 or 25 hours is still whole).
 * A value that already carries a time is an instant and is taken as written.
 *
 * Returns `null` when absent and `false` for input that is present but
 * unparseable, so the caller can reject rather than quietly ignore it. Shared
 * by the order board, the seller stats, the POS sales list and the cost summary
 * so all of them read a date range the same way.
 */
export function parseBoardDate(value: string | undefined, edge: "start" | "end", timeZone: string = tenant().timezone): string | null | false {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    // A real calendar day (2026-02-30 is not one).
    const [y, m, d] = value.split("-").map(Number);
    const probe = new Date(Date.UTC(y, m - 1, d));
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return false;
    if (edge === "start") return zonedInstant(value, "00:00", timeZone).toISOString();
    const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
    return new Date(zonedInstant(next, "00:00", timeZone).getTime() - 1).toISOString();
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  return date.toISOString();
}
