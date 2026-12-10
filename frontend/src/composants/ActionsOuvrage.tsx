import type { Scenario, Situation } from "../api";

type Props = { id: string; scenario: Scenario; situation: Situation | null; onScenario: (scenario: Scenario) => void };

export default function ActionsOuvrage({ id, scenario: s, situation, onScenario }: Props) {
  const instant = new Date(s.instant).getTime();
  const dans = s.fictifs.includes(id) || s.pertes.includes(id) || s.consignations.some((c) => c.id === id && new Date(c.debut).getTime() <= instant && instant < new Date(c.fin).getTime());
  const reel = situation?.indisponibles.some((o) => o.id === id && o.origine !== "simulation");
  const mettre = (champ: "fictifs" | "pertes") => onScenario({ ...s, [champ]: [...new Set([...s[champ], id])] });
  const retirer = () => onScenario({ ...s, fictifs: s.fictifs.filter((x) => x !== id), pertes: s.pertes.filter((x) => x !== id), consignations: s.consignations.filter((c) => c.id !== id) });
  if (reel) return <p className="discret">Ouvrage indisponible dans les données de référence à cette date.</p>;
  return (
    <div className="actions-ouvrage">
      {dans ? <button onClick={retirer}>Annuler la simulation de cet ouvrage</button> : (
        <>
          <button onClick={() => mettre("fictifs")}>Consigner (fictif)</button>
          <button onClick={() => mettre("pertes")}>Simuler sa perte</button>
        </>
      )}
    </div>
  );
}
