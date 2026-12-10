import CarteReseau, { Legende, type Vue } from "./CarteReseau";
import Frise from "./Frise";
import SimulationOuvrages from "./SimulationOuvrages";
import { lienExport, mw, type FondCarte, type Scenario, type Selection, type Situation } from "../api";

type Props = {
  nom: "A" | "B" | null;
  scenario: Scenario; onScenario: (s: Scenario) => void;
  situation: Situation | null; autre: Situation | null; erreur: string;
  selection: Selection; onSelection: (s: Selection) => void;
  vue?: Vue; onVue?: (v: Vue) => void; recentrage?: number;
  differences: boolean; transits: boolean; equipements: boolean; fond: FondCarte; risques: boolean;
  onFermer?: () => void;
  onSecours?: (poste: string) => void;
  afficherSimulation?: boolean;
};

// La carte et ses commandes temporelles restent montées pendant la consultation du dossier.
// La comparaison utilise exactement le même panneau et le même moteur de scénario.
export default function PanneauCarte(p: Props) {
  const s = p.situation;
  const comparable = !!s?.donnees.couvert && !!p.autre?.donnees.couvert;
  const simulations = p.scenario.fictifs.length + p.scenario.pertes.length + p.scenario.consignations.length;

  return (
    <section className={`network-map-panel ${p.nom ? "network-map-panel-compare" : ""}`} aria-label={p.nom ? `Situation ${p.nom}` : "Carte du réseau"}>
      {p.nom && <header className="network-scenario-header">
        <div className="network-scenario-title"><span className="lettre">{p.nom}</span><div><strong>Situation {p.nom}</strong><span>{s?.donnees.libelle ?? "Chargement…"}</span></div></div>
        {p.onFermer && <button className="lien" onClick={p.onFermer}>Fermer ×</button>}
      </header>}
      {p.nom && s && <div className="network-scenario-summary">
        <span><b>{s.kpis.ouvrages_indisponibles}</b> indisponibles</span>
        <span className={s.kpis.postes_sans_alimentation ? "network-danger" : ""}><b>{s.kpis.postes_sans_alimentation ?? "—"}</b> coupés</span>
        <span className={s.kpis.postes_menaces ? "network-warning" : ""}><b>{s.kpis.postes_menaces ?? "—"}</b> exposés N-1</span>
        <span>Déficit <b>{mw(s.kpis.deficit_max_mw)}</b></span>
      </div>}
      {(p.nom || p.afficherSimulation) && <details className="network-panel-simulation"><summary>Simulation {p.nom}{simulations > 0 ? ` · ${simulations} modification(s)` : " · ajouter un ouvrage"}</summary><SimulationOuvrages scenario={p.scenario} onScenario={p.onScenario} /></details>}
      {p.nom && s && <details className="network-scenario-explanation"><summary>Lecture de la situation</summary><p>{s.message.probleme}</p><p>{s.message.action}</p></details>}
      {p.erreur && <div className="erreur" role="alert">{p.erreur}</div>}
      {!s && !p.erreur && <p className="network-loading" role="status">Chargement de la situation…</p>}
      {s && <div className="network-map-surface">
          <CarteReseau situation={s} autre={p.differences && comparable ? p.autre : null} selection={p.selection} onSelection={p.onSelection}
            transits={p.transits} afficherEquipements={p.equipements} afficherFond={p.fond} afficherRisques={p.risques} vue={p.vue} onVue={p.onVue} recentrage={p.recentrage} hauteur="100%" onSecours={p.onSecours} />
          <div className={`network-map-status network-status-${s.message.niveau}`}><span aria-hidden="true" />{s.donnees.couvert ? s.message.situation : "Date hors couverture des données"}</div>
          {s.avertissements.length > 0 && <details className="network-data-warning"><summary>{s.avertissements.length} limite(s) de données</summary><ul>{s.avertissements.map((avertissement, i) => <li key={i}>{avertissement}</li>)}</ul></details>}
        </div>}
        <div className="network-time-console">
          <Frise scenario={p.scenario} attendre={!s} onInstant={(instant) => p.onScenario({ ...p.scenario, instant })} />
          {(p.scenario.restitues?.length ?? 0) > 0 && <p className="restitues">Plan appliqué : {p.scenario.restitues!.join(", ")} <button className="lien" onClick={() => p.onScenario({ ...p.scenario, restitues: [] })}>Annuler les restitutions</button></p>}
          {s && <div className="network-map-footer">
            <details className="network-legend"><summary>Légende du réseau</summary><Legende comparaison={p.differences && comparable} couvert={s.donnees.couvert} /></details>
            <details className="network-quick-exports"><summary>Exporter cette situation</summary><div className="exports">
              <a href={lienExport("/rapport", p.scenario)} target="_blank" rel="noreferrer">Rapport HTML / impression PDF</a>
              <a href={lienExport("/rapport", p.scenario, { format: "docx" })}>Word</a>
              <a href={lienExport("/export/carte", p.scenario)}>Carte SVG</a>
              <a href={lienExport("/export/carte", p.scenario, { format: "png" })}>Carte PNG</a>
              <a href={lienExport("/export/etat", { ...p.scenario, fictifs: [], pertes: [], consignations: [], restitues: [] })}>État de référence CSV</a>
            </div></details>
          </div>}
        </div>
    </section>
  );
}
