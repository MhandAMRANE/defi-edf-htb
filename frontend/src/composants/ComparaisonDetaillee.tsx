import { LIBELLE_ETAT, mw, type Selection, type Situation } from "../api";
import { useNomsPostes } from "./noms-postes";
import { BlocDossier } from "./IndicateurDossier";

export default function ComparaisonDetaillee({ a, b, onSelection }: { a: Situation; b: Situation; onSelection: (s: Selection) => void }) {
  const noms = useNomsPostes();
  const lignesA = new Map(a.lignes.map((l) => [l.ouvrage, l]));
  const lignesB = new Map(b.lignes.map((l) => [l.ouvrage, l]));
  const lignes = [...new Set([...lignesA.keys(), ...lignesB.keys()])].filter((id) => {
    const x = lignesA.get(id), y = lignesB.get(id);
    return JSON.stringify([x?.etat, x?.ouverte_par, x?.annotation, x?.motif, x?.critique, x?.transit_mw]) !== JSON.stringify([y?.etat, y?.ouverte_par, y?.annotation, y?.motif, y?.critique, y?.transit_mw]);
  });
  const equipementsA = new Map((a.equipements ?? []).map((e) => [e.id, e]));
  const equipementsB = new Map((b.equipements ?? []).map((e) => [e.id, e]));
  const equipements = [...new Set([...equipementsA.keys(), ...equipementsB.keys()])].filter((id) => equipementsA.get(id)?.etat !== equipementsB.get(id)?.etat);
  const postesA = new Map(a.postes.map((p) => [p.nom, p]));
  const postes = b.postes.filter((p) => p.statut !== postesA.get(p.nom)?.statut || p.menace !== postesA.get(p.nom)?.menace);
  const etat = (v: string | undefined) => v ? LIBELLE_ETAT[v as keyof typeof LIBELLE_ETAT] ?? v : "Absent";

  return (
    <section className="details comparaison-detaillee">
      <h2>Comparaison détaillée A / B</h2>
      {(!a.donnees.couvert || !b.donnees.couvert) && <p className="avertissements">Une des dates est hors couverture : les états inconnus ne permettent pas de conclure à une amélioration ou une dégradation du réseau.</p>}
      <div className="dossier-grille comparaison-groupes">
        <BlocDossier titre={`Lignes (${lignes.length} différence${lignes.length > 1 ? "s" : ""})`} icone="schema" className="dossier-bloc-large">
          {lignes.length === 0 ? <p className="discret">Aucune différence d’état, de configuration ou de transit.</p> : <div className="table-scroll" tabIndex={0} role="region" aria-label="Lignes, comparaison A et B"><table>
            <thead><tr><th scope="col">Ligne</th><th scope="col">État A</th><th scope="col">État B</th><th scope="col">Transit A / B</th><th scope="col">Motifs et annotations</th></tr></thead>
            <tbody>{lignes.map((id) => {
              const x = lignesA.get(id), y = lignesB.get(id), l = x ?? y!;
              return <tr key={id}><td><button className="lien" onClick={() => onSelection({ type: "ligne", nom: l.nom })}>{noms.texte(l.nom)}</button></td><td>{etat(x?.etat)}{x?.critique && " · exposition N-1"}{x?.ouverte_par && ` · ${x.ouverte_par}`}</td><td>{etat(y?.etat)}{y?.critique && " · exposition N-1"}{y?.ouverte_par && ` · ${y.ouverte_par}`}</td><td>{mw(x?.transit_mw)} / {mw(y?.transit_mw)}</td><td><span>A : {x?.motif || x?.annotation || "—"}</span><br /><span>B : {y?.motif || y?.annotation || "—"}</span></td></tr>;
            })}</tbody>
          </table></div>}
        </BlocDossier>
        <BlocDossier titre={`Équipements (${equipements.length} différence${equipements.length > 1 ? "s" : ""})`} icone="equipement">
          {equipements.length === 0 ? <p className="discret">Aucun équipement ne change d’état.</p> : <div className="table-scroll" tabIndex={0} role="region" aria-label="Équipements, comparaison A et B"><table><thead><tr><th scope="col">Ouvrage</th><th scope="col">Poste</th><th scope="col">État A</th><th scope="col">État B</th></tr></thead><tbody>{equipements.map((id) => {
            const x = equipementsA.get(id), y = equipementsB.get(id), e = x ?? y!;
            return <tr key={id}><td><button className="lien" onClick={() => onSelection({ type: "equipement", nom: id })}>{noms.texte(e.libelle)}</button></td><td>{e.poste ? noms.poste(e.poste) : "—"}</td><td>{etat(x?.etat)}</td><td>{etat(y?.etat)}</td></tr>;
          })}</tbody></table></div>}
        </BlocDossier>
        <BlocDossier titre={`Postes (${postes.length} différence${postes.length > 1 ? "s" : ""})`} icone="poste">
          {postes.length === 0 ? <p className="discret">Aucun changement de desserte ni d’exposition à une perte supplémentaire.</p> : <div className="table-scroll" tabIndex={0} role="region" aria-label="Postes, comparaison A et B"><table><thead><tr><th scope="col">Poste</th><th scope="col">Situation A</th><th scope="col">Situation B</th></tr></thead><tbody>{postes.map((p) => {
            const x = postesA.get(p.nom);
            const statut = (v: typeof x) => !v || v.statut === "inconnu" ? "Inconnue" : v.statut === "sans_alimentation" ? "Sans alimentation" : v.menace ? "Alimenté, exposé à une perte supplémentaire" : "Alimenté";
            return <tr key={p.nom}><td><button className="lien" onClick={() => onSelection({ type: "poste", nom: p.nom })}>{p.nom}</button></td><td>{statut(x)}</td><td>{statut(p)}</td></tr>;
          })}</tbody></table></div>}
        </BlocDossier>
      </div>
    </section>
  );
}
