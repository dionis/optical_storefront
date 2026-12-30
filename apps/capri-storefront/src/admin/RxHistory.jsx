// F32 · La evolución de la graduación, en un solo sitio para las dos pantallas que la enseñan:
//   · RxHistoryList   las tarjetas de receta (fecha, número, tabla OD/OI). La usan Patients.jsx y la ficha de venta.
//   · SaleRxHistory   el bloque «Evolución de la receta» de la ficha de venta: pide GET /admin/patients/:id aparte
//                     (no frena la ficha), marca «Esta venta» y resalta lo que cambió respecto a la receta anterior.
// Regla: dato de salud. No se imprime ni se exporta; si el servidor no deja (403/404) o falla, el bloque no aparece.
// Estilos: rx-history.css
import { useEffect, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import Accordion from "./Accordion.jsx";
import { VisualAcuityView } from "./VisualAcuityCard.jsx";
import { shortDate } from "./adminOrders.js";
import { fetchPatient } from "./posApi.js";
import { rxChanges } from "./rxDiff.js";
import "./rx-history.css";

/** Dioptrías con signo: +1.25 / −0.50 / — */
const dpt = (v) => (v == null || v === "" ? "—" : `${Number(v) > 0 ? "+" : Number(v) < 0 ? "−" : ""}${Math.abs(Number(v)).toFixed(2)}`);
const FORMAT = {
  sph: dpt,
  cyl: dpt,
  add: dpt,
  axis: (v) => (v == null ? "—" : `${v}°`),
  prism: (v) => (v?.prism == null ? "—" : `${Number(v.prism).toFixed(2)}${v.base ? ` ${v.base}` : ""}`),
  pd: (v) => (v == null ? "—" : String(Number(v))),
};
const valueOf = (h, eye, k) => (k === "prism" ? { prism: h[eye]?.prism, base: h[eye]?.base } : k === "pd" ? h[`pd_${eye}`] : h[eye]?.[k]);

/**
 * `entries`: recetas de la MÁS RECIENTE a la más antigua (forma de `history` del servidor).
 * Sin `compare` es la lista de siempre de Pacientes (SPH, CYL, eje, ADD, agudeza y línea de DP).
 * Con `compare` cada celda distinta de la receta anterior lleva marca y `title`, se añaden prisma y DP por ojo cuando
 * alguna receta los tiene, y `thisIds` marca las recetas de la venta abierta.
 */
export function RxHistoryList({ entries, compare = false, thisIds = null }) {
  const { t, lang } = useLang();
  const hasPrism = compare && entries.some((h) => h.od?.prism != null || h.os?.prism != null);
  const hasEyePd = compare && entries.some((h) => h.pd_od != null || h.pd_os != null);
  const cols = [
    ["sph", compare ? t("adm.sd.rx.sph") : "SPH"],
    ["cyl", compare ? t("adm.sd.rx.cyl") : "CYL"],
    ["axis", compare ? t("adm.sd.rx.axis") : t("adm.pt.rx.axis")],
    ["add", "ADD"],
    ...(hasPrism ? [["prism", t("adm.sd.rx.prism")]] : []),
    ...(hasEyePd ? [["pd", t("adm.sd.rx.pd")]] : []),
  ];
  return (
    <div className="pt-rx-list">
      {entries.map((h, i) => {
        const changes = compare ? rxChanges(h, entries[i + 1]) : null;
        const mine = Boolean(thisIds?.has(h.id));
        const before = (k, v) => t("adm.f32.before", { v: FORMAT[k](v) });
        return (
          <div key={h.id} data-rx={h.id} className={`pt-rx ${h.change?.significant ? "changed" : ""} ${mine ? "sd-rxh-mine" : ""}`}>
            <div className="pt-rx-head">
              <b>{h.rx_date ? shortDate(`${h.rx_date}T12:00:00Z`, lang) : shortDate(h.created_at, lang)}</b>
              <span className="pt-rx-kind">{t(h.kind === "worn" ? "adm.pt.rx.worn" : "adm.pt.rx.new")}{h.rx_number ? ` · ${h.rx_number}` : ""}</span>
              {mine && <span className="sd-rxh-this">{t("adm.f32.thisSale")}</span>}
              {h.change && (
                <span className={`pt-rx-chg ${h.change.significant ? "warn" : ""}`} title={t("adm.pt.rx.seHint")}>
                  {h.change.significant ? t("adm.pt.rx.changed") : t("adm.pt.rx.noChange")}
                  {h.change.max_se != null && ` · ${t("adm.pt.rx.se")} ${dpt(h.change.max_se)}`}
                </span>
              )}
            </div>
            <table className={`pt-rx-table ${compare ? "sd-rxh-table" : ""}`}>
              <thead><tr><th scope="col" />{cols.map(([k, label]) => <th key={k} scope="col" data-col={k}>{label}</th>)}</tr></thead>
              <tbody>
                {["od", "os"].map((eye) => (
                  <tr key={eye}>
                    <th scope="row">{t(eye === "od" ? "adm.pt.rx.od" : "adm.pt.rx.os")}</th>
                    {cols.map(([k]) => {
                      const changed = changes && k in changes[eye];
                      return (
                        <td key={k} data-k={`${eye}-${k}`} className={changed ? "sd-rxh-diff" : undefined} title={changed ? before(k, changes[eye][k]) : undefined}>
                          {FORMAT[k](valueOf(h, eye, k))}
                          {changed && <span className="sd-rxh-sr"> ({before(k, changes[eye][k])})</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {!compare && <VisualAcuityView clinical={h.clinical} />}
            {!compare && (h.pd || h.pd_od) && <small className="pt-rx-pd">{t("adm.pt.rx.pd")}: {h.pd ?? "—"}{h.pd_od ? ` (${h.pd_od} / ${h.pd_os ?? "—"})` : ""}{h.seg_height ? ` · ${t("adm.pt.rx.seg")} ${h.seg_height}` : ""}</small>}
            {compare && !hasEyePd && h.pd != null && (
              <small className={`pt-rx-pd ${changes.pd !== undefined ? "sd-rxh-diff" : ""}`} title={changes.pd !== undefined ? before("pd", changes.pd) : undefined}>{t("adm.pt.rx.pd")}: {h.pd}</small>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * El bloque de la ficha de venta. `customerId` = paciente de la venta; `thisIds` = recetas de sus líneas; `rev` cambia
 * cuando se guarda la receta desde la ficha (el servidor la corrige en el mismo registro y hay que releer).
 */
export function SaleRxHistory({ customerId, thisIds, rev = 0 }) {
  const { t } = useLang();
  const [res, setRes] = useState({ id: null, list: null, failed: false });
  useEffect(() => {
    let on = true;
    fetchPatient(customerId)
      // El servidor las manda de la más antigua a la más reciente.
      .then((r) => on && setRes({ id: customerId, list: [...(r?.history || [])].reverse(), failed: false }))
      .catch(() => on && setRes({ id: customerId, list: null, failed: true }));
    return () => { on = false; };
  }, [customerId, rev]);

  const ready = res.id === customerId;
  if (ready && (res.failed || !res.list.length)) return null;
  const title = t("adm.f32.history");
  if (!ready) {
    return (
      <div className="sd-rxh adm-noprint" data-testid="sale-rx-history" aria-busy="true">
        <b className="sd-rxh-title">{title}</b>
        <div className="sd-skel sd-rxh-skel" />
      </div>
    );
  }
  const list = res.list;
  // La única receta es la de esta venta, que ya está arriba: basta decirlo.
  const onlyMine = list.length === 1 && thisIds.has(list[0].id);
  return (
    <div className="sd-rxh adm-noprint" data-testid="sale-rx-history">
      {list.length === 1 ? (
        <>
          <b className="sd-rxh-title">{title}</b>
          <p className="sd-hint" data-testid="sale-rx-only">{t("adm.f32.only")}</p>
          {!onlyMine && <RxHistoryList entries={list} compare thisIds={thisIds} />}
        </>
      ) : (
        <Accordion icon="history" title={title} defaultOpen={list.length <= 3} summary={[{ label: t("adm.f32.count"), value: list.length }]}>
          <p className="sd-hint">{t("adm.f32.legend")}</p>
          <RxHistoryList entries={list} compare thisIds={thisIds} />
        </Accordion>
      )}
    </div>
  );
}
