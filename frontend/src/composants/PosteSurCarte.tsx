import { LIBELLE_ETAT, mw, type DetailPoste, type PosteSituation, type Scenario, type SolutionSecours, type Situation } from "../api";
import ActionsOuvrage from "./ActionsOuvrage";
import { useNomsPostes } from "./noms-postes";

type Props = { detail: DetailPoste | null; erreur: string; actualisation: boolean; afficherActions: boolean; poste: PosteSituation; scenario: Scenario; situation: Situation; onScenario?: (scenario: Scenario) => void; choisi: string | null; onReduire: () => void; onDossier?: () => void; onSecours?: () => void; planPoste?: SolutionSecours["postes"][string] };

/** Commandes du poste déployé. Le schéma lui-même reste dans le calque du réseau. */
export default function PosteSurCarte({ detail, erreur, actualisation, afficherActions, poste, scenario, situation, onScenario, choisi, onReduire, onDossier, onSecours, planPoste }: Props) {
  const noms = useNomsPostes();
  const libelle = noms.poste(poste.nom);
  const elements = detail ? [
    ...detail.schema.jeux_de_barres.map(j => ({ ...j, libelle: noms.texte(j.libelle) })),
    ...detail.schema.departs.map(d => ({ ...d.disjoncteur, libelle: `Disjoncteur vers ${noms.poste(d.vers)}${d.ligne.match(/_[AB]$/)?.[0].replace("_", " · circuit ") ?? ""}` })),
    ...detail.schema.transformateurs.map((t, i) => ({ ...t.disjoncteur, libelle: `Disjoncteur du transformateur ${i + 1}` })),
    ...(detail.schema.couplage ? [{ ...detail.schema.couplage, libelle: "Disjoncteur de couplage" }] : []),
  ] : [];
  const element = elements.find(e => e.id === choisi);
  return <aside className="carte-inspecteur" aria-busy={actualisation} aria-label={`Commandes de ${libelle}`}>
    <div className="carte-inspecteur-titre"><strong>{libelle}</strong><button type="button" className="lien" onClick={onReduire}>Réduire le poste ×</button></div>
    <p>{poste.statut === "inconnu" ? "Alimentation inconnue" : poste.statut === "sans_alimentation" ? "Sans alimentation" : poste.menace ? "Alimenté · exposé N-1" : "Alimenté"} · {mw(poste.secours.conso_mw)} · secours {mw(poste.secours.reprise_mw)}</p>
    {planPoste && <p>Avec ce plan : {planPoste.role ? { reconnecte: "réalimenté par le 90 kV", securise: "sécurité N-1 rétablie", coupe: "reste coupé", menace: "reste vulnérable (N-1)" }[planPoste.role] : "état conservé"}{planPoste.u_kv != null && <> · tension calculée {planPoste.u_kv} kV</>}</p>}
    {erreur ? <p className="erreur" role="alert">{erreur}</p> : !detail ? <p role="status">Actualisation du schéma…</p> : element ? <div className="carte-inspecteur-action">
      <strong>{element.libelle}</strong><span>{actualisation ? "Actualisation…" : LIBELLE_ETAT[element.etat]}</span>
      {afficherActions && <ActionsOuvrage id={element.id} scenario={scenario} situation={situation} onScenario={actualisation ? undefined : onScenario} />}
    </div> : <p className="discret">Cliquez sur un disjoncteur ou un jeu de barres dans le graphe.</p>}
    {poste.annotations?.length > 0 && <details><summary>Annotations ({poste.annotations.length})</summary><ul>{poste.annotations.map((a, i) => <li key={a.id ?? i}>{a.degrade && <b>Dégradée · </b>}{a.texte} — {a.auteur}</li>)}</ul></details>}
    <div className="carte-inspecteur-liens">{onSecours && <button className="lien" onClick={onSecours}>Chercher un secours</button>}{onDossier && <button className="lien" onClick={onDossier}>Ouvrir la fiche complète ↓</button>}</div>
  </aside>;
}
