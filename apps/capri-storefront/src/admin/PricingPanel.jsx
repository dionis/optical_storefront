// Dónde se usa: pestaña «Productos y precios» de /admin (clave `products`,
// grupo Comercial, solo dueño y superadmin). Desde el 6-nov-2026 fusiona las
// antiguas «Productos» (catálogo por marca, surtido por tienda) y «Precios y
// costos» en UNA pantalla, como pidió el dueño (contrato: docs/PRICE-MATRIX.md).
//
// F26: «Garantías» (pricing/WarrantiesSection.jsx) es el catálogo de garantías que se ofrecen (o se incluyen) en la venta.
// Subpestañas, en `?sub=`: Monturas · Estuches · Lentes · Tratamientos son la
// MATRIZ (pricing/PriceMatrix.jsx: artículo · costo · por tienda precio y
// descuento); «Reglas y comisiones» guarda todo lo que NO es de un artículo y
// ya existía en «Precios y costos»: regla general de monturas y estuches y %
// de lentes por tienda, suelo y techo del precio (banda), comisiones, costos
// de la tienda y por venta, impuesto, importar la lista de precios del
// navegador y las fichas de costo por pedido. Nada de lo anterior se perdió.
//
// Enlaces viejos: `?tab=pricing` cae aquí (LEGACY_TABS en AdminDashboard) y
// los `sub` antiguos se traducen: frames/lenses(-prog)/treatments a su matriz,
// costs/sheets a «Reglas y comisiones».
//
// Selector de tienda GLOBAL (StoreFilter): en la matriz, una tienda elegida deja
// solo SUS columnas (cómodo en el teléfono); «Todas las tiendas» las enseña
// todas. En «Reglas y comisiones» decide, como antes, si se edita el maestro o
// la variación de esa tienda.
//
// F7 «Comercial» (6-dic-2026): cabecera `PageHeader` + `Tabs` del sistema de diseño, ayuda corta («Cómo se leen los precios y los
// costos»), indicador de ALCANCE (maestro de la cadena vs variación de una tienda) y CARGA DIFERIDA por sub-vista: la matriz
// (Monturas · Estuches · Lentes · Tratamientos) y «Reglas y comisiones» (pricing/RulesView.jsx, antes dentro de este archivo)
// son trozos que solo se descargan al abrirse. NO cambia ninguna lectura ni escritura: PriceMatrix y RulesView hacen las mismas
// llamadas (GET /admin/pricing/matrix, POST /admin/pricing/matrix/cell, GET /admin/pricing/overview, GET /admin/finance/rules,
// POST /admin/pricing/costs/toggle, POST /admin/pricing/commissions…). Comprobado con harness/panel-mock/f7-guion.mjs (diff vacío).
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Pantalla: pestaña `products` (Productos y precios) · grupo Comercial · dueño y superadmin
// Datos: no llama a la API por su cuenta: recibe todo por props desde la pantalla que lo monta.
// Usa: StoreFilter.jsx, pricing/PriceMatrix.jsx, pricing/RulesView.jsx, pricing/useSub.js, ui/index.js,
//      i18n/LanguageContext.jsx
// Estilos: pricing.css
// Lo usan: AdminDashboard.jsx
import { lazy, Suspense } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { Badge, PageHeader, Skeleton, TabPanel, Tabs } from "./ui/index.js";
import useSubTab from "./pricing/useSub.js";
import "./pricing.css";

// Carga diferida por sub-vista: el servidor de archivos solo manda lo que el dueño abre.
const PriceMatrix = lazy(() => import("./pricing/PriceMatrix.jsx"));
const RulesView = lazy(() => import("./pricing/RulesView.jsx"));
const WarrantiesSection = lazy(() => import("./pricing/WarrantiesSection.jsx"));

/** Subpestañas, en el orden del dueño: los artículos primero, las reglas al final. */
const TABS = ["frames", "cases", "lenses", "treatments", "warranties", "rules"];
/** `sub` de la pantalla vieja → la nueva (los enlaces de correos y de la hoja siguen sirviendo). */
const LEGACY_SUB = { costs: "rules", sheets: "rules", commissions: "rules", band: "rules" };

const normalizeSub = (v) => {
  const raw = String(v || "");
  const head = raw.split("-")[0];
  if (TABS.includes(head)) return head;
  return LEGACY_SUB[head] || null;
};

/**
 * Pantalla de pestaña `products` (Productos y precios). Props: me, sellers, go, params, onSub. El contexto,
 * los datos y las reglas están en la cabecera de este archivo.
 */
export default function PricingPanel({ me = null, sellers = [], go, params = null, onSub = null }) {
  const { t } = useLang();
  // Con la web llevada como una tienda del panel, «Tienda online» en el filtro
  // es esa tienda: su columna de precios (`establishmentId` = su id real).
  const { store, establishmentId } = useStoreFilter(me);
  const [view, pickSub] = useSubTab({ normalize: normalizeSub, fallback: TABS[0], sub: params?.sub ?? null, onSub });

  const items = [
    { key: "frames", icon: "glasses", label: t("adm.pm.sub.frames") },
    { key: "cases", icon: "case", label: t("adm.pm.sub.cases") },
    { key: "lenses", icon: "lens", label: t("adm.pm.sub.lenses") },
    { key: "treatments", icon: "drop", label: t("adm.pm.sub.treatments") },
    { key: "warranties", icon: "security", label: t("adm.f26.tab.label") },
    { key: "rules", icon: "percent", label: t("adm.pm.sub.rules") },
  ];
  const intro = {
    frames: "adm.pm.intro.frames",
    cases: "adm.pm.intro.cases",
    lenses: "adm.pm.intro.lenses",
    treatments: "adm.pm.intro.treatments",
    warranties: "adm.f26.tab.intro",
    rules: "adm.pm.intro.rules",
  }[view];
  // Maestro (todas las tiendas) o variación de la tienda elegida arriba: el dueño siempre ve CUÁL está tocando.
  const storeName = store ? [store.code, store.name].filter(Boolean).join(" · ") : "";
  const scope = establishmentId && storeName
    ? <Badge tone="info" icon="store" title={t("adm.price.intro")}>{t("adm.price.storeScope", { store: storeName })}</Badge>
    : <Badge tone="accent" icon="store" title={t("adm.price.intro")}>{t("adm.price.master")}</Badge>;

  return (
    <div className="pp adm-section pp-f7">
      <PageHeader title={t("adm.tab.products")} help={{ topic: "price.rule" }} meta={scope} subtitle={t("adm.f7.pm.subtitle")} />
      <Tabs idBase="pm" items={items} value={view} onChange={(k) => pickSub(k)} ariaLabel={t("adm.f7.pm.tabsLabel")} />
      <p className="pp-intro pm-intro-m">{t(intro)}</p>
      <details className="pp-help">
        <summary>{t("adm.f7.pm.helpTitle")}</summary>
        <dl className="pp-help-list">
          <div><dt>{t("adm.f7.pm.h.priceT")}</dt><dd>{t("adm.f7.pm.h.price")}</dd></div>
          <div><dt>{t("adm.f7.pm.h.costT")}</dt><dd>{t("adm.f7.pm.h.cost")}</dd></div>
          <div><dt>{t("adm.f7.pm.h.masterT")}</dt><dd>{t("adm.f7.pm.h.master")}</dd></div>
          <div><dt>{t("adm.f7.pm.h.chargeT")}</dt><dd>{t("adm.f7.pm.h.charge")}</dd></div>
          <div><dt>{t("adm.f7.pm.h.treatT")}</dt><dd>{t("adm.f7.pm.h.treat")}</dd></div>
          <div><dt>{t("adm.f7.pm.h.frameCostT")}</dt><dd>{t("adm.f7.pm.h.frameCost")}</dd></div>
        </dl>
      </details>
      <TabPanel idBase="pm" value={view} current={view}>
        <Suspense fallback={<Skeleton kind="row" rows={6} />}>
          {view === "warranties" ? (
            <WarrantiesSection />
          ) : view === "rules" ? (
            <RulesView me={me} sellers={sellers} go={go} params={params} />
          ) : (
            <PriceMatrix
              key={view}
              section={view}
              me={me}
              onlyStore={establishmentId || null}
              initialQ={params?.q || ""}
            />
          )}
        </Suspense>
      </TabPanel>
    </div>
  );
}
