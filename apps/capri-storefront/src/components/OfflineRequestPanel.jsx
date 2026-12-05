// Tienda sin conexión (T14): contenido del panel lateral del carrito cuando
// Medusa no responde. Lista de la SOLICITUD con el mismo aspecto que el carrito,
// formulario corto de contacto y pantalla de confirmación honesta (no se cobra).
import { useState, useEffect, useId, useRef } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useOfflineRequest } from "./OfflineRequestContext.jsx";
import { resolveImage } from "../data/imageUrl.js";
import { formatMoney } from "../lib/money.js";
import { outbox } from "../lib/outboxRuntime.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Validación del formulario (pura). Devuelve { campo: claveDeError }. */
export function validateRequestForm(f) {
  const e = {};
  const name = (f.name || "").trim();
  if (name.length < 2 || name.length > 80) e.name = "offline.err.name";
  const phone = (f.phone || "").trim();
  const digits = phone.replace(/\D/g, "").length;
  if (!/^[0-9+()\-.\s]{7,20}$/.test(phone) || digits < 7) e.phone = "offline.err.phone";
  const email = (f.email || "").trim();
  if (email && (email.length > 120 || !EMAIL_RE.test(email))) e.email = "offline.err.email";
  if (!f.consent) e.consent = "offline.err.consent";
  return e;
}

function Confirmation({ id, discarded, onClose }) {
  const { t } = useLang();
  // Estado real del envío: «enviada» solo si el destino A ya respondió; si no,
  // se dice que quedó guardada y se reintenta sola.
  const read = () => { try { return outbox.statusOf(id); } catch { return "pending"; } };
  const [st, setSt] = useState(() => (discarded ? null : read())); // "sent" | "pending" | "failed" | null
  useEffect(() => {
    if (discarded || st === "sent" || st === "failed") return undefined;
    const iv = setInterval(() => { const n = read(); if (n !== "pending") setSt(n); }, 2500);
    return () => clearInterval(iv);
  }, [id, discarded, st]); // eslint-disable-line react-hooks/exhaustive-deps
  const failed = st === "failed";
  return (
    <div className={`of-done ${failed ? "of-failed" : ""}`} role="status">
      <div className="of-done-ic" aria-hidden="true">{failed ? "!" : "✓"}</div>
      <h4>{t(failed ? "offline.failTitle" : "offline.doneTitle")}</h4>
      <p>{t(failed ? "offline.failBody" : "offline.doneBody")}</p>
      {st !== null && !failed && <p className={`of-done-state ${st === "sent" ? "ok" : ""}`}>{st === "sent" ? t("offline.statusSent") : t("offline.statusQueued")}</p>}
      <button type="button" className="btn btn-primary big" onClick={onClose}>{t("offline.close")}</button>
    </div>
  );
}

function RequestForm({ onBack, onDone }) {
  const { t } = useLang();
  const { submit, items } = useOfflineRequest();
  const uid = useId();
  const [f, setF] = useState({ name: "", phone: "", email: "", note: "", consent: false, website: "" });
  const [errs, setErrs] = useState({});
  const [saveErr, setSaveErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const summaryRef = useRef(null);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const id = (k) => `${uid}-${k}`;
  const [failTick, setFailTick] = useState(0); // +1 por cada envío fallido: solo ahí se enfoca el resumen
  const hasErr = Object.keys(errs).length > 0 || saveErr;

  useEffect(() => { if (failTick && summaryRef.current) summaryRef.current.focus(); }, [failTick]);

  // Un error de campo desaparece en cuanto el campo pasa a ser válido (sin
  // esperar a otro envío). Los que siguen mal se quedan; el resumen se va solo
  // cuando no queda ninguno. `form` (solicitud vacía) no es un campo: se queda.
  useEffect(() => {
    setErrs((cur) => {
      const keys = Object.keys(cur).filter((k) => k !== "form");
      if (!keys.length) return cur;
      const still = validateRequestForm(f);
      const next = {};
      for (const k of Object.keys(cur)) if (k === "form" || still[k]) next[k] = cur[k];
      return Object.keys(next).length === Object.keys(cur).length ? cur : next;
    });
  }, [f]);

  const onSubmit = (e) => {
    e.preventDefault();
    if (busy) return;
    const v = validateRequestForm(f);
    setErrs(v); setSaveErr(false);
    if (Object.keys(v).length) {
      setFailTick((n) => n + 1);
      const first = ["name", "phone", "email", "consent"].find((k) => v[k]);
      setTimeout(() => { try { document.getElementById(id(first))?.focus(); } catch { /* nada */ } }, 0);
      return;
    }
    setBusy(true);
    const r = submit(f);
    setBusy(false);
    if (r.ok) onDone();
    else {
      if (r.reason === "save") setSaveErr(true); else setErrs({ form: "offline.err.empty" });
      setFailTick((n) => n + 1);
    }
  };

  const field = (k, label, props = {}, hint) => (
    <label htmlFor={id(k)} className={errs[k] ? "of-bad" : ""}>
      {label}
      <input id={id(k)} name={k} value={f[k]} onChange={set(k)} maxLength={props.maxLength || 120}
             aria-invalid={errs[k] ? "true" : "false"}
             aria-describedby={[errs[k] ? `${id(k)}-e` : null, hint ? `${id(k)}-h` : null].filter(Boolean).join(" ") || undefined}
             {...props} />
      {hint && <small id={`${id(k)}-h`} className="of-hint">{hint}</small>}
      {errs[k] && <small id={`${id(k)}-e`} className="of-err">{t(errs[k])}</small>}
    </label>
  );

  return (
    <form className="of-form" onSubmit={onSubmit} noValidate aria-label={t("offline.formTitle")}>
      <h4>{t("offline.formTitle")}</h4>
      {hasErr && (
        <div className="auth-err" role="alert" tabIndex={-1} ref={summaryRef}>
          {saveErr ? t("offline.err.save") : errs.form ? t(errs.form) : t("offline.err.summary")}
        </div>
      )}
      {field("name", t("offline.name"), { autoComplete: "name", type: "text", required: true, maxLength: 80 })}
      {field("phone", t("offline.phone"), { autoComplete: "tel", type: "tel", inputMode: "tel", required: true, maxLength: 20 }, t("offline.phoneHint"))}
      {field("email", t("offline.email"), { autoComplete: "email", type: "email", maxLength: 120 })}
      <label htmlFor={id("note")}>
        {t("offline.note")}
        <textarea id={id("note")} name="note" rows={3} maxLength={500} value={f.note} onChange={set("note")} placeholder={t("offline.notePh")} />
      </label>
      {/* Campo trampa anti-bots: fuera de pantalla, sin foco ni lectura por lectores. */}
      <div className="of-honey" aria-hidden="true">
        <label>{t("offline.honey")}<input type="text" name="website" tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} /></label>
      </div>
      <label htmlFor={id("consent")} className={`of-consent ${errs.consent ? "of-bad" : ""}`}>
        <input id={id("consent")} type="checkbox" checked={f.consent} onChange={set("consent")}
               aria-invalid={errs.consent ? "true" : "false"} aria-describedby={errs.consent ? `${id("consent")}-e` : undefined} />
        <span>{t("offline.consent")}</span>
      </label>
      {errs.consent && <small id={`${id("consent")}-e`} className="of-err">{t(errs.consent)}</small>}
      <button className="btn btn-primary big" type="submit" disabled={busy || !items.length}>{busy ? t("offline.sending") : t("offline.submit")}</button>
      <button type="button" className="panel-clear" onClick={onBack}>{t("offline.back")}</button>
    </form>
  );
}

/**
 * Lista + formulario + confirmación de la solicitud.
 * `pending`: se muestra con servidor disponible pero con artículos sin enviar.
 */
export default function OfflineRequestPanel({ pending = false }) {
  const { t } = useLang();
  const { items, total, remove, clear, confirmation, dismissConfirmation } = useOfflineRequest();
  const [view, setView] = useState("list"); // list | form
  const everyPriced = total != null;

  if (confirmation) return <Confirmation id={confirmation.id} discarded={confirmation.discarded} onClose={() => { dismissConfirmation(); setView("list"); }} />;
  if (!items.length) return pending ? null : <p className="panel-empty">{t("offline.empty")}</p>;
  if (view === "form") return <RequestForm onBack={() => setView("list")} onDone={() => setView("list")} />;

  return (
    <section className={`of-block ${pending ? "of-pending" : ""}`} aria-label={t(pending ? "offline.pendingTitle" : "offline.title")}>
      {pending && <h4 className="of-block-h">{t("offline.pendingTitle")}</h4>}
      <p className="of-intro">{t("offline.intro")}</p>
      <ul className="panel-list">
        {items.map((i) => (
          <li key={i.rid} className="panel-item">
            <div className="of-item-main">
              {i.image && <img className="panel-item-thumb" src={resolveImage(i.image)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
              <div className="panel-item-info">
                <b>{i.title}</b>
                <small>{[i.color, i.lens_summary, i.qty > 1 ? `× ${i.qty}` : null].filter(Boolean).join(" · ")}</small>
              </div>
            </div>
            <span className="panel-item-price">
              {formatMoney(i.shown_price != null ? i.shown_price * (i.qty || 1) : null)}
              {i.shown_price != null && <small className="of-ref">{t("offline.refPrice")}</small>}
            </span>
            <button className="panel-x" onClick={() => remove(i.rid)} aria-label={`${t("offline.remove")}: ${i.title}`}>×</button>
          </li>
        ))}
      </ul>
      <div className="panel-total"><span>{t("offline.total")}</span><b>{everyPriced ? formatMoney(total) : "—"}</b></div>
      <p className="of-note">{everyPriced ? t("offline.totalNote") : t("offline.noPriceNote")}</p>
      <button type="button" className="btn btn-primary big" onClick={() => setView("form")}>{t("offline.send")}</button>
      <button type="button" className="panel-clear" onClick={clear}>{t("offline.clear")}</button>
    </section>
  );
}
