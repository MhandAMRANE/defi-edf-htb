import { useId, useState, type KeyboardEvent } from "react";
import Details, { type Colonne } from "../composants/Details";
import SimulationOuvrages from "../composants/SimulationOuvrages";
import AnalyseCausale from "../composants/AnalyseCausale";
import { lisible, type Selection } from "../api";

export type OngletDossier = "synthese" | "causalite" | "ouvrage" | "simulation";

type Props = {
  colonnes: Colonne[];
  selection: Selection;
  onSelection: (selection: Selection) => void;
  onglet: OngletDossier;
  onOnglet: (onglet: OngletDossier) => void;
  historiqueInitial: boolean;
  onCadrerLigne: (nom: string) => void;
  onSecours: (poste: string) => void;
};

// Les outils métier disposent de toute la largeur, y compris les schémas,
// les courbes et les tableaux de préparation des chantiers.
export default function DossierReseau(p: Props) {
  const id = useId();
  const onglets: { id: OngletDossier; titre: string; disabled?: boolean }[] = [
    { id: "synthese", titre: "Synthèse et contraintes" },
    { id: "causalite", titre: "Pourquoi ? Analyse causale" },
    { id: "ouvrage", titre: p.selection?.nom ?? "Ouvrage sélectionné", disabled: !p.selection },
    { id: "simulation", titre: "Simulations" },
  ];
  const actif = p.onglet === "ouvrage" && !p.selection ? "synthese" : p.onglet;
  const [simulationConsultee, setSimulationConsultee] = useState(false);
  if (actif === "simulation" && !simulationConsultee) setSimulationConsultee(true);
  const [causaliteConsultee, setCausaliteConsultee] = useState(false);
  if (actif === "causalite" && !causaliteConsultee) setCausaliteConsultee(true);
  const coupure = p.selection?.type === "poste" && p.colonnes[0].situation?.postes.find(poste => poste.nom === p.selection!.nom)?.statut === "sans_alimentation";

  function parcourir(event: KeyboardEvent<HTMLDivElement>) {
    const disponibles = onglets.filter(onglet => !onglet.disabled);
    const index = disponibles.findIndex(onglet => onglet.id === actif);
    const destination = event.key === "ArrowRight" ? (index + 1) % disponibles.length
      : event.key === "ArrowLeft" ? (index - 1 + disponibles.length) % disponibles.length
      : event.key === "Home" ? 0 : event.key === "End" ? disponibles.length - 1 : null;
    if (destination === null) return;
    event.preventDefault();
    const cible = disponibles[destination].id;
    p.onOnglet(cible);
    document.getElementById(`${id}-${cible}-tab`)?.focus();
  }

  return <section className="network-analysis" aria-label="Analyse du réseau" data-network-dossier tabIndex={-1}>
    <div className="network-analysis-tabs" role="tablist" aria-label="Dossier du réseau" onKeyDown={parcourir}>
      {onglets.map(onglet => <button key={onglet.id} id={`${id}-${onglet.id}-tab`} role="tab" type="button"
        aria-selected={actif === onglet.id} aria-controls={`${id}-${onglet.id}-panel`} disabled={onglet.disabled}
        tabIndex={actif === onglet.id ? 0 : -1} onClick={() => p.onOnglet(onglet.id)}>{onglet.titre}</button>)}
    </div>
    <div id={`${id}-synthese-panel`} role="tabpanel" aria-labelledby={`${id}-synthese-tab`} hidden={actif !== "synthese"}>
      <Details colonnes={p.colonnes} selection={null} onSelection={p.onSelection} />
    </div>
    <div id={`${id}-causalite-panel`} role="tabpanel" aria-labelledby={`${id}-causalite-tab`} hidden={actif !== "causalite"}>
      {causaliteConsultee && <AnalyseCausale colonnes={p.colonnes} onSelection={p.onSelection} />}
    </div>
    <div id={`${id}-ouvrage-panel`} role="tabpanel" aria-labelledby={`${id}-ouvrage-tab`} hidden={actif !== "ouvrage"}>
      {coupure && <button className="network-rescue-button" onClick={() => p.onSecours(p.selection!.nom)}>Chercher un plan de secours</button>}
      {p.selection && <Details colonnes={p.colonnes} selection={p.selection} onSelection={p.onSelection} onCadrerLigne={p.onCadrerLigne} historiqueInitial={p.historiqueInitial} />}
    </div>
    <div id={`${id}-simulation-panel`} role="tabpanel" aria-labelledby={`${id}-simulation-tab`} hidden={actif !== "simulation"}>
      <div className={p.colonnes.length > 1 ? "network-simulations deux" : "network-simulations"}>
        {simulationConsultee && p.colonnes.map(colonne => <section key={colonne.nom ?? "a"} aria-label={`Simulation ${colonne.nom ?? "du réseau"}`}>
          <h2>{colonne.nom ? `Scénario ${colonne.nom} · ` : "Simulation · "}{lisible(colonne.scenario.instant)}</h2>
          <SimulationOuvrages scenario={colonne.scenario} onScenario={colonne.onScenario} />
        </section>)}
      </div>
    </div>
  </section>;
}
