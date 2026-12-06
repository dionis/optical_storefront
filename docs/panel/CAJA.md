# Caja y cobros diarios (lote F5)

Pantallas: `cash` (Caja: día, depósitos, informe), `pendingbalances` (Saldos por cobrar), `possales` (Ventas de caja), `mysales` (Mis ventas), `approvals` (Aprobaciones de descuento). Todas usan `src/admin/ui` (PageHeader, KpiRow, Section, DataTable con totales, Badge, Drawer, EmptyState/Skeleton/ErrorState, useAdminQuery).

## Regla de frescura (T20)
Las lecturas de caja y cobros se piden con `useAdminQuery(..., { fresh: true })`: nunca se sirve un dato guardado, se va a la red al abrir la pantalla. Además, toda escritura de posApi invalida los prefijos de caja/ventas con UNA sola llamada `invalidate([...])` (varios prefijos a la vez); con una llamada por prefijo, la segunda descartaba las lecturas que la primera acababa de lanzar y la pantalla se quedaba con la cifra anterior a la escritura.

## Flujo diario de caja
1. Abrir caja (acción siempre visible). 2. Ventas y movimientos del día en el libro. 3. Cerrar: el panel muestra esperado, contado y diferencia (`cc-triple`); la diferencia solo se muestra si hay cifra real («—» si no hay dato, 0 real se muestra como 0). 4. Si la diferencia exige aprobación, la sesión queda `pending_approval` hasta que un encargado la apruebe.
Aviso superior «Caja abierta desde hace N días: ciérrala» para sesiones abiertas de días anteriores, con acceso directo al cierre.

## Cobros
`pendingbalances`: ventas con saldo (`/admin/pos/sales?pending=1`), fila con «Cobrar» siempre visible; misma llamada `collectPayment`. `possales` y `mysales`: listados con totales al pie.

## Aprobaciones
`approvals`: pendientes y decididas (`/admin/pos/discount-approvals`), Aprobar/Rechazar en la fila, detalle en Drawer con nota; misma llamada `decideApproval(id, decision, nota|null)`.

## Depósitos de efectivo (FC-6)
Papeleta de depósito por sesión cerrada: fecha, importe, banco/cuenta (texto libre, máximo últimos 4 dígitos), referencia, nota, quién la registró.
- Reglas: solo sesiones cerradas; la suma de papeletas activas no puede superar el efectivo contado. Puede ser menor (fondo que se queda en caja).
- «Efectivo por depositar»: cierres sin depósito o con menos que lo contado (incluye `pending_approval`, marcadas).
- Informe mensual «Efectivo contado vs depositado» por tienda: lo contado cuenta en el mes del cierre; lo depositado, en la fecha del depósito.
- No se borra: se anula con motivo (solo administrador). Corregir = editar. Auditoría: `cash.deposit`, `cash.deposit_edit`, `cash.deposit_void`.
- Permisos: como el cierre de caja (staff-roles); anular no está en la lista blanca, por tanto solo admin.
- Tabla `cash_deposit`, migración aditiva `CreateCashDeposit1` (módulo `cashDeposit`).

## De dónde sale cada cifra
| Cifra | Ruta |
|---|---|
| Sesiones, esperado/contado/diferencia, historial | `GET /admin/pos/cash-sessions` |
| Cierres con efectivo pendiente | `GET /admin/pos/cash-deposits/pending` |
| Papeletas del mes | `GET /admin/pos/cash-deposits?month=` |
| Contado vs depositado | `GET /admin/pos/cash-deposits/report?month=` |
| Saldos por cobrar / ventas de caja | `GET /admin/pos/sales` |
| Aprobaciones | `GET /admin/pos/discount-approvals` |
| Mis ventas | `GET /admin/sales-analytics/me` y `/sales` |
| Escrituras | `POST /admin/pos/cash-deposits`, `/:id`, `/:id/void` |
