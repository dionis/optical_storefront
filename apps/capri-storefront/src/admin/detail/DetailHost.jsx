// ─────────────────────────────────────────────────────────────────────────────
// detail/DetailHost.jsx — «toda tarjeta se abre»: el gancho que cualquier pantalla usa para abrir la ventana estándar (F13).
//
// Qué es: el pegamento entre una tarjeta de cifra (KpiCard, casilla, tarjeta resumen) y `ui/DetailModal`. La pantalla DECLARA qué
// abre cada tarjeta y el resto es común:
//
//   const dt = useDetail({ me, go });
//   items = [{ key: "sales", label, value, ...dt.card({ id: "sales", key: "sales", figure: <Money v={s} />, raw: s, delta, full: { tab: "salesboard" } }) }]
//   …
//   {dt.render()}            // al final del JSX: la ventana (solo existe mientras está abierta)
//
// Campos de `dt.card(spec)`:  id (único en la pantalla) · key (entrada del registro: sales, cost, profit, margin, net, contribution,
// paid, balance, cashNet, count, units, ticket; sin `key` la ventana no tiene desglose) · title (por defecto el de la entrada) ·
// figure (la cifra tal como se ve en la tarjeta) · raw (la cifra como número: con ella se COMPRUEBA que la ventana habla de lo mismo) ·
// delta / hint / tone · context (por defecto «tienda · período · fechas (hora de Texas)») · how (cómo se calcula; por defecto el de
// la entrada) · why (por qué no hay desglose, cuando no hay `key` ni `Body`) · Body + bodyProps (cuerpo propio de la pantalla) ·
// full {tab, params} (pantalla completa; omítelo si la tarjeta ya está en ella) · lite (true: la pantalla trae TODOS los datos en
// `bodyProps` y la ventana no lee nada; pide `Body` y `context`; ver `detailContext`) · icon · exportReport · over (F15: true cuando la tarjeta
// está DENTRO de una ficha/drawer: la ventana se abre encima de ella) · scope {from, to, storeId, label}
// (la tienda y el período PROPIOS de la tarjeta, si no son los de la barra de filtros: Estado de tienda → hoy, semana, mes).
//
// REGLA DE EXACTITUD (contable): el cuerpo de una entrada del registro solo se pinta si su cifra, calculada con la tienda y el período
// de la tarjeta (`scope`, o los GLOBALES del panel), es la MISMA que `raw` (al centavo). Si la pantalla usa filtros propios y las cifras difieren, no se pinta un
// desglose aproximado: cifra, «Cómo se calcula» y pantalla completa. La ventana solo muestra lo que su rol ya ve (`needs` de la
// entrada: costo, ganancia y margen exigen `access.profit`). Las lecturas de la ventana (useDetailContext) se piden AL ABRIR: una
// pantalla con tarjetas de detalle no pide nada más mientras la ventana está cerrada.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F13 · 6-dic-2026) ──
// Usa: detail/registry.jsx, detail/useDetailContext.jsx, ui/index.js, i18n/LanguageContext.jsx
// Lo usan: StoreStatus.jsx, SalesBoard.jsx y las demás pantallas con tarjetas de cifras
import { useRef, useState } from "react";
import { useLang } from "../../i18n/LanguageContext.jsx";
import { DetailModal, DetailNoExact, Skeleton, detailContext, exactly } from "../ui/index.js";
import { KPI_DEFS } from "./registry.jsx";
import useDetailContext, { tabsFor } from "./useDetailContext.jsx";

export { detailContext };

const BY_KEY = new Map(KPI_DEFS.map((d) => [d.id, d]));

/** El cuerpo de la ventana: el de la entrada del registro (si la cifra coincide), el propio de la pantalla o el aviso estándar. */
function HostBody({ spec, def, ex }) {
  const { t } = useLang();
  const noExact = (hint) => <DetailNoExact onFull={ex.fullOpen} hint={hint || spec.why} />;
  if (spec.Body) return <spec.Body ex={ex} {...(spec.bodyProps || {})} />;
  if (!def) return noExact();
  if (def.needs && !def.needs(ex)) return noExact(t("adm.d.host.noAccess"));
  if ((def.loading ? def.loading(ex) : ex.loading) || ex.failed) return ex.failed ? noExact(t("adm.ex.loadFailed")) : <Skeleton kind="row" rows={5} />;
  if (spec.raw == null || !exactly([def.raw(ex)], spec.raw).ok) return noExact(t("adm.d.host.ownFilters"));
  const Body = def.Body;
  return <Body ex={ex} {...(def.bodyProps || {})} />;
}

/**
 * Ventana «ligera» (`spec.lite`, F13b): la pantalla ya tiene TODOS los datos de la cifra (un documento, una lista) y los pasa en
 * `bodyProps`; la ventana no pide nada al servidor (ni insights, ni caja, ni ventas). Necesita `spec.Body`, `spec.context` y, si
 * hay pantalla completa, `spec.full`. Es el camino de Estado mensual, Caja, Mi panel… (cuerpos de `ScreenBodies`).
 */
function LiteHost({ spec, me, go, onClose }) {
  const { t } = useLang();
  const tabs = tabsFor(me);
  const goFull = (tab, p) => { onClose(); go?.(tab, p); };
  const canGo = (tab) => tabs.includes(tab);
  // `full` {tab, params} → pantalla completa; {label, run} → una acción propia de la pantalla (p. ej. «Ver la lista» de Mi panel).
  const full = spec.full?.run ? { label: spec.full.label, onOpen: () => { onClose(); spec.full.run(); } }
    : spec.full && canGo(spec.full.tab) ? { label: t("adm.dm.full"), onOpen: () => goFull(spec.full.tab, spec.full.params) } : undefined;
  const ex = { t, me, go, goFull, canGo, fullOpen: full?.onOpen, context: spec.context };
  return (
    <DetailModal open onClose={onClose} icon={spec.icon} title={spec.title} figure={spec.figure} delta={spec.delta} hint={spec.hint} tone={spec.tone} context={spec.context} how={spec.how} exportReport={spec.exportReport} full={full} over={spec.over}>
      {spec.Body ? <spec.Body ex={ex} {...(spec.bodyProps || {})} /> : <DetailNoExact hint={spec.why} />}
    </DetailModal>
  );
}

/** La ventana abierta: arma el contexto (lecturas) y la pinta con `DetailModal`. Solo existe mientras está abierta. */
function Host(props) {
  return props.spec.lite ? <LiteHost {...props} /> : <FullHost {...props} />;
}

/** La ventana con el contexto completo del panel (lecturas del Ejecutivo, al abrir). */
function FullHost({ spec, me, go, onClose }) {
  const { t } = useLang();
  const def = spec.key ? BY_KEY.get(spec.key) : null;
  const goFull = (tab, p) => { onClose(); go?.(tab, p); };
  const ex = useDetailContext({ me, go, goFull, scope: spec.scope });
  const full = spec.full && ex.canGo(spec.full.tab) ? { label: t("adm.dm.full"), onOpen: () => goFull(spec.full.tab, spec.full.params) } : undefined;
  const modalEx = { ...ex, fullOpen: full?.onOpen };
  return (
    <DetailModal
      open
      onClose={onClose}
      icon={spec.icon || def?.icon}
      title={spec.title || (def ? t(def.label) : "")}
      figure={spec.figure}
      delta={spec.delta}
      hint={spec.hint}
      tone={spec.tone}
      context={spec.context || ex.context}
      how={spec.how || (def ? t(def.how) : undefined)}
      exportReport={spec.exportReport || (def ? ex.report : undefined)}
      full={full}
    >
      <HostBody spec={spec} def={def} ex={modalEx} />
    </DetailModal>
  );
}

/**
 * Hook `useDetail({ me, go })`. Devuelve `card(spec)` (las props `onOpen` de una tarjeta) y `render()` (la ventana). Guarda en
 * memoria solo el id de la tarjeta abierta: la cifra de la cabecera se relee de la pantalla en cada pintado (siempre la de la tarjeta).
 * @returns {{ card: (spec: object) => { onOpen: () => void }, render: () => JSX.Element|null, close: () => void, openId: string|null }}
 */
export function useDetail({ me, go }) {
  const [openId, setOpenId] = useState(null);
  const specs = useRef(new Map());
  const card = (spec) => { specs.current.set(spec.id, spec); return { onOpen: () => setOpenId(spec.id) }; };
  const close = () => setOpenId(null);
  const render = () => {
    const spec = openId ? specs.current.get(openId) : null;
    return spec ? <Host key={spec.id} spec={spec} me={me} go={go} onClose={close} /> : null;
  };
  return { card, render, close, openId };
}
