// F26 · P4 — los documentos que no salen de un botón a la vista: ventanas de detalle, estados contables, ficha de venta, desglose de costo, caja.
import { reset21 } from "./routes21.mjs";
import { reset22 } from "./routes22.mjs";
import { reset24 } from "./routes24.mjs";

export default async function extra({ page, open, take, wait, notes }) {
  const tryStep = async (label, fn) => { try { await fn(); } catch (e) { notes.push(`${label}: ${String(e.message).split("\n")[0]}`); } const n = await take(label); console.log(`· ${label}: ${n} documento(s)`); return n; };
  const click = async (sel, i = 0) => { await page.locator(sel).nth(i).click({ timeout: 4000 }); await wait(900); };
  const esc = async () => { for (let i = 0; i < 3; i++) { await page.keyboard.press("Escape"); await wait(200); } };
  const printBtn = () => click('[data-testid="dm-print"]');
  reset21({ on: true }); reset22({ on: true }); reset24(true);

  for (const [suffix, store] of [["todas", ""], ["una", "est_01"]]) {
    await open("/admin?tab=exec");
    await page.evaluate((s) => { if (s) localStorage.setItem("adm_active_store", s); else localStorage.removeItem("adm_active_store"); }, store);
    await tryStep(`vector-fiscal-${suffix}`, async () => { await open("/admin?tab=exec"); await click('[data-testid="fv-open"]'); await wait(1200); await printBtn(); });
    await tryStep(`estado-resultados-${suffix}`, async () => { await open("/admin?tab=products&sub=rules"); await page.locator(".fin-top-act button").nth(0).click({ timeout: 15000 }); await wait(1800); await page.locator('button.btn-xs:has-text("PDF"):visible').last().click({ timeout: 8000 }); });
    await tryStep(`informe-fiscal-${suffix}`, async () => { await open("/admin?tab=products&sub=rules"); await page.locator(".fin-top-act button").nth(1).click({ timeout: 15000 }); await wait(2000); await page.locator('button.btn-xs:has-text("PDF"):visible').last().click({ timeout: 8000 }); });
    await tryStep(`desglose-contable-${suffix}`, async () => { await open("/admin?tab=products&sub=rules"); await click('[data-testid^="acc-card-"]', 0); await wait(1200); await printBtn(); });
    await tryStep(`ficha-venta-${suffix}`, async () => { await open("/admin?tab=pendingbalances"); await click(".pb-num button, [data-testid=pb-open], td button", 0); await wait(1200); await click(".sd-icobtn[title*=mprim]"); });
    await tryStep(`costo-desglose-${suffix}`, async () => { await open("/admin?tab=pendingbalances"); await page.locator('button:has-text("Op2-000127"), button:has-text("Op1-000129")').first().click(); await wait(1800); await page.locator("button.cb-trigger:visible").first().click({ timeout: 8000 }); await wait(1200); await click(".cb-actions button", 0); });
    await tryStep(`caja-doble-${suffix}`, async () => { await open("/admin?tab=cash"); await click('button:has-text("Imprimir apertura")', 0); await wait(1200); });
    await tryStep(`caja-reporte-${suffix}`, async () => { await open("/admin?tab=cash"); const t = page.locator('[role=tab]:has-text("Movimientos"), button:has-text("Movimientos")').first(); await t.click({ timeout: 4000 }); await wait(1500); await click('button[title="Exportar a PDF / imprimir"]:visible', 0); });
    await tryStep(`por-partida-${suffix}`, async () => { await open("/admin?tab=statement"); const t = page.locator('[role=tab]:has-text("partida"), button:has-text("Por partida")').first(); await t.click({ timeout: 4000 }); await wait(1200); await click('button:has-text("PDF"), button[title="Exportar a PDF / imprimir"]', 0); });
    await tryStep(`estado-mensual-${suffix}`, async () => { await open("/admin?tab=statement"); await click('button:has-text("PDF"), button[title="Exportar a PDF / imprimir"]', 0); });
    await tryStep(`cobros-${suffix}`, async () => { await open("/admin?tab=pendingbalances"); await click('.adm-mini[title="Exportar a PDF / imprimir"]', 0); });
    await esc();
  }
}
