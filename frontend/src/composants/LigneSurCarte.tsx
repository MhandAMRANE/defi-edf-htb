import { LIBELLE_ETAT, duree, mw, type LigneSituation, type Scenario, type Situation, type SolutionSecours } from "../api";
import ActionsOuvrage from "./ActionsOuvrage";
import { useNomsPostes } from "./noms-postes";

type Props = {
  ligne: LigneSituation;
  scenario: Scenario;
  situation: Situation;
  actualisation: boolean;
  onScenario?: (scenario: Scenario) => void;
  onDossier?: () => void;
  onFermer: () => void;
  afficherActions?: boolean;
  mesures?: string[];
  plan?: SolutionSecours | null;
  discret?: boolean;
};

export default function LigneSurCarte({ ligne, scenario, situation, actualisation, onScenario, onDossier, onFermer, afficherActions = true, mesures = [], plan, discret = false }: Props) {
  const noms = useNomsPostes();
  const libelle = noms.texte(ligne.nom);
  const etape = plan?.origine?.chemin.find(c => c.ligne === ligne.nom);
  const info = plan?.lignes[ligne.nom];
  const action = discret ? undefined : plan?.actions.find(a => a.ligne === ligne.nom);

  return <aside className="carte-inspecteur ouvrage-panneau ligne-commandes" aria-label={`Commandes de la ligne ${libelle}`} aria-busy={actualisation} tabIndex={-1}
    onKeyDown={event => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation();
        onFermer();
      }
    }}>
    <header className="carte-inspecteur-titre poste-panneau-entete">
      <h3>{libelle}</h3>
      <div className="poste-panneau-commandes">
        {onDossier && <button type="button" className="poste-panneau-icone" onClick={onDossier} aria-label={`Ouvrir la fiche complète de ${libelle}`} title="Ouvrir la fiche complète">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </button>}
        <button type="button" className="poste-panneau-icone" onClick={onFermer} aria-label={`Fermer les commandes de ${libelle}`} title="Fermer les commandes">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </div>
    </header>
    <div className="poste-panneau-contenu">
      <p className="poste-panneau-etat">{actualisation ? <span role="status">Actualisation…</span> : action ? `À restituer · ${duree(action.fin_h)}` : LIBELLE_ETAT[ligne.etat]}</p>
      <p>{noms.poste(ligne.depart)} → {noms.poste(ligne.arrivee)}</p>
      {ligne.transit_mw !== null && <p>Transit mesuré {mw(ligne.transit_mw)}</p>}
      {mesures.map(mesure => <p key={mesure}>{mesure}</p>)}
      {etape && <p>Chemin de secours, {mw(etape.mw)} de {noms.poste(etape.de)} vers {noms.poste(etape.vers)}.</p>}
      {info && <p>Avec ce plan, {mw(Math.abs(info.p_mw))}, charge {info.charge_pct.toLocaleString("fr-FR")} % de {info.s_max_mva} MVA{info.delta_mw ? ` (${info.delta_mw > 0 ? "+" : ""}${info.delta_mw.toLocaleString("fr-FR")} MW)` : ""}.</p>}
      {action && <p>{duree(action.duree_h)} de travail · équipe {action.equipe}</p>}
      {ligne.ouverte_par && <p>Ouverte par {noms.texte(ligne.ouverte_par)}</p>}
      {ligne.motif && <p>{ligne.motif}</p>}
      {!!ligne.annotations?.length && <ul className="notes-popup">{ligne.annotations.map((annotation, i) => <li key={annotation.id ?? `cfg${i}`}>{annotation.degrade && <b>Dégradée · </b>}{annotation.texte} <i>— {annotation.auteur}</i></li>)}</ul>}
      {!!ligne.contraintes?.length && <details><summary>Contraintes actives</summary><ul>{ligne.contraintes.map((contrainte, i) => <li key={i}>{contrainte}</li>)}</ul></details>}
      {ligne.critique && <p>Une perte supplémentaire de cette ligne déconnecterait {ligne.postes_menaces.map(noms.poste).join(", ")}.</p>}
      {afficherActions && <div className="carte-inspecteur-action"><ActionsOuvrage id={ligne.ouvrage} scenario={scenario} situation={situation} onScenario={actualisation ? undefined : onScenario} /></div>}
    </div>
  </aside>;
}
