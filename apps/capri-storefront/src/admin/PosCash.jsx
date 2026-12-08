// Dónde se usa: pestaña «Caja» de /admin (HU-32), en dos subpestañas.
// «Caja del día» — la caja de la TIENDA (no de un punto de venta; decisión
// del dueño, nov-2026): estado de la sesión abierta (desde cuándo, quién la
// abrió y su firma, fondo, cobros en efectivo, devoluciones, entradas y
// salidas manuales, lo que debe haber ahora), «Abrir caja» (fondo + iniciales),
// «Registrar movimiento», «Cerrar caja» (CashClosePanel.jsx: contador de
// billetes, diferencia en vivo, firma; con diferencia queda pendiente de la
// autorización del dueño), cierres pendientes con «Aprobar» para el dueño,
// impresión por duplicado y reenvío por correo de la apertura y el cierre, y
// el libro de movimientos de la sesión (ordenable, filtros por motivo y por
// caja; cada fila abre CashMovementPanel.jsx con todo el detalle).
// El efectivo cobrado en cualquier punto de venta de la tienda entra solo:
// el primer cobro en efectivo del día abre la caja si nadie lo hizo.
// «Movimientos» — el informe de caja del periodo (CashReport.jsx).
// «Depósitos» — el efectivo contado que falta llevar al banco y su registro (CashDeposits.jsx, FC-6).
// F5 (6-dic-2026): migrada a src/admin/ui — PageHeader, KpiRow, DataTable (totales al pie, columnas plegables, tarjeta
// móvil de 3 niveles), Badge, EmptyState/Skeleton/ErrorState y useAdminQuery con `fresh` (las lecturas de caja NO se
// cachean entre escrituras, regla T20). NINGUNA escritura cambia: abrir, registrar movimiento, cerrar y aprobar llaman
// lo mismo con los mismos cuerpos (posApi.js). Nuevo: las cajas abiertas de DÍAS ANTERIORES salen arriba con «Cerrar
// caja» (cashModel.js · staleOpenSessions) y el cierre muestra esperado · contado · diferencia (CashClosePanel.jsx).
// F11 (6-dic-2026): «Abrir caja» y «Registrar» van en una barra pegada abajo; el formulario de movimiento se lleva a la vista al abrirse.
// F13b (6-dic-2026): las tarjetas del turno se abren en la ventana de detalle estándar (detail/DetailHost.jsx, `lite`: usa los
// movimientos de la sesión que la pantalla ya leyó). «Cobros en efectivo», «Devoluciones», «Entradas» y «Salidas» listan los
// movimientos que las suman; «Efectivo que debe haber» y «Fondo» muestran la cuenta. Total = cifra de la tarjeta al centavo.
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// Pantalla: pestaña `cash` (Caja) · grupo Mi trabajo · todos los roles
// Lee: GET /admin/pos/cash-sessions, /admin/pos/context (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Escribe: POST /admin/pos/cash-sessions, POST /admin/pos/cash-sessions/:id/email, POST
//          /admin/pos/cash-sessions/:id/movement (toda escritura invalida la caché por prefijo)
// Usa: CashClosePanel.jsx, CashDeposits.jsx, CashMovementPanel.jsx, CashReport.jsx, DataTable.jsx, HelpTip.jsx,
//      SaleDetailPanel.jsx, StoreFilter.jsx, adminOrders.js y 8 más
// Estilos: cash.css, screens.css
// Lo usan: AdminDashboard.jsx
import { useEffect, useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import HelpTip from "./HelpTip.jsx";
import { money } from "./adminOrders.js";
import { addCashMovement, emailCashDocument, openCashSession, posContext } from "./posApi.js";
import { SubTabs } from "./ui.jsx";
import DataTable from "./DataTable.jsx";
import CashDeposits from "./CashDeposits.jsx";
import { ActionBar, Badge, Chip, ErrorState, KpiRow, Money, PageHeader, Section, Skeleton, useAdminQuery } from "./ui/index.js";
import { BODY } from "./detail/registry.jsx";
import { useDetail } from "./detail/DetailHost.jsx";
import { orDash, staleOpenSessions } from "./cashModel.js";
import { tPlural } from "./ui/format.js";
import CashReport from "./CashReport.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { useSalePanel } from "./SaleDetailPanel.jsx";
import { catLabelOf, useMovementPanel } from "./CashMovementPanel.jsx";
import CashClosePanel, { printCashDocument } from "./CashClosePanel.jsx";
import "./screens.css";
import "./cash.css";

const errKey = (e) => (e?.reason ? `adm.err.pos.${e.reason}` : e?.message?.startsWith("adm.") ? e.message : "adm.err.pos.generic");
/** Same list as CASH_CATEGORIES in the backend (lib/cash.ts): what a person may pick. */
const CATEGORIES = ["supplier_payment", "expense", "owner_withdrawal", "bank_deposit", "change_fund", "refund", "correction", "other"];
/** Lines the register writes on its own (AUTO_CASH_CATEGORIES). */
const AUTO = ["sale_payment", "sale_refund", "opening_float"];
const EMPTY_MV = { kind: "in", amount: "", category: "", note: "" };
const cleanSig = (v) => String(v || "").toUpperCase().replace(/[^A-ZÑÁÉÍÓÚ]/g, "").slice(0, 4);
const SIG = /^[A-ZÑÁÉÍÓÚ]{2,4}$/;

/** Props: `me` (GET /admin/team/me) para el filtro de tienda global; sin él se deduce del contexto del POS. */
export default function PosCash({ me }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const [ctx, setCtx] = useState(null);
  const [terminalId, setTerminalId] = useState("");
  // La caja es de UNA tienda: la del filtro global si es suya; con «Todas» o la online, la primera de las suyas.
  const who = me || (ctx ? { is_admin: ctx.is_admin, role: ctx.role } : undefined);
  const { storeId: globalId, isAll, isWeb, store: globalStore } = useStoreFilter(who);
  const storeId = ctx ? (!isAll && !isWeb && ctx.stores.some((s) => s.id === globalId) ? globalId : ctx.stores[0]?.id || "") : "";
  const [view, setView] = useState("day");
  const [opening, setOpening] = useState("");
  const [openSig, setOpenSig] = useState("");
  const [openNote, setOpenNote] = useState("");
  const [mv, setMv] = useState(EMPTY_MV);
  const [showMv, setShowMv] = useState(false);
  // F11: al abrir «Registrar movimiento» el formulario se lleva a la vista (su botón queda pegado abajo).
  useEffect(() => { if (showMv) document.querySelector(".cash-mv-form")?.scrollIntoView({ block: "nearest" }); }, [showMv]);
  const [closing, setClosing] = useState(null); // { session, mode }
  const [busy, setBusy] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [termFilter, setTermFilter] = useState("");

  // F9: si el contexto (tiendas y cajas) no llega, se dice y se ofrece «Reintentar»; antes la pantalla se quedaba en «Cargando…» para siempre.
  const [ctxFailed, setCtxFailed] = useState(false);
  const [ctxTry, setCtxTry] = useState(0);
  useEffect(() => { posContext().then((r) => { setCtx(r); setCtxFailed(false); }).catch(() => { setCtx({ stores: [] }); setCtxFailed(true); }); }, [ctxTry]);
  // Lecturas con `fresh` (T20): la caja nunca se sirve de lo guardado. Las de la tienda mostrada y las de TODAS las suyas
  // (solo para el aviso de cajas abiertas de días anteriores).
  const sq = useAdminQuery("/admin/pos/cash-sessions", { params: { store: storeId, limit: 40 }, enabled: Boolean(storeId), fresh: true });
  const allQ = useAdminQuery("/admin/pos/cash-sessions", { params: { limit: 100 }, enabled: Boolean(ctx) && !ctx?.seller_block, fresh: true });
  const sessions = sq.data?.sessions || [];
  const load = () => Promise.all([sq.refresh(), allQ.refresh()]);
  // Cambiar de tienda: su primer punto de venta y sus cajas.
  useEffect(() => { setTerminalId(ctx?.stores.find((s) => s.id === storeId)?.terminals[0]?.id || ""); }, [storeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const store = ctx?.stores.find((s) => s.id === storeId);
  const isAdmin = Boolean(ctx?.is_admin);
  const open = sessions.find((s) => !s.closed_at);
  const pending = sessions.filter((s) => s.status === "pending_approval");
  const history = sessions.filter((s) => s.closed_at);
  const last = history[0] || null;
  const locale = lang === "en" ? "en-US" : "es-US";
  const m = (v) => money(v, "usd", lang);
  const when = (iso) => (iso ? new Date(iso).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" }) : "—");
  const person = (p, sig) => (p ? `${p.name}${p.code ? ` (${p.code})` : ""}` : "—") + (sig ? ` · ${sig}` : "");
  const sp = useSalePanel({ me: who, ctx, onChanged: load });
  const dt = useDetail({ me: who });
  const mp = useMovementPanel({ stores: ctx?.stores || [], openSale: sp.open });

  const run = async (key, fn, ok) => {
    setBusy(key);
    try { const r = await fn(); if (ok) toast({ tone: "success", title: ok }); await load(); return r; }
    catch (e) { toast({ tone: "error", title: t(errKey(e)) }); return null; }
    finally { setBusy(""); }
  };
  const doOpen = () => run("open", () => openCashSession({ store: storeId, opening: opening === "" ? (last?.counted ?? 0) : opening, signature: openSig, note: openNote || undefined, terminal_id: terminalId || undefined }), t("adm.cash.opened")).then((r) => { if (r) { setOpening(""); setOpenSig(""); setOpenNote(""); } });
  const doMove = () => run("move", () => addCashMovement(open.id, { ...mv, terminal_id: terminalId || undefined }), t("adm.cash.moved")).then((r) => { if (r) { setMv(EMPTY_MV); setShowMv(false); } });
  const doPrint = (s, kind) => run(`print-${s.id}-${kind}`, () => printCashDocument(s.id, kind, lang, t), null);
  const doEmail = (s, kind) => run(`email-${s.id}-${kind}`, () => emailCashDocument(s.id, kind), t("adm.cash.emailSent"));

  // Libro de la sesión abierta: filtros por motivo y por caja; la tabla (DataTable) ordena y suma sola.
  const ledger = open?.movements || [];
  const catCounts = useMemo(() => { const o = {}; for (const x of ledger) { const k = x.category || "none"; o[k] = (o[k] || 0) + 1; } return o; }, [ledger]);
  const termCounts = useMemo(() => { const o = {}; for (const x of ledger) { const k = x.terminal_code || "—"; o[k] = (o[k] || 0) + 1; } return o; }, [ledger]);
  const filtered = useMemo(() => ledger.filter((x) => (!catFilter || (x.category || "none") === catFilter) && (!termFilter || (x.terminal_code || "—") === termFilter)), [ledger, catFilter, termFilter]);
  const docButtons = (s, kind) => (
    <span className="cash-row-actions">
      <button type="button" className="btn-xs" disabled={busy !== ""} onClick={() => doPrint(s, kind)} title={t(kind === "close" ? "adm.cash.printClose" : "adm.cash.printOpen")}><Icon name="printer" size={12} /> {t("adm.cash.printDuo")}</button>
      <button type="button" className="btn-xs" disabled={busy !== ""} onClick={() => doEmail(s, kind)} title={t("adm.cash.emailResend")}><Icon name="mail" size={12} /></button>
    </span>
  );

  const statusTone = (st) => (st === "closed" ? "ok" : st === "pending_approval" ? "warn" : "accent");
  const statusChip = (s) => <Badge tone={statusTone(s.status)} dot>{t(`adm.cash.status.${s.status}`)}</Badge>;
  const signed = (x) => (x.kind === "out" ? -x.amount : x.amount);
  const ledgerCols = [
    { key: "created_at", header: t("adm.cash.rep.when"), type: "datetime", essential: true, width: 16, level: 3 },
    { key: "terminal_code", header: t("adm.cash.rep.till"), get: (x) => x.terminal_code || "—", essential: true, width: 10, level: 3 },
    { key: "kind", header: t("adm.cash.rep.type"), get: (x) => t(`adm.cash.mv.${x.kind}`), essential: true, width: 10, level: 3, render: (x) => <><span className={`cash-kind ${x.kind}`}>{t(`adm.cash.mv.${x.kind}`)}</span>{x.auto && <span className="cash-auto">{t("adm.cash.panel.auto")}</span>}</> },
    { key: "category", header: t("adm.cash.category"), get: (x) => catLabelOf(t, x.category), essential: true, width: 22, level: 1, render: (x) => <>{catLabelOf(t, x.category)}{x.note && !x.sale_id ? <small className="muted"> · {x.note}</small> : null}</> },
    { key: "sale", header: t("adm.cash.sale"), get: (x) => (x.sale_id ? x.note || "" : ""), essential: true, width: 14, level: 3, render: (x) => (x.sale_id ? <code>{x.note}</code> : "—") },
    { key: "who", header: t("adm.cash.rep.who"), get: (x) => x.by?.name || "", essential: true, width: 18, level: 3, render: (x) => (x.by ? <>{x.by.name}{x.by.code && <> <code>{x.by.code}</code></>}</> : "—") },
    { key: "amount", header: t("adm.cash.rep.amount"), type: "money", get: signed, essential: true, width: 12, level: 2, cls: (x) => `cash-amt ${x.kind}`, render: (x) => <b>{x.kind === "out" ? "−" : "+"}{m(x.amount)}</b>, totalRender: (v) => <b>{m(v)}</b> },
  ];
  const historyCols = [
    { key: "closed_at", header: t("adm.cash.rep.closedAt"), type: "datetime", essential: true, width: 16, level: 1 },
    { key: "opened_at", header: t("adm.cash.openedAt"), type: "datetime", width: 16, level: 3 },
    { key: "opened_by", header: t("adm.cash.openedBy"), get: (s) => s.opened_by_person?.name || "", width: 22, level: 0, render: (s) => <>{person(s.opened_by_person, null)} <span className="cash-sig">{s.opened_signature || "—"}</span>{s.opening_note === "auto" ? <small className="muted"> · {t("adm.cash.autoOpen")}</small> : null}</> },
    { key: "closed_by", header: t("adm.cash.closedBy"), get: (s) => s.closed_by_person?.name || "", essential: true, width: 22, level: 3, render: (s) => <>{person(s.closed_by_person, null)} <span className="cash-sig">{s.closed_signature || "—"}</span></> },
    { key: "opening", header: t("adm.cash.opening"), type: "money", width: 11, level: 0 },
    { key: "expected", header: t("adm.cash.expected"), type: "money", essential: true, width: 12, level: 3 },
    { key: "counted", header: t("adm.cash.counted"), type: "money", essential: true, width: 12, level: 3, render: (s) => orDash(s.counted, m) },
    // Una diferencia de $0.00 solo si el servidor la dio: sin dato, «—» (no un cero inventado).
    { key: "diff", header: t("adm.cash.diffCol"), type: "money", essential: true, width: 12, level: 2, cls: (s) => (s.diff ? (s.diff < 0 ? "cash-amt out" : "cash-amt in") : ""), render: (s) => <><b>{orDash(s.diff, m)}</b>{s.note ? <small className="muted"> · {s.note}</small> : null}</> },
    { key: "status", header: t("adm.cash.statusCol"), get: (s) => t(`adm.cash.status.${s.status}`), essential: true, width: 16, level: 3, render: (s) => <>{statusChip(s)}{s.approval_signature && <small className="muted"> · {t("adm.cash.approvedBy", { who: person(s.approved_by_person, null) })} <span className="cash-sig">{s.approval_signature}</span></small>}</> },
    { key: "docs", header: t("adm.cash.docs"), type: "action", always: true, align: "r", level: 3, render: (s) => docButtons(s, "close") },
  ];
  const histTotals = history.length ? { opening: history.reduce((a, s) => a + (Number(s.opening) || 0), 0), expected: history.reduce((a, s) => a + (Number(s.expected) || 0), 0), counted: history.reduce((a, s) => a + (Number(s.counted) || 0), 0), diff: history.reduce((a, s) => a + (Number(s.diff) || 0), 0) } : undefined;
  const staleAll = ctx && !ctx.seller_block ? staleOpenSessions(allQ.data?.sessions || []) : [];
  // El filtro global de tienda manda: con una tienda elegida, solo sus cajas viejas; con «Todas», las de todas.
  const stale = staleAll.filter((x) => isAll || isWeb || x.session.establishment_id === globalId);
  const storeLabel = (id) => { const x = ctx?.stores.find((y) => y.id === id); return x ? `${x.code} · ${x.name}` : "—"; };

  // F13b · Las tarjetas del turno abierto y su ventana: cada una con las partes que la suman (movimientos o la cuenta del efectivo).
  const num = (v) => Number(v) || 0;
  const openCard = (id, label, value, rows, raw, extra = {}) => {
    const ctxText = `${store ? `${store.code} · ${store.name}` : ""} · ${t("adm.d.cash.ctx", { date: when(open?.opened_at) })}`;
    const mvCols = [
      { key: "w", label: t("adm.cash.rep.when"), cell: (x) => when(x.created_at) },
      { key: "c", label: t("adm.cash.category"), cell: (x) => <>{catLabelOf(t, x.category)}{x.note ? <small className="muted"> · {x.note}</small> : null}</> },
      { key: "p", label: t("adm.cash.rep.who"), cell: (x) => x.by?.name || "—" },
      { key: "a", label: t("adm.cash.rep.amount"), align: "r", cell: (x) => <Money v={x.amount} /> },
    ];
    const lines = extra.lines;
    return dt.card({
      id, lite: true, icon: "wallet", title: label, figure: value, tone: extra.tone, hint: extra.hint, context: ctxText, how: t(`adm.d.how.cash.${id}`),
      Body: lines ? BODY.lines : BODY.rows,
      bodyProps: lines ? { lines, raw, title: t("adm.d.cash.parts"), emptyTitle: t("adm.cash.ledgerEmpty") } : { cols: mvCols, rows, figures: rows.map((x) => num(x.amount)), raw, title: t("adm.cash.ledger"), emptyTitle: t("adm.cash.ledgerEmpty"), rowKey: (x) => x.id },
    });
  };
  const AUTO_CATS = ["opening_float", "sale_payment", "sale_refund"];
  const byCat = (c) => (open?.movements || []).filter((x) => x.category === c);
  const manual = (kind) => (open?.movements || []).filter((x) => !AUTO_CATS.includes(x.category) && (kind === "in" ? x.kind === "in" : x.kind !== "in"));

  if (!ctx) return <div className="adm-section"><Skeleton kind="kpi" count={4} /></div>;
  if (ctx.seller_block) return <div className="adm-section"><div className="adm-empty"><Icon name="lock" size={36} /><b>{t(`adm.err.pos.${ctx.seller_block}`)}</b><p>{t("adm.pos.sellerBlockHint")}</p></div></div>;
  const whereNote = view === "day" && store && (!globalStore || globalStore.id !== store.id)
    ? <Chip label={t("adm.ux.store")} value={`${store.code} · ${store.name}`} title={ctx.stores.length > 1 ? t("adm.scr.storeHint") : t("adm.scr.storeShown", { store: `${store.code} · ${store.name}` })} />
    : null;
  const tillPick = view === "day" && ((store?.terminals.length || 0) > 1 ? (
    <select value={terminalId} onChange={(e) => setTerminalId(e.target.value)} aria-label={t("adm.cash.myTill")} title={t("adm.cash.myTill")}>
      {store?.terminals.map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}
    </select>
  ) : terminalId ? <span className="adm-team-tag" title={t("adm.cash.myTill")}><Icon name="receipt" size={12} /> {store?.terminals.find((x) => x.id === terminalId)?.code || "…"}</span> : null);
  const sessErr = ctxFailed ? <ErrorState onRetry={() => setCtxTry((n) => n + 1)} /> : sq.status === "error" ? <ErrorState error={sq.error} onRetry={sq.retry} /> : sq.stale ? <ErrorState stale compact error={sq.error} onRetry={sq.retry} /> : null;
  const noData = sq.loading || !storeId; // sin respuesta todavía: ni ceros ni «sin cajas»

  return (
    <div className="adm-section pos">
      <PageHeader title={t("adm.tab.cash")} icon="wallet" help={view === "day" ? { topic: "cash.session", title: t("adm.tab.cash"), body: t("adm.cash.storeSub") } : { topic: "cash.session" }} meta={whereNote} actions={tillPick} />
      <SubTabs value={view} onChange={setView} items={[{ key: "day", icon: "wallet", label: t("adm.cash.tab.day") }, { key: "deposits", icon: "dollar", label: t("adm.cash.tab.deposits") }, { key: "report", icon: "history", label: t("adm.cash.tab.report") }]} />
      {view === "report" && !ctxFailed && <CashReport ctx={ctx} me={who} />}
      {view === "deposits" && !ctxFailed && <CashDeposits ctx={ctx} isAdmin={isAdmin} store={isAll || isWeb ? "" : storeId} />}

      {view === "day" && stale.length > 0 && (
        <div className="cash-stale" role="alert" data-testid="cash-stale">
          <h3><Icon name="alert" size={15} /> {tPlural(t, "adm.cash.staleTitle", stale.length)}</h3>
          {stale.map(({ session: x, days }) => (
            <div key={x.id} className="cash-stale-row">
              <span className="grow"><b>{tPlural(t, "adm.cash.staleRow", days)}</b> · {storeLabel(x.establishment_id)} · {t("adm.cash.openSinceBy", { date: when(x.opened_at), who: person(x.opened_by_person, null) })} · {t("adm.cash.expectedNow")} <b>{m(x.expected)}</b></span>
              <button type="button" className="btn-sm primary" disabled={busy !== ""} onClick={() => setClosing({ session: x, mode: "close" })}><Icon name="lock" size={14} /> {t("adm.cash.close")}</button>
            </div>
          ))}
        </div>
      )}

      {(view === "day" || ctxFailed) && sessErr}
      {view === "day" && pending.length > 0 && (
        <div className="cash-pending">
          <h3><Icon name="alert" size={14} /> {t("adm.cash.pendingTitle", { n: pending.length })}<HelpTip topic="cash.close" /></h3>
          {pending.map((s) => (
            <div key={s.id} className="cash-pending-row">
              <span className="grow">{t("adm.cash.pendingRow", { date: when(s.closed_at), who: person(s.closed_by_person, s.closed_signature), expected: m(s.expected), counted: m(s.counted) })}{s.note ? ` · ${s.note}` : ""}</span>
              <b className={s.diff < 0 ? "neg" : "pos"}>{s.diff > 0 ? "+" : "−"}{m(Math.abs(s.diff))}</b>
              {docButtons(s, "close")}
              {isAdmin ? <button type="button" className="btn-sm primary" onClick={() => setClosing({ session: s, mode: "approve" })}><Icon name="check" size={14} /> {t("adm.cash.approveBtn")}</button> : <Badge tone="warn" dot>{t("adm.cash.status.pending_approval")}</Badge>}
            </div>
          ))}
        </div>
      )}

      {view !== "day" ? null : noData ? <Section><Skeleton kind="kpi" count={4} /></Section> : !open ? (
        <Section title={t("adm.cash.closedTitle", { store: store ? store.name : "" })} icon="lock" level={3}>
          {last && <div className="cash-closed-note"><Icon name="history" size={13} /> {t("adm.cash.lastClose", { date: when(last.closed_at), who: person(last.closed_by_person, last.closed_signature), counted: orDash(last.counted, m) })} {statusChip(last)}</div>}
          <p className="cash-hint">{t("adm.cash.autoOpenHint")}</p>
          <div className="cash-form">
            <div className="cash-form-row">
              <label className="sm">{t("adm.cash.opening")}<input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value.replace(/[^\d.]/g, ""))} placeholder={String(last?.counted ?? 0)} /></label>
              <label className="sm">{t("adm.cash.signature")}<input className="sig" value={openSig} onChange={(e) => setOpenSig(cleanSig(e.target.value))} placeholder="AB" maxLength={4} /></label>
              <label className="lg">{t("adm.cash.openNote")}<input value={openNote} onChange={(e) => setOpenNote(e.target.value)} placeholder={t("adm.cash.openNotePh")} /></label>
            </div>
            <ActionBar label={t("adm.cash.open")}>
              <button type="button" className="ux-btn primary" disabled={busy !== "" || !storeId || !SIG.test(openSig)} onClick={doOpen}><Icon name="wallet" size={14} /> {t("adm.cash.open")}</button>
            </ActionBar>
            <p className="cash-hint">{t("adm.cash.signatureHint")}</p>
          </div>
        </Section>
      ) : (
        <Section title={<>{t("adm.cash.openStore", { store: store ? store.name : "" })} {statusChip(open)}</>} icon="wallet" level={3}
          subtitle={<span className="cash-since">{t("adm.cash.openSinceBy", { date: when(open.opened_at), who: person(open.opened_by_person, null) })} <span className="cash-sig">{open.opened_signature || "—"}</span>{open.opening_note === "auto" ? ` · ${t("adm.cash.autoOpen")}` : ""}</span>}>
          <KpiRow more={false} dim={sq.dim} label={t("adm.cash.openStore", { store: store ? store.name : "" })} items={[
            { key: "exp", label: t("adm.cash.expectedNow"), value: m(open.expected), tone: "accent", size: "lg", ...openCard("exp", t("adm.cash.expectedNow"), m(open.expected), [], num(open.expected), { tone: "accent", lines: [
              { id: "op", label: t("adm.cash.opening"), amount: num(open.opening) },
              { id: "cs", label: t("adm.cash.cashSales"), amount: num(open.cash_in_sales) + num(open.refunds) },
              ...(num(open.refunds) > 0 ? [{ id: "rf", label: t("adm.cash.refunds"), amount: -num(open.refunds) }] : []),
              { id: "mi", label: t("adm.cash.manualIn"), amount: num(open.manual_in) },
              { id: "mo", label: t("adm.cash.manualOut"), amount: -num(open.manual_out) },
            ] }) },
            { key: "op", label: t("adm.cash.opening"), value: m(open.opening), ...openCard("op", t("adm.cash.opening"), m(open.opening), [], num(open.opening), { lines: [{ id: "op", label: t("adm.cash.opening"), note: open.opened_signature || undefined, amount: num(open.opening) }] }) },
            { key: "cs", label: t("adm.cash.cashSales"), value: m(open.cash_in_sales + (open.refunds || 0)), hint: t("adm.cash.nPayments", { n: open.cash_payments_count || 0 }), tone: "pos", ...openCard("cs", t("adm.cash.cashSales"), m(open.cash_in_sales + (open.refunds || 0)), byCat("sale_payment"), num(open.cash_in_sales) + num(open.refunds), { tone: "pos", hint: t("adm.cash.nPayments", { n: open.cash_payments_count || 0 }) }) },
            open.refunds > 0 ? { key: "rf", label: t("adm.cash.refunds"), value: `−${m(open.refunds)}`, tone: "neg", ...openCard("rf", t("adm.cash.refunds"), `−${m(open.refunds)}`, byCat("sale_refund"), num(open.refunds), { tone: "neg" }) } : null,
            { key: "mi", label: t("adm.cash.manualIn"), value: `+${m(open.manual_in)}`, tone: open.manual_in ? "pos" : "none", ...openCard("mi", t("adm.cash.manualIn"), `+${m(open.manual_in)}`, manual("in"), num(open.manual_in), { tone: open.manual_in ? "pos" : undefined }) },
            { key: "mo", label: t("adm.cash.manualOut"), value: `−${m(open.manual_out)}`, tone: open.manual_out ? "neg" : "none", ...openCard("mo", t("adm.cash.manualOut"), `−${m(open.manual_out)}`, manual("out"), num(open.manual_out), { tone: open.manual_out ? "neg" : undefined }) },
          ]} />
          <div className="cash-actions">
            <button type="button" className="btn-sm primary" disabled={busy !== ""} onClick={() => setClosing({ session: open, mode: "close" })}><Icon name="lock" size={14} /> {t("adm.cash.close")}</button>
            <button type="button" className="btn-sm" onClick={() => setShowMv((v) => !v)}><Icon name="plus" size={14} /> {t("adm.cash.recordMovement")}</button>
            <span className="spacer" />
            <button type="button" className="btn-xs" disabled={busy !== ""} onClick={() => doPrint(open, "open")}><Icon name="printer" size={12} /> {t("adm.cash.printOpen")}</button>
            <button type="button" className="btn-xs" disabled={busy !== ""} onClick={() => doEmail(open, "open")}><Icon name="mail" size={12} /> {t("adm.cash.emailResend")}</button>
          </div>
          {showMv && (
            <div className="cash-form cash-mv-form">
              <div className="cash-form-row">
                <HelpTip topic="cash.movement" />
                <label className="sm">{t("adm.cash.movement")}
                  <select value={mv.kind} onChange={(e) => setMv((x) => ({ ...x, kind: e.target.value }))} aria-label={t("adm.cash.movement")}>
                    <option value="in">{t("adm.cash.mv.in")}</option><option value="out">{t("adm.cash.mv.out")}</option>
                  </select>
                </label>
                <label className="sm">{t("adm.pos.pay.amount")}<input inputMode="decimal" value={mv.amount} onChange={(e) => setMv((x) => ({ ...x, amount: e.target.value.replace(/[^\d.]/g, "") }))} placeholder="0.00" /></label>
                <label>{t("adm.cash.category")}
                  <select value={mv.category} onChange={(e) => setMv((x) => ({ ...x, category: e.target.value }))} aria-label={t("adm.cash.category")} required>
                    <option value="">{t("adm.cash.categoryPick")}</option>
                    {CATEGORIES.map((c) => <option key={c} value={c}>{t(`adm.cash.cat.${c}`)}</option>)}
                  </select>
                </label>
                <label className="lg">{t("adm.cash.mvNote")}<input value={mv.note} onChange={(e) => setMv((x) => ({ ...x, note: e.target.value }))} placeholder={t("adm.cash.mvNote")} /></label>
              </div>
              <ActionBar label={t("adm.cash.record")}>
                <button type="button" className="ux-btn primary" disabled={busy !== "" || !Number(mv.amount) || !mv.category || !mv.note.trim()} onClick={doMove}>{t("adm.cash.record")}</button>
              </ActionBar>
            </div>
          )}

          <div className="cash-ledger-head">
            <h3>{t("adm.cash.ledger")} <small className="muted">{t("adm.cash.rep.nMovements", { n: ledger.length })}</small></h3>
            {ledger.length > 0 && (
              <span className="cash-chips" role="group" aria-label={t("adm.cash.category")}>
                <button type="button" className={`cash-chip ${!catFilter ? "on" : ""}`} onClick={() => setCatFilter("")}>{t("adm.cash.rep.all")}</button>
                {[...AUTO, ...CATEGORIES, "none"].filter((c) => catCounts[c]).map((c) => (
                  <button key={c} type="button" className={`cash-chip ${catFilter === c ? "on" : ""}`} onClick={() => setCatFilter(catFilter === c ? "" : c)}>{catLabelOf(t, c === "none" ? null : c)} · {catCounts[c]}</button>
                ))}
              </span>
            )}
            {Object.keys(termCounts).length > 1 && (
              <span className="cash-chips" role="group" aria-label={t("adm.cash.rep.till")}>
                {Object.keys(termCounts).sort().map((c) => (
                  <button key={c} type="button" className={`cash-chip ${termFilter === c ? "on" : ""}`} onClick={() => setTermFilter(termFilter === c ? "" : c)}><Icon name="receipt" size={11} /> {c} · {termCounts[c]}</button>
                ))}
              </span>
            )}
          </div>
          <DataTable id="cash-ledger" cols={ledgerCols} rows={filtered} rowKey="id" cards dense defaultSort={{ key: "created_at", dir: "desc" }}
            totals={filtered.length ? { amount: filtered.reduce((a, x) => a + signed(x), 0) } : undefined} totalsLabel={t("adm.cash.rep.total")}
            onRowClick={(x) => mp.open(x)} rowTitle={t("adm.cash.rowHint")} emptyText={t("adm.cash.ledgerEmpty")} emptyIcon="wallet" />
        </Section>
      )}

      {view === "day" && !noData && (
        <Section title={t("adm.cash.history")} icon="history" level={3} collapsible defaultOpen={false} rememberAs="cash.history" summary={<Badge tone="neutral">{tPlural(t, "adm.tbl.rows", history.length)}</Badge>}>
          <DataTable id="cash-history" cols={historyCols} rows={history} rowKey="id" cards dense defaultSort={{ key: "closed_at", dir: "desc" }}
            totals={histTotals} totalsLabel={t("adm.tbl.total")} emptyText={t("adm.cash.none")} emptyIcon="history" />
        </Section>
      )}

      {closing && <CashClosePanel session={closing.session} mode={closing.mode} isAdmin={isAdmin} onClose={() => setClosing(null)} onDone={() => load()} />}
      {mp.panel}
      {sp.panel}
      {dt.render()}
    </div>
  );
}
