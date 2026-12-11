import { LIBELLE_ETAT, mw, type DetailPoste, type PosteSituation, type Scenario, type SolutionSecours, type Situation } from "../api";
import ActionsOuvrage from "./ActionsOuvrage";
import SchemaPoste from "./SchemaPoste";
import { useNomsPostes } from "./noms-postes";

type Props = {
  detail: DetailPoste | null;
  erreur: string;
  actualisation: boolean;
  afficherActions: boolean;
  poste: PosteSituation;
  scenario: Scenario;
  situation: Situation;
  onScenario?: (scenario: Scenario) => void;
  choisi: string | null;
  onOuvrage: (id: string) => void;
  onReduire: () => void;
  onDossier?: () => void;
  onSecours?: () => void;
  planPoste?: SolutionSecours["postes"][string];
};

/** Le schéma et ses commandes occupent un panneau indépendant de la géographie. */
export default function PosteSurCarte({ detail, erreur, actualisation, afficherActions, poste, scenario, situation, onScenario, choisi, onOuvrage, onReduire, onDossier, onSecours, planPoste }: Props) {
  const noms = useNomsPostes();
  const libelle = noms.poste(poste.nom);
  const elements = detail ? [
    ...detail.schema.jeux_de_barres.map(j => ({ ...j, libelle: noms.texte(j.libelle) })),
    ...detail.schema.departs.map(d => ({ ...d.disjoncteur, libelle: `Disjoncteur vers ${noms.poste(d.vers)}${d.ligne.match(/_[AB]$/)?.[0].replace("_", " · circuit ") ?? ""}` })),
    ...detail.schema.transformateurs.map((t, i) => ({ ...t.disjoncteur, libelle: `Disjoncteur du transformateur ${i + 1}` })),
    ...(detail.schema.couplage ? [{ ...detail.schema.couplage, libelle: "Disjoncteur de couplage" }] : []),
  ] : [];
  const element = elements.find(e => e.id === choisi);

  return <aside className="carte-inspecteur ouvrage-panneau poste-panneau" aria-busy={actualisation} aria-label={`Schéma et commandes de ${libelle}`}
    onKeyDown={event => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation();
        onReduire();
      }
    }}>
    <header className="carte-inspecteur-titre poste-panneau-entete">
      <div>
        <h3>{libelle}</h3>
        {detail?.tension_kv != null && <span className="poste-panneau-tension">{detail.tension_kv} kV</span>}
      </div>
      <div className="poste-panneau-commandes">
        {onDossier && <button type="button" className="poste-panneau-icone" onClick={onDossier} aria-label={`Ouvrir la fiche complète de ${libelle}`} title="Ouvrir la fiche complète">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </button>}
        <button type="button" className="poste-panneau-icone" onClick={onReduire} aria-label={`Fermer le schéma de ${libelle}`} title="Fermer le schéma">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </div>
    </header>
    <div className="poste-panneau-contenu">
      <p className="poste-panneau-etat">{poste.statut === "inconnu" ? "Alimentation inconnue" : poste.statut === "sans_alimentation" ? "Sans alimentation" : poste.menace ? "Alimenté · exposé à une perte de plus" : "Alimenté"}</p>
      {(poste.secours.conso_mw !== null || poste.secours.reprise_mw !== null) && <p className="poste-panneau-puissance">{mw(poste.secours.conso_mw)} de consommation · {mw(poste.secours.reprise_mw)} de secours</p>}
      {planPoste && <p>Avec ce plan, {planPoste.role ? { reconnecte: "réalimenté par le 90 kV", securise: "tenue à une perte supplémentaire rétablie", coupe: "reste coupé", menace: "reste vulnérable à une perte de plus" }[planPoste.role] : "état conservé"}{planPoste.u_kv != null && <> · tension calculée {planPoste.u_kv} kV</>}</p>}
      {erreur ? <p className="erreur" role="alert">{erreur}</p> : !detail ? <p className="poste-panneau-attente" role="status">Chargement du schéma…</p> : <>
        {actualisation && <p className="poste-panneau-attente" role="status">Actualisation du poste…</p>}
        <div className="poste-panneau-schema"><SchemaPoste schema={detail.schema} choisi={choisi} onOuvrage={onOuvrage} /></div>
        {element && <div className="carte-inspecteur-action">
          <strong>{element.libelle}</strong>
          <span>{actualisation ? "Actualisation…" : LIBELLE_ETAT[element.etat]}</span>
          {afficherActions && <ActionsOuvrage id={element.id} scenario={scenario} situation={situation} onScenario={actualisation ? undefined : onScenario} />}
        </div>}
      </>}
      {onSecours && <div className="carte-inspecteur-liens"><button type="button" className="lien" onClick={onSecours}>Chercher un secours</button></div>}
    </div>
  </aside>;
}
