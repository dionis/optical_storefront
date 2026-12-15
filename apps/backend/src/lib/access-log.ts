/**
 * F20 · the panel's access log and the server's error counters.
 *
 *   panelLoginAudit   on `POST /auth/user/emailpass`: after the response left, writes `auth.login_ok` (the person) or
 *                     `auth.login_fail` (the email as typed, lower-cased, ≤ 120) to the audit log and moves the day's
 *                     counters. Best effort: it runs on `finish`, inside try/catch, so it can neither break nor delay a
 *                     sign-in. The password is never read, never stored, never logged.
 *   serverCounters    on every request: counts 5xx (by route group) and 429 (rate limited) per day, nothing else — no body,
 *                     no URL, no IP.
 *
 * The panel signs in only through `/auth/user/emailpass` (its bearer token); Medusa's own dashboard does the same step first,
 * so this one place sees every sign-in. A sign-in that stops at the second factor (`mfa_required`) is not counted as an
 * access until it completes.
 * Three arguments on purpose (tests/middleware-arity.test.ts).
 */
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { recordAudit } from "./audit";
import { bumpCounter } from "./site-telemetry-data";
import { reportTenant } from "./weekly-report/config";

export type RouteGroup = "admin" | "store" | "hooks" | "other";

/** The group a path belongs to; only this leaves the request, never the path. Pure. */
export function groupOf(path: string): RouteGroup {
  const p = String(path ?? "").split("?")[0];
  if (p.startsWith("/admin") || p.startsWith("/auth")) return "admin";
  if (p.startsWith("/store")) return "store";
  if (p.startsWith("/hooks")) return "hooks";
  return "other";
}

/** `actor_id` of a Medusa JWT (decoded, not verified: it is our own response). null when unreadable. Pure. */
export function tokenActorId(token: unknown): string | null {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")) as { actor_id?: unknown };
    return typeof payload.actor_id === "string" && payload.actor_id ? payload.actor_id.slice(0, 80) : null;
  } catch {
    return null;
  }
}

export type LoginOutcome = { kind: "ok"; actorId: string | null } | { kind: "fail" } | { kind: "blocked" } | { kind: "ignore" };

/** What a response of the sign-in route means. Pure. */
export function loginOutcome(status: number, body: unknown): LoginOutcome {
  if (status === 429) return { kind: "blocked" };
  if (status === 401 || status === 400) return { kind: "fail" };
  if (status === 200) {
    const b = (body ?? {}) as { token?: unknown; mfa_required?: unknown };
    if (b.mfa_required) return { kind: "ignore" };
    if (typeof b.token === "string" && b.token) return { kind: "ok", actorId: tokenActorId(b.token) };
  }
  return { kind: "ignore" };
}

/** The email as typed, lower-cased and cut; null when there is none. Pure. */
export function typedEmail(body: unknown): string | null {
  const v = (body as { email?: unknown } | undefined)?.email;
  const s = typeof v === "string" ? v.trim().toLowerCase().slice(0, 120) : "";
  return s || null;
}

export function panelLoginAudit(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction): void {
  try {
    const typed = typedEmail(req.body);
    let captured: unknown;
    const original = res.json.bind(res);
    res.json = ((body?: unknown) => {
      captured = body;
      return original(body as never);
    }) as typeof res.json;
    res.on("finish", () => {
      void (async () => {
        try {
          const out = loginOutcome(res.statusCode, captured);
          const tz = reportTenant().timezone;
          if (out.kind === "ok") {
            await bumpCounter(req.scope, "auth_ok_panel", 1, undefined, tz);
            await recordAudit(req.scope, { actorId: out.actorId, action: "auth.login_ok", entity: "user", entityId: out.actorId });
          } else if (out.kind === "fail") {
            await bumpCounter(req.scope, "auth_fail_panel", 1, undefined, tz);
            await recordAudit(req.scope, { actorId: null, action: "auth.login_fail", entity: "user", after: { email: typed } });
          } else if (out.kind === "blocked") {
            await bumpCounter(req.scope, "auth_blocked_panel", 1, undefined, tz);
          }
        } catch {
          /* the access log never matters more than the access */
        }
      })();
    });
  } catch {
    /* never in the way */
  }
  next();
}

export function serverCounters(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction): void {
  try {
    res.on("finish", () => {
      try {
        const status = res.statusCode;
        if (status < 500 && status !== 429) return;
        const group = groupOf(req.originalUrl ?? req.url ?? "");
        const tz = reportTenant().timezone;
        const key = status === 429 ? "rate_limited" : "http_5xx";
        void bumpCounter(req.scope, key, 1, undefined, tz);
        void bumpCounter(req.scope, `${key}:${group}`, 1, undefined, tz);
      } catch {
        /* never in the way */
      }
    });
  } catch {
    /* never in the way */
  }
  next();
}
