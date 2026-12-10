import { instantLocal, consignationActive } from "../scenario-url";
import { useId, useState } from "react";
import { useNomsPostes } from "./noms-postes";
import { lisible, useChargement, type Ouvrage, type Scenario } from "../api";

export default function SimulationOuvrages({ scenario, onScenario }: { scenario: Scenario; onScenario: (s: Scenario) => void }) {
  const { donnees, erreur, chargement } = useChargement<Ouvrage[]>("/ouvrages", {});
  const noms = useNomsPostes();
  const ouvrages = (donnees ?? []).map(ouvrage => ({ ...ouvrage, affichage: noms.texte(ouvrage.libelle) }));
  const listeId = useId();
  const [saisie, setSaisie] = useState("");
  const [debut, setDebut] = useState("");
  const [fin, setFin] = useState("");
  const [erreurDates, setErreurDates] = useState("");
  const trouve = ouvrages.find((o) => o.affichage === saisie || o.libelle === saisie || o.id === saisie);
  const libelle = (id: string) => ouvrages.find((o) => o.id === id)?.affichage ?? noms.texte(id);

  function consigner() {
    if (!trouve) return;
    if (!!debut !== !!fin || (debut && (instantLocal(debut) === null || instantLocal(fin) === null || fin <= debut))) {
      setErreurDates("Indiquez un début et une fin valides, ou laissez les deux champs vides.");
      return;
    }
    setErreurDates("");
    if (debut && fin) {
      onScenario({ ...scenario, consignations: [...scenario.consignations.filter((c) => c.id !== trouve.id || c.debut !== debut || c.fin !== fin), { id: trouve.id, debut, fin }] });
    } else {
      onScenario({ ...scenario, fictifs: [...new Set([...scenario.fictifs, trouve.id])], pertes: scenario.pertes.filter((id) => id !== trouve.id) });
    }
    setSaisie("");
  }

  function perdre() {
    if (!trouve) return;
    onScenario({ ...scenario, pertes: [...new Set([...scenario.pertes, trouve.id])], fictifs: scenario.fictifs.filter((id) => id !== trouve.id) });
    setSaisie("");
  }

  return (
    <div className="simulation">
      <div className="ajout">
        <input list={listeId} aria-label="Ouvrage à simuler" disabled={chargement || !!erreur} placeholder={chargement ? "Chargement des ouvrages…" : "Ligne, disjoncteur, jeu de barres, transformateur…"} value={saisie} onChange={(e) => setSaisie(e.target.value)} />
        <datalist id={listeId}>{ouvrages.map((o) => <option key={o.id} value={o.affichage}>{o.id}</option>)}</datalist>
        <button disabled={!trouve} onClick={consigner}>Consigner</button>
        <button disabled={!trouve} onClick={perdre}>Simuler une perte</button>
      </div>
      <div className="dates-consignation">
        <label>Début facultatif <input type="datetime-local" value={debut} onChange={(e) => { setDebut(e.target.value); setErreurDates(""); }} /></label>
        <label>Fin facultative <input type="datetime-local" value={fin} onChange={(e) => { setFin(e.target.value); setErreurDates(""); }} /></label>
        <span className="discret">Dates appliquées aux consignations. Sans dates : consignation sur tout le scénario.</span>
      </div>
      {(erreur || erreurDates) && <p className="erreur" role="alert">{erreurDates || erreur}</p>}
      {!chargement && !erreur && ouvrages.length === 0 && <p className="discret">Aucun ouvrage disponible pour la simulation.</p>}
      {(scenario.fictifs.length > 0 || scenario.pertes.length > 0 || scenario.consignations.length > 0) && (
        <div className="puces">
          {scenario.fictifs.map((id) => <span key={`f:${id}`} className="puce fictif">Consigné : {libelle(id)}<button aria-label={`Retirer ${libelle(id)}`} onClick={() => onScenario({ ...scenario, fictifs: scenario.fictifs.filter((x) => x !== id) })}>×</button></span>)}
          {scenario.pertes.map((id) => <span key={`p:${id}`} className="puce perte">Perte : {libelle(id)}<button aria-label={`Retirer la perte de ${libelle(id)}`} onClick={() => onScenario({ ...scenario, pertes: scenario.pertes.filter((x) => x !== id) })}>×</button></span>)}
          {scenario.consignations.map((c, i) => {
            const actif = consignationActive(c, c.id, scenario.instant);
            return <span key={`${c.id}:${c.debut}:${i}`} className={`puce fictif ${actif ? "active" : ""}`}>{libelle(c.id)} · {lisible(c.debut)} → {lisible(c.fin)} · {actif ? "active" : Date.parse(`${scenario.instant}Z`) < Date.parse(`${c.debut}Z`) ? "à venir" : "terminée"}<button aria-label={`Retirer la consignation datée de ${libelle(c.id)}`} onClick={() => onScenario({ ...scenario, consignations: scenario.consignations.filter((_, n) => n !== i) })}>×</button></span>;
          })}
          <button className="lien" onClick={() => onScenario({ ...scenario, fictifs: [], pertes: [], consignations: [] })}>Tout retirer</button>
        </div>
      )}
    </div>
  );
}
