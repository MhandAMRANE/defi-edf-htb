import { Activity, useId, type KeyboardEvent } from "react";
import Details, { type Colonne } from "../composants/Details";
import SimulationOuvrages from "../composants/SimulationOuvrages";
import AnalyseCausale from "../composants/AnalyseCausale";
import JournalReseau from "./JournalReseau";
import { BlocDossier } from "../composants/IndicateurDossier";
import { lisible, type Scenario, type Selection } from "../api";

export type OngletDossier = "synthese" | "causalite" | "ouvrage" | "simulation";

type Props = {
  colonnes: Colonne[];
  selection: Selection;
  titreSelection?: string;
  onSelection: (selection: Selection) => void;
  onglet: OngletDossier;
  onOnglet: (onglet: OngletDossier) => void;
  historiqueInitial: boolean;
  onCadrerLigne: (nom: string) => void;
  onSecours: (poste: string) => void;
  onComparerConstat: (regardee: Scenario, constat: Scenario) => void;
  actionsLaterales?: boolean;
  onEditionNotes: () => void;
  demandeAnnotation?: { id: number; selection: string | null } | null;
};

// Les outils métier disposent de toute la largeur, y compris les schémas,
// les courbes et les tableaux de préparation des chantiers.
export default function DossierReseau(p: Props) {
  const id = useId();
  const onglets: { id: OngletDossier; titre: string; disabled?: boolean }[] = [
    { id: "synthese", titre: "Synthèse" },
    { id: "causalite", titre: "Analyse causale" },
    { id: "ouvrage", titre: p.titreSelection ?? "Ouvrage", disabled: !p.selection },
    { id: "simulation", titre: "Simulations" },
  ];
  const actif = p.onglet === "ouvrage" && !p.selection ? "synthese" : p.onglet;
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
        tabIndex={actif === onglet.id ? 0 : -1} title={onglet.titre} onClick={() => p.onOnglet(onglet.id)}>{onglet.titre}</button>)}
    </div>
    <div id={`${id}-synthese-panel`} role="tabpanel" aria-labelledby={`${id}-synthese-tab`} hidden={actif !== "synthese"}>
      <Activity mode={actif === "synthese" ? "visible" : "hidden"}>
        <Details colonnes={p.colonnes} selection={null} onSelection={p.onSelection} />
      </Activity>
    </div>
    <div id={`${id}-causalite-panel`} role="tabpanel" aria-labelledby={`${id}-causalite-tab`} hidden={actif !== "causalite"}>
      <Activity mode={actif === "causalite" ? "visible" : "hidden"}>
        <AnalyseCausale colonnes={p.colonnes} onSelection={p.onSelection} />
      </Activity>
    </div>
    <div id={`${id}-ouvrage-panel`} role="tabpanel" aria-labelledby={`${id}-ouvrage-tab`} hidden={actif !== "ouvrage"}>
      {coupure && <button className="network-rescue-button" onClick={() => p.onSecours(p.selection!.nom)}>Chercher un plan de secours</button>}
      <Activity mode={actif === "ouvrage" ? "visible" : "hidden"}>
        {p.selection && <Details colonnes={p.colonnes} selection={p.selection} titreSelection={p.titreSelection} onSelection={p.onSelection} onCadrerLigne={p.onCadrerLigne} historiqueInitial={p.historiqueInitial} />}
      </Activity>
    </div>
    <div id={`${id}-simulation-panel`} role="tabpanel" aria-labelledby={`${id}-simulation-tab`} hidden={actif !== "simulation"}>
      <Activity mode={actif === "simulation" ? "visible" : "hidden"}>
        <div className={p.colonnes.length > 1 ? "network-simulations deux" : "network-simulations"}>
          {p.colonnes.map(colonne => <section key={colonne.nom ?? "a"} aria-label={`Simulation ${colonne.nom ?? "du réseau"}`}>
            <h2>{colonne.nom ? `Scénario ${colonne.nom} · ` : "Simulation · "}{lisible(colonne.scenario.instant)}</h2>
            <BlocDossier titre="Indisponibilités simulées" icone="equipement">
              <SimulationOuvrages scenario={colonne.scenario} onScenario={colonne.onScenario} />
            </BlocDossier>
          </section>)}
        </div>
      </Activity>
    </div>
    <JournalReseau colonnes={p.colonnes} selection={p.selection} titreSelection={p.titreSelection} onComparerConstat={p.onComparerConstat}
      actionsLaterales={p.actionsLaterales} demandeAnnotation={p.demandeAnnotation} onEdition={p.onEditionNotes} />
  </section>;
}
