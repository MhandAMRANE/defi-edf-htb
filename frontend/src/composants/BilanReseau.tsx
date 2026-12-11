import { mw, type Secours, type Selection } from "../api";
import { EtiquetteEtat } from "./ReperesMetier";

export type BilanPoste = Secours & { isole: boolean };

type Props = {
  postes: BilanPoste[];
  semaine: number;
  saison: "hiver" | "ete";
  couvert: boolean;
  onSelection: (selection: Selection) => void;
};

const EVALUATIONS: Record<Secours["statut"], string> = {
  total: "Suffisant",
  partiel: "Partiel",
  aucun: "Insuffisant",
  inconnu: "Inconnu",
  sans_charge: "Sans charge",
};

const ETATS_SECOURS: Record<Secours["statut"], string> = {
  total: "en_service",
  partiel: "menace",
  aucun: "sans_alimentation",
  inconnu: "inconnu",
  sans_charge: "en_service",
};

export default function BilanReseau({ postes, semaine, saison, couvert, onSelection }: Props) {
  return <section className="bilan-reseau" aria-label="Bilan consommation et secours">
    <p className="dossier-periode">Semaine {semaine} · {saison === "ete" ? "été" : "hiver"}</p>
    {!couvert ? <p className="discret">Bilan non évalué hors couverture des disponibilités.</p> : postes.length === 0 ? (
      <p className="discret">Aucun poste isolé ou exposé à une perte supplémentaire.</p>
    ) : <>
      <p className="discret">Postes isolés et postes exposés à une perte supplémentaire, y compris les fragilités structurelles.</p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Situations et évaluations du secours"><table>
        <thead><tr><th>Poste</th><th>Situation</th><th>Consommation</th><th>Reprise</th><th>Déficit</th><th>Évaluation du secours</th></tr></thead>
        <tbody>{postes.map(p => <tr key={p.poste}>
          <td><button className="lien" onClick={() => onSelection({ type: "poste", nom: p.poste })}>{p.poste}</button></td>
          <td><EtiquetteEtat etat={p.isole ? "sans_alimentation" : "menace"}>{p.isole ? "Isolé" : "Exposé à une perte de plus"}</EtiquetteEtat></td>
          <td>{mw(p.conso_mw)}</td>
          <td>{mw(p.reprise_mw)}</td>
          <td className={p.deficit_mw ? "network-danger" : undefined}>{mw(p.deficit_mw)}</td>
          <td><EtiquetteEtat etat={ETATS_SECOURS[p.statut]}>{EVALUATIONS[p.statut]}</EtiquetteEtat><p className="discret">{p.texte}</p></td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}
