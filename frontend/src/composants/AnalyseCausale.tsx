// « Pourquoi ? » : l'analyse causale d'une situation (route /causalite, voir backend/causal.py).
//   - la part de chaque ouvrage indisponible dans le risque (valeurs de Shapley, calcul exact) ;
//   - les effets de cumul entre ouvrages (synergie / redondance) ;
//   - pour chaque poste à risque, les ouvrages responsables ;
//   - le plus petit ensemble de chantiers à décaler pour supprimer le risque, applicable sur la carte ;
//   - en comparaison : pourquoi A diffère de B ;
//   - sur toute l'année : la responsabilité de chaque chantier (MW·h attribués).
import { useState } from "react";
import { API, lisible, parametres, useChargement, type Scenario, type Selection, type Situation } from "../api";
import "../causal.css";

type Valeurs = Record<string, number>;
type Metrique = { libelle: string; unite: string; aide: string };
type JoueurCausal = {
  id: string; libelle: string; court: string; type: string; nature: string; nature_libelle: string; decalable: boolean;
  sens: "ajoute" | "rendu"; shapley: Valeurs; erreur: Valeurs | null; part_pct: number; seul: Valeurs; sans: Valeurs;
  gain_si_rendu: number; necessaire: boolean; cause_reelle: boolean; role: string; postes_crees_seul: string[];
};
type PosteCausal = { poste: string; statut: "coupe" | "menace"; conso_mw: number | null; deficit_mw: number | null; secours: string;
  parts: { id: string; pct: number }[]; causes_minimales: string[][]; corrections_minimales: string[][] };
type Objectif = { cle: string; libelle: string; deja_atteint: boolean; impossible?: boolean; raison?: string | null;
  solutions: { ouvrages: string[]; restant: number }[] };
export type ResultatCausal = {
  mode: "absolu" | "contraste"; instant: string; reference: string | null; metrique: string; metriques: Record<string, Metrique>;
  methode: { type: "exacte" | "monte_carlo"; joueurs: number; coalitions: number; simulations: number; permutations: number | null };
  total: Valeurs; reference_valeurs: Valeurs; postes_coupes: string[]; postes_menaces: string[];
  joueurs: JoueurCausal[]; interactions: { a: string; b: string; valeur: number; genre: "synergie" | "redondance" }[];
  causes_minimales: string[][]; postes: PosteCausal[];
  recours: { objectifs: Objectif[]; courbe: { k: number; ouvrages: string[]; restant: number }[]; decalables: string[] } | null;
  explication: string[];
};
type Periode = {
  total: number; unite: string; heures_a_risque: number; segments_a_risque: number;
  classement: { id: string; court: string; nature: string; decalable: boolean; attribue: number; part_pct: number; gain_si_decale: number;
    heures_cause: number; heures_necessaire: number; segments: number; pire: { instant: string; part: number } | null }[];
  cumuls: { a: string; b: string; valeur: number }[];
};
type Colonne = { nom: "A" | "B" | null; scenario: Scenario; situation: Situation | null; onScenario: (s: Scenario) => void };

const METRIQUES: [string, string][] = [
  ["charge_risque_mw", "Charge à risque (MW)"], ["charge_coupee_mw", "Charge coupée (MW)"], ["deficit_mw", "Déficit de secours (MW)"],
  ["postes_a_risque", "Postes à risque"], ["postes_coupes", "Postes coupés"], ["postes_menaces", "Postes exposés N-1"],
];
const ROLES: Record<string, { libelle: string; aide: string }> = {
  cause_necessaire: { libelle: "Cause nécessaire", aide: "le remettre seul en service supprime tout le risque" },
  cause_reelle: { libelle: "Cause réelle", aide: "fait partie d'un plus petit groupe d'ouvrages qui suffit à créer le risque" },
  aggravant: { libelle: "Aggrave", aide: "augmente le risque sans en être une cause minimale" },
  attenuant: { libelle: "Réduit", aide: "sa présence réduit le risque" },
  sans_effet: { libelle: "Sans effet", aide: "ne change rien au risque" },
};
const nombre = (v: number, unite = "") => `${v.toLocaleString("fr-FR", { maximumFractionDigits: unite === "postes" ? 2 : 1 })}${unite && unite !== "postes" ? ` ${unite}` : unite === "postes" ? " poste(s)" : ""}`;
const signe = (v: number) => (v > 0 ? "+" : "");
const selectionDe = (id: string): Selection => (id.startsWith("L:") ? { type: "ligne", nom: id.slice(2) } : null);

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
  const params = !a.situation?.donnees.couvert ? null
    : contraste ? { ...parametres(a.scenario), ...parametresRef(b.scenario), metrique }
    : { ...parametres(choix.scenario), metrique };
  const { donnees: r, erreur, chargement } = useChargement<ResultatCausal>("/causalite", params);

  return (
    <div className="causal">
      <p className="causal-intro">Toutes les combinaisons d'ouvrages indisponibles sont simulées pour dire <b>quelle part du risque revient
        à chacun</b>, <b>quels ouvrages ne posent problème qu'ensemble</b> et <b>le plus petit nombre de chantiers à décaler</b> pour
        revenir à une situation sûre.</p>
      <div className="causal-commandes">
        {b && (
          <div className="causal-cible" role="group" aria-label="Situation à expliquer">
            <button aria-pressed={cible === "A"} onClick={() => setCible("A")}>Expliquer A</button>
            <button aria-pressed={cible === "B"} onClick={() => setCible("B")}>Expliquer B</button>
            <button aria-pressed={cible === "AB"} onClick={() => setCible("AB")}>Pourquoi A diffère de B</button>
          </div>
        )}
        <label>Risque mesuré <select value={metrique} onChange={(e) => setMetrique(e.target.value)}>
          {METRIQUES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select></label>
      </div>
      {!a.situation?.donnees.couvert && <p className="discret">Date hors couverture : l'état du réseau est inconnu, rien à expliquer.</p>}
      {chargement && <p className="discret" role="status">Simulation de toutes les combinaisons…</p>}
      {erreur && <div className="erreur" role="alert">{erreur}</div>}
      {r && <Resultat r={r} colonne={choix} onSelection={onSelection} />}
      {!contraste && <Annee scenario={choix.scenario} metrique={metrique} onSelection={onSelection} onScenario={choix.onScenario} />}
      <Methode />
    </div>
  );
}

function Resultat({ r, colonne, onSelection }: { r: ResultatCausal; colonne: Colonne; onSelection: (s: Selection) => void }) {
  const m = r.metriques[r.metrique];
  const nom = Object.fromEntries(r.joueurs.map((j) => [j.id, j.court]));
  const utiles = r.joueurs.filter((j) => Math.abs(j.shapley[r.metrique]) > 1e-6 || j.cause_reelle);
  const max = Math.max(1e-9, ...r.joueurs.map((j) => Math.abs(j.shapley[r.metrique])));
  const rien = r.mode === "absolu" && r.postes_coupes.length + r.postes_menaces.length === 0;

  return (
    <>
      <div className={`causal-explication ${rien ? "ok" : ""}`}>
        {r.mode === "contraste" && <p className="causal-sur">Situation A du {lisible(r.instant)} comparée à B du {lisible(r.reference!)}</p>}
        {r.explication.map((p, i) => <p key={i}>{p}</p>)}
      </div>
      {!rien && <>
        <section className="causal-bloc">
          <h3>Part de chaque ouvrage dans {r.mode === "contraste" ? "l'écart" : "le risque"}</h3>
          <p className="discret">{m.libelle} : {nombre(r.total[r.metrique], m.unite)}{r.mode === "contraste" ? ` contre ${nombre(r.reference_valeurs[r.metrique], m.unite)}` : ""}. Les parts font exactement le total. Cliquez sur une ligne pour la voir sur la carte.</p>
          <div className="causal-barres" role="table" aria-label="Part de chaque ouvrage">
            <div className="causal-ligne entete" role="row">
              <span role="columnheader">Ouvrage</span><span role="columnheader">Part</span>
              <span role="columnheader" title="le risque si cet ouvrage était le seul indisponible">Seul</span>
              <span role="columnheader" title="ce que l'on gagne en remettant seulement cet ouvrage en service">Si rendu</span>
            </div>
            {utiles.map((j) => {
              const v = j.shapley[r.metrique], positif = v >= 0;
              return (
                <div key={j.id} className="causal-ligne" role="row" onClick={() => onSelection(selectionDe(j.id))}>
                  <span role="cell" className="causal-nom">
                    <b>{j.court}</b>{j.sens === "rendu" && " (rendu)"}
                    <span className={`causal-role ${j.role}`} title={ROLES[j.role]?.aide}>{ROLES[j.role]?.libelle ?? j.role}</span>
                    <span className="causal-nature">{j.nature_libelle}</span>
                  </span>
                  <span role="cell" className="causal-part">
                    <span className="causal-piste"><span className={positif ? "plus" : "moins"} style={{ width: `${(100 * Math.abs(v)) / max}%` }} /></span>
                    <span className="causal-valeur">{signe(v)}{nombre(v, m.unite)}{r.mode === "absolu" ? ` · ${Math.round(j.part_pct)} %` : ""}{j.erreur && ` ± ${nombre(j.erreur[r.metrique])}`}</span>
                  </span>
                  <span role="cell">{r.mode === "absolu" ? nombre(j.seul[r.metrique], m.unite) : "—"}</span>
                  <span role="cell">{r.mode === "absolu" ? `−${nombre(j.gain_si_rendu, m.unite)}` : "—"}</span>
                </div>
              );
            })}
            {r.joueurs.length > utiles.length && <p className="discret">Sans effet : {r.joueurs.filter((j) => !utiles.includes(j)).map((j) => j.court).join(", ")}.</p>}
          </div>
        </section>

        {r.interactions.length > 0 && (
          <section className="causal-bloc">
            <h3>Effets de cumul</h3>
            <ul className="causal-interactions">
              {r.interactions.slice(0, 5).map((i) => (
                <li key={i.a + i.b}><span className={`causal-genre ${i.genre}`}>{i.genre === "synergie" ? "Cumul" : "Recouvrement"}</span>
                  <b>{nom[i.a]}</b> et <b>{nom[i.b]}</b> : {i.genre === "synergie"
                    ? `ensemble ils créent ${nombre(i.valeur, m.unite)} de plus que la somme de leurs effets séparés.`
                    : r.mode === "absolu" ? `leurs effets se recouvrent de ${nombre(-i.valeur, m.unite)} : l'un ou l'autre suffit à créer ce risque.`
                    : `leurs effets se recouvrent de ${nombre(-i.valeur, m.unite)} : ils ne s'additionnent pas.`}</li>
              ))}
            </ul>
          </section>
        )}

        {r.postes.length > 0 && <Postes r={r} nom={nom} />}
        {r.recours && <Recours r={r} nom={nom} colonne={colonne} />}
      </>}
      <p className="discret causal-methode-ligne">
        {r.methode.type === "exacte"
          ? `Calcul exact : ${r.methode.coalitions.toLocaleString("fr-FR")} combinaisons d'ouvrages simulées (${r.methode.joueurs} ouvrages).`
          : `Estimation Monte-Carlo : ${r.methode.permutations} ordres tirés, ${r.methode.simulations} situations simulées (± = erreur type).`}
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
    <section className="causal-bloc">
      <h3>Qui est responsable de chaque poste à risque ?</h3>
      <ul className="causal-postes">
        {[...groupes.values()].map((g) => {
          const p = g[0];
          return (
            <li key={g.map((x) => x.poste).join()}>
              <span className={`causal-statut ${p.statut}`}>{p.statut === "coupe" ? "Coupé" : "Exposé N-1"}</span>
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
function appliquer(s: Scenario, ids: string[]): Scenario {
  const simules = new Set([...s.fictifs, ...s.consignations.map((c) => c.id)]);
  return {
    ...s,
    fictifs: s.fictifs.filter((f) => !ids.includes(f)),
    consignations: s.consignations.filter((c) => !ids.includes(c.id)),
    restitues: [...new Set([...(s.restitues ?? []), ...ids.filter((i) => !simules.has(i))])],
  };
}

function Recours({ r, nom, colonne }: { r: ResultatCausal; nom: Record<string, string>; colonne: Colonne }) {
  const rec = r.recours!, m = r.metriques[r.metrique];
  const depart = rec.courbe[0]?.restant || 1;
  // chantiers responsables (part positive), du plus au moins responsable : ceux qu'il vaut la peine de déplacer
  const responsables = r.joueurs.filter((j) => j.decalable && j.id.startsWith("L:") && j.shapley[r.metrique] > 1e-6).map((j) => j.id);
  return (
    <section className="causal-bloc">
      <h3>Que changer ? Le plus petit décalage de chantiers</h3>
      <div className="causal-objectifs">
        {rec.objectifs.map((o) => (
          <div key={o.cle} className="causal-objectif">
            <strong>{o.libelle}</strong>
            {o.deja_atteint ? <p className="discret">Déjà le cas.</p>
              : o.impossible ? <p className="discret">Impossible en décalant des chantiers : {o.raison}.</p>
              : o.solutions.slice(0, 3).map((s) => (
                <div key={s.ouvrages.join()} className="causal-solution">
                  <span>Décaler <b>{s.ouvrages.map((i) => nom[i]).join(" + ")}</b>{s.restant > 0 ? ` (il reste ${nombre(s.restant, m.unite)})` : ""}</span>
                  <button onClick={() => colonne.onScenario(appliquer(colonne.scenario, s.ouvrages))}>Appliquer sur la carte</button>
                </div>
              ))}
          </div>
        ))}
      </div>
      {rec.courbe.length > 1 && (
        <div className="causal-courbe" aria-label="Risque restant selon le nombre de chantiers décalés">
          <span className="discret">{m.libelle} restante selon le nombre de chantiers décalés (le meilleur choix à chaque fois) :</span>
          {rec.courbe.map((c) => (
            <div key={c.k} className="causal-courbe-ligne">
              <span>{c.k === 0 ? "Aucun" : `${c.k} : ${c.ouvrages.map((i) => nom[i]).join(" + ")}`}</span>
              <span className="causal-piste"><span className="plus" style={{ width: `${(100 * c.restant) / depart}%` }} /></span>
              <span>{nombre(c.restant, m.unite)}</span>
            </div>
          ))}
        </div>
      )}
      {responsables.length > 0 && <AutreCreneau ids={responsables} nom={nom} colonne={colonne} />}
    </section>
  );
}

// Pour un chantier responsable : les créneaux les plus sûrs autour de la date (route /travaux/meilleures-dates)
function AutreCreneau({ ids, nom, colonne }: { ids: string[]; nom: Record<string, string>; colonne: Colonne }) {
  const [id, setId] = useState(ids[0]);
  const [duree, setDuree] = useState(8);
  const [lancer, setLancer] = useState(false);
  const ligne = colonne.situation?.lignes.find((l) => l.ouvrage === id);
  const t = new Date(`${colonne.scenario.instant}:00Z`);
  const iso = (d: Date) => d.toISOString().slice(0, 16);
  const params = lancer && ligne ? { ligne_id: ligne.id, duree_heures: duree, debut: iso(new Date(t.getTime() - 30 * 864e5)), fin: iso(new Date(t.getTime() + 60 * 864e5)) } : null;
  const { donnees, erreur, chargement } = useChargement<{ debut: string; fin: string; score_minimum: number; niveau: string; message: string }[]>("/travaux/meilleures-dates", params);
  return (
    <div className="causal-creneau">
      <strong>Trouver un autre créneau pour un chantier</strong>
      <div className="causal-commandes">
        <select value={id} onChange={(e) => { setId(e.target.value); setLancer(false); }}>{ids.map((i) => <option key={i} value={i}>{nom[i] ?? i}</option>)}</select>
        <label>durée <input type="number" min={1} max={720} value={duree} onChange={(e) => { setDuree(Number(e.target.value) || 1); setLancer(false); }} /> h</label>
        <button onClick={() => setLancer(true)} disabled={!ligne}>Chercher (30 jours avant, 60 après)</button>
      </div>
      {chargement && <p className="discret" role="status">Test des créneaux…</p>}
      {erreur && <div className="erreur" role="alert">{erreur}</div>}
      {donnees && (donnees.length === 0 ? <p className="discret">Aucun créneau libre trouvé.</p> : (
        <ul>{donnees.slice(0, 3).map((c) => (
          <li key={c.debut}>{lisible(c.debut)} → {lisible(c.fin)} : score {c.score_minimum}/100, {c.message}{" "}
            <button className="lien" onClick={() => colonne.onScenario({ ...colonne.scenario, instant: c.debut.slice(0, 16) })}>voir cette date</button></li>
        ))}</ul>
      ))}
    </div>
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
    <section className="causal-bloc causal-annee">
      <h3>Sur toute l'année {annee} : quels chantiers portent le risque ?</h3>
      {!ouvert ? <button onClick={() => setOuvert(true)}>Calculer la responsabilité de chaque chantier sur {annee}</button> : <>
        {chargement && <p className="discret" role="status">Analyse de chaque période à risque de l'année…</p>}
        {erreur && <div className="erreur" role="alert">{erreur}</div>}
        {p && <>
          <p className="discret">{p.segments_a_risque} période(s) à risque, {Math.round(p.heures_a_risque).toLocaleString("fr-FR")} h au total ;
            risque cumulé {Math.round(p.total).toLocaleString("fr-FR")} {p.unite}, réparti entre les ouvrages (parts de Shapley × durée).</p>
          <div className="causal-barres" role="table" aria-label="Responsabilité sur l'année">
            <div className="causal-ligne annee entete" role="row">
              <span role="columnheader">Ouvrage</span><span role="columnheader">Part du risque de l'année</span>
              <span role="columnheader" title="heures pendant lesquelles il est une cause du risque">Heures en cause</span>
              <span role="columnheader" title="risque évité s'il avait été décalé hors de l'année">Gain si décalé</span>
              <span role="columnheader">Pire moment</span>
            </div>
            {p.classement.slice(0, 12).map((c) => (
              <div key={c.id} className="causal-ligne annee" role="row" onClick={() => onSelection(selectionDe(c.id))}>
                <span role="cell" className="causal-nom"><b>{c.court}</b><span className="causal-nature">{c.decalable ? "chantier" : c.nature}</span></span>
                <span role="cell" className="causal-part">
                  <span className="causal-piste"><span className="plus" style={{ width: `${(100 * Math.max(0, c.attribue)) / max}%` }} /></span>
                  <span className="causal-valeur">{c.part_pct.toLocaleString("fr-FR")} %</span>
                </span>
                <span role="cell">{Math.round(c.heures_cause).toLocaleString("fr-FR")} h{c.heures_necessaire > 0 ? ` (dont ${Math.round(c.heures_necessaire)} h seul responsable)` : ""}</span>
                <span role="cell">{Math.round(c.gain_si_decale).toLocaleString("fr-FR")} {p.unite}</span>
                <span role="cell">{c.pire && <button className="lien" onClick={(e) => { e.stopPropagation(); onScenario({ ...scenario, instant: c.pire!.instant.slice(0, 16) }); }}>{lisible(c.pire.instant)}</button>}</span>
              </div>
            ))}
          </div>
          {p.cumuls.length > 0 && <p className="discret">Cumuls les plus coûteux sur l'année : {p.cumuls.map((c) => `${nom[c.a] ?? c.a} + ${nom[c.b] ?? c.b}`).join(" · ")}.</p>}
        </>}
      </>}
    </section>
  );
}

function Methode() {
  return (
    <details className="causal-comment">
      <summary>Comment ça marche ?</summary>
      <ol>
        <li><b>Un modèle causal exact.</b> Le moteur du réseau sait répondre à « et si cet ouvrage était en service ? ». On ne devine
          rien à partir de données passées : on simule l'intervention et on mesure son effet réel (Pearl, opérateur do).</li>
        <li><b>Toutes les combinaisons.</b> Avec n ouvrages indisponibles, on simule les 2ⁿ réseaux possibles (avec ou sans chacun).
          Au-delà de 11 ouvrages, on tire des ordres au hasard et on indique l'erreur (Monte-Carlo).</li>
        <li><b>La part de chacun (Shapley).</b> On fait « arriver » les ouvrages un par un dans tous les ordres possibles et on note de
          combien chacun augmente le risque à son arrivée. Sa part est la moyenne. Les parts font exactement le total, un ouvrage sans
          effet a 0, deux ouvrages au rôle identique ont la même part.</li>
        <li><b>Les cumuls.</b> Deux lignes qui ne coupent rien seules mais isolent un poste ensemble : leur interaction est positive
          (cumul). Si l'une ou l'autre suffit, elle est négative (redondance).</li>
        <li><b>Les causes réelles (Halpern et Pearl).</b> Le plus petit groupe d'ouvrages qui, seuls indisponibles, suffit à créer le
          risque. Une cause nécessaire est un ouvrage dont le seul retour supprime tout le risque.</li>
        <li><b>Le contrefactuel.</b> Le plus petit ensemble de chantiers (les pannes ne se décalent pas) à remettre en service pour que
          le risque disparaisse ; « Appliquer sur la carte » le simule.</li>
      </ol>
      <p>Même situation, même réponse : le calcul est déterministe et peut être vérifié dans <code>backend/causal.py</code> et
        <code> tests/test_causal.py</code>. API : <a href={`${API}/docs#/Analyse%20causale`} target="_blank" rel="noreferrer">/causalite</a>.</p>
    </details>
  );
}
