// F8: exporta SaveButton y useSaveStatus.
// F15: exporta también DetailPager (paginador estándar de las listas largas de una ventana).
// F13: exporta también DetailTable (la tabla estándar de un desglose, siempre con su fila Total).
// F12: exporta DetailModal (+ DetailBlock, DetailHow, DetailNoExact, exactly) y SectionCard/SectionCards (ventana de detalle estándar).
// F11: exporta ActionBar (barra de acciones pegada abajo).
// F11 (parte 0): exporta Toggle, useOptimisticToggle / useToggleQueue (interruptores que cambian en el mismo fotograma) y useToastRetry.
// ─────────────────────────────────────────────────────────────────────────────
// ui/index.js — la puerta única del sistema de diseño del panel.
//
// Para qué sirve: `import { KpiCard, Money, useAdminQuery } from "./ui/index.js"`.
// Cuándo usarlo: pantallas nuevas o migradas (lotes F3 en adelante). El árbol se
// sacude bien (cada componente es un archivo): importar un componente suelto NO
// arrastra a los demás. Catálogo, props y capturas: docs-panel/UI.md.
// Nota: `DataTable` sigue en `../DataTable.jsx` (ya existía; F2 solo le añadió
// props opcionales).
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ui/ActionMenu.jsx, ui/Badge.jsx, ui/Chip.jsx, ui/Delta.jsx, ui/Drawer.jsx, ui/EmptyState.jsx, ui/ErrorState.jsx,
//      ui/ExportMenu.jsx, ui/FilterBar.jsx y 17 más
// Lo usan: AdminDashboard.jsx, AiUsage.jsx, AlertRules.jsx, AuditLog.jsx, CashDeposits.jsx, CatalogSync.jsx,
//          CostBreakdown.jsx, Costs.jsx y 30 más
export { default as Money } from "./Money.jsx";
export { default as Pct } from "./Pct.jsx";
export { default as Delta } from "./Delta.jsx";
export { default as PageHeader } from "./PageHeader.jsx";
export { default as Section } from "./Section.jsx";
export { default as ExplainFigure, ExplainBody } from "./ExplainFigure.jsx";
export { default as KpiCard } from "./KpiCard.jsx";
export { default as KpiRow } from "./KpiRow.jsx";
export { default as SectionCard, SectionCards } from "./SectionCard.jsx";
export { default as DetailModal, DetailBlock, DetailHow, DetailNoExact, DetailTable, DetailPager, DETAIL_PAGE, detailContext, exactly } from "./DetailModal.jsx";
export { default as Badge } from "./Badge.jsx";
export { default as Chip } from "./Chip.jsx";
export { default as EmptyState } from "./EmptyState.jsx";
export { default as Skeleton } from "./Skeleton.jsx";
export { default as ErrorState } from "./ErrorState.jsx";
export { default as Tabs, TabPanel, useTabState } from "./Tabs.jsx";
export { default as FormRow } from "./FormRow.jsx";
export { default as Drawer } from "./Drawer.jsx";
export { default as Modal } from "./Modal.jsx";
export { default as ExportMenu } from "./ExportMenu.jsx";
export { default as ActionMenu } from "./ActionMenu.jsx";
export { default as ActionBar } from "./ActionBar.jsx";
export { default as usePhone } from "./usePhone.js";
export { default as useShortViewport } from "./useShortViewport.js";
export { default as SaveButton, useSaveStatus } from "./SaveButton.jsx";
export { default as Toggle } from "./Toggle.jsx";
export { createToggleQueue, useToggleQueue, useOptimisticToggle } from "./useOptimisticToggle.js";
export { useToastRetry } from "./toastRetry.jsx";
export { default as FilterBar } from "./FilterBar.jsx";
export { default as FilterFold } from "./FilterFold.jsx";
export { default as StatementTable } from "./StatementTable.jsx";
export { default as Waterfall } from "./Waterfall.jsx";
export { cascadeRows, fmtAcc, selfCheck, WF_NAME, CASCADE_ORDER } from "./waterfallModel.js";
export { useAdminQuery, buildQueryUrl, deriveStatus } from "./useAdminQuery.js";
export * from "./format.js";
export * from "./dates.js";
