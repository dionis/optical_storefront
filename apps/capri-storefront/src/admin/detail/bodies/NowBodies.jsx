// ─────────────────────────────────────────────────────────────────────────────
// detail/bodies/NowBodies.jsx — las listas EXACTAS de las seis casillas de «Ahora mismo» (F13 + ruta del servidor F14).
//
// Qué es: el cuerpo de la ventana de En laboratorio, Por entregar, Atrasados, Dinero en la calle, Por aprobar y Cajas abiertas.
// Las filas salen de GET /admin/pos/start-map/detail?kind=…&store=…&limit=&offset= (servidor F14): `count` y `amount_cents` son del
// conjunto COMPLETO y salen de la misma función que la cifra de la franja (lib/start-map.ts nowSetsOf/nowFigureOf), así que la
// fila Total es la cifra de la casilla. Reglas:
//   · se COMPRUEBA igualmente `count` (y `amount_cents` en Atrasados y Dinero en la calle) contra la cifra que ya pinta la
//     tarjeta; si no coincide no se pinta la lista (DetailNoExact);
//   · `partial: true` (el servidor leyó solo una parte) → aviso de lista parcial y SIN fila Total;
//   · respuesta 404 (servidor aún sin la ruta) → «sin desglose»: cifra + cómo se calcula + pantalla completa, sin error;
//   · lista paginada de 50 en 50 (Anterior / Siguiente); el Total es siempre el del conjunto completo, no el de la página;
//   · datos de personas (pacientes): la ruta es MEMORY_ONLY (adminCache).
// Convención de `amount_cents`: lab y por entregar = valor total (el «por cobrar» va en `balance_cents`); atrasados y dinero en la
// calle = saldo; por aprobar = descuento pedido; cajas = efectivo esperado ahora.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F13 · 6-dic-2026) ──
// Lee: GET /admin/pos/start-map/detail (useAdminQuery, solo al abrir la ventana)
// Usa: StageBar.jsx, ui/index.js, i18n/LanguageContext.jsx
// Lo usan: detail/registry.jsx (carga perezosa) y StoreStatus.jsx (por BODY)
import { useState } from "react";
import { useLang } from "../../../i18n/LanguageContext.jsx";
import { stageLabel } from "../../StageBar.jsx";
import { DetailBlock, DetailNoExact, DetailTable, ErrorState, Money, Skeleton, exactly, fmtDay, tPlural, useAdminQuery } from "../../ui/index.js";

const PAGE = 50;
const cents = (v) => (Number(v) || 0) / 100;
const KIND = { inLab: "lab", toDeliver: "to_deliver", overdue: "overdue", onStreet: "street", toApprove: "approvals", openTills: "open_tills" };
const TITLE = { lab: "adm.d.now.orders", to_deliver: "adm.d.now.orders", overdue: "adm.d.now.overdue", street: "adm.d.now.owing", approvals: "adm.d.now.approvals", open_tills: "adm.d.now.tills" };
const EMPTY = { lab: "adm.d.now.noOrders", to_deliver: "adm.d.now.noOrders", overdue: "adm.d.now.noBalances", street: "adm.d.now.noBalances", approvals: "adm.d.now.noApprovals", open_tills: "adm.d.now.noTills" };
const UNIT = { lab: "adm.d.unit.sales", to_deliver: "adm.d.unit.sales", overdue: "adm.d.unit.sales", street: "adm.d.unit.sales", approvals: "adm.d.unit.requests", open_tills: "adm.d.unit.tills" };

/** Lo que la tarjeta dice de cada casilla: { count, cents } (cents solo donde la cifra de la tarjeta es un importe). */
function expectOf(kind, p) {
  if (!p) return null;
  if (kind === "lab") return { count: p.in_lab?.count };
  if (kind === "to_deliver") return { count: p.to_deliver?.count };
  if (kind === "overdue") return { count: p.overdue_balances?.count, cents: p.overdue_balances?.cents };
  if (kind === "street") return { count: p.on_street?.count, cents: p.on_street?.cents };
  if (kind === "approvals") return { count: p.approvals };
  return { count: p.open_tills };
}

/**
 * La lista exacta de una casilla. `expect` ({count, cents}) sustituye a la cifra de «Ahora mismo» cuando otra pantalla (Estado de
 * tienda) reutiliza la ventana con su propia cifra.
 */
export function NowDetailBody({ ex, kind, expect = null }) {
  const { t, lang } = useLang();
  const [offset, setOffset] = useState(0);
  const store = ex.sf.isWeb ? "web" : ex.sf.isAll ? "all" : ex.storeId;
  const q = useAdminQuery("/admin/pos/start-map/detail", { params: { kind, store, limit: PAGE, offset }, ttl: 30_000, fresh: true });
  const want = expect || expectOf(kind, ex.nowData?.pending);
  const codeOf = (id, code) => code || ex.sf.stores.find((s) => s.id === id)?.code || "—";
  if (q.status === "error" && !q.data) {
    // Servidor sin la ruta (aún no desplegada): se vuelve a «sin desglose», sin error en pantalla.
    if (q.error?.status === 404) return <DetailNoExact onFull={ex.fullOpen} hint={t("adm.d.now.noRoute")} />;
    return <ErrorState error={q.error} onRetry={q.retry || q.refresh} compact />;
  }
  const d = q.data;
  if (!d) return <Skeleton kind="row" rows={5} />;
  const fullCount = Number(d.count) || 0;
  const ok = want && want.count != null && exactly([fullCount], want.count).ok && (want.cents == null || exactly([cents(d.amount_cents)], cents(want.cents)).ok);
  if (!ok) return <DetailNoExact onFull={ex.fullOpen} hint={t("adm.d.now.mismatch")} />;
  const rows = d.rows || [];
  const money = (c) => <Money v={cents(c)} />;
  const when = (iso) => (iso ? new Date(iso).toLocaleString(lang === "en" ? "en-US" : "es-US", { dateStyle: "short", timeStyle: "short", timeZone: "America/Chicago" }) : "—");
  const sale = (r) => <b>{r.number || (r.display_id ? `#${r.display_id}` : r.order_id)}</b>;
  const SALE = [
    { key: "n", label: t("adm.d.col.sale"), cell: sale },
    { key: "s", label: t("adm.d.col.store"), cell: (r) => <b>{codeOf(r.store_id, r.store_code)}</b> },
    { key: "p", label: t("adm.d.col.patient"), cell: (r) => r.patient_name || "—" },
  ];
  const COLS = {
    lab: [...SALE, { key: "g", label: t("adm.ex.stg.col"), cell: (r) => stageLabel(r.stage, t) }, { key: "i", label: t("adm.d.col.days"), align: "r", cell: (r) => r.days_in_stage ?? "—" },
      { key: "m", label: t("adm.d.col.promised"), cell: (r) => (r.promised_on ? fmtDay(r.promised_on, { lang }) : "—") }, { key: "v", label: t("adm.d.col.value"), align: "r", cell: (r) => money(r.total_cents) }],
    overdue: [...SALE, { key: "m", label: t("adm.d.col.promised"), cell: (r) => (r.promised_on ? fmtDay(r.promised_on, { lang }) : "—") }, { key: "o", label: t("adm.d.col.overdueDays"), align: "r", cell: (r) => r.days_overdue ?? "—" },
      { key: "b", label: t("adm.ex.kpi.balance"), align: "r", cell: (r) => money(r.balance_cents) }],
    approvals: [{ key: "s", label: t("adm.d.col.store"), cell: (r) => <b>{codeOf(r.store_id, r.store_code)}</b> }, { key: "w", label: t("adm.d.col.requestedBy"), cell: (r) => r.requested_by_name || "—" },
      { key: "p", label: t("adm.d.col.discount"), cell: (r) => `${r.discount_pct}%` }, { key: "t", label: t("adm.d.col.total"), align: "r", cell: (r) => money(r.total_cents) },
      { key: "a", label: t("adm.d.col.waived"), align: "r", cell: (r) => money(r.amount_cents) }, { key: "d", label: t("adm.d.col.date"), cell: (r) => when(r.created_at) }],
    open_tills: [{ key: "s", label: t("adm.d.col.store"), cell: (r) => <b>{codeOf(r.store_id, r.store_code)}</b> }, { key: "o", label: t("adm.d.col.opened"), cell: (r) => when(r.opened_at) },
      { key: "w", label: t("adm.d.col.by"), cell: (r) => r.opened_by_name || "—" }, { key: "f", label: t("adm.d.col.float"), align: "r", cell: (r) => money(r.opening_cents) },
      { key: "e", label: t("adm.d.col.expected"), align: "r", cell: (r) => money(r.expected_cents) }],
  };
  COLS.to_deliver = COLS.lab; COLS.street = COLS.overdue.filter((c) => c.key !== "o");
  const partial = Boolean(d.partial);
  const unit = tPlural(t, UNIT[kind], fullCount);
  // Total del conjunto completo (nunca el de la página): n.º y importe; con lista parcial no se promete nada.
  const total = partial ? undefined : { inline: true, value: <>{unit} · {money(d.amount_cents)}</> };
  const last = offset + rows.length;
  return (
    <DetailBlock title={t(TITLE[kind])}>
      {partial && <p className="ux-dpartial" role="status" data-testid="dm-partial">{t("adm.d.now.partial")}</p>}
      <DetailTable cols={COLS[kind]} rows={rows} rowKey={(r, i) => r.id || r.sale_id || r.order_id || i} emptyTitle={t(EMPTY[kind])} total={total} />
      {fullCount > PAGE && (
        <div className="ux-dpager adm-noprint" data-testid="dm-pager">
          <button type="button" className="ux-btn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>{t("adm.d.pg.prev")}</button>
          <span aria-live="polite">{t("adm.d.pg.range", { from: offset + 1, to: last, n: fullCount })}</span>
          <button type="button" className="ux-btn" disabled={last >= fullCount} onClick={() => setOffset(offset + PAGE)}>{t("adm.d.pg.next")}</button>
        </div>
      )}
    </DetailBlock>
  );
}

/** Las seis casillas de la franja y las de Estado de tienda, con los nombres de siempre (el registro y las pantallas no cambian). */
export const NowBoardBody = ({ ex, bucket }) => <NowDetailBody ex={ex} kind={bucket === "toDeliver" ? "to_deliver" : "lab"} />;
export const NowBalancesBody = ({ ex, overdue = false, expectCents = null, expectCount = null }) => (
  <NowDetailBody ex={ex} kind={overdue ? "overdue" : "street"} expect={expectCents != null ? { count: expectCount, cents: expectCents } : null} />
);
export const NowApprovalsBody = ({ ex, expectCount = null }) => <NowDetailBody ex={ex} kind="approvals" expect={expectCount != null ? { count: expectCount } : null} />;
export const NowTillsBody = ({ ex }) => <NowDetailBody ex={ex} kind="open_tills" />;
export { KIND };
