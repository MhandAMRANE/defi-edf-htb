// Les risques météo de la situation affichée (API /meteo/risques, module backend/meteo.py) :
//   1. lignes critiques N-1 exposées au vent ou à l'orage ;
//   2. chantiers sous mauvais temps ;
//   3. postes coupés dont le déficit de secours augmente par grand froid ou forte chaleur.
// Un clic sur un risque sélectionne la ligne ou le poste sur la carte.
import { parametres, useChargement, type Scenario, type Selection } from "../api";

type Risque = {
  type: "ligne_critique" | "chantier" | "secours";
  niveau: "rouge" | "orange";
  ouvrage: string;
  titre: string;
  constat: string;
  consequence: string;
  action: string;
  meteo: { libelle: string };
};
type Reponse = {
  source: "observation" | "prevision" | "climatologie" | "indisponible" | "aucune";
  verifies: { lignes_critiques: number; chantiers: number; postes_secourus: number };
  resume: { rouge: number; orange: number };
  risques: Risque[];
  avertissements: string[];
  hypotheses: string[];
};

const SOURCES: Record<Reponse["source"], string> = {
  observation: "météo observée (Météo-France)",
  prevision: "prévision Open-Meteo",
  climatologie: "climatologie du mois (Météo-France 2005-2024) : la date est trop lointaine pour une prévision",
  indisponible: "données météo indisponibles",
  aucune: "rien à vérifier",
};
const ICONES: Record<Risque["type"], string> = { ligne_critique: "⚡", chantier: "🏗", secours: "🌡" };

export default function RisquesMeteo({ scenario, onSelection }: { scenario: Scenario; onSelection: (s: Selection) => void }) {
  const { donnees: d, erreur, chargement } = useChargement<Reponse>("/meteo/risques", parametres(scenario));

  if (erreur) return <section className="panneau"><h2>Risques météo</h2><div className="erreur">{erreur}</div></section>;
  if (chargement || !d) return <section className="panneau"><h2>Risques météo</h2><p className="discret">Chargement de la météo…</p></section>;

  const v = d.verifies;
  return (
    <section className="panneau risques-meteo" aria-label="Risques météo">
      <div className="panneau-titre">
        <h2>Risques météo</h2>
        {d.resume.rouge > 0 && <span className="pastille-niveau rouge">{d.resume.rouge} danger</span>}
        {d.resume.orange > 0 && <span className="pastille-niveau orange">{d.resume.orange} vigilance</span>}
      </div>
      <p className="discret">
        Source : {SOURCES[d.source]}. Vérifié : {v.lignes_critiques} ligne(s) critique(s), {v.chantiers} chantier(s),{" "}
        {v.postes_secourus} poste(s) secouru(s).
      </p>
      {d.avertissements.map((a) => <div key={a} className="alerte orange">{a}</div>)}

      {d.risques.length === 0 && d.source !== "indisponible" && (
        <div className="alerte vert">Aucun risque météo pour cette situation.</div>
      )}
      <ul className="liste-risques-meteo">
        {d.risques.map((r) => (
          <li key={`${r.type}:${r.ouvrage}`} className={`risque-meteo ${r.niveau}`}>
            <button className="lien" onClick={() => onSelection({ type: r.type === "secours" ? "poste" : "ligne", nom: r.ouvrage })}>
              {ICONES[r.type]} {r.titre}
            </button>
            <div><strong>Météo :</strong> {r.constat} <span className="discret">({r.meteo.libelle})</span></div>
            <div><strong>Conséquence :</strong> {r.consequence}</div>
            <div><strong>Action :</strong> {r.action}</div>
          </li>
        ))}
      </ul>
      <details>
        <summary className="discret">Hypothèses</summary>
        <ul className="discret">{d.hypotheses.map((h) => <li key={h}>{h}</li>)}</ul>
      </details>
    </section>
  );
}
