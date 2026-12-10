// Aide à la préparation d'un chantier sur une ligne (fiche ligne) :
//   - disponibilité de la ligne mois par mois sur l'année historique ;
//   - « et si ? » : la robustesse du réseau sans et avec ce chantier ;
//   - les créneaux les plus sûrs pour le faire.
// Le score vient du même moteur que la carte (backend/analyse.py).
import { useState } from "react";
import { C, decaler, envoyer, get, lisible, useChargement } from "../api";

type Dispo = { disponibilite_pct: number | null; heures_indisponible: number; par_mois: { mois: string; disponibilite_pct: number }[] };
type Simulation = { score_sans_chantier: number | null; score_avec_chantier: number | null; niveau: string; message: string; pire_moment: string };
type Creneau = { debut: string; fin: string; score_minimum: number | null; niveau: string; message: string };

const COULEUR = { vert: C.texte, orange: C.orange, rouge: C.rouge, inconnu: C.gris } as Record<string, string>;
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

// Indisponibilité de chaque mois : une barre grise par mois, depuis zéro ; le mois le plus chargé est nommé.
function Disponibilite({ ligneId }: { ligneId: number }) {
  const { donnees: d, erreur } = useChargement<Dispo>(`/lignes/${ligneId}/disponibilite`, {});
  if (erreur) return <p className="erreur" role="alert">{erreur}</p>;
  if (!d) return <p className="discret" role="status">Chargement…</p>;
  const mois = d.par_mois.map((m) => ({ ...m, indispo: Math.max(0, 100 - Number(m.disponibilite_pct)) }));
  const max = Math.max(...mois.map((m) => m.indispo), 1);
  const pire = mois.reduce((a, b) => (b.indispo > a.indispo ? b : a), mois[0]);
  return (
    <>
      <p className="discret">
        Disponible {d.disponibilite_pct ?? "—"} % du temps ({d.heures_indisponible} h d'indisponibilité)
        {pire && pire.indispo > 0 && <> · mois le plus chargé : {MOIS[Number(pire.mois.slice(5)) - 1]} ({pire.indispo.toFixed(1)} %)</>}
      </p>
      <div className="barres-mois" role="img" aria-label="Indisponibilité de la ligne par mois">
        {mois.map((m) => (
          <div key={m.mois} title={`${m.mois} : indisponible ${m.indispo.toFixed(1)} % du temps`}>
            <i style={{ height: `${(m.indispo / max) * 100}%` }} />
            <span>{MOIS[Number(m.mois.slice(5)) - 1]?.slice(0, 1)}</span>
          </div>
        ))}
      </div>
    </>
  );
}

export default function Chantier({ ligneId, instant }: { ligneId: number; instant: string }) {
  const jour = instant.slice(0, 11);
  const [debut, setDebut] = useState(jour + "07:00");
  const [fin, setFin] = useState(jour + "18:00");
  const [duree, setDuree] = useState(8);
  const [simulation, setSimulation] = useState<Simulation | null>(null);
  const [creneaux, setCreneaux] = useState<Creneau[] | null>(null);
  const [calcul, setCalcul] = useState<"" | "simulation" | "creneaux">("");
  const [erreur, setErreur] = useState("");

  async function lancer<T>(quoi: "simulation" | "creneaux", appel: () => Promise<T>, garder: (r: T) => void) {
    setErreur(""); setCalcul(quoi);
    try { garder(await appel()); } catch (e) { setErreur(e instanceof Error ? e.message : String(e)); } finally { setCalcul(""); }
  }
  const score = (s: number | null) => (s === null ? "non évalué" : `${s}/100`);

  return (
    <div className="chantier">
      <h4>Disponibilité de la ligne sur l'année historique</h4>
      <Disponibilite ligneId={ligneId} />

      <h4>Préparer un chantier sur cette ligne</h4>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <div className="deux">
        <label>Début<input type="datetime-local" value={debut} onChange={(e) => setDebut(e.target.value)} /></label>
        <label>Fin<input type="datetime-local" value={fin} min={debut} onChange={(e) => setFin(e.target.value)} /></label>
      </div>
      <button disabled={calcul !== ""} onClick={() => lancer("simulation",
        () => envoyer<Simulation>("POST", "/travaux/simuler", { ligne_id: ligneId, debut, fin }), (r) => setSimulation(r))}>
        {calcul === "simulation" ? "Calcul…" : "Évaluer ce chantier"}
      </button>
      {simulation && (
        <p className="resultat-chantier" style={{ borderColor: COULEUR[simulation.niveau] }}>
          Robustesse du réseau : <b>{score(simulation.score_sans_chantier)}</b> sans le chantier →{" "}
          <b style={{ color: COULEUR[simulation.niveau] }}>{score(simulation.score_avec_chantier)}</b> avec.
          <br /><span className="discret">{simulation.message} (pire moment : {lisible(simulation.pire_moment)})</span>
        </p>
      )}

      <div className="deux">
        <label>Durée du chantier (heures)<input type="number" min={1} max={72} value={duree} onChange={(e) => setDuree(Number(e.target.value))} /></label>
        <div className="bas">
          <button disabled={calcul !== ""} onClick={() => lancer("creneaux",
            () => get<Creneau[]>("/travaux/meilleures-dates", { ligne_id: ligneId, duree_heures: duree, debut: instant, fin: decaler(instant, 24 * 60) }),
            (r) => setCreneaux(r))}>
            {calcul === "creneaux" ? "Recherche…" : "Meilleures dates (60 jours)"}
          </button>
        </div>
      </div>
      {creneaux && (creneaux.length === 0 ? <p className="discret">Aucun créneau libre sur la période.</p> : (
        <ol className="creneaux">
          {creneaux.map((c) => (
            <li key={c.debut}>
              <b style={{ color: COULEUR[c.niveau] }}>{score(c.score_minimum)}</b> · {lisible(c.debut)} → {lisible(c.fin)}
              {c.niveau !== "vert" && <span className="discret"> — {c.message}</span>}
            </li>
          ))}
        </ol>
      ))}
    </div>
  );
}
