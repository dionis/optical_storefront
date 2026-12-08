// Dónde se usa: pestaña «Cobros pendientes» de /admin (todos los roles) y,
// embebida, en «Mi panel» del vendedor. Las ventas con saldo por cobrar de las
// tiendas de quien mira (GET /admin/pos/sales?pending=1): dueño y superadmin
// con el filtro global de tienda; supervisor y encargado, sus tiendas; el
// vendedor, su tienda — las suyas y las de sus compañeros, que para él llegan
// reducidas a lo necesario para cobrar (`limited`, regla del dueño). Cada fila
// cobra en línea (POST /admin/pos/sales/:id/payments); el servidor calcula.
//
// La tabla es DataTable.jsx (regla del dueño: todas las columnas, y «Columnas»
// para elegir cuáles ver): nº, fecha, tienda, cliente, teléfono, vendedor,
// marca / modelo, total, cobrado, saldo, días de atraso y la acción Cobrar.
// Cliente, teléfono, marca y modelo vienen en la propia venta (el servidor los
// lee de las tablas de origen), así que esta pantalla no hace una segunda
// llamada a la analítica: no muestra costo ni ganancia y no los necesita. Las
// filas `limited` (de un compañero, solo para cobrar) traen únicamente cliente
// y teléfono, nunca la montura.
//
// F5 (6-dic-2026): migrada a src/admin/ui — PageHeader, KpiRow, Section, DataTable en tarjeta móvil de 3 niveles
// (cliente · saldo · nº/atraso/Cobrar), Badge de atraso, Skeleton/ErrorState y useAdminQuery con `fresh`: los cobros
// NO se sirven de la caché (regla T20). «Cobrar» sigue siendo la acción principal de cada fila y llama igual:
// collectPayment(id, [{ method_code, amount, details }]).
//
// Props:
//   me          GET /admin/team/me (filtro de tienda y rol)
//   openSale(id)  abre la ficha de la venta (el número es un botón cuando se da)
//   embedded    sin cabecera de sección (dentro de «Mi panel»)
//   params      filtros que llegan de otra pantalla (go("pendingbalances", params)), todos opcionales:
//     q        texto libre: nº de venta, cliente o teléfono (sin acentos ni mayúsculas)
//     overdue  "1" | true → solo con más de 7 días de atraso; un número → más de esos días
//     stage    "delivered" | "undelivered" → por si la venta ya se entregó (las filas `limited` no lo saben y no se filtran)
//     seller   código de vendedor (va al servidor cuando el rol puede filtrar por vendedor; el vendedor solo ve lo suyo)
// F13b (6-dic-2026): las tres tarjetas de arriba se abren en la ventana de detalle estándar (detail/DetailHost.jsx, `lite`): la lista de
// ventas que las compone (las MISMAS filas de la tabla, con sus filtros) y su Total = la cifra de la tarjeta. Sin pantalla completa: ya estás en ella.
// ── Mapa del módulo (FD · 6-dic-2026 · F11) ──
// F11: «Cobrar» abre un panel lateral (`Drawer`) con «Confirmar cobro» fijo al pie, en vez de una fila bajo la venta; la escritura es la misma.
// Pantalla: pestaña `pendingbalances` (Cobros pendientes) · grupo Mi trabajo · todos los roles
// Lee: GET /admin/pos/context, /admin/pos/sales (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Escribe: POST /admin/pos/sales/:id/payments (toda escritura invalida la caché por prefijo)
// Usa: DataTable.jsx, PosSales.jsx, StoreFilter.jsx, adminOrders.js, icons.jsx, lateness.js, posApi.js, ui.jsx,
//      ui/dates.js y 4 más
// Estilos: roles.css, screens.css
// Lo usan: AdminDashboard.jsx, MySales.jsx
import { useEffect, useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import { money, shortDate } from "./adminOrders.js";
import { collectPayment, methodName, posContext } from "./posApi.js";
import DataTable, { tableSpecFrom } from "./DataTable.jsx";
import { useColumns } from "./useColumns.js";
import { mergeSaleDetails } from "./PosSales.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { ExportMenu } from "./ui.jsx";
import { Badge, Drawer, ErrorState, KpiRow, Money, PageHeader, Section, useAdminQuery } from "./ui/index.js";
import { BODY } from "./detail/registry.jsx";
import { useDetail } from "./detail/DetailHost.jsx";
import { daysOverdue } from "./lateness.js";
import "./screens.css";
import "./roles.css";
import { ymdIn } from "./ui/dates.js";

/** Días transcurridos desde la fecha prometida (o, sin ella, desde la venta); vive en lateness.js (también la usa Pedidos y etapas). */
export { daysOverdue };
const OVERDUE_DAYS = 7;
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Formulario de cobro de una venta: forma de pago de la tienda, importe (el saldo por defecto) y referencia.
 * F11: va en un `Drawer` (maestro–detalle) en vez de abrirse como una fila bajo la venta, así «Confirmar cobro» queda fijo al pie del
 * panel, a la vista aunque la venta esté al final de la lista. Mismos campos y la misma escritura (`collectPayment`).
 */
function CollectDrawer({ sale, ctx, onDone, onCancel }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const store = ctx.stores.find((x) => x.id === sale.establishment_id);
  const methods = ctx.payment_methods.filter((m) => (!store || store.payment_methods.includes(m.code)) && !(m.kind === "insurance" || m.receivable));
  const [pay, setPay] = useState({ method_code: methods.length === 1 ? methods[0].code : "", amount: String(sale.balance), details: {} });
  const [busy, setBusy] = useState(false);
  const meth = methods.find((m) => m.code === pay.method_code);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await collectPayment(sale.id, [{ method_code: pay.method_code, amount: pay.amount, details: pay.details }]);
      toast({ tone: "success", title: t("adm.pb.collected", { n: sale.number }) });
      onDone(r.sale);
    } catch (e) {
      toast({ tone: "error", title: t(e.message) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Drawer open onClose={busy ? () => {} : onCancel} title={t("adm.pb.collect")} subtitle={`${sale.number} · ${sale.customer || ""} · ${money(sale.balance, "usd", lang)}`} width={460}
      footer={(
        <>
          <button type="button" className="ux-btn" disabled={busy} onClick={onCancel}>{t("adm.pb.cancel")}</button>
          <button type="button" className="ux-btn primary" disabled={busy || !pay.method_code || !Number(pay.amount)} onClick={submit}><Icon name="hand" size={14} /> {t("adm.pb.confirm")}</button>
        </>
      )}>
      <div className="pos-pay pb-form-drawer adm-noprint">
        <select value={pay.method_code} onChange={(e) => setPay({ method_code: e.target.value, amount: pay.amount, details: {} })} aria-label={t("adm.pos.pay.method")} title={t("adm.pos.pay.method")}>
          <option value="">{t("adm.pos.pay.method")}</option>
          {methods.map((x) => <option key={x.code} value={x.code}>{methodName(x, t, lang)}</option>)}
        </select>
        <input inputMode="decimal" value={pay.amount} onChange={(e) => setPay((p) => ({ ...p, amount: e.target.value.replace(/[^\d.]/g, "") }))} placeholder={t("adm.pos.pay.amount")} aria-label={t("adm.pos.pay.amount")} />
        <button type="button" className="btn-xs" onClick={() => setPay((p) => ({ ...p, amount: String(sale.balance) }))}>{t("adm.pos.pay.rest")}</button>
        {meth?.reference_fields?.map((f) => (
          <input key={f.key} value={pay.details[f.key] || ""} onChange={(e) => setPay((p) => ({ ...p, details: { ...p.details, [f.key]: e.target.value } }))}
            placeholder={`${meth.builtin ? t(`adm.pos.ref.${f.key}`) : (lang === "en" && f.label_en) || f.label || f.key}${f.required ? " *" : ""}`}
            aria-label={meth.builtin ? t(`adm.pos.ref.${f.key}`) : f.label || f.key} />
        ))}
      </div>
    </Drawer>
  );
}

/** `params` → lo que se aplica en el navegador (q, overdue, stage) y lo que va al servidor (seller). */
export function pendingFilters(params) {
  const p = params || {};
  const q = norm(p.q || "").trim();
  const overdue = p.overdue === true || p.overdue === "1" || p.overdue === 1 ? OVERDUE_DAYS : Number(p.overdue) > 0 ? Number(p.overdue) : null;
  const stage = p.stage === "delivered" || p.stage === "undelivered" ? p.stage : null;
  const seller = typeof p.seller === "string" && p.seller.trim() ? p.seller.trim() : "";
  return { q, overdue, stage, seller };
}

/**
 * Pantalla de pestaña `pendingbalances` (Cobros pendientes). Props: me, openSale, embedded, params. El
 * contexto, los datos y las reglas están en la cabecera de este archivo.
 */
export default function PendingBalances({ me, openSale, embedded = false, params }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const [ctx, setCtx] = useState(null);
  const [openId, setOpenId] = useState(null);
  const isAdmin = !me || me.is_admin !== false;
  const seller = me?.role === "seller";
  const { storeId, isAll, isWeb } = useStoreFilter(me);
  const store = isAll || isWeb ? "" : storeId;
  const m = (v) => money(v, "usd", lang);
  const dt = useDetail({ me });
  const filters = useMemo(() => pendingFilters(params), [params?.q, params?.overdue, params?.stage, params?.seller]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { posContext().then(setCtx).catch((e) => toast({ tone: "error", title: t(e.message) })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Un vendedor nunca filtra por otro vendedor (el servidor lo ignora); los demás roles sí.
  const q = useAdminQuery("/admin/pos/sales", { params: { pending: 1, store, limit: 200, seller: seller ? "" : filters.seller }, fresh: true });
  const sales = q.data?.sales || [];
  const noData = q.loading || q.status === "error" || !q.data; // sin respuesta: ni ceros ni «sin cobros»

  const storeCode = (id) => ctx?.stores.find((x) => x.id === id)?.code || "";
  const rows = useMemo(() => sales
    .filter((s) => s.balance > 0)
    .map((s) => ({ ...mergeSaleDetails(s), days: daysOverdue(s), store_code: storeCode(s.establishment_id) }))
    .filter((r) => {
      if (filters.overdue != null && !(r.days > filters.overdue)) return false;
      if (filters.stage && !r.limited && (filters.stage === "delivered") !== Boolean(r.delivered_at)) return false;
      if (filters.q) {
        const hay = norm([r.number, r.customer, r.customer_phone, r.seller_code, r.frame_brand, r.frame_model].filter(Boolean).join(" "));
        if (!hay.includes(filters.q)) return false;
      }
      return true;
    }), [sales, filters, ctx]); // eslint-disable-line react-hooks/exhaustive-deps
  const collecting = ctx && openId ? rows.find((r) => r.id === openId) || null : null; // F11: la venta que se está cobrando (panel lateral)
  const totals = useMemo(() => ({
    count: rows.length,
    total: Math.round(rows.reduce((a, r) => a + (Number(r.total) || 0), 0) * 100) / 100,
    paid: Math.round(rows.reduce((a, r) => a + (Number(r.paid) || 0), 0) * 100) / 100,
    balance: Math.round(rows.reduce((a, r) => a + r.balance, 0) * 100) / 100,
    late: rows.filter((r) => r.days > OVERDUE_DAYS).length,
  }), [rows]);
  const onCollected = () => {
    setOpenId(null);
    // collectPayment ya invalidó las lecturas de ventas y caja: se vuelve a pedir y la fila desaparece si quedó en cero.
    q.refresh();
  };
  const frameText = (r) => [r.frame_brand || (r.own_frame ? t("adm.rpt.ownFrame") : ""), r.frame_model].filter(Boolean).join(" · ");

  const cols = useMemo(() => [
    {
      key: "number", header: t("adm.pb.number"), essential: true, width: 12, level: 3,
      render: (r) => (
        <span className="pb-num">
          {openSale ? <button type="button" onClick={(e) => { e.stopPropagation(); openSale(r.id); }} title={t("adm.pb.open", { n: r.number })}>{r.number}</button> : r.number}
        </span>
      ),
    },
    { key: "created_at", header: t("adm.pb.date"), type: "date", essential: true, width: 11, level: 3, render: (r) => <>{shortDate(r.created_at, lang)}{r.promised_on && <small className="muted" title={t("adm.pb.promised", { date: r.promised_on })}> · {r.promised_on}</small>}</>, text: (r) => ymdIn(r.created_at) },
    { key: "store_code", header: t("adm.pb.store"), hiddenByDefault: !(isAll && isAdmin), width: 8, level: 3 },
    { key: "customer", header: t("adm.pb.customer"), essential: true, width: 22, level: 1 },
    { key: "customer_phone", header: t("adm.pb.phone"), essential: true, hiddenByDefault: true, width: 14, level: 0 },
    { key: "seller_code", header: t("adm.pb.seller"), essential: true, width: 9, level: 0, render: (r) => <>{r.seller_code || "—"}{seller && !r.limited && <span className="adm-chip ok"> {t("adm.pb.mine")}</span>}</> },
    { key: "frame", header: t("adm.pb.frame"), get: frameText, essential: true, hiddenByDefault: true, width: 24, level: 0 },
    { key: "total", header: t("adm.pb.total"), type: "money", essential: true, width: 11, level: 0 },
    { key: "paid", header: t("adm.pb.paid"), type: "money", essential: true, width: 11, level: 0 },
    { key: "balance", header: t("adm.pb.balance"), type: "money", essential: true, width: 11, level: 2, render: (r) => <b>{m(r.balance)}</b> },
    { key: "days", header: t("adm.pb.overdue"), type: "int", essential: true, width: 9, level: 3, render: (r) => <Badge tone={r.days > OVERDUE_DAYS * 2 ? "bad" : r.days > OVERDUE_DAYS ? "warn" : "neutral"} dot>{t("adm.pb.days", { n: r.days })}</Badge>, totalRender: (v) => (v ? <Badge tone="bad">{v}</Badge> : null) },
    {
      key: "collect", header: t("adm.pb.collect"), type: "action", always: true, align: "r", width: 8, level: 3,
      render: (r) => (ctx && r.status !== "voided" ? (
        <button type="button" className={`btn-xs ${openId === r.id ? "" : "primary"}`} onClick={() => setOpenId(openId === r.id ? null : r.id)}>
          <Icon name="hand" size={12} /> {t("adm.pb.collect")}
        </button>
      ) : null),
    },
  ], [t, lang, isAll, isAdmin, seller, openSale, ctx, openId]); // eslint-disable-line react-hooks/exhaustive-deps
  const columns = useColumns("pending-balances", cols);
  const activeFilterText = [filters.q, filters.overdue != null ? t("adm.pb.onlyOverdue") : "", filters.stage, filters.seller].filter(Boolean).join(" · ");
  const tableTotals = { total: totals.total, paid: totals.paid, balance: totals.balance, days: totals.late || null };

  const report = () => {
    const st = store ? ctx?.stores.find((x) => x.id === store) : null;
    const scopeName = st ? st.name || st.code : t("adm.rpt.allStores");
    return {
      title: `${t("adm.pb.title")} · ${scopeName}`,
      store: st ? { code: st.code, name: st.name, color: st.color, address: st.address, phone: st.phone } : null,
      scope: st ? undefined : scopeName,
      kpis: [
        { label: t("adm.pb.count"), value: totals.count, raw: totals.count },
        { label: t("adm.pb.balanceTotal"), value: m(totals.balance), raw: totals.balance, neg: totals.balance > 0 },
        { label: t("adm.pb.overdue7"), value: totals.late, raw: totals.late },
      ],
      tables: [tableSpecFrom(cols, columns.keys, rows, tableTotals, { title: t("adm.pb.title"), totalsLabel: t("adm.pb.totalRow"), empty: t("adm.pb.empty"), main: true, lang, t })],
      landscape: true, lang, t,
      filename: `cobros-pendientes-${st?.code || "all"}-${new Date().toISOString().slice(0, 10)}`,
    };
  };

  const activeFilter = activeFilterText;
  const tools = (
    <span className="pb-sum">
      <button type="button" className="btn-xs" onClick={() => q.refresh()} disabled={q.loading || q.refreshing} aria-label={t("adm.pb.refresh")} title={t("adm.pb.refresh")}><Icon name="refresh" size={13} /></button>
      <ExportMenu title={t("adm.pb.title")} name="cobros-pendientes" report={report} />
    </span>
  );

  // F13b · la ventana de cada tarjeta: las ventas de la tabla que la componen (conteo, saldo, atrasadas). Total = cifra de la tarjeta.
  const dCols = [
    { key: "n", label: t("adm.pb.number"), cell: (r) => <b>{r.number}</b> },
    { key: "c", label: t("adm.pb.customer"), cell: (r) => r.customer || "—" },
    { key: "s", label: t("adm.pb.seller"), cell: (r) => r.seller_code || "—" },
    { key: "d", label: t("adm.pb.overdue"), cell: (r) => t("adm.pb.days", { n: r.days }) },
    { key: "b", label: t("adm.pb.balance"), align: "r", cell: (r) => <Money v={r.balance} /> },
  ];
  const stName = ctx?.stores.find((x) => x.id === store);
  const dCtx = `${store ? (stName ? `${stName.code} · ${stName.name}` : "") : t("adm.ex.scope.all")} · ${t("adm.d.pb.ctx")}${activeFilterText ? ` · ${activeFilterText}` : ""}`;
  const dCard = (id, label, figure, list, figures, raw, extra = {}) => dt.card({
    id, lite: true, icon: "hand", title: label, figure, tone: extra.tone, context: dCtx, how: t(`adm.d.how.pb.${id}`),
    Body: BODY.rows, bodyProps: { cols: dCols, rows: list, figures, raw, count: extra.count, title: t("adm.d.pb.list"), emptyTitle: t("adm.pb.empty"), rowKey: (r) => r.id },
  });
  const lateRows = rows.filter((r) => r.days > OVERDUE_DAYS);

  return (
    <div className={embedded ? "" : "adm-section pos"}>
      {!embedded && <PageHeader title={t("adm.pb.title")} icon="hand" help={{ topic: "pending.what" }} subtitle={t(seller ? "adm.pb.subSeller" : "adm.pb.sub")} />}
      <KpiRow loading={q.loading} dim={q.dim} more={false} label={t("adm.pb.title")} items={[
        { key: "n", label: t("adm.pb.count"), value: noData ? "—" : totals.count, ...(noData ? {} : dCard("n", t("adm.d.pb.t.n"), String(totals.count), rows, rows.map(() => 1), totals.count, { count: "adm.d.unit.sales" })) },
        { key: "bal", label: t("adm.pb.balanceTotal"), value: noData ? "—" : m(totals.balance), tone: totals.balance > 0 ? "warn" : "none", size: "lg", ...(noData ? {} : dCard("bal", t("adm.d.pb.t.bal"), m(totals.balance), rows, rows.map((r) => r.balance), totals.balance, { tone: totals.balance > 0 ? "warn" : undefined })) },
        { key: "late", label: t("adm.pb.overdue7"), value: noData ? "—" : totals.late, tone: noData ? "none" : totals.late ? "neg" : "pos", ...(noData ? {} : dCard("late", t("adm.d.pb.t.late"), String(totals.late), lateRows, lateRows.map(() => 1), totals.late, { tone: totals.late ? "neg" : undefined, count: "adm.d.unit.sales" })) },
      ]} />
      {q.status === "error" && <ErrorState error={q.error} onRetry={q.retry} />}
      {q.stale && <ErrorState stale compact error={q.error} onRetry={q.retry} />}
      <Section title={embedded ? t("adm.my.pendingStore") : t("adm.pb.title")} icon="hand" actions={tools} level={3}>
        <DataTable
          id="pending-balances" cols={cols} columns={columns} rows={rows} rowKey="id" totals={tableTotals} totalsLabel={t("adm.pb.totalRow")}
          defaultSort={{ key: "days", dir: "desc" }} loading={q.loading} skeleton refreshing={q.dim} cards emptyText={t("adm.pb.empty")} emptyIcon="hand"
          tableClassName="pb-table" dense activeKey={openId}
        >
          {activeFilter && <Badge tone="warn" title={t("adm.pb.filtered", { what: activeFilter })}>{t("adm.pb.filtered", { what: activeFilter })}</Badge>}
        </DataTable>
      </Section>
      {dt.render()}
      {collecting && <CollectDrawer key={collecting.id} sale={collecting} ctx={ctx} onDone={onCollected} onCancel={() => setOpenId(null)} />}
    </div>
  );
}
