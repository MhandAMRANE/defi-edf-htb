import { LIBELLE_ETAT, parametres, useChargement, type DetailPoste, type Scenario, type Situation } from "../api";
import ActionsOuvrage from "./ActionsOuvrage";
import SchemaPoste from "./SchemaPoste";

type Props = { nom: string; scenario: Scenario; situation: Situation; onScenario?: (scenario: Scenario) => void; choisi: string | null; onOuvrage: (id: string) => void };

/** Le poste s’ouvre sur son schéma, dans le contexte exact de la carte cliquée. */
export default function PosteSurCarte({ nom, scenario, situation, onScenario, choisi, onOuvrage }: Props) {
  const { donnees: detail, erreur } = useChargement<DetailPoste>("/detail/poste", { nom, ...parametres(scenario) });
  if (erreur) return <p className="erreur" role="alert">{erreur}</p>;
  if (!detail) return <p role="status">Chargement du schéma électrique…</p>;

  const elements = [
    ...detail.schema.jeux_de_barres,
    ...detail.schema.departs.map(depart => ({ ...depart.disjoncteur, libelle: `Disjoncteur de ligne vers ${depart.vers}` })),
    ...detail.schema.transformateurs.map(transfo => ({ ...transfo.disjoncteur, libelle: `Disjoncteur du transformateur ${transfo.id}` })),
    ...(detail.schema.couplage ? [{ ...detail.schema.couplage, libelle: "Disjoncteur de couplage" }] : []),
  ];
  const element = elements.find(element => element.id === choisi);
  return <section className="poste-sur-carte" aria-label={`Schéma électrique de ${nom}`}>
    <h3>Schéma électrique</h3>
    <p className="schema-instruction">Sélectionnez un disjoncteur ou un jeu de barres pour agir sur cet équipement.</p>
    <div className="poste-sur-carte-schema"><SchemaPoste schema={detail.schema} choisi={choisi} onOuvrage={onOuvrage} /></div>
    {element && <div className="poste-sur-carte-action">
      <strong>{element.libelle}</strong><span>{LIBELLE_ETAT[element.etat]}</span>
      {onScenario && <ActionsOuvrage id={element.id} scenario={scenario} situation={situation} onScenario={onScenario} />}
    </div>}
    {!detail.schema.transformateurs.length && <p className="schema-instruction">Aucun transformateur de desserte modélisé pour ce poste.</p>}
    <p className="schema-instruction">Carré plein : fermé · carré vide : ouvert. Schéma interne généré selon les hypothèses du modèle.</p>
  </section>;
}
