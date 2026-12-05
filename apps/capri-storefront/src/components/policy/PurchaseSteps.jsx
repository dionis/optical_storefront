// Términos: los pasos de una compra, cada uno con lo que hace el cliente y lo
// que se compromete la tienda. Riel numerado a la izquierda.
import { Badge } from "../MaterialArt.jsx";
import { useLang } from "../../i18n/LanguageContext.jsx";
import Rich, { fmt } from "./Rich.jsx";

export default function PurchaseSteps({ v }) {
  const { t } = useLang();
  return (
    <ol className="pol-ps">
      {v.steps.map((s, i) => (
        <li key={i} className="pol-ps-step pol-reveal">
          <div className="pol-ps-rail" aria-hidden="true">
            <span className="pol-ps-n">{i + 1}</span>
          </div>
          <div className="pol-card pol-ps-card">
            <div className="pol-ps-head">
              <Badge name={s.icon} tone="navy" size={42} />
              <div>
                <span className="pol-ps-kicker">{t("pol.step", { n: i + 1 })}</span>
                <h3>{s.title}</h3>
              </div>
            </div>
            <div className="pol-ps-cols">
              <div className="pol-ps-col is-you">
                <span className="pol-ps-who">{fmt(v.you)}</span>
                <p><Rich text={s.you} /></p>
              </div>
              <div className="pol-ps-col is-us">
                <span className="pol-ps-who">{fmt(v.us)}</span>
                <p><Rich text={s.us} /></p>
              </div>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
