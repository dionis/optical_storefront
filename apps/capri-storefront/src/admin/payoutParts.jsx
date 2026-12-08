// Dónde se usa: piezas compartidas de los pagos automáticos a afiliadas (F19, 7-dic-2026): estado de un pago (insignia), motivo en palabras llanas,
// la ventana de detalle de UN pago (las compras que cubre) y la de una lista de pagos fallidos. Las usan PayoutsTab.jsx, AffiliateFailedAlert.jsx
// y ReferralDetailPanel.jsx. Solo pinta lo que dio el servidor (importes en centavos → <Money cents>); no calcula ningún pago.
// Regla de exactitud (F12): la ventana de un pago cuadra al centavo (compras − devoluciones = importe) o dice «sin desglose» con su motivo.
// Lee: nada (recibe los pagos ya leídos por adminPayouts.js)
// Escribe: nada
// Usa: adminPayouts.js, detail/StatKpi.jsx, ui/index.js
// Lo usan: PayoutsTab.jsx, AffiliateFailedAlert.jsx, ReferralDetailPanel.jsx
import { Badge, Money } from "./ui/index.js";
import { listSpec } from "./detail/StatKpi.jsx";
import { failKey, readStripeOf } from "./adminPayouts.js";
import { readPref } from "../data/affiliatePayouts.js";
import { money } from "./adminOrders.js";
import { fmtDay } from "./ui/format.js";

const TONE = { paid: "ok", processing: "info", failed: "bad", voided: "neutral", unknown: "warn" };

/** La insignia de un pago. Solo `paid` es verde; un estado que el panel no conoce NUNCA se pinta como pagado. */
export function PayStatus({ t, state, testid }) {
  const key = state === "unknown" ? "adm.f19.status.unknown" : `adm.ref.pstatus.${state}`;
  return <span data-testid={testid} data-state={state}><Badge tone={TONE[state] || "warn"} dot>{t(key)}</Badge></span>;
}

/** El motivo de un fallo en una frase (o nada si no hay). Un código que no se conoce se dice como «desconocido», nunca en crudo. */
export const failText = (t, reason) => (reason ? t(`adm.f19.fail.${failKey(reason)}`) : "");

/** La fecha de un pago: la de cobro si lo hay, si no la del intento, si no la de creación. */
export const payDate = (p, lang) => {
  const iso = p.paidAt || p.failedAt || p.createdAt;
  return iso ? fmtDay(String(iso).slice(0, 10), { lang }) : "—";
};

/**
 * La especificación de `dt.card` de UN pago: la tabla de compras que cubre. Cuadra al centavo (compras − devoluciones = importe) o dice
 * «sin desglose» (el servidor no mandó las compras, o no suman). Una ventana «lite»: no lee nada.
 */
export function payoutSpec({ t, lang, p, id }) {
  const amount = p.cents == null ? null : p.cents / 100;
  const rows = Array.isArray(p.orders) ? [...p.orders] : null;
  const claw = p.clawbackCents ? p.clawbackCents / 100 : 0;
  const lines = rows ? (claw ? [...rows, { id: "clawback", label: t("adm.f19.d.clawback"), date: null, cents: -p.clawbackCents, claw: true }] : rows) : null;
  const first = p.paidAt || p.failedAt || p.createdAt;
  return listSpec({
    id,
    icon: "wallet",
    title: t("adm.f19.d.title", { name: p.name }),
    figure: <Money v={amount} />,
    raw: amount,
    tone: p.status === "failed" ? "neg" : undefined,
    context: [p.name, p.code && `(${p.code})`, first ? fmtDay(String(first).slice(0, 10), { lang }) : null].filter(Boolean).join(" ") + ` · ${t(p.status === "unknown" ? "adm.f19.status.unknown" : `adm.ref.pstatus.${p.status}`)}`,
    how: t("adm.f19.d.how"),
    cols: [
      { key: "o", label: t("adm.f19.d.colOrder"), cell: (r) => <b>{r.label}</b> },
      { key: "d", label: t("adm.f19.d.colDate"), cell: (r) => (r.date ? fmtDay(String(r.date).slice(0, 10), { lang }) : "—") },
      { key: "c", label: t("adm.f19.d.colComm"), align: "r", cell: (r) => <Money v={r.cents == null ? null : r.cents / 100} /> },
    ],
    rows: lines || [],
    figures: lines ? lines.map((r) => (r.cents == null ? null : r.cents / 100)) : [],
    partial: !lines || lines.some((r) => r.cents == null) || amount == null,
    why: !lines ? t("adm.f19.d.noSnap") : t("adm.f19.d.noMatch"),
    rowKey: (r) => r.id,
    listTitle: t("adm.f19.d.list"),
    emptyTitle: t("adm.f19.d.empty"),
  });
}

/** La especificación de la ventana de «Pagos sin realizar»: una fila por pago fallido; su suma es la cifra del aviso. */
export function failedSpec({ t, lang, id, failed }) {
  const total = failed.cents / 100;
  return listSpec({
    id,
    icon: "alert",
    title: t("adm.f19.alert.short"),
    figure: <Money v={total} />,
    raw: total,
    tone: "neg",
    context: t("adm.f19.alert.scope"),
    how: t("adm.f19.alert.how"),
    cols: [
      { key: "n", label: t("adm.f19.col.affiliate"), cell: (r) => <b>{r.name}</b> },
      { key: "r", label: t("adm.f19.col.reason"), cell: (r) => failText(t, r.reason) || t("adm.f19.fail.unknown") },
      { key: "w", label: t("adm.f19.col.date"), cell: (r) => payDate(r, lang) },
      { key: "a", label: t("adm.f19.col.amount"), align: "r", cell: (r) => <Money v={r.cents == null ? null : r.cents / 100} /> },
    ],
    rows: failed.rows,
    figures: failed.rows.map((r) => (r.cents == null ? null : r.cents / 100)),
    count: undefined,
    rowKey: (r) => r.id,
    listTitle: t("adm.f19.alert.list"),
    emptyTitle: t("adm.f19.alert.none"),
    full: undefined,
  });
}

/** La preferencia de cobro de una afiliada en una frase corta («Cada mes, el día 5»); vacío si el servidor no la mandó. */
export function prefText(t, lang, raw) {
  const p = readPref(raw);
  if (!p) return "";
  if (p.schedule === "weekly") return t("adm.f19.pref.weekly", { d: t(`adm.f19.wd.${p.weekday}`) });
  if (p.schedule === "threshold") return t("adm.f19.pref.threshold", { v: p.threshold_cents ? money(p.threshold_cents / 100, "usd", lang) : "—" });
  return t("adm.f19.pref.monthly", { d: p.day });
}

/** Estado de Stripe y preferencia de cobro de una afiliada, como insignias. No pinta nada si el servidor aún no manda esos datos (servidor anterior a F19). */
export function PayBadges({ t, lang, p }) {
  const st = readStripeOf(p);
  const pref = prefText(t, lang, p?.payout_pref);
  if (!st && !pref) return null;
  return (
    <>
      {st && <span data-testid="aff-stripe" data-step={st.step}><Badge tone={st.step === 2 ? "ok" : st.step === 1 ? "warn" : "neutral"} icon="wallet">{t(`adm.f19.aff.stripe.${st.step}`)}</Badge></span>}
      {st?.bankFailed && <span data-testid="aff-bank-failed"><Badge tone="bad" icon="alert">{t("adm.f19.aff.bankFailed")}</Badge></span>}
      {pref && <span data-testid="aff-pref"><Badge tone="neutral" icon="clock">{pref}</Badge></span>}
    </>
  );
}
