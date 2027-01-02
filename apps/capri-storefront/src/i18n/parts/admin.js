// Partes del diccionario que SOLO usan el panel (/admin), el POS y el portal de
// vendedores. Se separan de parts/index.js para que no viajen en la carga
// inicial de la tienda; las mezcla i18n/adminDict.js cuando carga el panel.
// OJO con el orden: es el de la lista original; si dos partes repiten una clave gana la última.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 0 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales: .
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
import posFrame from "./pos-frame.js";
import posDocs from "./pos-docs.js";
import adminTheme from "./admin-theme.js";
import salesBoard from "./sales-board.js";
import cashReport from "./cash-report.js";
import statement from "./statement.js";
import exec from "./exec.js";
import screens from "./screens.js";
import saleDetail from "./sale-detail.js";
import help from "./help.js";
import fit from "./fit.js";
import roles from "./roles.js";
import report from "./report.js";
import sellers from "./sellers.js";
import costs from "./costs.js";
import pricing from "./pricing.js";
import catalogSync from "./catalog-sync.js";
import aiUsage from "./ai-usage.js";
import period from "./period.js";
import backlog from "./backlog.js";
import search from "./search.js";
import catalog from "./catalog.js";
import team from "./team.js";
import storeOrders from "./store-orders.js";
import lensFinish from "./lens-finish.js";
import posFlow from "./pos-flow.js";
import posRules from "./pos-rules.js";
import auth from "./auth.js";
import pricingAcross from "./pricing-across.js";
import posOps from "./pos-ops.js";
import sessions from "./sessions.js";
import securityExtra from "./security-extra.js";
import priceMatrix from "./price-matrix.js";
import posTablet from "./pos-tablet.js";
import finance from "./finance.js";
import patients from "./patients.js";
import ventaPedidosF6 from "./venta-pedidos-f6.js";
import comercialF7 from "./comercial-f7.js";
import adminF8 from "./admin-f8.js";
import lateTicket from "./late-ticket.js";
import f11Switch from "./f11-switch.js";
import f11Scroll from "./f11-scroll.js";
import f11bScroll from "./f11b-scroll.js";
import f12Detail from "./f12-detail.js";
import f13Detail from "./f13-detail.js";
import f13bDetail from "./f13b-detail.js";
import f15Detail from "./f15-detail.js";
import f17RxUse from "./f17-rx-use.js";
import f18Affiliates from "./f18-affiliates.js";
import f19Payouts from "./f19-payouts.js";
import f20WeeklyReport from "./f20-weekly-report.js";
import f21Accounting from "./f21-accounting.js";
import f22FiscalVector from "./f22-fiscal-vector.js";
import f23AccountingPolish from "./f23-accounting-polish.js";
import f24TicketAgeWarranty from "./f24-ticket-age-warranty.js";
import f25PhotosNoticeWarranties from "./f25-photos-notice-warranties.js";
import f26Warranties from "./f26-warranties.js";
import f27CorrectSale from "./f27-correct-sale.js";
import f32SaleDetail from "./f32-sale-detail.js";
import f33Invoice from "./f33-invoice.js";
import tenant from "./tenant.js";
import saleAdmin from "./sale-admin.js";
import wearing from "./wearing.js";
import frameModes from "./frame-modes.js";
import webChannel from "./web-channel.js";
import operationLog from "./operation-log.js";
import storeHoursPromos from "./store-hours-promos.js";
import posMissing from "./pos-missing.js";
import pnlBreakdown from "./pnl-breakdown.js";
import financeReport from "./finance-report.js";
import saleDate from "./sale-date.js";
import visualAcuity from "./visual-acuity.js";
import labSurcharges from "./lab-surcharges.js";
import repeatPatients from "./repeat-patients.js";
import clinicalHistory from "./clinical-history.js";
import webShowcase from "./web-showcase.js";
import offlineRequests from "./offline-requests.js";
import costBreakdown from "./cost-breakdown.js";
import financeF4 from "./finance-f4.js";
import pnlBreakdownF5 from "./pnl-breakdown-f5.js";
import cashF5 from "./cash-f5.js";
import storeMonthStatement from "./store-month-statement.js";
import ux from "./ux.js";
import shell from "./shell.js";

export const ADMIN_PARTS = [posFrame, posDocs, adminTheme, salesBoard, cashReport, statement, exec, screens, saleDetail, help, fit, roles, report, sellers, costs, pricing, catalogSync, aiUsage, period, backlog, search, catalog, team, storeOrders, lensFinish, posFlow, posRules, auth, pricingAcross, posOps, sessions, securityExtra, priceMatrix, posTablet, finance, patients, tenant, saleAdmin, wearing, frameModes, webChannel, operationLog, storeHoursPromos, posMissing, pnlBreakdown, financeReport, saleDate, visualAcuity, labSurcharges, repeatPatients, clinicalHistory, webShowcase, offlineRequests, costBreakdown, storeMonthStatement, ux, shell, financeF4, pnlBreakdownF5, cashF5, ventaPedidosF6, comercialF7, adminF8, lateTicket, f11Switch, f11Scroll, f11bScroll, f12Detail, f13Detail, f13bDetail, f15Detail, f17RxUse, f18Affiliates, f19Payouts, f20WeeklyReport, f21Accounting, f22FiscalVector, f23AccountingPolish, f24TicketAgeWarranty, f25PhotosNoticeWarranties, f26Warranties, f27CorrectSale, f32SaleDetail, f33Invoice];
