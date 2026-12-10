import { mw, type Secours, type Selection } from "../api";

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

export default function BilanReseau({ postes, semaine, saison, couvert, onSelection }: Props) {
  return <section className="bilan-reseau" aria-label="Bilan consommation et secours">
    <h3>Consommation et secours · semaine {semaine} · {saison === "ete" ? "été" : "hiver"}</h3>
    {!couvert ? <p className="discret">Bilan non évalué hors couverture des disponibilités.</p> : postes.length === 0 ? (
      <p className="discret">Aucun poste isolé ou exposé à une perte supplémentaire.</p>
    ) : <>
      <p className="discret">Postes isolés et postes exposés à une perte supplémentaire, y compris les fragilités structurelles.</p>
      <div className="table-scroll"><table>
        <thead><tr><th>Poste</th><th>Situation</th><th>Consommation</th><th>Reprise</th><th>Déficit</th><th>Évaluation du secours</th></tr></thead>
        <tbody>{postes.map(p => <tr key={p.poste}>
          <td><button className="lien" onClick={() => onSelection({ type: "poste", nom: p.poste })}>{p.poste}</button></td>
          <td>{p.isole ? "Isolé" : "Exposé N-1"}</td>
          <td>{mw(p.conso_mw)}</td>
          <td>{mw(p.reprise_mw)}</td>
          <td className={p.deficit_mw ? "network-danger" : undefined}>{mw(p.deficit_mw)}</td>
          <td><strong>{EVALUATIONS[p.statut]}</strong><p className="discret">{p.texte}</p></td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}
