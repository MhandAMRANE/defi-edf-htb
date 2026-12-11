import { annulerSimulationCourante, consignationActive } from "../scenario-url";
import type { Scenario, Situation } from "../api";

type Props = { id: string; scenario: Scenario; situation: Situation | null; onScenario?: (scenario: Scenario) => void };

export default function ActionsOuvrage({ id, scenario: s, situation, onScenario }: Props) {
  const dans = s.fictifs.includes(id) || s.pertes.includes(id) || s.consignations.some((c) => consignationActive(c, id, s.instant));
  const reel = situation?.indisponibles.some((o) => o.id === id && o.origine !== "simulation");
  const mettre = (champ: "fictifs" | "pertes") => onScenario?.({ ...s, [champ]: [...new Set([...s[champ], id])] });
  const retirer = () => onScenario?.(annulerSimulationCourante(s, id));
  if (reel && !dans) return <p className="discret">Ouvrage indisponible dans les données de référence à cette date.</p>;
  return (
    <div className="actions-ouvrage">
      {dans ? <button disabled={!onScenario} onClick={retirer}>Annuler la simulation en cours</button> : (
        <>
          <button disabled={!onScenario} onClick={() => mettre("fictifs")}>Consigner (simulation)</button>
          <button disabled={!onScenario} onClick={() => mettre("pertes")}>Simuler sa perte</button>
        </>
      )}
    </div>
  );
}
