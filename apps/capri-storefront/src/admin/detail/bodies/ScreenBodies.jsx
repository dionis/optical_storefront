// ─────────────────────────────────────────────────────────────────────────────
// detail/bodies/ScreenBodies.jsx — cuerpos de ventana propios de cada pantalla, cuando su cifra no es una del registro (F13).
//
// Qué es: pequeños cuerpos para tarjetas cuya cifra no existe en el Ejecutivo y se desglosa con datos que la propia pantalla YA
// leyó o con una lectura existente. Todos cumplen la regla de exactitud: Total = cifra de la tarjeta, al centavo (o al número);
// si no cuadra, aviso estándar (DetailNoExact), nunca una lista aproximada.
//   · ReadyBody → «Listos para entregar» de Estado de tienda: las ventas del propio estado (pending.ready).
// Cada pantalla los declara en su `dt.card({ Body, bodyProps })` (detail/DetailHost.jsx).
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F13 · 6-dic-2026) ──
// Usa: ui/index.js, i18n/LanguageContext.jsx
// Lee: (nada propio) los datos que la pantalla pasa en `bodyProps`
// Lo usan: StoreStatus.jsx (carga perezosa)
import { useLang } from "../../../i18n/LanguageContext.jsx";
import { stageLabel } from "../../StageBar.jsx";
import { DetailBlock, DetailNoExact, DetailTable, Money, exactly, tPlural } from "../../ui/index.js";

/** Ventas listas para entregar de la tienda (las que ya volvieron del laboratorio): su número es la cifra de la tarjeta. */
export function ReadyBody({ ex, rows, expectCount }) {
  const { t } = useLang();
  if (!Array.isArray(rows) || !exactly([rows.length], expectCount).ok) return <DetailNoExact onFull={ex.fullOpen} hint={t("adm.d.now.mismatch")} />;
  const cols = [
    { key: "n", label: t("adm.d.col.sale"), cell: (r) => <b>{r.number}</b> },
    { key: "s", label: t("adm.ex.stg.col"), cell: (r) => stageLabel(r.stage, t) },
    { key: "v", label: t("adm.d.col.seller"), cell: (r) => r.seller_code || "—" },
    { key: "b", label: t("adm.ex.kpi.balance"), align: "r", cell: (r) => <Money v={r.balance} /> },
  ];
  return (
    <DetailBlock title={t("adm.d.ready.title")}>
      <DetailTable cols={cols} rows={rows} rowKey={(r) => r.id} emptyTitle={t("adm.d.ready.none")} total={{ inline: true, value: tPlural(t, "adm.d.unit.sales", rows.length) }} />
    </DetailBlock>
  );
}
