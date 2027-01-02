// ─────────────────────────────────────────────────────────────────────────────
// EditSaleWindow.jsx — «Editar pedido» (F27): una sola ventana para todo lo que se corrige de una venta registrada.
//
// Pedido del dueño (26-dic-2026): abrir → cambiar → ver la diferencia → guardar. Secciones: paciente y fechas, montura y lentes, costo y
// precio (solo montura de la tienda fuera de catálogo), receta y pagos. Cada una se guarda por separado; la que el rol no puede tocar se ve
// deshabilitada con su motivo. Arriba, siempre, el pedido como está AHORA: total, pagado, saldo y, con permiso de costos, costo, ganancia y margen.
//
// El panel no calcula dinero ni ganancias: todo sale de la vista previa del servidor (POST …/lines/preview).
// ── Mapa del módulo (F27) ──
// Lee: POST /admin/pos/sales/:id/lines/preview (sin cambios = el pedido actual) · Escribe: POST /admin/pos/sales/:id/lines
// Usa: ui/Modal.jsx, pos/correction.js, pos/StepFrame.jsx, pos/LensPicker.jsx, pos/warranty.js, SaleDocuments.jsx, posApi.js
// Lo usan: SaleDetailPanel.jsx (datos, receta y pagos llegan ya hechos: son los mismos formularios de antes)
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { useAdminLensCatalog } from "../data/lensCatalog.js";
import Modal from "./ui/Modal.jsx";
import Icon from "./icons.jsx";
import { money } from "./adminOrders.js";
import { correctLines, fetchApproval, photoDataUrl, previewLines, requestApproval } from "./posApi.js";
import StepFrame from "./pos/StepFrame.jsx";
import { LensPicker } from "./pos/LensPicker.jsx";
import WarrantyOffer from "./pos/WarrantyOffer.jsx";
import PosFramePhoto from "./PosFramePhoto.jsx";
import SaleDocuments from "./SaleDocuments.jsx";
import { frameLineFields } from "./PosFrameCard.jsx";
import { editTabBlock } from "./pos/editTabs.js";
import { EMPTY_OWN, OWN_SIZE, STORE_COST_MAX, STORE_PRICE_MAX, ownSizeBad, ownTitle, storeCostBad, storePriceBad } from "./pos/posSaleRules.js";
import { bilingual, catalogFromContext, chosenIn, includedFor, offersFor, toggleWarranty } from "./pos/warranty.js";
import { EMPTY_RX, fromRx, inferType } from "./rxRules.js";
import { NOTE_MAX, REASONS, SPEC_KEYS, applyBody, blocker, costOnly, humanizeChange, initLine, linesBody, moneyMessage, repricedWarranties } from "./pos/correction.js";
import "./pos-frame-modes.css";
import "./pos.css";
import "./pos-tablet.css";
import "./edit-sale.css";

const WARRANTY_GONE = /warranty_(not_found|not_allowed|not_in_store)/;
const errKey = (e) => (e?.reason ? `adm.err.pos.${e.reason}` : e?.message?.startsWith("adm.") ? e.message : "adm.err.pos.generic");

/**
 * La ventana. `frameCost` = `store_frame_cost` del detalle (solo con permiso de costos); `canLines` = puede corregir artículos y pagos;
 * `canData` = puede corregir datos y receta. `tick` cambia cada vez que el detalle se vuelve a leer.
 */
export default function EditSaleWindow({ tab, setTab, onClose, sale, doc, ctx, detailLines = [], frameCost = null, rx = null, canLines = false, canData = false, rxAllowed = false, tick = 0, saved = false, onSaved, printer = null, renderData, renderRx, renderPay }) {
  const { t, lang } = useLang();
  const m = (v) => money(v, "usd", lang);
  const hasStoreFrame = (doc?.lines || []).some((l) => l.frame?.off_catalog) || detailLines.some((l) => l.frame_price_cents != null);
  const canCost = Boolean(frameCost?.can_edit);
  const mayPreview = canLines || canCost;
  const ids = useMemo(() => {
    const own = detailLines.map((l) => l.line_item_id).filter(Boolean);
    return own.length ? own : (doc?.lines || []).map((l) => l.line_item_id).filter(Boolean);
  }, [detailLines, doc]);

  // El pedido como está ahora: la vista previa sin cambios (líneas para precargar y las cifras del servidor).
  const [current, setCurrent] = useState(null);
  const [currentError, setCurrentError] = useState(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!mayPreview || !ids.length || sale.status === "voided") return undefined;
    let on = true;
    setCurrentError(null);
    previewLines(sale.id, { lines: ids.map((line_item_id) => ({ line_item_id })) })
      .then((r) => { if (on) setCurrent({ ...r, at: `${tick}-${again}` }); })
      .catch((e) => { if (on) setCurrentError(errKey(e)); });
    return () => { on = false; };
  }, [sale.id, ids.join("|"), tick, again, mayPreview]); // eslint-disable-line react-hooks/exhaustive-deps

  const fig = current?.cost?.before || null;
  const perms = { canData, canLines, canCost, rxAllowed };
  const tabs = [
    { key: "data", icon: "user" },
    { key: "frame", icon: "glasses" },
    ...(hasStoreFrame && frameCost ? [{ key: "cost", icon: "dollar" }] : []),
    { key: "rx", icon: "eye" },
    { key: "pay", icon: "wallet" },
  ].map((x) => ({ ...x, off: editTabBlock(x.key, perms) }));
  const active = tabs.find((x) => x.key === tab) || tabs[0];
  const box = useRef(null);
  // Tras guardar, arriba: ahí están el resumen recalculado y los botones de reimprimir.
  const reload = (info) => { box.current?.closest(".ux-panel-body")?.scrollTo({ top: 0 }); setAgain((n) => n + 1); onSaved(info); };

  return (
    <Modal open onClose={onClose} size="lg" className="es-modal" scrimClass="es-scrim" dismissible={false}
      title={t("adm.f27.title", { n: sale.number })} subtitle={t("adm.f27.sub")}>
      <div className="es" data-testid="edit-sale" ref={box}>
        <dl className={`es-summary ${saved ? "saved" : ""}`} data-testid="edit-sale-summary" aria-live="polite">
          {saved && <div className="es-saved"><Icon name="check" size={14} /> {t("adm.f27.saved")}</div>}
          <div><dt>{t("adm.sd.total")}</dt><dd data-k="total">{m(sale.total)}</dd></div>
          <div><dt>{t("adm.f27.paid")}</dt><dd data-k="paid">{m(sale.paid)}</dd></div>
          <div className={sale.balance > 0 ? "warn" : sale.balance < 0 ? "bad" : ""}><dt>{t(sale.balance < 0 ? "adm.f27.credit" : "adm.sd.balance")}</dt><dd data-k="balance">{m(Math.abs(sale.balance))}</dd></div>
          {fig && (
            <>
              <div><dt>{t("adm.f27.cost")}</dt><dd data-k="cost">{m(fig.cogs_cents / 100)}</dd></div>
              <div className={fig.gross_profit_cents < 0 ? "bad" : ""}><dt>{t("adm.f27.profit")}</dt><dd data-k="profit">{m(fig.gross_profit_cents / 100)}</dd></div>
              <div><dt>{t("adm.f27.margin")}</dt><dd data-k="margin">{fig.margin_pct == null ? "—" : `${fig.margin_pct}%`}</dd></div>
            </>
          )}
        </dl>
        {saved && (
          <div className="es-reprint" data-testid="edit-sale-reprint">
            <span>{t("adm.f27.reprint")}</span>
            <SaleDocuments saleId={sale.id} compact printer={printer} rxPending={sale.rx_pending === true} />
          </div>
        )}

        <div className="es-tabs" role="tablist" aria-label={t("adm.f27.sections")}>
          {tabs.map((x) => (
            <button key={x.key} type="button" role="tab" id={`es-tab-${x.key}`} aria-selected={active.key === x.key} className={`${active.key === x.key ? "on" : ""} ${x.off ? "off" : ""}`} onClick={() => setTab(x.key)}>
              <Icon name={x.off ? "lock" : x.icon} size={15} /> <span>{t(`adm.f27.tab.${x.key}`)}</span>
            </button>
          ))}
        </div>

        <div className="es-body" role="tabpanel" aria-labelledby={`es-tab-${active.key}`}>
          {active.off ? (
            <p className="es-locked" data-testid="edit-sale-locked"><Icon name="lock" size={16} /> {t(active.off)}</p>
          ) : active.key === "data" ? renderData()
            : active.key === "rx" ? renderRx()
            : active.key === "pay" ? renderPay()
            : !current || current.at !== `${tick}-${again}` ? (
              currentError ? <p className="es-locked" role="alert"><Icon name="alert" size={16} /> {t(currentError)}</p> : <p className="sd-empty" aria-busy="true">{t("adm.sd.loading")}</p>
            ) : (
              <ArticlesSection key={`${active.key}-${current.at}-${frameCost?.cost_cents ?? ""}-${JSON.stringify((doc?.lines || []).map((l) => [l.title, l.own_frame, l.frame]))}`} part={active.key} sale={sale} doc={doc} ctx={ctx} current={current} frameCost={frameCost} canLines={canLines} canCost={canCost} rx={rx} onSaved={reload} />
            )}
        </div>
      </div>
    </Modal>
  );
}

/** «Montura y lentes» y «Costo y precio»: se edita, se ve antes → después (del servidor) y se guarda. */
function ArticlesSection({ part, sale, doc, ctx, current, frameCost, canLines, canCost, rx, onSaved }) {
  const { t, lang } = useLang();
  const { toast, confirm } = useFeedback();
  const m = (v) => money(v, "usd", lang);
  const catalog = useAdminLensCatalog(sale.establishment_id, { enabled: Boolean(sale.establishment_id) });
  const warranties = useMemo(() => catalogFromContext(ctx, sale.establishment_id), [ctx, sale.establishment_id]);
  const docById = (id, i) => (doc?.lines || []).find((l) => l.line_item_id === id) || (doc?.lines || [])[i] || null;
  const base = useMemo(() => current.before.lines.map((v, i) => initLine(v, docById(v.line_item_id, i), v.kind === "store_frame" ? frameCost?.cost_cents ?? null : null)), [current]); // eslint-disable-line react-hooks/exhaustive-deps
  const [cur, setCur] = useState(base);
  const [picking, setPicking] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState(null);
  const [checking, setChecking] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [ack, setAck] = useState(false);
  const [approval, setApproval] = useState(null);
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(0);
  const seq = useRef(0);

  const lines = useMemo(() => linesBody(base, cur), [base, cur]);
  const badMoney = cur.some((l) => l.kind === "store_frame" && (storePriceBadEdit(l.price) || storeCostBad(l.cost)));
  const bodyKey = JSON.stringify(lines);
  useEffect(() => {
    seq.current += 1;
    const mine = seq.current;
    setAck(false); setApproval(null);
    if (!lines.length || badMoney) { setPreview(null); setError(null); setChecking(false); return undefined; }
    setChecking(true);
    const h = setTimeout(() => {
      previewLines(sale.id, { lines })
        .then((r) => { if (mine === seq.current) { setPreview({ ...r, key: bodyKey }); setError(null); setChecking(false); } })
        .catch((e) => { if (mine === seq.current) { setPreview(null); setError(e); setChecking(false); } });
    }, 350);
    return () => clearTimeout(h);
  }, [bodyKey, badMoney, again]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key, patch) => setCur((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const fresh = preview && preview.key === bodyKey ? preview : null;
  const approved = approval?.status === "approved";
  const stop = blocker({ lines, preview: fresh, reason, note, ack, approved });
  const only = costOnly(lines);

  // La aprobación de un supervisor (el mismo flujo de la venta nueva).
  useEffect(() => {
    if (approval?.status !== "pending") return undefined;
    const h = setInterval(() => { fetchApproval(approval.id).then((r) => setApproval(r.approval)).catch(() => null); }, 4000);
    return () => clearInterval(h);
  }, [approval]);
  const askApproval = async () => {
    try {
      const r = await requestApproval({
        store: sale.establishment_id, terminal_id: sale.terminal_id, discount_pct: Number(sale.discount_pct) || 0, reason: note.trim() || t(`adm.f27.reason.${reason || "entry_mistake"}`),
        lines: cur.map((l) => ({ kind: l.kind, variant_id: l.variant_id, selection: l.selection, warranty_ids: l.warranty_ids, ...(l.kind === "store_frame" ? { store_frame: { ...l.specs, price: Number(l.price), cost: Number(l.cost || 0) } } : {}), ...(l.kind === "own_frame" ? { own_frame: l.specs } : {}) })),
      });
      setApproval(r.approval);
      toast({ tone: "success", title: t("adm.pos.approval.sent", { n: r.notified }) });
    } catch (e) { toast({ tone: "error", title: t(errKey(e)) }); }
  };

  const save = async () => {
    if (stop || busy) return;
    const after = fresh.cost?.after;
    const loses = (fresh.notices || []).includes("below_cost") || (after && after.gross_profit_cents < 0);
    if (loses && !(await confirm({ tone: "danger", title: t("adm.f27.belowCost"), message: t("adm.f27.belowCostBody") }))) return;
    setBusy(true);
    try {
      const r = await correctLines(sale.id, applyBody({ lines, preview: fresh, reason, note, ack, approvalId: approved ? approval.id : null }));
      toast({ tone: "success", title: t("adm.f27.saved") });
      if (r.frame_photo_failed) toast({ tone: "warning", title: t("adm.f27.photoFailed") });
      onSaved({ notices: r.notices || [] });
    } catch (e) {
      // El servidor calcula otro total (cambió la lista o alguien corrigió antes): se vuelve a comparar y la persona decide.
      if (e?.reason === "quote_changed") { toast({ tone: "warning", title: t("adm.err.pos.quote_changed") }); setPreview(null); setAgain((n) => n + 1); }
      else toast({ tone: "error", title: t(errKey(e)) });
    } finally { setBusy(false); }
  };

  const msg = fresh ? moneyMessage(fresh) : null;
  const repriced = fresh ? repricedWarranties(fresh) : [];
  return (
    <div className="es-articles">
      {part === "frame" ? cur.map((l, i) => (
        <LineEditor key={l.key} line={l} base={base[i]} onChange={(patch) => set(l.key, patch)} picking={picking === l.key} setPicking={(v) => setPicking(v ? l.key : null)}
          sale={sale} catalog={catalog} warranties={warranties} rx={rx} money={m} frameCost={frameCost} />
      )) : cur.map((l, i) => l.kind !== "store_frame" ? null : (
        <CostPrice key={l.key} line={l} base={base[i]} onChange={(patch) => set(l.key, patch)} canLines={canLines} canCost={canCost} figures={current.cost} preview={fresh} money={m} />
      ))}

      {error && (
        <div className="es-error" role="alert" data-testid="edit-sale-error">
          <Icon name="alert" size={16} /> <span>{t(errKey(error))}{WARRANTY_GONE.test(error.reason || "") && <small>{t("adm.f27.warrantyGone")}</small>}</span>
        </div>
      )}
      {!lines.length && <p className="sd-hint es-nochange">{t("adm.f27.noChanges")}</p>}
      {checking && <p className="sd-hint" aria-busy="true">{t("adm.f27.checking")}</p>}

      {fresh && (
        <section className="es-compare" data-testid="edit-sale-compare" aria-label={t("adm.f27.compare")}>
          {!only && (
            <p className={`es-big ${msg.key}`} data-testid="edit-sale-difference">
              {t(`adm.f27.msg.${msg.key}`, { v: m(msg.value), balance: m(msg.balance) })}
            </p>
          )}
          <table className="es-table">
            <thead><tr><th>{t("adm.f27.concept")}</th><th>{t("adm.f27.before")}</th><th>{t("adm.f27.after")}</th></tr></thead>
            <tbody>
              {fresh.after.lines.filter((a) => a.changed).map((a) => {
                const b = fresh.before.lines.find((x) => x.line_item_id === a.line_item_id);
                return <tr key={a.line_item_id}><th scope="row">{a.title || b?.title}</th><td>{m(b?.total)}</td><td>{m(a.total)}</td></tr>;
              })}
              {["discount", "tax", "warranty", "total", "paid", "balance"].map((k) => (
                (k === "discount" || k === "tax" || k === "warranty") && !fresh.before.totals[k] && !fresh.after.totals[k] ? null : (
                  <tr key={k} className={k === "total" || k === "balance" ? "strong" : ""}><th scope="row">{t(`adm.f27.row.${k}`)}</th><td>{m(fresh.before.totals[k])}</td><td data-after={k}>{m(fresh.after.totals[k])}</td></tr>
                )
              ))}
              {fresh.cost?.before && fresh.cost?.after && [["cogs_cents", "cost"], ["gross_profit_cents", "profit"], ["margin_pct", "margin"]].map(([f, k]) => (
                <tr key={f}><th scope="row">{t(`adm.f27.${k}`)}</th>
                  {[fresh.cost.before, fresh.cost.after].map((c, j) => <td key={j}>{f === "margin_pct" ? (c[f] == null ? "—" : `${c[f]}%`) : m(c[f] / 100)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {(fresh.diff.changes || []).length > 0 && <ul className="es-changes">{fresh.diff.changes.map((c, i) => <li key={i}>{humanizeChange(c[lang] || c.es, catalog, lang)}</li>)}</ul>}
          {repriced.map((w, i) => <p key={i} className="es-warn" data-testid="edit-sale-repriced"><Icon name="alert" size={14} /> {t("adm.f27.repriced", { name: bilingual(w.name, lang), before: m(w.before), after: m(w.after) })}</p>)}
          {(fresh.notices || []).map((n) => <p key={n} className="es-warn" data-notice={n}><Icon name="alert" size={14} /> {t(`adm.f27.notice.${n}`)}</p>)}

          {!only && (
            <div className="es-reason">
              <span className="sd-payfix-label">{t("adm.f27.reason")} *</span>
              <div className="sd-payfix-chips" role="radiogroup" aria-label={t("adm.f27.reason")}>
                {REASONS.map((x) => <button key={x} type="button" role="radio" aria-checked={reason === x} className={`sd-chip ${reason === x ? "on" : ""}`} onClick={() => setReason(x)} disabled={busy}>{t(`adm.f27.reason.${x}`)}</button>)}
              </div>
              <textarea rows={2} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t(reason === "other" ? "adm.f27.noteRequired" : "adm.f27.notePh")} aria-label={t("adm.f27.note")} disabled={busy} />
            </div>
          )}
          {!only && fresh.requires_ack && (
            <label className="es-ack" data-testid="edit-sale-ack"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} disabled={busy} /> <span>{t("adm.f27.ack")}</span></label>
          )}
          {!only && fresh.needs_approval && (
            <div className="es-approval" data-testid="edit-sale-approval">
              <p><Icon name="lock" size={14} /> {t(approved ? "adm.pos.approval.approved" : approval?.status === "rejected" ? "adm.pos.approval.rejected" : approval ? "adm.f27.approvalWait" : "adm.pos.approval.needed")}</p>
              {!approved && approval?.status !== "pending" && <button type="button" className="btn-sm" onClick={askApproval}>{t("adm.f27.askApproval")}</button>}
            </div>
          )}
        </section>
      )}

      {!(part === "frame" && picking) && <div className="es-save">
        <button type="button" className="btn-sm primary" data-testid="edit-sale-save" disabled={Boolean(stop) || busy || checking} onClick={save}>
          <Icon name="check" size={14} /> {t(busy ? "adm.f27.saving" : part === "cost" ? "adm.f27.saveCost" : "adm.f27.saveFrame")}
        </button>
        {lines.length > 0 && <button type="button" className="btn-sm" disabled={busy} onClick={() => { setCur(base); setPicking(null); setReason(""); setNote(""); }}>{t("adm.f27.undo")}</button>}
        {stop && stop !== "nothing" && stop !== "preview" && <small className="sd-hint">{t(`adm.f27.missing.${stop}`)}</small>}
      </div>}
    </div>
  );
}

/** Al CORREGIR, el precio 0 de la montura de la tienda es válido (montura regalada); negativo o fuera de tope, no. */
const storePriceBadEdit = (v) => { const s = String(v ?? "").trim(); if (!s) return true; const n = Number(s.replace(/[$,\s]/g, "")); return !Number.isFinite(n) || n < 0 || n > STORE_PRICE_MAX; };

/** Los dos campos grandes y la ganancia antes → después. */
function CostPrice({ line, base, onChange, canLines, canCost, figures, preview, money: m }) {
  const { t } = useLang();
  const before = figures?.before || null;
  const after = preview?.cost?.after || null;
  const clean = (v) => v.replace(/[^\d.]/g, "");
  const field = (k, label, allowed, why, bad, max) => (
    <label className={`es-money ${bad ? "err" : ""}`}>
      <span>{t(label)}</span>
      <span className="es-money-in"><b>$</b><input data-testid={`edit-${k}`} inputMode="decimal" maxLength={9} value={line[k]} placeholder={base[k] === "" ? t("adm.f27.undefinedCost") : "0.00"} disabled={!allowed} aria-invalid={bad || undefined} onChange={(e) => onChange({ [k]: clean(e.target.value) })} /></span>
      {!allowed ? <small>{t(why)}</small> : bad ? <small role="alert">{t("adm.f27.range", { max })}</small> : null}
    </label>
  );
  return (
    <div className="es-costprice">
      <p className="es-line-title">{line.title}</p>
      <div className="es-money-grid">
        {field("cost", "adm.f27.costField", canCost, "adm.f27.why.cost", storeCostBad(line.cost), STORE_COST_MAX)}
        {field("price", "adm.f27.priceField", canLines, "adm.f27.why.price", canLines && storePriceBadEdit(line.price), STORE_PRICE_MAX)}
      </div>
      {before && (
        <div className="es-profit" data-testid="edit-sale-profit">
          {[["gross_profit_cents", "adm.f27.profit"], ["margin_pct", "adm.f27.margin"]].map(([f, label]) => {
            const show = (c) => (!c ? "…" : f === "margin_pct" ? (c[f] == null ? "—" : `${c[f]}%`) : m(c[f] / 100));
            const changed = line.cost !== base.cost || line.price !== base.price;
            return (
              <div key={f} className={after && after[f] < before[f] ? "down" : after && after[f] > before[f] ? "up" : ""}>
                <small>{t(label)}</small>
                <b data-profit={f}>{show(before)}{changed && <> <Icon name="arrowRight" size={14} /> {show(after)}</>}</b>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Una línea en «Montura y lentes»: la montura (cambiable), los lentes y tratamientos, y las garantías. */
function LineEditor({ line, base, onChange, picking, setPicking, sale, catalog, warranties, rx, money: m, frameCost }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const [frameMode, setFrameMode] = useState("catalog");
  const [own, setOwn] = useState(EMPTY_OWN);
  const [ownTried, setOwnTried] = useState(false);
  const rxForm = useMemo(() => (rx ? fromRx(rx) : { ...EMPTY_RX }), [rx]);
  const soldDesign = catalog.DESIGNS.find((d) => d.id === base.selection.design_code);
  const multi = rx ? (rxForm.type || inferType(rxForm)) === "multifocal" && (sale.rx_use || "full") === "full" : Boolean(soldDesign && soldDesign.cat !== "sv");

  const fit = (next) => ({ ...next, warranty_ids: chosenIn(warranties, next).map((w) => w.id) });
  const replace = (next) => {
    const selection = next.kind === "own_frame" && line.selection.design_code === "frame-only" ? { design_code: "sv", material_code: null, photo_code: null, ar_code: null, finish: "stock" } : line.selection;
    onChange(fit({ ...line, ...next, selection, replaced: true }));
    setPicking(false); setOwn(EMPTY_OWN); setOwnTried(false);
  };
  const addFrame = (p, v) => replace({ kind: "frame", variant_id: v.id, ...frameLineFields(p, v), price: "", cost: "", description: "", photo: null });
  const problems = {
    name: frameMode === "store" ? !own.brand.trim() && !own.model.trim() : !own.brand.trim() && !own.model.trim() && !own.description.trim(),
    size: Object.keys(OWN_SIZE).some((k) => ownSizeBad(k, own[k])),
    price: frameMode === "store" && (!String(own.price).trim() || storePriceBad(own.price)),
    cost: frameMode === "store" && (!String(own.cost).trim() || storeCostBad(own.cost)),
  };
  const addOwn = () => {
    if (problems.name || problems.size || problems.price || problems.cost) {
      setOwnTried(true);
      toast({ tone: "error", title: t("adm.f27.completeFrame") });
      return false;
    }
    replace({
      kind: frameMode === "store" ? "store_frame" : "own_frame", variant_id: null, title: ownTitle(own), variant_title: null, image: null,
      specs: Object.fromEntries(SPEC_KEYS.map((k) => [k, own[k].trim()])), description: own.description.trim(), photo: own.photo,
      price: frameMode === "store" ? own.price : "", cost: frameMode === "store" ? own.cost : "",
    });
    return true;
  };
  const onOwnPhoto = async (f) => {
    if (!f) return;
    try { const url = await photoDataUrl(f); setOwn((o) => ({ ...o, photo: url })); } catch (e) { toast({ tone: "error", title: t(e.message) }); }
  };

  // Garantías vendidas que la lista de hoy ya no ofrece: hay que verlas para poder quitarlas.
  const gone = line.warranty_ids.filter((id) => !warranties.some((w) => w.id === id));
  const frameOffers = [...offersFor(warranties, line, "frame")];
  const included = includedFor(warranties, line);
  const paidFrame = line.kind === "own_frame" ? null : frameOffers;
  return (
    <div className="es-line" data-testid="edit-sale-line">
      <div className="es-frame">
        <PosFramePhoto line={{ kind: line.kind, image: line.kind === "own_frame" ? null : line.image, photo: line.photo || (line.kind === "own_frame" ? line.image : null), title: line.title }} size="md" />
        <div>
          <p className="es-line-title">{line.title}{line.variant_title ? ` · ${line.variant_title}` : ""}</p>
          <small className="sd-muted">{t(`adm.f27.kind.${line.kind}`)}{line.replaced ? ` · ${t("adm.f27.replaced")}` : ""}</small>
        </div>
        <button type="button" className="btn-sm" data-testid="edit-change-frame" aria-expanded={picking} onClick={() => setPicking(!picking)}>
          <Icon name={picking ? "close" : "refresh"} size={13} /> {t(picking ? "adm.f27.keepFrame" : "adm.f27.changeFrame")}
        </button>
      </div>
      {picking && (
        <div className="es-pick pos-root">
          <StepFrame lines={[]} setLines={() => {}} frameMode={frameMode} setFrameMode={setFrameMode} ownTried={ownTried} setOwnTried={setOwnTried}
            store={{ id: sale.establishment_id }} m={m} addFrame={addFrame} setFrameListOpen={() => {}} viewFrame={undefined} own={own} setOwn={setOwn}
            nameBad={ownTried && problems.name} priceBad={(ownTried && problems.price) || storePriceBad(own.price)} costBad={(ownTried && problems.cost) || storeCostBad(own.cost)}
            addOwn={addOwn} onOwnPhoto={onOwnPhoto} />
        </div>
      )}
      {!picking && line.kind !== "frame" && !line.replaced && (
        <details className="es-specs">
          <summary>{t("adm.f27.specs")}</summary>
          <div className="sd-edit-grid">
            {SPEC_KEYS.map((k) => (
              <label key={k} className="sd-edit-field"><span>{t(`adm.pos.own.${k}`)}</span>
                <input maxLength={60} value={line.specs[k]} onChange={(e) => onChange({ specs: { ...line.specs, [k]: e.target.value } })} />
              </label>
            ))}
          </div>
        </details>
      )}
      <LensPicker line={line} catalog={catalog} rxForm={rxForm} multi={multi} noRx={false} rxPending={!rx} warranties={warranties} money={m} onChange={(next) => onChange(fit(next))} />
      {(paidFrame?.length > 0 || included.length > 0 || gone.length > 0) && (
        <div className="es-warranties">
          {(paidFrame || []).map((w) => <WarrantyOffer key={w.id} warranty={w} on={line.warranty_ids.includes(w.id)} onChange={(v) => onChange(toggleWarranty(line, w.id, v))} money={m} />)}
          {included.map((w) => <p key={w.id} className="sd-hint"><Icon name="check" size={13} /> {t("adm.f27.included", { name: bilingual(w.name, lang) })}</p>)}
          {gone.map((id) => (
            <p key={id} className="es-warn" data-testid="edit-warranty-gone"><Icon name="alert" size={14} /> {t("adm.f27.warrantyGone")}
              <button type="button" className="btn-xs" onClick={() => onChange({ warranty_ids: line.warranty_ids.filter((x) => x !== id) })}>{t("adm.f27.removeWarranty")}</button>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
