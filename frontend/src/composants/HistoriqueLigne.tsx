import { useState } from "react";
import IndicateurDossier, { BlocDossier } from "./IndicateurDossier";
import { API, C, decaler, erreurAPI, get, lisible, useChargement } from "../api";
import { EtiquetteEtat, RepereTexte } from "./ReperesMetier";

type Evenement = { etat: string; debut: string; fin: string | null; source: string; motif: string | null };
type Disponibilite = { disponibilite_pct: number | null; heures_indisponible: number | null; par_mois: { mois: string; disponibilite_pct: number | null }[]; dernier_evenement: Evenement | null; prochain_chantier: Evenement | null };
type Historique = { nb_evenements: number; evenements: Evenement[] };
type Simulation = { evalue: boolean; score_sans_chantier: number; score_avec_chantier: number; niveau: string; message: string };
type Creneau = { debut: string; fin: string; score_minimum: number; niveau: string; message: string };

export default function HistoriqueLigne({ ligneId, instant, section = "complet" }: {
  ligneId: number; instant: string; section?: "complet" | "historique" | "chantier";
}) {
  return <>
    {section !== "chantier" && <DonneesHistoriques ligneId={ligneId} />}
    {section !== "historique" && <OutilsChantier key={`${ligneId}:${instant}`} ligneId={ligneId} instant={instant} />}
  </>;
}

function DonneesHistoriques({ ligneId }: { ligneId: number }) {
  const disponibilite = useChargement<Disponibilite>(`/lignes/${ligneId}/disponibilite`, {});
  const historique = useChargement<Historique>(`/lignes/${ligneId}/historique`, {});
  const d = disponibilite.donnees;
  return (
    <div className="dossier-grille dossier-historique">
      <BlocDossier titre="Disponibilité et événements" icone="etat">
        <p className="discret">Disponibilité et événements issus des données de référence, sans les consignations fictives du scénario.</p>
        {disponibilite.erreur && <p className="erreur" role="alert">{disponibilite.erreur}</p>}
        {disponibilite.chargement && <p role="status" className="discret">Chargement de la disponibilité…</p>}
        {d && <dl className="dossier-kpis">
          <IndicateurDossier titre="Disponibilité historique" icone="etat" valeur={<>
            {d.disponibilite_pct === null ? "Inconnue" : `${d.disponibilite_pct.toLocaleString("fr-FR")} %`}
            <small>{d.heures_indisponible === null ? "Durée non déterminée" : `${d.heures_indisponible.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} h d’indisponibilité`}</small>
          </>} />
          <IndicateurDossier titre="Événements enregistrés" icone="historique" valeur={historique.donnees?.nb_evenements ?? "—"} />
          <IndicateurDossier titre="Dernier événement" icone="historique" compact valeur={<>
            {d.dernier_evenement ? lisible(d.dernier_evenement.debut) : "Aucun"}
            {d.dernier_evenement?.motif && <small>{d.dernier_evenement.motif}</small>}
          </>} />
          <IndicateurDossier titre="Prochain chantier" icone="travaux" compact valeur={<>
            {d.prochain_chantier ? lisible(d.prochain_chantier.debut) : "Aucun prévu"}
            {d.prochain_chantier?.motif && <small>{d.prochain_chantier.motif}</small>}
          </>} />
        </dl>}
      </BlocDossier>
      {d && <BlocDossier titre="Disponibilité mois par mois" icone="consommation">
        {d.par_mois.length === 0 ? <p className="discret">Aucune mesure de disponibilité pour cette période.</p> : <div className="courbe disponibilite-mensuelle"><svg viewBox={`0 0 ${Math.max(520, d.par_mois.length * 38)} 160`} role="img" aria-label="Disponibilité mensuelle en pourcentage">
          {[0, 50, 100].map((v) => <g key={v}><line x1={34} x2={Math.max(512, d.par_mois.length * 38 - 8)} y1={126 - v} y2={126 - v} stroke={C.grisClair} /><text className="axe" x={28} y={130 - v} textAnchor="end">{v}%</text></g>)}
          {d.par_mois.map((m, i) => {
            const pas = (Math.max(520, d.par_mois.length * 38) - 42) / d.par_mois.length;
            const x = 38 + i * pas;
            const valeur = m.disponibilite_pct;
            return <g key={m.mois}>{valeur !== null && <rect x={x} y={126 - valeur} width={Math.max(pas - 8, 2)} height={Math.max(0, valeur)} fill={valeur >= 100 ? C.gris : C.orange} />}<text x={x + (pas - 8) / 2} y={valeur === null ? 116 : Math.max(12, 122 - valeur)} className="axe" textAnchor="middle">{valeur === null ? "?" : valeur.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}</text><text x={x + (pas - 8) / 2} y={143} className="axe" textAnchor="middle">{new Date(`${m.mois}-01T12:00`).toLocaleDateString("fr-FR", { month: "short", year: "2-digit" })}</text></g>;
          })}
        </svg></div>}
      </BlocDossier>}
      <BlocDossier titre="Historique complet et prévisions" icone="historique" className="dossier-bloc-large">
        {historique.erreur && <p className="erreur" role="alert">{historique.erreur}</p>}
        {historique.chargement && <p role="status" className="discret">Chargement des événements…</p>}
        {historique.donnees?.evenements.length === 0 && <p className="discret">Aucun événement enregistré.</p>}
        {!!historique.donnees?.evenements.length && <div className="table-scroll historique-evenements" tabIndex={0} role="region" aria-label="Historique des états et motifs"><table><thead><tr><th scope="col">État</th><th scope="col">Début</th><th scope="col">Fin</th><th scope="col">Durée</th><th scope="col">Motif</th><th scope="col">Source</th></tr></thead><tbody>{historique.donnees.evenements.map((e, i) => {
          const heures = e.fin ? (new Date(e.fin).getTime() - new Date(e.debut).getTime()) / 3_600_000 : null;
          return <tr key={`${e.debut}:${i}`}><td><EtiquetteEtat etat={e.etat} /></td><td>{lisible(e.debut)}</td><td>{lisible(e.fin)}</td><td>{heures === null ? "En cours" : `${heures.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} h`}</td><td>{e.motif ? <RepereTexte nature="motif">{e.motif}</RepereTexte> : "—"}</td><td>{e.source}</td></tr>;
        })}</tbody></table></div>}
      </BlocDossier>
    </div>
  );
}

function OutilsChantier({ ligneId, instant }: { ligneId: number; instant: string }) {
  const [debut, setDebut] = useState(`${instant.slice(0, 10)}T07:00`);
  const [fin, setFin] = useState(`${instant.slice(0, 10)}T18:00`);
  const [debutRecherche, setDebutRecherche] = useState(instant);
  const [finRecherche, setFinRecherche] = useState(decaler(instant, 24 * 60));
  const [duree, setDuree] = useState(8);
  const [erreur, setErreur] = useState("");
  const [calcul, setCalcul] = useState<"simulation" | "recherche" | null>(null);
  const [simulation, setSimulation] = useState<{ cle: string; resultat: Simulation } | null>(null);
  const [creneaux, setCreneaux] = useState<{ cle: string; resultats: Creneau[] } | null>(null);
  const cleSimulation = JSON.stringify([ligneId, debut, fin]);
  const cleRecherche = JSON.stringify([ligneId, debutRecherche, finRecherche, duree]);
  const resultat = simulation?.cle === cleSimulation ? simulation.resultat : null;
  const propositions = creneaux?.cle === cleRecherche ? creneaux.resultats : null;

  async function simuler() {
    setErreur(""); setCalcul("simulation");
    try {
      const r = await fetch(`${API}/travaux/simuler`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ligne_id: ligneId, debut, fin }) });
      if (!r.ok) throw new Error(await erreurAPI(r));
      setSimulation({ cle: cleSimulation, resultat: await r.json() });
    } catch (e) { setErreur(e instanceof Error ? e.message : String(e)); }
    finally { setCalcul(null); }
  }
  async function chercher() {
    setErreur(""); setCalcul("recherche");
    try { setCreneaux({ cle: cleRecherche, resultats: await get<Creneau[]>("/travaux/meilleures-dates", { ligne_id: ligneId, debut: debutRecherche, fin: finRecherche, duree_heures: duree }) }); }
    catch (e) { setErreur(e instanceof Error ? e.message : String(e)); }
    finally { setCalcul(null); }
  }
  return <div className="outils-chantier dossier-grille">
    <BlocDossier titre="Simuler un chantier sur une période" icone="travaux">
      <div className="dates-consignation">
        <label>Début <input type="datetime-local" value={debut} onChange={(e) => setDebut(e.target.value)} /></label>
        <label>Fin <input type="datetime-local" value={fin} onChange={(e) => setFin(e.target.value)} /></label>
        <button disabled={calcul !== null || !debut || !fin || fin <= debut} onClick={simuler}>
          {calcul === "simulation" ? "Calcul…" : "Simuler le chantier"}
        </button>
      </div>
      {resultat && <div className="message">
        {resultat.evalue ? <p>Score de robustesse : {resultat.score_sans_chantier} → {resultat.score_avec_chantier} / 100.</p> : (
          <p>Robustesse non évaluée : la période du chantier comprend des dates hors couverture des données.</p>
        )}
        <p>{resultat.message}</p>
      </div>}
    </BlocDossier>
    <BlocDossier titre="Rechercher les meilleurs créneaux" icone="historique">
      <div className="dates-consignation">
        <label>Du <input type="datetime-local" value={debutRecherche} onChange={(e) => setDebutRecherche(e.target.value)} /></label>
        <label>Au <input type="datetime-local" value={finRecherche} onChange={(e) => setFinRecherche(e.target.value)} /></label>
        <label>Durée (heures) <input type="number" min={1} max={720} value={duree} onChange={(e) => setDuree(Number(e.target.value))} /></label>
        <button disabled={calcul !== null || !debutRecherche || !finRecherche || finRecherche <= debutRecherche || duree < 1 || duree > 720} onClick={chercher}>
          {calcul === "recherche" ? "Recherche…" : "Chercher"}
        </button>
      </div>
      {propositions?.length === 0 && <p className="discret">Aucun créneau disponible sur cette période.</p>}
      {!!propositions?.length && <ol>{propositions.map((c) => <li key={c.debut}>
        {lisible(c.debut)} → {lisible(c.fin)} · score minimum {c.score_minimum}/100 <span className="discret">{c.message}</span>
      </li>)}</ol>}
    </BlocDossier>
    <p className="discret dossier-bloc-large">Ces outils évaluent le planning de référence sur la période choisie.</p>
    {erreur && <p className="erreur dossier-bloc-large" role="alert">{erreur}</p>}
  </div>;
}
