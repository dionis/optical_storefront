// ─────────────────────────────────────────────────────────────────────────────
// ui/FilterBar.jsx — UN solo lugar para elegir tienda, período y búsqueda.
//
// Para qué sirve: el panel tiene hoy la barra global (GlobalFilterBar.jsx) y,
// además, filtros propios en Pedidos, Estado de cuenta, Costos, Caja, Ejecutivo
// (costos), Registro de operaciones y Ventas del POS (SISTEMA-DE-DISENO §2).
// Resultado: dos selectores de tienda y dos de período en la misma pantalla, que
// pueden decir cosas distintas. Esta barra lee y escribe el MISMO estado global
// (StoreFilter → `adm_active_store`; periodStore → `adm_period`), así que dos
// barras en pantalla siempre coinciden y cambiar una cambia todas.
//
// Piezas (prop `scope`, en este orden): `search` · `store` · `period`.
//   · `lockStore`: la pantalla trabaja con UNA tienda (p. ej. el cierre de caja de
//     esta caja). La píldora de tienda se vuelve una etiqueta con candado y el
//     MOTIVO («Tienda fijada: este corte es de la caja abierta») en vez de un
//     selector que no filtra nada.
//   · `period` enseña los períodos de periodStore (Hoy … Año, Rango) como
//     segmentado en escritorio y como desplegable en el teléfono, más las dos
//     fechas cuando es «Rango».
//   · `search` es un campo CONTROLADO por la pantalla (`search` / `onSearch`).
//     El buscador global del armazón (OmniSearch) sigue existiendo: este es para
//     filtrar la lista que se está viendo.
//   · `end`: lo que va pegado a la derecha (normalmente <ExportMenu/>).
// Cuándo usarlo: justo debajo de <PageHeader>, una vez por pantalla. La migración
// de GlobalFilterBar (F3) lo usará en el armazón; en F2 solo existe y se prueba en
// el harness.
// Ejemplo
//   <FilterBar me={me} scope={["search", "store", "period"]} search={q} onSearch={setQ}
//              end={<ExportMenu report={report} />} />
//   <FilterBar me={me} scope={["store", "period"]} lockStore="Este corte es de la caja abierta" />
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: StoreFilter.jsx, icons.jsx, periodStore.js, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import Icon from "../icons.jsx";
import StoreFilter, { useStoreFilter } from "../StoreFilter.jsx";
import { PERIODS, usePeriodFilter } from "../periodStore.js";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

/** Texto de la tienda activa para la etiqueta bloqueada. */
function lockedLabel(sf, t) {
  if (sf.isAll) return t("adm.theme.allStores");
  if (sf.isWeb) return t("adm.theme.online");
  return [sf.store?.code, sf.store?.name].filter(Boolean).join(" · ") || t("adm.ux.storeLocked");
}

/** Período: segmentado (escritorio) + desplegable (móvil) + fechas de «Rango». */
function PeriodPicker() {
  const { t } = useUiLang();
  const { period, from, to, setPeriod, setRange } = usePeriodFilter();
  const pick = (p) => setPeriod(p, { explicit: true });
  return (
    <>
      <div className="ux-seg" role="group" aria-label={t("adm.ux.period")}>
        {PERIODS.map((p) => (
          <button key={p} type="button" aria-pressed={period === p} onClick={() => pick(p)} title={t(`adm.ex.period.${p}`)}>{t(`adm.ex.per.${p}`)}</button>
        ))}
      </div>
      <label className="ux-fb-period-sel">
        <span className="ux-sr">{t("adm.ux.period")}</span>
        <select className="ux-input" value={period} onChange={(e) => pick(e.target.value)}>
          {PERIODS.map((p) => <option key={p} value={p}>{t(`adm.ex.per.${p}`)}</option>)}
        </select>
      </label>
      {period === "range" && (
        <span className="ux-fb-range" role="group" aria-label={t("adm.ux.range")}>
          <Icon name="calendar" size={13} />
          <input type="date" value={from} max={to} aria-label={t("adm.ex.from")} onChange={(e) => e.target.value && setRange(e.target.value, undefined, { explicit: true })} />
          <span aria-hidden="true">–</span>
          <input type="date" value={to} min={from} aria-label={t("adm.ex.to")} onChange={(e) => e.target.value && setRange(undefined, e.target.value, { explicit: true })} />
        </span>
      )}
    </>
  );
}

/**
 * @param {object} props
 * @param {object} [props.me] La persona de la sesión (decide qué tiendas ve; ver useStoreFilter).
 * @param {Array<"search"|"store"|"period">} [props.scope] Qué piezas se muestran.
 * @param {boolean|string} [props.lockStore=false] Tienda fija: `true` o el MOTIVO (texto ya traducido) que se enseña en el tooltip.
 * @param {string} [props.search] Valor del buscador (controlado).
 * @param {(value: string) => void} [props.onSearch]
 * @param {string} [props.searchPlaceholder] Texto del campo (por defecto «Buscar…»).
 * @param {React.ReactNode} [props.end] Contenido pegado a la derecha (exportar…).
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function FilterBar({ me, scope = ["search", "store", "period"], lockStore = false, search = "", onSearch, searchPlaceholder, end, className }) {
  const { t } = useUiLang();
  const sf = useStoreFilter(me);
  const has = (k) => scope.includes(k);
  return (
    <div className={cx("ux-fb adm-noprint", className)} role="search" aria-label={t("adm.bar.aria")}>
      {has("search") && (
        <div className="ux-fb-item ux-fb-search">
          <Icon name="search" size={15} />
          <input type="search" className="ux-input" value={search} onChange={(e) => onSearch?.(e.target.value)} placeholder={searchPlaceholder || t("adm.ux.search")} aria-label={searchPlaceholder || t("adm.ux.search")} />
        </div>
      )}
      {has("store") && (
        <div className="ux-fb-item store">
          {lockStore ? (
            <span className="ux-fb-lock" title={typeof lockStore === "string" ? lockStore : t("adm.ux.storeLocked")}>
              <Icon name="lock" size={14} />{lockedLabel(sf, t)}
              {typeof lockStore === "string" ? <span className="ux-sr"> — {lockStore}</span> : null}
            </span>
          ) : <StoreFilter me={me} compact />}
        </div>
      )}
      {has("period") && <div className="ux-fb-item period"><PeriodPicker /></div>}
      {end ? <div className="ux-fb-end">{end}</div> : null}
    </div>
  );
}
