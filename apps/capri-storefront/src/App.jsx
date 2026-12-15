import { useEffect, lazy, Suspense } from "react";
import { Routes, Route, useLocation, useParams, useNavigate } from "react-router-dom";
import { loadLive, startAutoRevalidate } from "./data/catalogStore.js";
import { trackAccess } from "./admin/analytics.js";
import { initSfx } from "./lib/sfx.js";
import { checkBuildVersion } from "./lib/buildVersion.js";
// Rutas diferidas a prueba de despliegues: un trozo caducado recarga la página (lib/chunkReload.js).
import { withChunkReload } from "./lib/chunkReload.js";
import ScrollToTop from "./components/ScrollToTop.jsx";
import Header from "./components/Header.jsx";
import ResumeBanner from "./components/ResumeBanner.jsx";
import Footer from "./components/Footer.jsx";
import BottomNav from "./components/BottomNav.jsx";
import TrustStrip from "./components/TrustStrip.jsx";
// Rutas primarias (primera pintura): se cargan de inmediato.
import Home from "./pages/Home.jsx";
import Catalog from "./pages/Catalog.jsx";
import { MEDIA_REVIEW_ENABLED } from "./config/features.js";
// Rutas secundarias: se cargan BAJO DEMANDA (code-splitting) para no pesar en el
// bundle inicial del catálogo. El admin (charts + dashboard) es el mayor ahorro.
// La ficha de producto (ProductDetail + Reseñas + gráficos de lentes, ~90 KB de JS)
// ya no va en la carga inicial: portada y catálogo no la usan. Para que entrar
// a una ficha no enseñe el fallback, su trozo se precarga en un momento ocioso
// justo tras el primer pintado (ver el efecto de App) y el import() es el mismo.
const loadProductDetail = withChunkReload(() => import("./pages/ProductDetail.jsx"));
const ProductDetail = lazy(loadProductDetail);
const CaseDetail = lazy(withChunkReload(() => import("./pages/CaseDetail.jsx")));
const LensProcess = lazy(withChunkReload(() => import("./pages/LensProcess.jsx")));
const AdminPage = lazy(withChunkReload(() => import("./pages/AdminPage.jsx")));
const AccountPage = lazy(withChunkReload(() => import("./pages/AccountPage.jsx")));
const MyOrders = lazy(withChunkReload(() => import("./pages/MyOrders.jsx")));
// Lazy like every other secondary route, and for one extra reason: with the flag
// off this chunk is never requested, so a dev-only review surface does not ride
// along in the bundle a customer downloads.
const MediaReview = lazy(withChunkReload(() => import("./pages/MediaReview.jsx")));
const NotFound = lazy(withChunkReload(() => import("./pages/NotFound.jsx")));
// Centro de políticas: índice y una página por documento (slug desconocido → NotFound).
const Policies = lazy(withChunkReload(() => import("./pages/Policies.jsx")));
const PolicyPage = lazy(withChunkReload(() => import("./pages/PolicyPage.jsx")));
const MedusaCheckout = lazy(withChunkReload(() => import("./pages/MedusaCheckout.jsx")));
const SellerDashboard = lazy(withChunkReload(() => import("./pages/SellerDashboard.jsx")));
// F18 · Programa de afiliados: registro público y contraseña nueva (rutas diferidas: no pesan en la portada).
const Affiliates = lazy(withChunkReload(() => import("./pages/Affiliates.jsx")));
const AffiliatePassword = lazy(withChunkReload(() => import("./pages/AffiliatePassword.jsx")));
import { captureReferral } from "./data/referral.js";
import { track, setTelemetryLang } from "./data/telemetry.js";
import { useLang } from "./i18n/LanguageContext.jsx";
import ReferralBanner from "./components/ReferralBanner.jsx";
import { CartProvider } from "./components/CartContext.jsx";
import { OfflineRequestProvider } from "./components/OfflineRequestContext.jsx";
import OfflineBanner from "./components/OfflineBanner.jsx";
import { FeedbackProvider } from "./components/Feedback.jsx";
import { LanguageProvider } from "./i18n/LanguageContext.jsx";
import { ReviewSummaryProvider } from "./components/ReviewSummaryContext.jsx";

// Fallback mientras carga una ruta bajo demanda: reserva alto para evitar saltos
// de layout (CLS) y es invisible; los chunks vienen del mismo origen y cargan rápido.
const RouteFallback = () => (
  <div style={{ minHeight: "50vh" }} aria-busy="true" aria-live="polite" />
);

/**
 * F20 · una `pageview` anónima por cambio de ruta (sin query; ver data/telemetry.js: sin cookies, respeta «No rastrear», nada en /admin).
 * Vive DENTRO del proveedor de idioma para mandar el idioma elegido. /r/CODIGO es solo una redirección: la página a la que lleva sí se cuenta.
 */
function Telemetry() {
  const { pathname } = useLocation();
  const { lang } = useLang();
  useEffect(() => { setTelemetryLang(lang); }, [lang]);
  useEffect(() => {
    if (/^\/r(\/|$)/.test(pathname)) return;
    track("pageview");
  }, [pathname]);
  return null;
}

function ReferralRedirect() {
  // F18: `/r/FLOR/tiktok` — el canal del camino equivale a `?src=tiktok`.
  const { code, channel } = useParams();
  const { search, pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    captureReferral(search, { codeOverride: code, channel, pathname });
    const rawTo = new URLSearchParams(search).get("to") || "/";
    const safeTo = rawTo.startsWith("/") && !rawTo.startsWith("//") ? rawTo : "/";
    navigate(safeTo, { replace: true });
  }, [code, channel, search, pathname, navigate]);
  return <Home />;
}

export default function App() {
  const { pathname, search } = useLocation();
  // Enlace de referido de un vendedor o promotor (`?ref=CODIGO`): se guarda y
  // viaja con la compra para atribuirle la venta.
  useEffect(() => { captureReferral(search, { pathname }); }, [search, pathname]);
  const isAdmin = pathname.startsWith("/admin");
  useEffect(() => { loadLive(); trackAccess(); initSfx(); }, []);
  // Precarga de la ficha de producto cuando el navegador está ocioso (tras el
  // primer pintado): así no compite con el LCP y el primer clic a una ficha ya
  // la tiene. Fuera del panel; un fallo de red aquí no importa (se pedirá al entrar).
  useEffect(() => {
    if (isAdmin) return undefined;
    const run = () => { try { Promise.resolve(loadProductDetail()).catch(() => {}); } catch { /* sin red: se pedirá al entrar */ } };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(run, { timeout: 4000 });
      return () => window.cancelIdleCallback && window.cancelIdleCallback(id);
    }
    const id = setTimeout(run, 2500);
    return () => clearTimeout(id);
  }, [isAdmin]);
  // El catálogo se revalida solo al volver a la pestaña o al recuperar la red.
  useEffect(() => startAutoRevalidate(), []);
  // …y en cada cambio de ruta se compara la versión del bundle: si hay un deploy
  // nuevo, esta pestaña se recarga sola en un punto seguro (nunca en /checkout).
  useEffect(() => { checkBuildVersion(pathname); }, [pathname]);

  if (isAdmin) {
    return (
      <LanguageProvider>
        <FeedbackProvider>
          <CartProvider>
            <ScrollToTop />
            <Suspense fallback={<RouteFallback />}>
              {/* /admin_stores: mismo panel, punto de entrada del sistema multi-tienda.
                  isAdmin y buildVersion ya lo cubren por el prefijo "/admin". */}
              <Routes>
                <Route path="/admin" element={<AdminPage />} />
                <Route path="/admin_stores" element={<AdminPage />} />
              </Routes>
            </Suspense>
          </CartProvider>
        </FeedbackProvider>
      </LanguageProvider>
    );
  }

  return (
    <LanguageProvider>
      <FeedbackProvider>
        <CartProvider>
          <OfflineRequestProvider>
          <ReviewSummaryProvider>
          <ScrollToTop />
          <Telemetry />
          <Header />
          <OfflineBanner />
          <main className="site-main">
            <ReferralBanner />
            <ResumeBanner />
            <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/r/:code/:channel?" element={<ReferralRedirect />} />
              <Route path="/catalogo" element={<Catalog />} />
              <Route path="/marca/:slug" element={<Catalog />} />
              <Route path="/producto/:slug" element={<ProductDetail />} />
              {/* Internal media review. Behind a flag: it deliberately shows media
                  nobody has approved yet, which is the point of reviewing it. */}
              {MEDIA_REVIEW_ENABLED && (
                <Route path="/dev/medios" element={<MediaReview />} />
              )}
              <Route path="/estuche/:slug" element={<CaseDetail />} />
              <Route path="/estuches" element={<Catalog />} />
              <Route path="/recetas/:slug" element={<LensProcess />} />
              <Route path="/checkout" element={<MedusaCheckout />} />
              <Route path="/cuenta" element={<AccountPage />} />
              <Route path="/my-orders" element={<MyOrders />} />
              <Route path="/politicas" element={<Policies />} />
              <Route path="/politicas/:slug" element={<PolicyPage />} />
              <Route path="/vendedor" element={<SellerDashboard />} />
              <Route path="/promotor" element={<SellerDashboard />} />
              <Route path="/afiliados" element={<Affiliates />} />
              <Route path="/afiliados/clave" element={<AffiliatePassword />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
            </Suspense>
          </main>
          <TrustStrip />
          <Footer />
          <BottomNav />
          </ReviewSummaryProvider>
          </OfflineRequestProvider>
        </CartProvider>
      </FeedbackProvider>
    </LanguageProvider>
  );
}
