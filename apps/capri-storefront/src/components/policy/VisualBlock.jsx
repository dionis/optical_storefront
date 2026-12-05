// Elemento visual propio de cada documento: elige el componente según `kind` y
// le pone el encabezado común (título + frase). Un documento = un visual distinto.
import ShipTimeline from "./ShipTimeline.jsx";
import Coverage from "./Coverage.jsx";
import DataCards from "./DataCards.jsx";
import PurchaseSteps from "./PurchaseSteps.jsx";
import StorageCards from "./StorageCards.jsx";
import HealthFirst from "./HealthFirst.jsx";
import Rich from "./Rich.jsx";

const KINDS = {
  timeline: ShipTimeline,
  coverage: Coverage,
  data: DataCards,
  steps: PurchaseSteps,
  storage: StorageCards,
  health: HealthFirst,
};

export default function VisualBlock({ visual }) {
  const Comp = KINDS[visual.kind];
  if (!Comp) return null;
  return (
    <section className={`pol-block pol-visual pol-visual-${visual.kind}`} aria-labelledby="pol-visual-h">
      <div className="pol-block-head pol-reveal">
        <h2 id="pol-visual-h" className="pol-h2">{visual.title}</h2>
        {visual.intro ? <p className="pol-intro"><Rich text={visual.intro} /></p> : null}
      </div>
      <Comp v={visual} />
    </section>
  );
}
