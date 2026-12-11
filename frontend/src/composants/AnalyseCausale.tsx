// « Pourquoi ? » : l'analyse causale d'une situation (route /causalite, voir backend/causal.py).
//   - la part de chaque ouvrage indisponible dans le risque (valeurs de Shapley, calcul exact) ;
//   - les effets de cumul entre ouvrages (synergie / redondance) ;
//   - pour chaque poste à risque, les ouvrages responsables ;
//   - le plus petit ensemble de chantiers à décaler pour supprimer le risque, applicable sur la carte ;
//   - en comparaison : pourquoi A diffère de B ;
//   - sur toute l'année : la responsabilité de chaque chantier (MW·h attribués).
import { useState } from "react";
import ZoneChargementStable from "./ZoneChargementStable";
import { lisible, parametres, useChargement, type Scenario, type Selection, type Situation } from "../api";
import "../causal.css";
import { appliquerRecours, couvertureCausale, selectionCausale } from "../causal-scenario";
import CreneauxMeteo, { AttenteCreneaux } from "./CreneauxMeteo";
import { plageRechercheCreneaux, type Creneau } from "../creneaux-meteo";
import Icone from "./Icone";

type Valeurs = Record<string, number>;
type Metrique = { libelle: string; unite: string; aide: string };
type JoueurCausal = {
  id: string; libelle: string; court: string; type: string; nature: string; nature_libelle: string; decalable: boolean;
  sens: "ajoute" | "rendu"; shapley: Valeurs; erreur: Valeurs | null; part_pct: number; seul: Valeurs; sans: Valeurs;
  gain_si_rendu: number; necessaire: boolean; cause_reelle: boolean; role: string; postes_crees_seul: string[];
};
type PosteCausal = { poste: string; statut: "coupe" | "menace"; conso_mw: number | null; deficit_mw: number | null; secours: string;
  parts: { id: string; pct: number }[]; causes_minimales: string[][]; corrections_minimales: string[][] };
type Objectif = { cle: string; libelle: string; deja_atteint: boolean; impossible?: boolean; recherche_complete?: boolean; raison?: string | null;
  solutions: { ouvrages: string[]; restant: number }[] };
export type ResultatCausal = {
  mode: "absolu" | "contraste"; instant: string; reference: string | null; metrique: string; metriques: Record<string, Metrique>;
  methode: { type: "exacte" | "monte_carlo"; joueurs: number; coalitions: number; simulations: number; permutations: number | null };
  total: Valeurs; reference_valeurs: Valeurs; postes_coupes: string[]; postes_menaces: string[];
  joueurs: JoueurCausal[]; interactions: { a: string; b: string; valeur: number; genre: "synergie" | "redondance" }[];
  causes_minimales: string[][]; postes: PosteCausal[];
  recours: { objectifs: Objectif[]; courbe: { k: number; ouvrages: string[]; restant: number }[]; courbe_complete?: boolean; decalables: string[] } | null;
  explication: string[];
};
type Periode = {
  total: number; reference_total?: number; total_attribue?: number; unite: string; heures_a_risque: number; segments_a_risque: number;
  classement: { id: string; court: string; nature: string; decalable: boolean; attribue: number; part_pct: number; gain_si_decale: number;
    heures_cause: number; heures_necessaire: number; segments: number; pire: { instant: string; part: number } | null }[];
  cumuls: { a: string; b: string; valeur: number }[];
};
type Colonne = { nom: "A" | "B" | null; scenario: Scenario; situation: Situation | null; erreur?: string; onScenario: (s: Scenario) => void };

const METRIQUES: [string, string][] = [
  ["charge_risque_mw", "Charge à risque (MW)"], ["charge_coupee_mw", "Charge coupée (MW)"], ["deficit_mw", "Déficit de secours (MW)"],
  ["postes_a_risque", "Postes à risque"], ["postes_coupes", "Postes coupés"], ["postes_menaces", "Postes exposés à une perte supplémentaire"],
];
const ROLES: Record<string, { libelle: string; aide: string }> = {
  cause_necessaire: { libelle: "Cause nécessaire", aide: "le remettre seul en service supprime tout le risque" },
  cause_reelle: { libelle: "Ensemble suffisant", aide: "fait partie d’un groupe minimal d’ouvrages suffisant pour créer le risque dans le modèle" },
  aggravant: { libelle: "Aggrave", aide: "augmente le risque sans en être une cause minimale" },
  attenuant: { libelle: "Réduit", aide: "sa présence réduit le risque" },
  sans_effet: { libelle: "Sans effet", aide: "ne change rien au risque" },
};
const nombre = (v: number, unite = "") => `${v.toLocaleString("fr-FR", { maximumFractionDigits: unite === "postes" ? 2 : 1 })}${unite && unite !== "postes" ? ` ${unite}` : unite === "postes" ? " poste(s)" : ""}`;
const signe = (v: number) => (v > 0 ? "+" : "");
const selectionDe = selectionCausale;

// Paramètres de la situation de référence (contraste) : mêmes noms, suffixe _ref
function parametresRef(s: Scenario) {
  return Object.fromEntries(Object.entries(parametres(s)).map(([k, v]) => [`${k}_ref`, v]));
}

export default function AnalyseCausale({ colonnes, onSelection }: { colonnes: Colonne[]; onSelection: (s: Selection) => void }) {
  const [metrique, setMetrique] = useState("charge_risque_mw");
  const [cible, setCible] = useState<"A" | "B" | "AB">("A");
  const a = colonnes[0], b = colonnes[1];
  const choix = cible === "B" && b ? b : a;
  const contraste = cible === "AB" && b;
  const attenteSituation = contraste
    ? (!a.situation && !a.erreur) || (!b.situation && !b.erreur)
    : !choix.situation && !choix.erreur;
  const erreurSituation = contraste ? a.erreur || b.erreur : choix.erreur;
  const couvert = couvertureCausale(cible, !!a.situation?.donnees.couvert, b ? !!b.situation?.donnees.couvert : undefined);
  const params = !couvert ? null
    : contraste ? { ...parametres(a.scenario), ...parametresRef(b.scenario), metrique }
    : { ...parametres(choix.scenario), metrique };
  const { donnees: r, erreur, chargement } = useChargement<ResultatCausal>("/causalite", params);

  return (
    <ZoneChargementStable busy={attenteSituation || chargement} className="causal">
      <header className="causal-header">
        <div>
          <h2>Analyse du risque</h2>
        </div>
        <p className="causal-date">{contraste ? "Comparaison A / B" : `Situation ${choix.nom ?? "du réseau"}`}<time dateTime={choix.scenario.instant}>{lisible(choix.scenario.instant)}</time></p>
      </header>
      <div className="causal-toolbar">
        {b && (
          <div className="causal-cible" role="group" aria-label="Situation analysée">
            <button aria-pressed={cible === "A"} onClick={() => setCible("A")}>Situation A</button>
            <button aria-pressed={cible === "B"} onClick={() => setCible("B")}>Situation B</button>
            <button aria-pressed={cible === "AB"} onClick={() => setCible("AB")}>Écart A / B</button>
          </div>
        )}
        <label className="causal-metric-control">Indicateur <select value={metrique} onChange={(e) => setMetrique(e.target.value)}>
          {METRIQUES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select></label>
      </div>
      {!attenteSituation && !erreurSituation && !couvert && <div className="causal-state"><strong>Situation hors couverture</strong><p>Données indisponibles pour au moins une des dates sélectionnées.</p></div>}
      {(attenteSituation || chargement) && <div className="causal-state" role="status"><strong>Calcul en cours…</strong></div>}
      {(erreur || erreurSituation) && <div className="erreur" role="alert">{erreur || erreurSituation}</div>}
      {r && <Resultat r={r} colonne={choix} onSelection={onSelection} />}
      {!contraste && <Annee scenario={choix.scenario} metrique={metrique} onSelection={onSelection} onScenario={choix.onScenario} />}
      <Methode />
    </ZoneChargementStable>
  );
}

function Resultat({ r, colonne, onSelection }: { r: ResultatCausal; colonne: Colonne; onSelection: (s: Selection) => void }) {
  const m = r.metriques[r.metrique];
  const nom = Object.fromEntries(r.joueurs.map(j => [j.id, j.court]));
  const utiles = r.joueurs.filter(j => Math.abs(j.shapley[r.metrique]) > 1e-6 || j.cause_reelle);
  const max = Math.max(1e-9, ...r.joueurs.map(j => Math.abs(j.shapley[r.metrique])));
  const rien = r.mode === "absolu" && r.postes_coupes.length + r.postes_menaces.length === 0;
  const objectif = r.recours?.objectifs.find(o => o.cle === "aucun_risque");
  const minimum = objectif?.deja_atteint ? 0 : objectif?.solutions[0]?.ouvrages.length;

  return (
    <>
      <div className="causal-summary">
        <div className="causal-summary-metric">
          <span className="causal-label">{m.libelle}</span>
          <strong>{nombre(r.total[r.metrique])}<small>{m.unite === "postes" ? "poste(s)" : m.unite}</small></strong>
          <span className="causal-caption">{r.mode === "contraste" ? `Référence : ${nombre(r.reference_valeurs[r.metrique], m.unite)}` : `${r.postes_coupes.length} poste(s) coupé(s) · ${r.postes_menaces.length} exposé(s) à une perte de plus`}</span>
        </div>
        <div className="causal-summary-decision">
          <span className="causal-label">{r.mode === "contraste" ? "Écart avec la référence" : "Correction minimale"}</span>
          {r.mode === "contraste" ? <strong>{signe(r.total[r.metrique] - r.reference_valeurs[r.metrique])}{nombre(r.total[r.metrique] - r.reference_valeurs[r.metrique])}<small>{m.unite === "postes" ? "poste(s)" : m.unite}</small></strong>
            : minimum !== undefined ? <strong>{minimum}<small>chantier{minimum > 1 ? "s" : ""} à décaler</small></strong>
            : <strong className="causal-summary-text">{objectif?.impossible ? "Sans solution" : "À déterminer"}</strong>}
          <span className="causal-caption">{r.mode === "contraste" ? `Situation B du ${lisible(r.reference!)}` : minimum === 0 ? "Aucun décalage nécessaire" : minimum !== undefined ? "Sans coupure ni exposition à une perte supplémentaire" : objectif?.impossible ? "Aucune correction par décalage" : "Recherche non concluante"}</span>
        </div>
      </div>
      {!rien && <>
        <div className={`causal-workspace ${r.recours ? "" : "causal-workspace-single"}`}>
          <section className="causal-bloc causal-attribution">
            <header className="causal-section-header">
              <h3>Attribution Shapley</h3>
              <span className="causal-section-count">{utiles.length} ouvrage{utiles.length > 1 ? "s" : ""}</span>
            </header>
            <div className="causal-barres" role="table" aria-label="Part de chaque ouvrage">
              <div className="causal-ligne entete" role="row">
                <span role="columnheader">Ouvrage</span><span role="columnheader">Contribution</span>
                <span role="columnheader" title="Risque avec ce seul ouvrage indisponible">Seul</span>
                <span role="columnheader" title="Variation de risque après restitution">Si rendu</span>
              </div>
              {utiles.map(j => {
                const v = j.shapley[r.metrique];
                return <div key={j.id} className="causal-ligne" role="row">
                  <span role="cell" className="causal-nom">
                    {j.type === "consommation" ? <b>{j.court}</b> : <button className="lien" onClick={() => onSelection(selectionDe(j.id))}>{j.court}</button>}
                    <span className="causal-nature">{j.nature_libelle}{j.sens === "rendu" && " · rendu en service"}</span>
                    <span className={`causal-role ${j.role}`} title={ROLES[j.role]?.aide}>{ROLES[j.role]?.libelle ?? j.role}</span>
                  </span>
                  <span role="cell" className="causal-part">
                    <span className="causal-valeur">{signe(v)}{nombre(v, m.unite)}{r.mode === "absolu" && <small>{Math.round(j.part_pct)} %</small>}{j.erreur && <small>± {nombre(j.erreur[r.metrique])}</small>}</span>
                    <span className="causal-piste"><span className={v >= 0 ? "plus" : "moins"} style={{ width: `${100 * Math.abs(v) / max}%` }} /></span>
                  </span>
                  <span role="cell" className="causal-cell-number"><span className="causal-mobile-label">Seul</span>{r.mode === "absolu" ? nombre(j.seul[r.metrique], m.unite) : "—"}</span>
                  <span role="cell" className="causal-cell-number"><span className="causal-mobile-label">Si rendu</span>{r.mode === "absolu" ? `${signe(-j.gain_si_rendu)}${nombre(-j.gain_si_rendu, m.unite)}` : "—"}</span>
                </div>;
              })}
            </div>
            {r.joueurs.length > utiles.length && <p className="causal-section-note causal-without-effect"><strong>Sans effet sur cet indicateur</strong> {r.joueurs.filter(j => !utiles.includes(j)).map(j => j.court).join(", ")}.</p>}
          </section>
          {r.recours && <Recours r={r} nom={nom} colonne={colonne} />}
        </div>
        <div className="causal-secondary">
          {r.interactions.length > 0 && <section className="causal-bloc causal-interaction-block">
            <h3>Effets de cumul</h3>
            <ul className="causal-interactions">
              {r.interactions.slice(0, 5).map(i => <li key={i.a + i.b}>
                <span className={`causal-genre ${i.genre}`}>{i.genre === "synergie" ? "Cumul" : "Recouvrement"}</span>
                <div><strong>{nom[i.a]} et {nom[i.b]}</strong><p>{i.genre === "synergie"
                  ? `Interaction moyenne : +${nombre(i.valeur, m.unite)}.`
                  : `Interaction moyenne : ${nombre(i.valeur, m.unite)}.`}</p></div>
              </li>)}
            </ul>
          </section>}
          {r.postes.length > 0 && <Postes r={r} nom={nom} />}
        </div>
      </>}
      <details className={`causal-explication ${rien ? "ok" : ""}`} open={rien ? true : undefined}>
        <summary>{rien ? "Situation sans risque nouveau" : "Diagnostic"}</summary>
        <div>{r.mode === "contraste" && <p className="causal-sur">Situation A du {lisible(r.instant)} comparée à B du {lisible(r.reference!)}</p>}
          {r.explication.map((p, i) => <p key={i}>{p}</p>)}
        </div>
      </details>
      <p className="causal-methode-ligne">
        {r.methode.type === "exacte"
          ? `Calcul exact · ${r.methode.coalitions.toLocaleString("fr-FR")} combinaisons · ${r.methode.joueurs} ouvrages`
          : `Estimation Monte-Carlo · ${r.methode.permutations} ordres tirés · ${r.methode.simulations} situations simulées · ± erreur type`}
      </p>
    </>
  );
}

function Postes({ r, nom }: { r: ResultatCausal; nom: Record<string, string> }) {
  // les postes qui ont exactement les mêmes responsables sont regroupés
  const groupes = new Map<string, PosteCausal[]>();
  for (const p of r.postes) {
    const cle = `${p.statut}|${p.parts.map((x) => `${x.id}:${x.pct}`).join(",")}`;
    groupes.set(cle, [...(groupes.get(cle) ?? []), p]);
  }
  return (
    <section className="causal-bloc causal-poste-block">
      <h3>Postes exposés et corrections</h3>
      <ul className="causal-postes">
        {[...groupes.values()].map((g) => {
          const p = g[0];
          return (
            <li key={g.map((x) => x.poste).join()}>
              <span className={`causal-statut ${p.statut}`}>{p.statut === "coupe" ? "Coupé" : "Exposé à une perte de plus"}</span>
              <b>{g.length > 3 ? `${g.length} postes` : g.map((x) => x.poste).join(", ")}</b>
              {" : "}{p.parts.map((x) => `${nom[x.id]} ${Math.round(x.pct)} %`).join(" · ")}
              {p.corrections_minimales.length > 0 && <span className="discret"> — à décaler : {p.corrections_minimales.map((c) => c.map((i) => nom[i]).join(" + ")).join(" ou ")}</span>}
              {g.length > 3 && <details><summary>Voir les postes</summary>{g.map((x) => x.poste).join(", ")}</details>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// Appliquer un recours : les ouvrages simulés sont retirés de la simulation, les chantiers réels sont « restitués »

function Recours({ r, nom, colonne }: { r: ResultatCausal; nom: Record<string, string>; colonne: Colonne }) {
  const rec = r.recours!, m = r.metriques[r.metrique];
  const depart = rec.courbe[0]?.restant || 1;
  // chantiers responsables (part positive), du plus au moins responsable : ceux qu'il vaut la peine de déplacer
  const responsables = r.joueurs.filter((j) => j.decalable && j.id.startsWith("L:") && j.shapley[r.metrique] > 1e-6).map((j) => j.id);
  return (
    <section className="causal-bloc causal-recours">
      <header className="causal-section-header"><h3>Recours</h3></header>
      <div className="causal-objectifs">
        {[...rec.objectifs].sort((a, b) => Number(b.cle === "aucun_risque") - Number(a.cle === "aucun_risque")).map((o) => (
          <div key={o.cle} className={`causal-objectif ${o.cle === "aucun_risque" ? "causal-objectif-principal" : ""}`}>
            <h4>{o.libelle}</h4>
            {o.deja_atteint ? <p className="discret">Objectif atteint.</p>
              : o.impossible ? <p className="discret">Aucun recours : {o.raison}.</p>
              : o.solutions.length === 0 ? <p className="discret">{o.raison ?? "Aucun recours trouvé."}</p>
              : o.solutions.slice(0, 3).map((s) => (
                <div key={s.ouvrages.join()} className="causal-solution">
                  <span className="causal-solution-ouvrages"><span>Décaler {s.ouvrages.length} chantier{s.ouvrages.length > 1 ? "s" : ""}</span><b>{s.ouvrages.map((i) => nom[i]).join(" + ")}</b>{s.restant > 0 && <small>Risque restant : {nombre(s.restant, m.unite)}</small>}</span>
                  <button onClick={() => colonne.onScenario(appliquerRecours(colonne.scenario, s.ouvrages))}>Appliquer sur la carte</button>
                </div>
              ))}
            {o.recherche_complete === false && o.solutions.length > 0 && <p className="discret">Minimum établi ; alternatives partiellement explorées.</p>}
          </div>
        ))}
      </div>
      {rec.courbe.length > 1 && (
        <details className="causal-courbe"><summary>Risque restant selon le nombre de décalages</summary><div className="causal-courbe-body" aria-label="Risque restant selon le nombre de chantiers décalés">
          <span className="discret">{m.libelle} · optimum par cardinalité explorée</span>
          {rec.courbe.map((c) => (
            <div key={c.k} className="causal-courbe-ligne">
              <span>{c.k === 0 ? "Aucun" : `${c.k} : ${c.ouvrages.map((i) => nom[i]).join(" + ")}`}</span>
              <span className="causal-piste"><span className="plus" style={{ width: `${(100 * c.restant) / depart}%` }} /></span>
              <span>{nombre(c.restant, m.unite)}</span>
            </div>
          ))}
        </div></details>
      )}
      {rec.courbe_complete === false && <p className="discret">Courbe partielle.</p>}
      {responsables.length > 0 && <AutreCreneau key={responsables.join() + colonne.scenario.instant} ids={responsables} nom={nom} colonne={colonne} />}
    </section>
  );
}

// Pour un chantier responsable : les créneaux les plus sûrs autour de la date (route /travaux/meilleures-dates)
function AutreCreneau({ ids, nom, colonne }: { ids: string[]; nom: Record<string, string>; colonne: Colonne }) {
  const [id, setId] = useState(ids[0]);
  const [duree, setDuree] = useState(8);
  const [lancer, setLancer] = useState(false);
  const [essai, setEssai] = useState(0);
  const plage = plageRechercheCreneaux(colonne.scenario.instant);
  const [debut, setDebut] = useState(plage.debut);
  const [fin, setFin] = useState(plage.fin);
  const ligne = colonne.situation?.lignes.find((l) => l.ouvrage === id);
  const params = lancer && ligne ? { ligne_id: ligne.id, duree_heures: duree, debut, fin, essai } : null;
  const { donnees, erreur, chargement } = useChargement<Creneau[]>("/travaux/meilleures-dates", params);
  return (
    <details className="causal-creneau">
      <summary><Icone nom="meteo" />Comparer d’autres créneaux</summary>
      <ZoneChargementStable busy={chargement} className="causal-creneau-body">
      <p className="creneaux-notice">Classement par robustesse minimale du réseau, puis à égalité par indice météo connu et par date. La météo horaire de la carte est évaluée sur toute la durée.</p>
      <div className="creneaux-formulaire">
        <label className="causal-creneau-ouvrage">Chantier <select value={id} onChange={(e) => { setId(e.target.value); setLancer(false); }}>{ids.map((i) => <option key={i} value={i}>{nom[i] ?? i}</option>)}</select></label>
        <label>Début de recherche <input type="datetime-local" value={debut} onChange={e => { setDebut(e.target.value); setLancer(false); }} /></label>
        <label>Fin de recherche <input type="datetime-local" value={fin} onChange={e => { setFin(e.target.value); setLancer(false); }} /></label>
        <label>Durée · heures <input type="number" min={1} max={720} step={1} value={duree} onChange={(e) => { setDuree(Number(e.target.value)); setLancer(false); }} /></label>
        <button type="button" onClick={() => { setEssai(e => e + 1); setLancer(true); }} disabled={!ligne || chargement || !debut || !fin || fin <= debut || !Number.isInteger(duree) || duree < 1 || duree > 720}><Icone nom="travaux" />Comparer les créneaux</button>
      </div>
      <p className="creneaux-notice">Départs testés à 07:00, heure de Paris. Si la météo manque, les créneaux restent comparables par robustesse.</p>
      {chargement && <AttenteCreneaux />}
      {erreur && <div className="erreur" role="alert">{erreur}</div>}
      {donnees && !chargement && <CreneauxMeteo creneaux={donnees} onChoisir={c => colonne.onScenario({ ...colonne.scenario, instant: c.debut.slice(0, 16) })} />}
      </ZoneChargementStable>
    </details>
  );
}

function Annee({ scenario, metrique, onSelection, onScenario }: { scenario: Scenario; metrique: string; onSelection: (s: Selection) => void; onScenario: (s: Scenario) => void }) {
  const [ouvert, setOuvert] = useState(false);
  const annee = scenario.instant.slice(0, 4);
  const simu = parametres(scenario);
  delete simu.instant;
  const { donnees: p, erreur, chargement } = useChargement<Periode>("/causalite/periode",
    ouvert ? { debut: `${annee}-01-01T00:00`, fin: `${Number(annee) + 1}-01-01T00:00`, metrique, ...simu } : null);
  const max = Math.max(1e-9, ...(p?.classement.map((c) => c.attribue) ?? [0]));
  const nom = Object.fromEntries((p?.classement ?? []).map((c) => [c.id, c.court]));
  return (
    <ZoneChargementStable busy={chargement} className="causal-bloc causal-annee">
      <div className="causal-annual-header"><h3>Bilan annuel · {annee}</h3>
        {!ouvert && <button onClick={() => setOuvert(true)}>Analyser l’année {annee}</button>}
      </div>
      {ouvert && <>
        {chargement && <p className="discret" role="status">Calcul annuel en cours…</p>}
        {erreur && <div className="erreur" role="alert">{erreur}</div>}
        {p && <>
          <p className="discret">{p.segments_a_risque} période(s) à risque, {Math.round(p.heures_a_risque).toLocaleString("fr-FR")} h au total ;
            risque attribué {Math.round(p.total_attribue ?? p.total).toLocaleString("fr-FR")} {p.unite}.</p>
          {(p.reference_total ?? 0) > 0 && <p className="discret">Risque de référence non attribué : {Math.round(p.reference_total!).toLocaleString("fr-FR")} {p.unite}.</p>}
          <div className="causal-table-scroll" tabIndex={0} role="region" aria-label="Responsabilité annuelle par ouvrage"><div className="causal-barres" role="table" aria-label="Responsabilité sur l’année">
            <div className="causal-ligne annee entete" role="row">
              <span role="columnheader">Ouvrage</span><span role="columnheader">Part du risque de l'année</span>
              <span role="columnheader" title="heures pendant lesquelles il est une cause du risque">Heures en cause</span>
              <span role="columnheader" title="risque évité s'il avait été décalé hors de l'année">Gain si décalé</span>
              <span role="columnheader">Pire moment</span>
            </div>
            {p.classement.slice(0, 12).map((c) => (
              <div key={c.id} className="causal-ligne annee" role="row">
                <span role="cell" className="causal-nom"><button className="lien" onClick={() => onSelection(selectionDe(c.id))}>{c.court}</button><span className="causal-nature">{c.decalable ? "chantier" : c.nature}</span></span>
                <span role="cell" className="causal-part">
                  <span className="causal-piste"><span className="plus" style={{ width: `${(100 * Math.max(0, c.attribue)) / max}%` }} /></span>
                  <span className="causal-valeur">{c.part_pct.toLocaleString("fr-FR")} %</span>
                </span>
                <span role="cell">{Math.round(c.heures_cause).toLocaleString("fr-FR")} h{c.heures_necessaire > 0 ? ` (dont ${Math.round(c.heures_necessaire)} h seul responsable)` : ""}</span>
                <span role="cell">{Math.round(c.gain_si_decale).toLocaleString("fr-FR")} {p.unite}</span>
                <span role="cell">{c.pire && <button className="lien" onClick={(e) => { e.stopPropagation(); onScenario({ ...scenario, instant: c.pire!.instant.slice(0, 16) }); }}>{lisible(c.pire.instant)}</button>}</span>
              </div>
            ))}
          </div></div>
          {p.cumuls.length > 0 && <p className="discret">Cumuls les plus coûteux sur l'année : {p.cumuls.map((c) => `${nom[c.a] ?? c.a} + ${nom[c.b] ?? c.b}`).join(" · ")}.</p>}
        </>}
      </>}
    </ZoneChargementStable>
  );
}

function Methode() {
  return (
    <details className="causal-comment">
      <summary>Méthode et hypothèses</summary>
      <p>Shapley exact jusqu’à 11 ouvrages ; Monte-Carlo au-delà. ± : erreur type. Contributions relatives à la référence, aux arrondis près.</p>
      <p>Analyse topologique en simulation selon les hypothèses du réseau, sans recalcul des flux électriques. Les pannes et pertes simulées ne sont pas décalables.</p>
    </details>
  );
}
