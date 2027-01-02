// Dónde se usa: «Estado mensual de la tienda» → pestaña «Por partida» (StoreMonthStatement.jsx).
// Lee GET /admin/store-costs/accounts (el plan de cuentas fijo: 4100 ventas, 5xxx costo de lo vendido,
// 6xxx gastos variables, 7xxx gastos fijos) y, al abrir una cuenta, GET /admin/store-costs/accounts/:code
// (costos, conceptos y ventas con su desglose). El servidor calcula TODO; aquí solo se pinta.
// Palabras: «Devengado» (lo que el período consumió o ganó), «A pagar según calendario» (por frecuencia y
// fecha de inicio) y «Consumido en N ventas». Nunca «Pagado»: el sistema no registra pagos reales a proveedores.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: CostBreakdown.jsx, adminApi.js, adminCache.js, exportUtils.js, icons.jsx, storeMonthStatementModel.js,
//      config/tenant.js
// Lo usan: StoreMonthStatement.jsx
import { useCallback, useEffect, useMemo, useState } from "react";
import Icon from "./icons.jsx";
import { adminGet } from "./adminApi.js";
import { useRefreshBump } from "./adminCache.js";
import CostBreakdown from "./CostBreakdown.jsx";
import { downloadText, printHtml as printDocument, rowsToCsv } from "./exportUtils.js";
import { TENANT } from "../config/tenant.js";
import { acc, dayText, monthLabel, pctText } from "./storeMonthStatementModel.js";

const PATH = "/admin/store-costs/accounts";
const TTL = 60_000;
const SECTIONS = ["income", "cogs", "variable", "fixed"];
const SORTS = ["code", "amount", "variation", "cost"];
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const nameOf = (a, lang) => (lang === "en" ? a.name.en : a.name.es);
const monthEnd = (ym) => { const [y, mo] = ym.split("-").map(Number); return `${ym}-${String(new Date(y, mo, 0).getDate()).padStart(2, "0")}`; };

/** Serie mensual en una línea mínima (solo con 2+ meses). El último punto se marca. */
function Spark({ points, label }) {
  if (!points || points.length < 2) return <span className="sms-spark none" aria-hidden="true" />;
  const max = Math.max(...points, 0), min = Math.min(...points, 0);
  const span = max - min || 1;
  const w = 64, h = 20;
  const xy = points.map((v, i) => [(i / (points.length - 1)) * (w - 4) + 2, h - 3 - ((v - min) / span) * (h - 6)]);
  return (
    <svg className="sms-spark" viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={label}>
      <polyline points={xy.map((p) => p.join(",")).join(" ")} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={xy[xy.length - 1][0]} cy={xy[xy.length - 1][1]} r="2" fill="currentColor" />
    </svg>
  );
}

function Variation({ p, t, bad }) {
  if (!p || p.variation_pct === null) return <span className="sms-delta none">{t("adm.sms.noPrev")}</span>;
  const up = p.variation > 0, flat = p.variation === 0;
  const good = flat ? null : bad ? !up : up;
  return <span className={`sms-delta ${flat ? "flat" : good ? "good" : "bad"}`}><span aria-hidden="true">{flat ? "▬" : up ? "▲" : "▼"}</span><b>{flat ? pctText(0) : `${up ? "+" : "−"}${pctText(Math.abs(p.variation_pct))}`}</b></span>;
}

const countText = (a, t) => {
  if (a.count.kind === "items") return a.count.n === 1 ? t("adm.sms.ac.item1") : t("adm.sms.ac.items", { n: a.count.n });
  if (a.count.kind === "sales") return a.basis === "consumed" ? t("adm.sms.ac.consumed", { n: a.count.n }) : t("adm.sms.ac.salesN", { n: a.count.n });
  return "";
};

function Detail({ a, query, t, m, lang, stores }) {
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading");
  const [page, setPage] = useState(1);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let on = true;
    setState("loading");
    adminGet(`${PATH}/${a.code}`, { query: { ...query, page, page_size: 10 }, ttl: TTL, force: tick > 0 })
      .then((d) => { if (on) { setData(d); setState("ok"); } })
      .catch(() => { if (on) setState("error"); });
    return () => { on = false; };
  }, [a.code, query.store, query.from, query.to, page, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const storeOf = (id) => stores.find((s) => s.id === id);
  const max = Math.max(...a.by_store.map((s) => Math.abs(s.accrued)), 0.01);
  return (
    <div className="sms-ac-detail" id={`sms-ac-d-${a.code}`} data-testid={`sms-ac-detail-${a.code}`} aria-busy={state === "loading" || undefined}>
      {a.by_store.length > 1 && (
        <ul className="sms-ac-stores-bars" aria-label={t("adm.sms.ac.byStore")}>
          {a.by_store.map((s) => (
            <li key={s.store_id} style={{ "--chip": storeOf(s.store_id)?.color || "var(--adm-muted)" }}>
              <span className="sms-ac-sname"><i className="dot" aria-hidden="true" />{s.code}</span>
              <span className="sms-ac-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (Math.abs(s.accrued) / max) * 100)}%` }} /></span>
              <b className="num">{m(s.accrued)}</b>
            </li>
          ))}
        </ul>
      )}
      {state === "loading" && !data && <div className="sms-skel"><div className="skel-line w40" /><div className="skel-line" /><div className="skel-line" /></div>}
      {state === "error" && <p className="sms-fail inline" role="alert">{t("adm.sms.loadFailed")} <button type="button" className="adm-btn ghost" onClick={() => setTick((n) => n + 1)}>{t("adm.sms.retry")}</button></p>}
      {data && (
        <div className={state === "loading" ? "adm-revalidating" : undefined}>
          {data.items.length > 0 && (
            <ul className="sms-ac-list" aria-label={t("adm.sms.ac.items", { n: data.items.length })}>
              {data.items.map((it) => (
                <li key={it.item_id}>
                  <div><b>{it.description || t("adm.sms.ac.noName")}</b>{it.vendor && <small>{it.vendor}</small>}{it.frequency && <span className="sms-tag">{t(`adm.sms.freq.${it.frequency}`)}</span>}</div>
                  <div className="sms-ac-fig"><span>{t("adm.sms.ac.accrued")} <b className="num">{m(it.accrued)}</b></span>{it.cash_due !== null && <span>{t("adm.sms.ac.cashDue")} <b className="num">{m(it.cash_due)}</b></span>}</div>
                </li>
              ))}
            </ul>
          )}
          {data.lines.length > 0 && (
            <ul className="sms-ac-list" aria-label={t("adm.sms.ac.lines")}>
              {data.lines.map((l) => <li key={l.label}><div><b>{l.label}</b>{l.units > 0 && <small>{t("adm.sms.ac.units", { n: l.units })}</small>}</div><div className="sms-ac-fig"><b className="num">{m(l.amount)}</b></div></li>)}
            </ul>
          )}
          {data.sales && data.sales.total_rows > 0 && (
            <>
              <p className="sms-ac-subhead">{t("adm.sms.ac.salesHead", { n: data.sales.total_rows })}</p>
              <ul className="sms-ac-list sales">
                {data.sales.rows.map((r) => (
                  <li key={r.order_id}>
                    <div><CostBreakdown orderId={r.order_id} title={t("adm.cb.title")}><span className="sms-ac-order">{r.sale_id || r.order_id.slice(-8)}</span></CostBreakdown><small>{dayText(r.date, lang)}{stores.length > 1 ? ` · ${r.store_name}` : ""}</small></div>
                    <div className="sms-ac-fig"><b className="num">{m(r.amount)}</b></div>
                  </li>
                ))}
              </ul>
              {data.sales.total_rows > data.sales.page_size && (
                <div className="sms-ac-pager">
                  <button type="button" className="adm-btn ghost" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}><Icon name="chevronLeft" size={13} /> {t("adm.sms.ac.prev")}</button>
                  <span>{t("adm.sms.ac.page", { a: page, b: Math.ceil(data.sales.total_rows / data.sales.page_size) })}</span>
                  <button type="button" className="adm-btn ghost" onClick={() => setPage((p) => p + 1)} disabled={page * data.sales.page_size >= data.sales.total_rows}>{t("adm.sms.ac.next")} <Icon name="chevronRight" size={13} /></button>
                </div>
              )}
            </>
          )}
          {!data.items.length && !data.lines.length && !(data.sales && data.sales.total_rows) && <p className="sms-empty">{t("adm.sms.ac.noDetail")}</p>}
          <p className={`sms-recon-state ${data.detail_reconciles ? "ok" : "bad"}`} role="status">
            <span aria-hidden="true">{data.detail_reconciles ? "✓" : "✕"}</span> {data.detail_reconciles ? t("adm.sms.ac.detailOk", { a: m(data.detail_sum) }) : t("adm.sms.ac.detailBad", { a: m(data.detail_sum), b: m(data.account.accrued) })}
            {data.sales_reconciles === false && <> {t("adm.sms.ac.salesBad", { a: m(data.sales.sum) })}</>}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Componente React `StoreAccounts`. Props: store, from, to, stores, t, m, lang, onExport. El contexto, los
 * datos y las reglas están en la cabecera de este archivo.
 */
export default function StoreAccounts({ store, from, to, stores, t, m, lang, onExport }) {
  const query = useMemo(() => ({ store, from, to }), [store, from, to]);
  const [data, setData] = useState(null);
  const [state, setState] = useState("idle");
  const [tick, setTick] = useState(0);
  const [rev, bumpRev, isSilent] = useRefreshBump();
  useEffect(() => {
    let on = true;
    const silent = isSilent(rev);
    if (!silent) setState("loading");
    adminGet(PATH, { query, ttl: TTL, force: tick > 0 && !silent, onFresh: () => on && bumpRev() })
      .then((d) => { if (on) { setData(d); setState("ok"); } })
      .catch(() => { if (on) setState("error"); });
    return () => { on = false; };
  }, [query, tick, rev]); // eslint-disable-line react-hooks/exhaustive-deps

  const [q, setQ] = useState("");
  const [sort, setSort] = useState("code");
  const [hideZero, setHideZero] = useState(true);
  const [open, setOpen] = useState({});
  const loading = (state === "loading" || state === "idle") && !data;
  const failed = state === "error" && !data;
  const refreshing = state === "loading" && Boolean(data);
  const multiMonth = from !== to;
  const colorOf = (id) => stores.find((s) => s.id === id)?.color || "var(--adm-muted)";

  const visible = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    const list = data.accounts.filter((a) => (!hideZero || a.accrued !== 0 || (a.cash_due || 0) !== 0) && (!needle || String(a.code).includes(needle) || a.name.es.toLowerCase().includes(needle) || a.name.en.toLowerCase().includes(needle)));
    const by = { code: (a, b) => a.code - b.code, amount: (a, b) => b.accrued - a.accrued || a.code - b.code, variation: (a, b) => Math.abs(b.previous.variation) - Math.abs(a.previous.variation) || a.code - b.code, cost: (a, b) => (b.pct_of_cost || 0) - (a.pct_of_cost || 0) || a.code - b.code }[sort];
    return [...list].sort(by);
  }, [data, q, sort, hideZero]);

  const toggle = (code) => setOpen((o) => ({ ...o, [code]: !o[code] }));
  const allOpen = visible.length > 0 && visible.every((a) => open[a.code]);
  const setAll = (v) => setOpen(Object.fromEntries(visible.map((a) => [a.code, v])));

  // ── exportar ──
  const periodLabel = from === to ? monthLabel(from, lang) : `${monthLabel(from, lang)} – ${monthLabel(to, lang)}`;
  const scopeLabel = data?.meta.scope.consolidated ? t("adm.sms.consolidated") : data?.meta.store.name;
  const doCsv = useCallback(() => {
    if (!data) return;
    const cols = [["code", (r) => r[0]], ["name", (r) => r[1]], ["accrued", (r) => r[2]], ["cash", (r) => r[3]], ["prev", (r) => r[4]], ["var", (r) => r[5]]];
    const head = [t("adm.sms.ac.code"), t("adm.sms.ac.account"), t("adm.sms.ac.accrued"), t("adm.sms.ac.cashDue"), t("adm.sms.ac.prevPeriod"), t("adm.sms.col.var")];
    const rows = [[t("adm.sms.ac.title"), `${scopeLabel} · ${periodLabel}`, "", "", "", ""], head, ...data.accounts.filter((a) => a.accrued || a.cash_due).map((a) => [a.code, nameOf(a, lang), a.accrued.toFixed(2), a.cash_due === null ? "" : a.cash_due.toFixed(2), a.previous.accrued.toFixed(2), a.previous.variation.toFixed(2)])];
    downloadText(`por-partida-${data.meta.scope.consolidated ? "consolidado" : data.meta.store.id}-${from === to ? from : `${from}_${to}`}.csv`, rowsToCsv(cols, rows));
  }, [data, t, lang, scopeLabel, periodLabel, from, to]);
  const doPrint = useCallback(() => {
    if (!data) return;
    const body = SECTIONS.map((sec) => {
      const list = data.accounts.filter((a) => a.section === sec && (a.accrued || a.cash_due));
      if (!list.length) return "";
      return `<h2>${esc(t(`adm.sms.ac.sec.${sec}`))}</h2><table><thead><tr><th>${esc(t("adm.sms.ac.account"))}</th><th class="n">${esc(t("adm.sms.ac.accrued"))}</th><th class="n">${esc(t("adm.sms.ac.cashDue"))}</th></tr></thead><tbody>${list.map((a) => `<tr><td>${a.code} · ${esc(nameOf(a, lang))}</td><td class="n">${esc(acc(a.accrued, m))}</td><td class="n">${a.cash_due === null ? "—" : esc(m(a.cash_due))}</td></tr>`).join("")}</tbody></table>`;
    }).join("");
    const css = `body{font:10pt Inter,Arial,sans-serif;color:#1b2430}h1{font-size:16pt;margin:0}h2{font-size:11pt;margin:14pt 0 4pt}.meta{color:#5b6472;margin:2pt 0 10pt}table{width:100%;border-collapse:collapse}th,td{padding:3pt 4pt;border-bottom:.5pt solid #d6dbe2;text-align:left}.n{text-align:right;font-variant-numeric:tabular-nums}@page{size:letter;margin:18mm 14mm}`;
    printDocument({ html: `<h1>${esc(TENANT.name)}</h1><p class="meta"><b>${esc(t("adm.sms.ac.title"))}</b> · ${esc(scopeLabel)} · ${esc(periodLabel)}</p>${body}<p class="meta">${esc(t("adm.sms.ac.noPaid"))}</p>`, css, lang, title: `${TENANT.name} — ${t("adm.sms.ac.title")}`, stores: data.meta.scope.consolidated ? "all" : data.meta.store });
  }, [data, t, m, lang, scopeLabel, periodLabel]);
  useEffect(() => { onExport(data ? { pdf: doPrint, csv: doCsv, label: t("adm.sms.ac.title") } : null); return () => onExport(null); }, [data, doPrint, doCsv]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <div className="sms-skel" aria-busy="true" aria-live="polite" data-testid="sms-ac-skeleton"><span className="adm-sr">…</span><div className="sms-cards">{Array.from({ length: 4 }, (_, i) => <div key={i} className="sms-card skel"><i /><i /><i /></div>)}</div><div className="sms-block">{Array.from({ length: 8 }, (_, j) => <div key={j} className="skel-line" />)}</div></div>;
  if (failed) return <div className="sms-fail" role="alert"><p>{t("adm.sms.loadFailed")}</p><button type="button" className="adm-btn" onClick={() => setTick((n) => n + 1)}>{t("adm.sms.retry")}</button></div>;
  if (!data) return null;
  const h = data.highlights;
  const cols = data.meta.stores.length > 1 && data.meta.scope.consolidated;
  return (
    <div className={refreshing ? "adm-revalidating" : undefined} aria-busy={refreshing || undefined} data-testid="sms-accounts">
      {state === "error" && <div className="sms-fail inline" role="alert"><span>{t("adm.sms.refreshFailed")}</span> <button type="button" className="adm-btn ghost" onClick={() => setTick((n) => n + 1)}>{t("adm.sms.retry")}</button></div>}
      <div className="sms-cards four" data-testid="sms-ac-cards">
        <div className="sms-card" data-testid="ac-card-rent"><small>{t("adm.sms.ac.q.rent", { p: multiMonth ? t("adm.sms.ac.thisPeriod") : t("adm.sms.ac.thisMonth") })}</small><b className="num">{m(h.rent_this_period)}</b><span className="sms-card-sub">{t("adm.sms.ac.accruedNote")}</span></div>
        <div className="sms-card" data-testid="ac-card-materials"><small>{t("adm.sms.ac.q.materials")}</small><b className="num">{m(h.per_sale_materials.amount)}</b><span className="sms-card-sub">{t("adm.sms.ac.consumed", { n: h.per_sale_materials.sales })}</span></div>
        <div className="sms-card" data-testid="ac-card-cash"><small>{t("adm.sms.ac.q.cash")}</small><b className="num">{m(h.cash_due)}</b><span className="sms-card-sub">{t("adm.sms.ac.cashNote")}</span></div>
        <div className="sms-card strong accent" data-testid="ac-card-total"><small>{t("adm.sms.ac.q.total")}</small><b className="num">{m(h.total_cost)}</b><span className="sms-card-sub">{data.totals.net_sales > 0 ? t("adm.sms.card.ofIncome", { p: (Math.round((h.total_cost / data.totals.net_sales) * 1000) / 10).toFixed(1) }) : t("adm.sms.ac.noSales")}</span></div>
      </div>

      <div className="sms-ac-tools adm-noprint">
        <label className="sms-search"><Icon name="search" size={14} /><input type="search" aria-label={t("adm.sms.ac.search")} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("adm.sms.ac.search")} data-testid="sms-ac-search" /></label>
        <label className="sms-field inline"><span>{t("adm.sms.ac.sort")}</span>
          <select value={sort} onChange={(e) => setSort(e.target.value)} data-testid="sms-ac-sort">{SORTS.map((k) => <option key={k} value={k}>{t(`adm.sms.ac.sortBy.${k}`)}</option>)}</select>
        </label>
        <label className="sms-check"><input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} /> {t("adm.sms.ac.hideZero")}</label>
        <button type="button" className="adm-btn ghost" onClick={() => setAll(!allOpen)} data-testid="sms-ac-expand">{allOpen ? t("adm.sms.ac.collapseAll") : t("adm.sms.ac.expandAll")}</button>
      </div>

      <div className="sms-ac" role="table" aria-label={t("adm.sms.ac.title")} data-testid="sms-ac-table" style={{ "--ns": cols ? data.meta.stores.length : 0 }}>
        <div className="sms-ac-head" role="row">
          <span role="columnheader">{t("adm.sms.ac.account")}</span>
          <span role="columnheader" className="n">{t("adm.sms.ac.accrued")}</span>
          <span role="columnheader" className="n">{t("adm.sms.ac.cashDue")}</span>
          <span role="columnheader" className="n sec">{t("adm.sms.ac.pctCost")}</span>
          <span role="columnheader" className="n">{t("adm.sms.ac.vsPrev")}</span>
          <span role="columnheader" className="sec">{multiMonth ? t("adm.sms.ac.trend") : ""}</span>
          {cols && data.meta.stores.map((s) => <span key={s.id} role="columnheader" className="n store" style={{ "--chip": colorOf(s.id) }}><i className="dot" aria-hidden="true" />{s.code}</span>)}
        </div>
        {SECTIONS.map((sec) => {
          const list = visible.filter((a) => a.section === sec);
          if (!list.length) return null;
          const sub = data.accounts.filter((a) => a.section === sec).reduce((s, a) => s + Math.round(a.accrued * 100), 0) / 100;
          return (
            <div key={sec} role="rowgroup" className={`sms-ac-sec s-${sec}`}>
              <div className="sms-ac-sechead" role="row"><b role="cell">{t(`adm.sms.ac.sec.${sec}`)}</b><b role="cell" className="num">{acc(sub, m)}</b></div>
              {list.map((a) => {
                const isOpen = Boolean(open[a.code]);
                return (
                  <div key={a.code} role="row" className={`sms-ac-row ${isOpen ? "open" : ""} ${a.accrued === 0 && !a.cash_due ? "zero" : ""}`} data-testid={`sms-ac-row-${a.code}`}>
                    <button type="button" className="sms-ac-main" onClick={() => toggle(a.code)} aria-expanded={isOpen} aria-controls={`sms-ac-d-${a.code}`}>
                      <span className="sms-ac-name" role="cell"><Icon name={isOpen ? "chevronDown" : "chevronRight"} size={13} /><span><b><em className="code">{a.code}</em> {nameOf(a, lang)}</b><small>{countText(a, t)}{a.units ? ` · ${t("adm.sms.ac.units", { n: a.units })}` : ""}</small></span></span>
                      <span role="cell" className="n num" data-label={t("adm.sms.ac.accrued")}>{acc(a.accrued, m)}</span>
                      <span role="cell" className="n num" data-label={t("adm.sms.ac.cashDue")}>{a.cash_due === null ? <span title={t("adm.sms.ac.noCashTip")}>—</span> : m(a.cash_due)}</span>
                      <span role="cell" className="n sec" data-label={t("adm.sms.ac.pctCost")}>{a.pct_of_cost === null ? "" : pctText(a.pct_of_cost)}</span>
                      <span role="cell" className="n" data-label={t("adm.sms.ac.vsPrev")}><Variation p={a.previous} t={t} bad={a.section !== "income"} /></span>
                      <span role="cell" className="sec">{multiMonth && <Spark points={a.by_month.map((x) => x.accrued)} label={t("adm.sms.ac.trendOf", { a: nameOf(a, lang) })} />}</span>
                      {cols && a.by_store.map((s) => <span key={s.store_id} role="cell" className="n store num">{s.accrued ? acc(s.accrued, m) : "—"}</span>)}
                    </button>
                    {isOpen && <Detail a={a} query={query} t={t} m={m} lang={lang} stores={stores} />}
                  </div>
                );
              })}
            </div>
          );
        })}
        {!visible.length && <p className="sms-empty">{t("adm.sms.ac.empty")}</p>}
      </div>

      <div className="sms-total-band" data-testid="sms-ac-result">
        <div><small>{t("adm.sms.card.result")}</small><b className="num">{acc(data.totals.result, m)}</b></div>
        <p>{t("adm.sms.ac.resultParts", { a: m(data.totals.net_sales), b: m(data.totals.cogs), c: m(data.totals.variable), d: m(data.totals.fixed) })}</p>
      </div>
      <section className="sms-block notes">
        <p className={`sms-recon-state ${data.ok_reconciles ? "ok" : "bad"}`} role="status" data-testid="sms-ac-reconciles"><span aria-hidden="true">{data.ok_reconciles ? "✓" : "✕"}</span> {data.ok_reconciles ? t("adm.sms.ac.reconOk") : t("adm.sms.recon.bad", { n: data.checks.filter((c) => c.diff).length })}</p>
        <ul className="sms-notes">{data.notes.map((n) => <li key={n.code} className={n.severity}>{n.text}</li>)}</ul>
      </section>
    </div>
  );
}
