// Dónde se usa: «Productos y precios» → «Reglas y comisiones» (PricingPanel.jsx).
// Desde el 7-nov-2026 los costos de la tienda y los impuestos van en
// ACORDEONES en una sola vista, como pidió el dueño: «Costos fijos de tienda»,
// «Costos variables», «Costos compartidos», «Costos por venta» e «Impuestos».
// Cada partida se edita en su fila (nombre, tienda, importe, frecuencia,
// categoría fiscal, «se cobra en cada venta», activo), se añade con «+», se
// borra con confirmación (borrado lógico: queda en el historial) y apagarla la
// guarda pero la saca de todas las cifras. La frecuencia (diaria … única) se
// normaliza a un mes en la columna «Mensual» y alimenta el estado de
// resultados (FinancialStatement.jsx). Datos: GET /admin/finance/rules.
//
// «Costos por venta» junta lo que se cobra en CADA venta: las partidas de la
// tienda marcadas «se cobra en cada venta» (importe × ventas del mes) y las
// reglas de la ficha de costo (laboratorio, empaque, comisión del cobro…), con
// su «Se cobra» por tienda cuando hay una tienda elegida arriba.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// F11 · 0: «Activo» y «Se cobra» inmediatos (ui/Toggle + useToggleQueue; error → vuelve y «Reintentar»); la fila «Costo de la montura» pasó a la tarjeta de arriba (FrameCostCard).
// Escribe: DELETE /admin/costing/rules/:id, DELETE /admin/store-costs/:id, POST /admin/pricing/costs/toggle, POST
//          /admin/pricing/taxes, PUT /admin/costing/rules (toda escritura invalida la caché por prefijo)
// Usa: CostNameInput.jsx, HelpTip.jsx, adminOrders.js, finance/Accordion.jsx, finance/explain.js, finance/financeApi.js,
//      finance/model.js, icons.jsx, components/Feedback.jsx y 1 más
// Estilos: pnl-breakdown.css
// Lo usan: pricing/RulesView.jsx
import { useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../../i18n/LanguageContext.jsx";
import { useFeedback } from "../../components/Feedback.jsx";
import { money } from "../adminOrders.js";
import HelpTip from "../HelpTip.jsx";
import Icon from "../icons.jsx";
import FinAcc, { AccTotals } from "../finance/Accordion.jsx";
import { accordionView } from "../accountingModel.js";
import CostNameInput from "../CostNameInput.jsx";
import "../pnl-breakdown.css";
import Toggle from "../ui/Toggle.jsx";
import { useToggleQueue } from "../ui/useOptimisticToggle.js";
import { useToastRetry } from "../ui/toastRetry.jsx";
import { deleteCostItem, deleteCostRule, saveCostItem, saveCostRule, saveSalesTax, toggleRuleInStore } from "../finance/financeApi.js";
import { cadenceOf, landsOf, percentSharesOf, whoOf } from "../finance/explain.js";
import { blankItem, FREQUENCIES, groupOf, monthlyOf, round2, RULE_KINDS, slugOf, sumBy, TAX_CATEGORIES, TAX_DEFAULT_CATEGORY, taxOf } from "../finance/model.js";

const ICONS = { fixed: "store", variable: "trendUp", shared: "layers", perSale: "receipt", taxes: "clipboard" };
/** Categorías que se ofrecen en cada acordeón (todas valen en todos; estas van primero). */
const TAX_FIRST = { taxes: ["taxes_licenses", "payroll_taxes"] };

const sameRow = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const editable = (it) => ({
  id: it.id ?? null,
  establishment_id: it.establishment_id ?? null,
  kind: it.kind,
  category: it.category,
  tax_category: taxOf(it),
  description: it.description ?? "",
  amount: it.amount === "" ? "" : String(it.amount ?? ""),
  frequency: it.frequency || "monthly",
  amortize_months: it.amortize_months ?? "",
  starts_on: it.starts_on || "",
  ends_on: it.ends_on || "",
  vendor: it.vendor || "",
  notes: it.notes || "",
  active: it.active !== false,
  per_sale: it.per_sale === true,
  allocation: it.allocation ?? (it.establishment_id ? null : { method: "sales" }),
});

/** Una partida de costo, editable en su fila. */
function CostRow({ item, group, stores, allItems = [], activeCount = 0, salesCount, chainSales, canShare, onSaved, onError, onCancelNew }) {
  const { t, lang } = useLang();
  const { confirm } = useFeedback();
  const failToast = useToastRetry();
  const start = useMemo(() => editable(item), [item]);
  const [row, setRow] = useState(start);
  const [more, setMore] = useState(!item.id);
  const [busy, setBusy] = useState(false);
  // "saving" | "saved" | "error" | null — what the row says about itself.
  const [status, setStatus] = useState(null);
  // «Copiar a otras tiendas» (dueño, 17-nov-2026): el mismo costo en varias tiendas, cada copia editable por su lado.
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyTo, setCopyTo] = useState({});

  // ── Autoguardado (dueño, 13-nov-2026: «no se está autoguardando») ──────────
  //
  // Antes una partida solo se guardaba con Enter o con la ✓ pequeña: quien
  // cambiaba un importe y seguía a otra fila creía haberlo guardado y no. Y al
  // guardarse CUALQUIER fila se releía la vista y todas las demás volvían a lo
  // del servidor, perdiendo lo escrito y aún sin guardar. Ahora:
  //   · una fila ya guardada se guarda sola: al elegir en un desplegable o un
  //     interruptor, 1,2 s después de dejar de escribir, al salir de la fila y
  //     al cerrar la pantalla;
  //   · una fila nueva se guarda al salir de ella (o Enter) cuando ya tiene importe;
  //   · lo escrito NUNCA se pisa: ni por la relectura de otra fila ni por un
  //     error al guardar (se queda escrito, marcado, para reintentar);
  //   · dos guardados seguidos no se pierden: el segundo espera al primero.
  const rowRef = useRef(row);
  rowRef.current = row;
  const startRef = useRef(start);
  const lastSaved = useRef(null);
  const saving = useRef(false);
  const queued = useRef(null);
  const elRef = useRef(null);
  const alive = useRef(true);
  const hasFocus = () => Boolean(elRef.current && elRef.current.contains(document.activeElement));
  const clean = (r) => sameRow(r, startRef.current) || (lastSaved.current !== null && sameRow(r, lastSaved.current));
  const valid = (r) => String(r.amount).trim() !== "" && Number.isFinite(Number(r.amount));

  // El servidor trae una versión nueva (se guardó esta fila u otra): se adopta
  // solo si aquí no hay nada escrito sin guardar, y no mientras se escribe.
  useEffect(() => {
    const wasClean = clean(rowRef.current);
    startRef.current = start;
    if (wasClean && !hasFocus()) { lastSaved.current = null; setRow(start); }
  }, [start]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !item.id || !clean(row);
  const set = (k, v) => setRow((r) => ({ ...r, [k]: v }));
  const m = (v) => money(Number(v) || 0, "usd", lang);
  const storeOf = (id) => stores.find((s) => s.id === id);
  const sales = row.per_sale ? (row.establishment_id ? salesCount[row.establishment_id] ?? 0 : chainSales) : null;
  const monthly = monthlyOf(row, sales);

  /** Guarda `next`. `loud`: lo pidió la persona (Enter, ✓): un importe vacío se avisa. */
  const persist = async (next, { loud = false, onFail = null } = {}) => {
    if (!valid(next)) { if (loud) onError("adm.err.fin.bad_amount"); return; }
    if (saving.current) {
      // Una fila nueva no se encola: el segundo intento crearía otra partida.
      if (item.id) queued.current = next;
      return;
    }
    saving.current = true;
    if (alive.current) { setBusy(!item.id); setStatus("saving"); }
    try {
      await saveCostItem(next);
      lastSaved.current = next;
      if (alive.current) setStatus("saved");
      onSaved({ quiet: !loud });
    } catch (e) {
      if (onFail) {
        // Un interruptor (Activo / Se cobra en cada venta): vuelve a donde estaba y el aviso ofrece «Reintentar».
        if (alive.current) setStatus(null);
        onFail(e);
      } else {
        // Lo escrito se queda: se marca y se puede reintentar.
        if (alive.current) setStatus("error");
        onError(e.message);
      }
    } finally {
      saving.current = false;
      if (alive.current) setBusy(false);
      const q = queued.current;
      queued.current = null;
      if (q && !sameRow(q, lastSaved.current)) persist(q);
    }
  };
  /** Guarda lo que haya escrito, si hay algo y es válido. */
  const autosave = () => { const r = rowRef.current; if (!clean(r) || !item.id) persist(r); };

  // 1,2 s después de la última tecla (solo filas ya guardadas).
  useEffect(() => {
    if (!item.id || clean(row) || !valid(row)) return undefined;
    const id = setTimeout(() => persist(rowRef.current), 1200);
    return () => clearTimeout(id);
  }, [row]); // eslint-disable-line react-hooks/exhaustive-deps
  // «Guardado» se borra solo.
  useEffect(() => {
    if (status !== "saved") return undefined;
    const id = setTimeout(() => setStatus(null), 2200);
    return () => clearTimeout(id);
  }, [status]);
  // Al cerrar la pantalla, cambiar de pestaña o de tienda: lo pendiente se guarda.
  useEffect(() => {
    alive.current = true;
    const flush = () => { const r = rowRef.current; if (item.id && !clean(r) && valid(r) && !saving.current) saveCostItem(r).then(() => { lastSaved.current = r; }).catch(() => {}); };
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => { alive.current = false; document.removeEventListener("visibilitychange", onHide); window.removeEventListener("pagehide", flush); flush(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Desplegables e interruptores: el cambio se guarda al momento (fila ya guardada).
  const pick = (patch) => {
    const next = { ...rowRef.current, ...patch };
    setRow(next);
    if (item.id) persist(next);
  };
  // F11 · 0.A: el interruptor ya se movía al instante (la fila se guarda sola); ahora, si el servidor dice que no, vuelve atrás
  // y el aviso ofrece «Reintentar» (lo ESCRITO en otras casillas sigue sin pisarse).
  const flip = (k, v) => {
    const prev = rowRef.current[k];
    const next = { ...rowRef.current, [k]: v };
    setRow(next);
    if (item.id) persist(next, { onFail: (e) => { setRow((r) => ({ ...r, [k]: prev })); failToast(t(e.message || "adm.err.fin.save_failed"), () => flip(k, v)); } });
  };
  // Salir de la fila la guarda; y si quedó limpia, toma la versión del servidor.
  const onBlur = (e) => {
    if (e.currentTarget.contains(e.relatedTarget)) return;
    const r = rowRef.current;
    if (item.id ? !clean(r) : valid(r)) persist(r);
    else if (item.id && !sameRow(r, startRef.current)) { lastSaved.current = null; setRow(startRef.current); }
  };
  const remove = async () => {
    if (!item.id) return onCancelNew?.();
    if (!(await confirm({ tone: "danger", title: t("adm.fin.del.title"), message: t("adm.fin.del.body", { name: row.description || t(`adm.fin.tax.${row.tax_category}`) }) }))) return;
    setBusy(true);
    try {
      // Lo que quedara escrito ya no se guarda: la partida se va.
      lastSaved.current = rowRef.current;
      await deleteCostItem(item.id);
      onSaved();
    } catch (e) {
      onError(e.message);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const undo = () => { lastSaved.current = null; queued.current = null; setStatus(null); setRow(startRef.current); };
  const onKey = (e) => {
    if (e.key === "Enter" && dirty && e.target.tagName !== "BUTTON") { e.preventDefault(); persist(row, { loud: true }); }
    if (e.key === "Escape") { e.preventDefault(); if (item.id) undo(); else onCancelNew?.(); }
  };
  const cats = [...(TAX_FIRST[group] || []), ...TAX_CATEGORIES.filter((c) => !(TAX_FIRST[group] || []).includes(c))];
  const s = storeOf(row.establishment_id);

  // ── La partida dicha de corrido (finance/explain.js): de quién es, cada
  // cuánto y cuánto pesa al mes, quién la cargó este mes y dónde cae.
  const who = whoOf(row);
  const cad = cadenceOf(row, sales);
  const lands = landsOf(row);
  const shares = percentSharesOf(row, stores);
  const charged = (item.charged || []).map((c) => ({ ...c, store: storeOf(c.establishment_id) })).filter((c) => c.store);
  const whoText = who === "own" ? t("adm.fin.ex.own", { store: s?.code || "…" })
    : who === "perSaleOwn" ? t("adm.fin.ex.perSaleOwn", { store: s?.code || "…" })
    : who === "perSaleAll" ? t("adm.fin.ex.perSaleAll")
    : t("adm.fin.ex.shared", { n: activeCount });
  const howText = who !== "shared" ? "" : shares.length ? t("adm.fin.ex.byPercent", { list: shares.map((x) => `${x.code} ${x.pct} %`).join(" · ") }) : t("adm.fin.ex.bySales");
  const cadText = t(`adm.fin.ex.cad.${cad.key}`, { amount: m(cad.amount), monthly: m(cad.monthly), n: cad.n, times: cad.times, over: cad.over, month: cad.month || "—" });
  const landsText = t("adm.fin.ex.lands", { bucket: t(`adm.fin.ex.bucket.${lands.bucket}`), cat: t(`adm.fin.tax.${lands.tax}`), c: lands.schedule_c, s: lands.f1120s });

  return (
    <div ref={elRef} className={`fin-row ${row.active ? "" : "is-off"} ${dirty ? "is-dirty" : ""} ${busy ? "is-busy" : ""} ${status ? `is-${status}` : ""} ${dirty && !valid(row) ? "is-invalid" : ""}`} onKeyDown={onKey} onBlur={onBlur} role="row">
      <span className="fin-c name" role="cell">
        {item.id ? (
          <input className="fin-in" value={row.description} placeholder={t(`adm.fin.tax.${row.tax_category}`)} maxLength={160} aria-label={t("adm.fin.col.name")} onChange={(e) => set("description", e.target.value)} />
        ) : (
          // Fila nueva: el nombre se autocompleta con los costos que ya existen en cualquier tienda (CostNameInput.jsx).
          <CostNameInput value={row.description} items={allItems} storeCode={(id) => storeOf(id)?.code || ""} inputClassName="fin-in" autoFocus
            placeholder={t(`adm.fin.tax.${row.tax_category}`)} ariaLabel={t("adm.fin.col.name")} onChange={(v) => set("description", v)}
            onPick={(f) => setRow((r) => ({ ...r, ...f, tax_category: f.tax_category || r.tax_category, category: f.category || r.category, kind: r.per_sale || f.per_sale ? r.kind : f.kind || r.kind, establishment_id: r.establishment_id, allocation: r.allocation }))} />
        )}
      </span>
      <span className="fin-c store" role="cell" data-label={t("adm.fin.col.store")}>
        <select className="fin-in" value={row.establishment_id || ""} aria-label={t("adm.fin.col.store")}
          onChange={(e) => pick({ establishment_id: e.target.value || null, allocation: e.target.value ? null : rowRef.current.allocation || { method: "sales" } })}>
          {canShare && <option value="">{t("adm.fin.shared")}</option>}
          {stores.map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}
        </select>
        {s && <span className="fin-dot" style={{ background: s.color || "var(--adm-muted)" }} aria-hidden="true" />}
      </span>
      <span className="fin-c amount" role="cell" data-label={t("adm.fin.col.amount")}>
        <input className="fin-in num" inputMode="decimal" value={row.amount} placeholder="0.00" aria-label={t("adm.fin.col.amount")} aria-invalid={dirty && !valid(row) ? true : undefined} onChange={(e) => set("amount", e.target.value.replace(/[^\d.]/g, ""))} />
      </span>
      <span className="fin-c freq" role="cell" data-label={t("adm.fin.col.freq")}>
        {row.per_sale ? (
          <span className="fin-chip">{t("adm.fin.freq.per_sale")}</span>
        ) : (
          <select className="fin-in" value={row.frequency} aria-label={t("adm.fin.col.freq")} onChange={(e) => pick({ frequency: e.target.value })}>
            {FREQUENCIES.map((f) => <option key={f} value={f}>{t(`adm.fin.freq.${f}`)}</option>)}
          </select>
        )}
      </span>
      <span className="fin-c cat" role="cell" data-label={t("adm.fin.col.cat")}>
        <select className="fin-in" value={row.tax_category} aria-label={t("adm.fin.col.cat")}
          onChange={(e) => pick({ tax_category: e.target.value, category: TAX_DEFAULT_CATEGORY[e.target.value] })}>
          {cats.map((c) => <option key={c} value={c}>{t(`adm.fin.tax.${c}`)}</option>)}
        </select>
      </span>
      <span className="fin-c monthly num" role="cell" data-label={t("adm.fin.col.monthly")} title={row.per_sale ? t("adm.fin.perSaleMonthly", { n: sales ?? 0 }) : undefined}>
        {m(monthly)}
      </span>
      <span className="fin-c flag" role="cell" data-label={t("adm.fin.col.perSale")}>
        <Toggle on={row.per_sale} label={t("adm.fin.col.perSaleLong")} disabled={busy} saving={status === "saving"} onChange={(v) => flip("per_sale", v)} className="sq" />
      </span>
      <span className="fin-c flag" role="cell" data-label={t("adm.fin.col.active")}>
        <Toggle on={row.active} label={row.active ? t("adm.fin.on") : t("adm.fin.off")} disabled={busy} saving={status === "saving"} onChange={(v) => flip("active", v)} />
      </span>
      <span className="fin-c acts" role="cell">
        <button type="button" className={`fin-ib ${more ? "on" : ""}`} onClick={() => setMore((v) => !v)} aria-expanded={more} title={t("adm.fin.more")} aria-label={t("adm.fin.more")}><Icon name="moreH" size={13} /></button>
        {status === "saving" && <span className="fin-auto saving" role="status" title={t("adm.fin.autosaving")}><span className="fin-auto-spin" aria-hidden="true" /><span className="fin-auto-t">{t("adm.fin.autosaving")}</span></span>}
        {status === "saved" && !dirty && <span className="fin-auto saved" role="status" title={t("adm.fin.autosaved")}><Icon name="check" size={12} /><span className="fin-auto-t">{t("adm.fin.autosaved")}</span></span>}
        {dirty && status !== "saving" && <button type="button" className={`fin-ib ok ${status === "error" ? "retry" : ""}`} disabled={busy} onClick={() => persist(row, { loud: true })} title={t(status === "error" ? "adm.fin.retry" : "adm.fin.save")} aria-label={t(status === "error" ? "adm.fin.retry" : "adm.fin.save")}><Icon name="check" size={13} /></button>}
        {dirty && item.id && status !== "saving" && <button type="button" className="fin-ib" disabled={busy} onClick={undo} title={t("adm.fin.undo")} aria-label={t("adm.fin.undo")}><Icon name="undo" size={13} /></button>}
        {item.id && row.establishment_id && stores.length > 1 && <button type="button" className={`fin-ib ${copyOpen ? "on" : ""}`} disabled={busy} onClick={() => { setCopyTo({}); setCopyOpen((v) => !v); }} title={t("adm.cst.copy")} aria-label={t("adm.cst.copy")} aria-expanded={copyOpen}><Icon name="copy" size={13} /></button>}
        <button type="button" className="fin-ib warn" disabled={busy} onClick={remove} title={item.id ? t("adm.fin.delete") : t("adm.fin.cancel")} aria-label={item.id ? t("adm.fin.delete") : t("adm.fin.cancel")}><Icon name={item.id ? "trash" : "close"} size={13} /></button>
      </span>
      <div className={`fin-explain ${row.active ? "" : "off"}`} role="cell">
        <span className={`fin-who ${who}`} title={t(`adm.fin.ex.hint.${who}`)}>
          {s ? <span className="fin-dot" style={{ background: s.color || "var(--adm-muted)" }} aria-hidden="true" /> : <Icon name={who === "shared" ? "layers" : "receipt"} size={11} />}
          {whoText}
        </span>
        {howText && <span className="fin-ex-i">{howText}</span>}
        <span className="fin-ex-i"><b>{cadText}</b></span>
        {row.active && charged.length > 0 && (who === "shared" || who === "perSaleAll") && (
          <span className="fin-ex-i fin-ex-split" title={t("adm.fin.ex.thisMonthHint")}>
            {t("adm.fin.ex.thisMonth")}{" "}
            {charged.map((c) => (
              <span key={c.establishment_id} className="fin-ex-part"><span className="fin-dot" style={{ background: c.store.color || "var(--adm-muted)" }} aria-hidden="true" />{c.store.code} {m(c.amount)}</span>
            ))}
          </span>
        )}
        <span className="fin-ex-i fin-ex-lands">{landsText}</span>
        {!row.active && <span className="fin-ex-i fin-ex-off">{t("adm.fin.ex.off")}</span>}
        {row.active && row.ends_on && <span className="fin-ex-i">{t("adm.fin.ex.until", { date: row.ends_on })}</span>}
      </div>
      {copyOpen && (() => {
        const key = String(row.description || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
        const sibOf = (sid) => (key ? allItems.find((it) => it.id !== item.id && it.establishment_id === sid && String(it.description || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim() === key) : null);
        const others = stores.filter((x) => x.id !== row.establishment_id);
        const doCopy = async () => {
          const ids = others.filter((x) => copyTo[x.id]).map((x) => x.id);
          if (!ids.length) return;
          setBusy(true);
          try {
            const same = { kind: row.kind, category: row.category, tax_category: row.tax_category, description: row.description, amount: row.amount, frequency: row.frequency, amortize_months: row.amortize_months, starts_on: row.starts_on, ends_on: row.ends_on, vendor: row.vendor, notes: row.notes, active: row.active, per_sale: row.per_sale };
            for (const sid of ids) {
              const sib = sibOf(sid);
              await saveCostItem(sib ? { ...editable(sib), ...same } : { ...same, id: null, establishment_id: sid, allocation: null });
            }
            setCopyOpen(false);
            onSaved();
          } catch (e) { onError(e.message); } finally { if (alive.current) setBusy(false); }
        };
        return (
          <div className="cst-copy" role="cell">
            <b>{t("adm.cst.copyTitle")}</b>
            {others.map((x) => {
              const sib = sibOf(x.id);
              return (
                <label key={x.id}>
                  <input type="checkbox" checked={Boolean(copyTo[x.id])} onChange={(e) => setCopyTo((c) => ({ ...c, [x.id]: e.target.checked }))} />
                  <b>{x.code}</b> {sib ? <small>{t("adm.cst.hasIt", { v: m(sib.amount) })}</small> : null}
                </label>
              );
            })}
            <button type="button" className="btn-xs" onClick={() => setCopyTo(Object.fromEntries(others.map((x) => [x.id, true])))}>{t("adm.cst.all")}</button>
            <button type="button" className="btn-xs primary" disabled={busy || !others.some((x) => copyTo[x.id])} onClick={doCopy}><Icon name="copy" size={12} /> {t("adm.cst.copyDo")}</button>
            <small>{t("adm.cst.copyHint")}</small>
          </div>
        );
      })()}
      {more && (
        <div className="fin-more" role="cell">
          <label>{t("adm.fin.f.starts")}<input type="date" className="fin-in" value={row.starts_on} onChange={(e) => set("starts_on", e.target.value)} /></label>
          <label>{t("adm.fin.f.ends")}<input type="date" className="fin-in" value={row.ends_on} onChange={(e) => set("ends_on", e.target.value)} /></label>
          {row.frequency === "one_time" && !row.per_sale && (
            <label>{t("adm.fin.f.amortize")}<HelpTip topic="fin.amortize" /><input type="number" min="1" max="120" className="fin-in num" value={row.amortize_months} onChange={(e) => set("amortize_months", e.target.value)} /></label>
          )}
          {!row.establishment_id && !row.per_sale && (
            <label>{t("adm.fin.f.alloc")}<HelpTip topic="fin.shared" />
              <select className="fin-in" value={row.allocation?.method === "percent" ? "percent" : "sales"} onChange={(e) => (e.target.value === "percent" ? set("allocation", { method: "percent", shares: row.allocation?.shares || {} }) : pick({ allocation: { method: "sales" } }))}>
                <option value="sales">{t("adm.fin.f.bySales")}</option>
                <option value="percent">{t("adm.fin.f.byPercent")}</option>
              </select>
            </label>
          )}
          {!row.establishment_id && !row.per_sale && row.allocation?.method === "percent" && stores.map((x) => (
            <label key={x.id} className="pct">{x.code}
              <input type="number" min="0" max="100" className="fin-in num" value={row.allocation.shares?.[x.id] ?? ""} onChange={(e) => set("allocation", { method: "percent", shares: { ...row.allocation.shares, [x.id]: e.target.value === "" ? undefined : Number(e.target.value) } })} /> %
            </label>
          ))}
          <label>{t("adm.fin.f.kind")}
            <select className="fin-in" value={row.kind} onChange={(e) => pick({ kind: e.target.value })} disabled={row.per_sale}>
              <option value="fixed">{t("adm.fin.kind.fixed")}</option>
              <option value="variable">{t("adm.fin.kind.variable")}</option>
            </select>
          </label>
          <label>{t("adm.fin.f.vendor")}<input className="fin-in" value={row.vendor} maxLength={120} onChange={(e) => set("vendor", e.target.value)} /></label>
          <label className="wide">{t("adm.fin.f.notes")}<input className="fin-in" value={row.notes} maxLength={500} onChange={(e) => set("notes", e.target.value)} /></label>
        </div>
      )}
    </div>
  );
}

function Head({ perSale }) {
  const { t } = useLang();
  return (
    <div className="fin-row fin-head" role="row">
      <span className="fin-c name" role="columnheader">{t("adm.fin.col.name")}</span>
      <span className="fin-c store" role="columnheader">{t("adm.fin.col.store")}</span>
      <span className="fin-c amount" role="columnheader">{perSale ? t("adm.fin.col.amountSale") : t("adm.fin.col.amount")}</span>
      <span className="fin-c freq" role="columnheader">{t("adm.fin.col.freq")}<HelpTip topic="fin.frequency" /></span>
      <span className="fin-c cat" role="columnheader">{t("adm.fin.col.cat")}<HelpTip topic="fin.taxCategory" /></span>
      <span className="fin-c monthly num" role="columnheader">{t("adm.fin.col.monthly")}<HelpTip topic="fin.monthly" /></span>
      <span className="fin-c flag" role="columnheader" title={t("adm.fin.col.perSaleLong")}>{t("adm.fin.col.perSale")}<HelpTip topic="fin.perSale" /></span>
      <span className="fin-c flag" role="columnheader">{t("adm.fin.col.active")}<HelpTip topic="fin.active" /></span>
      <span className="fin-c acts" role="columnheader" />
    </div>
  );
}

/** Las reglas de la ficha de costo que se cobran en cada venta (laboratorio, empaque, comisión del cobro…). */
function RuleTable({ rules, store, isStore, salesCount, onSaved, onError }) {
  const { t, lang } = useLang();
  const { confirm } = useFeedback();
  // Cada regla guarda por su cuenta: antes un solo «ocupado» para toda la tabla
  // hacía que guardar una mientras otra seguía en camino se perdiera sin aviso.
  const [busySet, setBusySet] = useState(() => new Set());
  const busy = { has: (k) => busySet.has(k) };
  const [draft, setDraft] = useState(null);
  const [edits, setEdits] = useState({});
  // F11 · 0.A — «Activo» y «Se cobra» de cada regla se mueven en el mismo fotograma del clic: `ov` guarda lo que la
  // persona acaba de poner (por regla) hasta que llega la relectura; la escritura es la de siempre y va por detrás.
  const [ov, setOv] = useState({});
  const failToast = useToastRetry();
  const toggles = useToggleQueue({ onIdle: ({ wrote }) => { if (wrote) onSaved({ quiet: true }); } });
  const rulesView = useMemo(() => rules.map((r) => (ov[r.id] ? { ...r, ...ov[r.id] } : r)), [rules, ov]);
  // La relectura trajo datos nuevos y no queda nada en camino: el servidor vuelve a mandar.
  useEffect(() => { if (!toggles.busy()) setOv({}); }, [rules]); // eslint-disable-line react-hooks/exhaustive-deps
  const flipRule = (r, field, next) => {
    const put = (v) => setOv((x) => ({ ...x, [r.id]: { ...x[r.id], [field]: v } }));
    toggles.run(`${field}:${r.id}`, next, {
      base: !next,
      apply: put,
      revert: put,
      send: (v) => (field === "active"
        ? saveCostRule({ id: r.id, kind: r.kind, match_key: r.match_key, label: r.label, amount: r.amount, unit: r.unit, active: v, sort_order: r.sort_order ?? 0, notes: r.notes ?? null })
        : toggleRuleInStore({ refId: r.id, store, enabled: v })),
      onFail: (e, retry) => failToast(t(e.message || "adm.err.fin.save_failed"), retry),
    });
  };
  const m = (v) => money(Number(v) || 0, "usd", lang);
  const run = async (key, fn, opts) => {
    if (busySet.has(key)) return;
    setBusySet((x) => new Set(x).add(key));
    try { await fn(); onSaved(opts); } catch (e) { onError(e.message); } finally { setBusySet((x) => { const n = new Set(x); n.delete(key); return n; }); }
  };
  const save = (r, patch, opts) => run(r.id, () => saveCostRule({ id: r.id, kind: r.kind, match_key: r.match_key, label: r.label, amount: r.amount, unit: r.unit, active: r.active, sort_order: r.sort_order ?? 0, notes: r.notes ?? null, ...patch }), opts);
  /** El importe escrito se guarda al salir de la casilla (autoguardado) si es un número. */
  const saveAmount = (r, val, opts) => {
    if (val === String(r.amount)) return;
    if (val.trim() === "" || !Number.isFinite(Number(val))) { if (!opts?.quiet) onError("adm.err.fin.bad_amount"); return; }
    save(r, { amount: Number(val) }, opts);
  };
  const remove = async (r) => {
    if (!(await confirm({ tone: "danger", title: t("adm.fin.del.title"), message: t("adm.fin.del.ruleBody", { name: r.label }) }))) return;
    run(r.id, () => deleteCostRule(r.id));
  };
  const add = async () => {
    const label = String(draft.label || "").trim();
    if (!label || !Number.isFinite(Number(draft.amount))) return onError("adm.err.fin.bad_amount");
    await run("new", () => saveCostRule({ kind: draft.kind, match_key: slugOf(label), label, amount: Number(draft.amount), unit: draft.kind === "order_percent" ? "percent" : "fixed", active: true, sort_order: 50 }));
    setDraft(null);
  };
  const totalSales = Object.values(salesCount).reduce((a, b) => a + b, 0);
  return (
    <div className="fin-rules" role="table" aria-label={t("adm.fin.rules.title")}>
      <div className="fin-sub-h">
        <h4>{t("adm.fin.rules.title")}<HelpTip topic="fin.perSaleRules" /></h4>
        {!isStore && <small className="muted">{t("adm.fin.rules.storeHint")}</small>}
        <button type="button" className="btn-xs" onClick={() => setDraft({ kind: "order_fixed", label: "", amount: "" })} disabled={Boolean(draft)}><Icon name="plus" size={12} /> {t("adm.fin.rules.add")}</button>
      </div>
      {draft && (
        <div className="fin-rrow is-dirty">
          <input className="fin-in" autoFocus placeholder={t("adm.fin.rules.namePh")} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") add(); if (e.key === "Escape") setDraft(null); }} />
          <select className="fin-in" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
            {RULE_KINDS.map((k) => <option key={k} value={k}>{t(`adm.fin.rk.${k}`)}</option>)}
          </select>
          <input className="fin-in num" inputMode="decimal" placeholder={draft.kind === "order_percent" ? "%" : "$"} value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value.replace(/[^\d.]/g, "") })} />
          <span />
          <span className="fin-c acts">
            <button type="button" className="fin-ib ok" onClick={add} disabled={busy.has("new")} aria-label={t("adm.fin.save")} title={t("adm.fin.save")}><Icon name="check" size={13} /></button>
            <button type="button" className="fin-ib warn" onClick={() => setDraft(null)} aria-label={t("adm.fin.cancel")} title={t("adm.fin.cancel")}><Icon name="close" size={13} /></button>
          </span>
        </div>
      )}
      {rulesView.filter((r) => r.kind !== "frame_cost").map((r) => {
        const val = edits[r.id] ?? String(r.amount);
        const changed = val !== String(r.amount);
        return (
          <div key={r.id} className={`fin-rrow ${r.active ? "" : "is-off"} ${busy.has(r.id) ? "is-busy" : ""} ${changed ? "is-dirty" : ""}`}>
            <span className="fin-c name"><b>{r.label}</b><small className="muted"> · {t(`adm.fin.rk.${r.kind}`)}</small></span>
            <span className="fin-c amount" data-label={t("adm.fin.col.amount")}>
              <input className="fin-in num" inputMode="decimal" value={val} aria-label={`${t("adm.fin.col.amount")} · ${r.label}`}
                onChange={(e) => setEdits((x) => ({ ...x, [r.id]: e.target.value.replace(/[^\d.]/g, "") }))}
                onBlur={() => saveAmount(r, val, { quiet: true })}
                onKeyDown={(e) => { if (e.key === "Enter" && changed) saveAmount(r, val); if (e.key === "Escape") setEdits((x) => ({ ...x, [r.id]: String(r.amount) })); }} />
              <span className="fin-unit">{r.unit === "percent" ? "%" : "$"}</span>
            </span>
            <span className="fin-c monthly num muted" data-label={t("adm.fin.col.monthly")} title={t("adm.fin.rules.estHint")}>
              {r.kind === "order_fixed" ? m(isStore && r.enabled === false ? 0 : round2(r.amount * totalSales)) : r.unit === "percent" ? t("adm.fin.rules.ofSale") : t("adm.fin.rules.perPayment")}
            </span>
            <span className="fin-c flag" data-label={t("adm.fin.col.active")}>
              <Toggle on={r.active} label={r.active ? t("adm.fin.on") : t("adm.fin.off")} saving={toggles.isPending(`active:${r.id}`)} onChange={(v) => flipRule(r, "active", v)} />
            </span>
            <span className="fin-c flag" data-label={t("adm.fin.rules.inStore")}>
              {isStore ? (
                <Toggle on={r.enabled} label={t("adm.fin.rules.inStoreLong")} disabled={!r.active} saving={toggles.isPending(`enabled:${r.id}`)} className="sq" testId={`rule-charge-${r.id}`} onChange={(v) => flipRule(r, "enabled", v)} />
              ) : <span className="muted">—</span>}
            </span>
            <span className="fin-c acts">
              {changed && <button type="button" className="fin-ib ok" onClick={() => saveAmount(r, val)} aria-label={t("adm.fin.save")} title={t("adm.fin.save")}><Icon name="check" size={13} /></button>}
              <button type="button" className="fin-ib warn" onClick={() => remove(r)} aria-label={t("adm.fin.delete")} title={t("adm.fin.delete")}><Icon name="trash" size={13} /></button>
            </span>
          </div>
        );
      })}
      {!rules.length && <p className="fin-empty">{t("adm.fin.rules.empty")}</p>}
    </div>
  );
}

function SalesTaxRow({ taxes, onSaved, onError }) {
  const { t } = useLang();
  const [v, setV] = useState(String(taxes.rate_pct ?? 0));
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(String(taxes.rate_pct ?? 0)), [taxes.rate_pct]);
  const changed = v !== String(taxes.rate_pct ?? 0);
  const store = async (opts) => {
    if (busy || !changed || v === "" || !Number.isFinite(Number(v))) return;
    setBusy(true);
    try { await saveSalesTax(v); onSaved(opts); } catch (err) { onError(err.message); } finally { setBusy(false); }
  };
  const save = (e) => { e.preventDefault(); store(); };
  return (
    <form className="fin-taxrate" onSubmit={save}>
      <label htmlFor="fin-tax-rate">{t("adm.fin.taxRate")}<HelpTip topic="fin.salesTax" /></label>
      <input id="fin-tax-rate" className="fin-in num" type="number" step="0.01" min="0" max="50" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => store({ quiet: true })} />
      <span className="fin-unit">%</span>
      {changed && <button className="btn-xs primary" disabled={busy}>{t("adm.fin.save")}</button>}
      {taxes.source !== "database" && <span className="pp-badge">{t("adm.price.costs.taxEnv")}</span>}
      <small className="muted">{t("adm.fin.taxRateHint")}</small>
    </form>
  );
}

/**
 * Los cinco acordeones de costos. `data` = GET /admin/finance/rules;
 * `scopeStore` = la tienda elegida arriba (null = todas: el maestro).
 */
export default function CostsAccordions({ data, scopeStore, open, onToggle, onSaved, onError, accounts = null, periodLabel = "", onLine = null }) {
  const { t, lang } = useLang();
  const [drafts, setDrafts] = useState({});
  const stores = useMemo(() => data.stores.filter((s) => s.is_active || data.items.some((i) => i.establishment_id === s.id)), [data]);
  const canShare = true;
  // Entre cuántas tiendas se reparte un compartido: las ACTIVAS (lib/financial-statement.ts).
  const activeCount = data.stores.filter((x) => x.is_active).length;
  const chainSales = Object.values(data.sales_count || {}).reduce((a, b) => a + b, 0);
  const visible = useMemo(() => data.items.filter((it) => !scopeStore || !it.establishment_id || it.establishment_id === scopeStore), [data.items, scopeStore]);
  // El orden de las filas se fija al abrir la pantalla (activas primero, de mayor
  // a menor) y NO cambia mientras se trabaja: con el autoguardado cada cambio
  // relee la vista, y una fila que salta de sitio mientras se escribe en la de
  // al lado desorienta y se lleva el foco. Lo que se añade después va arriba.
  const rank = useRef(new Map());
  const newest = useRef(0);
  const byGroup = useMemo(() => {
    const out = { fixed: [], variable: [], shared: [], perSale: [], taxes: [] };
    for (const it of visible) out[groupOf(it)].push(it);
    const first = rank.current.size === 0;
    const natural = (a, b) => (b.active !== false) - (a.active !== false) || (Number(b.monthly) || 0) - (Number(a.monthly) || 0);
    for (const k of Object.keys(out)) {
      out[k].sort(natural);
      out[k].forEach((it, i) => { if (!rank.current.has(it.id)) rank.current.set(it.id, first ? i : (newest.current -= 1)); });
      out[k].sort((a, b) => rank.current.get(a.id) - rank.current.get(b.id));
    }
    return out;
  }, [visible]);
  const storeCode = (id) => stores.find((s) => s.id === id) || data.stores.find((s) => s.id === id);
  const pnlStore = (id) => data.pnl?.stores?.find((s) => s.establishment_id === id);

  const splitOf = (list, group) => {
    const live = list.filter((i) => i.active !== false);
    if (group === "shared") {
      // El reparto REAL de este mes (por ventas o por %), del resultado de la tienda.
      return (data.pnl?.stores || []).filter((s) => !scopeStore || s.establishment_id === scopeStore).filter((s) => s.shared).map((s) => ({ code: s.code, color: storeCode(s.establishment_id)?.color, amount: s.shared }));
    }
    // F21: la pastilla de cada tienda es lo CARGADO en el período (lo que suma la cabecera), no lo configurado; sin lo cargado (servidor viejo), lo configurado.
    const m = new Map();
    for (const i of live) {
      if (Array.isArray(i.charged)) for (const c of i.charged) { if (c.establishment_id && i.establishment_id) m.set(c.establishment_id, (m.get(c.establishment_id) || 0) + (Number(c.amount) || 0)); }
      else if (i.establishment_id) m.set(i.establishment_id, (m.get(i.establishment_id) || 0) + (Number(i.monthly) || 0));
    }
    const rows = [...m.entries()].map(([id, amount]) => ({ code: storeCode(id)?.code || "…", color: storeCode(id)?.color, amount: round2(amount) }));
    const shared = live.filter((i) => !i.establishment_id).reduce((a, i) => a + (Number(i.monthly) || 0), 0);
    if (shared) rows.push({ code: t("adm.fin.sharedShort"), color: null, amount: round2(shared) });
    return rows;
  };
  const totalOf = (list) => round2(list.filter((i) => i.active !== false).reduce((a, i) => a + (Number(i.monthly) || 0), 0));
  const addDraft = (group) => setDrafts((d) => ({ ...d, [group]: blankItem(group, { storeId: scopeStore, firstStoreId: stores[0]?.id }) }));
  const savedDraft = (group, opts) => { setDrafts((d) => ({ ...d, [group]: null })); onSaved(opts); };

  const body = (group) => (
    <div className="fin-table" role="table" aria-label={t(`adm.fin.acc.${group}`)}>
      <Head perSale={group === "perSale"} />
      {drafts[group] && (
        <CostRow key="new" item={drafts[group]} group={group} stores={stores} allItems={data.items} activeCount={activeCount} salesCount={data.sales_count || {}} chainSales={chainSales} canShare={canShare}
          onSaved={(opts) => savedDraft(group, opts)} onError={onError} onCancelNew={() => setDrafts((d) => ({ ...d, [group]: null }))} />
      )}
      {byGroup[group].map((it) => (
        <CostRow key={it.id} item={it} group={group} stores={stores} allItems={data.items} activeCount={activeCount} salesCount={data.sales_count || {}} chainSales={chainSales} canShare={canShare} onSaved={onSaved} onError={onError} />
      ))}
      {!byGroup[group].length && !drafts[group] && <p className="fin-empty">{t(`adm.fin.empty.${group}`)}</p>}
    </div>
  );
  const addBtn = (group) => (
    <button type="button" className="btn-xs" onClick={() => addDraft(group)} disabled={Boolean(drafts[group])} title={t("adm.fin.add")}>
      <Icon name="plus" size={12} /> <span className="fin-hide-s">{t("adm.fin.add")}</span>
    </button>
  );

  const rules = data.rules || [];
  // Fijos por venta del encabezado: con una tienda elegida, SUS ventas y solo las reglas que esa tienda
  // cobra («Se cobra»); antes multiplicaba por las ventas de toda la cadena (dueño, 17-nov-2026: «por qué
  // sale el 494»: $4 de Op3 + $10 × 49 ventas de todas las tiendas). Igual que el libro (lib/financial-statement.ts).
  const scopedSales = scopeStore ? Number(data.sales_count?.[scopeStore] ?? 0) : chainSales;
  // F21 · P3: lo cargado en el período por acordeón: del servidor (`accordions`) o, sin él, de lo cargado de cada partida; la tienda en vista.
  const w = (scopeStore ? pnlStore(scopeStore) : data.pnl?.total)?.waterfall || null;
  const viewOf = (g) => {
    const id = g === "perSale" ? "per_sale" : g;
    const v = accordionView(id, { accordions: accounts?.accordions || null, items: data.items, scopeStore });
    // Sin el servidor nuevo, lo cargado por venta y por comisión sale de la propia cascada (no se calcula aquí).
    if (v.source === "none" && w) {
      if (id === "per_sale" && w.per_sale_total != null) return { ...v, charged: Number(w.per_sale_total), line: "cogs", source: "cascade", reason: undefined };
      if (id === "commissions" && w.variable?.seller_commission != null) return { ...v, charged: Number(w.variable.seller_commission), line: "seller_commission", source: "cascade", reason: undefined };
    }
    return v;
  };
  const headOf = (g, configured, unit = "month") => {
    const v = viewOf(g);
    return <AccTotals id={g} view={{ ...v, configured: v.configured ?? configured, unit: v.configured != null ? v.unit : unit }} periodLabel={periodLabel} onLine={onLine} />;
  };
  const unitSum = byGroup.perSale.filter((i) => i.active !== false).reduce((a, i) => a + (Number(i.amount) || 0), 0) + rules.filter((r) => r.active && r.kind === "order_fixed" && (!scopeStore || r.enabled !== false)).reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const pnlShown = (k) => (scopeStore ? Number(pnlStore(scopeStore)?.[k]) || 0 : Number(data.pnl?.total?.[k]) || 0);

  return (
    <>
      <p className="fin-autonote" role="note"><Icon name="save" size={12} /> {t("adm.fin.autosaveNote")}</p>
      {["fixed", "variable", "shared"].map((g) => (
        <FinAcc key={g} id={g} icon={ICONS[g]} title={t(`adm.fin.acc.${g}`)} help={`fin.acc.${g}`} count={byGroup[g].length}
          head={headOf(g, totalOf(byGroup[g]))} split={splitOf(byGroup[g], g)} open={open.has(g)} onToggle={onToggle} actions={addBtn(g)}>
          {body(g)}
        </FinAcc>
      ))}
      <FinAcc id="perSale" icon={ICONS.perSale} title={t("adm.fin.acc.perSale")} help="fin.acc.perSale" count={byGroup.perSale.length + rules.filter((r) => r.kind !== "frame_cost").length}
        head={headOf("perSale", round2(unitSum), "sale")} split={splitOf(byGroup.perSale, "perSale")}
        open={open.has("perSale")} onToggle={onToggle} actions={addBtn("perSale")}>
        <p className="fin-note"><Icon name="info" size={12} /> {t("adm.fin.perSaleNote", { n: scopeStore ? data.sales_count?.[scopeStore] ?? 0 : chainSales, fees: money(pnlShown("payment_fees"), "usd", lang) })}</p>
        {body("perSale")}
        <RuleTable rules={rules} store={scopeStore || "all"} isStore={Boolean(scopeStore)} salesCount={scopeStore ? { [scopeStore]: data.sales_count?.[scopeStore] ?? 0 } : data.sales_count || {}} onSaved={onSaved} onError={onError} />
      </FinAcc>
      <FinAcc id="taxes" icon={ICONS.taxes} title={t("adm.fin.acc.taxes")} help="fin.acc.taxes" count={byGroup.taxes.length}
        head={headOf("taxes", totalOf(byGroup.taxes))} split={splitOf(byGroup.taxes, "taxes")} open={open.has("taxes")} onToggle={onToggle} actions={addBtn("taxes")}>
        <SalesTaxRow taxes={data.taxes} onSaved={onSaved} onError={onError} />
        {body("taxes")}
      </FinAcc>
    </>
  );
}

