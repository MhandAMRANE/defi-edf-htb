// Le panneau « Plan de secours » : il s'ouvre à GAUCHE de la carte quand on clique sur un poste coupé (point
// rouge) puis sur « Chercher comment le réalimenter ». Il propose des solutions POUR CE POSTE (ouvrages en
// travaux à restituer, reprise par le réseau 20 kV en attendant), chacune vérifiée électriquement, et montre
// d'où viendrait son électricité et par quelles lignes elle arriverait.
//
// Pour ne pas le confondre avec la comparaison de dates : bandeau prune, fond teinté, et on parle
// d'un « plan » avec des étapes, pas d'une date A ou B.
// « Appliquer ce plan » le simule sur la carte DE GAUCHE (le réseau après le plan), la carte de droite gardant
// la situation de départ : on compare avant / après côte à côte. Rien n'est enregistré.
import { useState } from "react";
import { useNomsPostes } from "./noms-postes";
import CarteReseau, { type Vue } from "./CarteReseau";
import { C, duree, mw, parametres, type FondCarte, scenarioApres, useChargement, useSituation, type OptionsSecours, type Origine, type ReponseSecours, type Scenario, type Selection, type Situation, type SolutionSecours } from "../api";

type Props = {
  poste: string; scenario: Scenario; situation: Situation | null;
  options: OptionsSecours; onOptions: (o: OptionsSecours) => void;
  onFermer: () => void;
  selection: Selection; onSelection: (s: Selection) => void;
  vue?: Vue; onVue?: (v: Vue) => void; fond: FondCarte;
};

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

export default function PanneauSecours(p: Props) {
  const noms = useNomsPostes();
  const { options: o } = p;
  const params = {
    ...parametres(p.scenario), poste: p.poste,
    ...(o.bloques.length ? { bloques: o.bloques.join(",") } : {}),
    ...(Object.keys(o.delais).length ? { delais: Object.entries(o.delais).map(([k, v]) => `${k}=${v}`).join(",") } : {}),
  };
  const { donnees: r, erreur, chargement } = useChargement<ReponseSecours>("/secours", params);
  const solution = r?.solutions[Math.min(o.choix, Math.max(0, (r?.solutions.length ?? 1) - 1))] ?? null;
  const maj = (changements: Partial<OptionsSecours>) => { setApres(null); p.onOptions({ ...o, ...changements, choix: changements.choix ?? 0 }); };
  // la solution appliquée sur la carte de gauche (null : on montre le plan lui-même)
  const [apres, setApres] = useState<string | null>(null);
  const applique = solution && apres === solution.id ? solution : null;
  const { situation: reseauApres, erreur: erreurApres } = useSituation(applique ? scenarioApres(p.scenario, applique) : null);

  return (
    <section className="panneau plan-secours" aria-label="Plan de secours">
      <div className="plan-bandeau">
        <div><strong>Plan de secours — {noms.poste(p.poste)}</strong><small>Simulation — la carte de droite garde la situation de départ</small></div>
        <button className="plan-fermer" onClick={p.onFermer} aria-label="Fermer le plan de secours">×</button>
      </div>

      {erreur && <div className="erreur" role="alert">{erreur}</div>}
      {chargement && <p className="discret" role="status">Recherche des solutions (calcul des flux pour chaque combinaison)…</p>}
      {r && (
        <>
          <Depart r={r} />

          {r.restituables.length > 0 && (
            <details className="plan-travaux" open={r.solutions.length === 0}>
              <summary>Ouvrages en travaux restituables ({r.restituables.length + o.bloques.length}) — délais et exclusions</summary>
              <table>
                <thead><tr><th>Ouvrage</th><th>Délai de restitution</th><th>Non restituable</th></tr></thead>
                <tbody>
                  {[...r.restituables, ...r.non_restituables.filter((x) => o.bloques.includes(x.ouvrage)).map((x) => ({ ouvrage: x.ouvrage, libelle: x.libelle, delai_h: o.delais[x.ouvrage] ?? NaN }))].map((x) => (
                    <tr key={x.ouvrage}>
                      <td>{x.libelle}</td>
                      <td><input type="number" min={0} max={720} step={0.5} aria-label={`Délai de restitution de ${x.libelle} (heures)`} disabled={o.bloques.includes(x.ouvrage)}
                        value={Number.isFinite(x.delai_h) ? x.delai_h : ""} onChange={(e) => maj({ delais: { ...o.delais, [x.ouvrage]: Number(e.target.value) } })} /> h</td>
                      <td><input type="checkbox" aria-label={`${x.libelle} non restituable`} checked={o.bloques.includes(x.ouvrage)}
                        onChange={(e) => maj({ bloques: e.target.checked ? [...o.bloques, x.ouvrage] : o.bloques.filter((b) => b !== x.ouvrage) })} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {r.non_restituables.filter((x) => !o.bloques.includes(x.ouvrage)).length > 0 && (
                <p className="discret">Jamais restitués : {r.non_restituables.filter((x) => !o.bloques.includes(x.ouvrage)).map((x) => `${x.libelle} (${x.raison})`).join(", ")}</p>
              )}
            </details>
          )}

          {!r.probleme.a_traiter ? <p className="plan-ok">{r.texte}</p> : r.solutions.length === 0 ? (
            <p className="plan-aucune">{r.texte}</p>
          ) : (
            <>
              <h4>Comment réalimenter {noms.poste(p.poste)} ? Solutions, de la plus sûre à la moins sûre</h4>
              <div className="plan-solutions" role="radiogroup" aria-label="Solutions de secours">
                {r.solutions.map((s, i) => <CarteSolution key={s.id} s={s} active={s === solution} onClick={() => maj({ choix: i })} />)}
              </div>
            </>
          )}

          {solution && p.situation && (
            <>
              <div className="plan-onglets" role="tablist" aria-label="Affichage de la carte du plan">
                <button role="tab" aria-selected={!applique} onClick={() => setApres(null)}>Le plan : d'où vient l'électricité</button>
                <button role="tab" aria-selected={!!applique} onClick={() => setApres(solution.id)}>Le réseau après le plan</button>
              </div>
              {applique ? (
                reseauApres ? (
                  <>
                    <AvantApres avant={p.situation} apres={reseauApres} />
                    <CarteReseau key={`apres:${solution.id}`} situation={reseauApres} scenario={scenarioApres(p.scenario, solution)} plan={solution} discret selection={p.selection} onSelection={p.onSelection}
                      afficherFond={p.fond} vue={p.vue} onVue={p.onVue} hauteur={440} />
                    <LegendeApres />
                  </>
                ) : erreurApres ? <div className="erreur" role="alert">{erreurApres}</div> : <p className="discret" role="status">Calcul du réseau après le plan…</p>
              ) : (
                <>
                  <CarteReseau key={solution.id} situation={p.situation} scenario={p.scenario} plan={solution} selection={p.selection} onSelection={p.onSelection}
                    afficherFond={p.fond} hauteur={440} />
                  <LegendeSecours />
                </>
              )}
              {solution.origine && <DouVient o={solution.origine} restituees={solution.actions.map((a) => a.ligne)} />}
              <Etapes s={solution} />
              {solution.avertissements.length > 0 && (
                <div className="plan-alertes"><strong>Points d'attention électriques et d'exploitation</strong>
                  <ul>{solution.avertissements.map((a, i) => <li key={i}>{a}</li>)}</ul></div>
              )}
              {!applique && (
                <button className="plan-appliquer" onClick={() => { setApres(solution.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                  Appliquer ce plan (simulation, à comparer avec la carte de droite)
                </button>
              )}
            </>
          )}
          {!solution && (r.attente_hta?.length ?? 0) > 0 && <Hta liste={r.attente_hta!} />}
          {r.ecartees.length > 0 && (
            <details className="plan-ecartees"><summary>Pistes écartées pour raison électrique ({r.ecartees.length})</summary>
              <ul>{r.ecartees.map((e, i) => <li key={i}>{e.actions.join(" + ")} : {e.raisons.join(", ")}</li>)}</ul></details>
          )}
          <details className="plan-limites"><summary>Hypothèses et limites du calcul</summary>
            <ul><li>{r.origine_caracteristiques}</li><li>{r.meteo.texte}</li>{r.limites.map((l, i) => <li key={i}>{l}</li>)}</ul></details>
        </>
      )}
    </section>
  );
}

function Depart({ r }: { r: ReponseSecours }) {
  const c = r.probleme.cible;
  const texte = !c ? "" : c.statut === "coupe" ? `${c.poste} est coupé : ${mw(c.conso_mw)} de consommation sans électricité.`
    : c.statut === "ok" ? `${c.poste} est alimenté et résiste à une panne de plus.`
    : `${c.poste} est alimenté, mais une panne de plus le couperait (${c.par.map((x) => x.replace(/^L:/, "")).join(", ")}).`;
  return (
    <div className="plan-depart">
      <span className="plan-puce"><b className={c?.statut === "coupe" ? "rond grand" : "rond"} style={{ background: c?.statut === "coupe" ? C.rouge : c?.statut === "ok" ? "#fff" : C.orange }} />{texte}</span>
      <span className="plan-meteo">{r.meteo.source === "observee" ? `${r.meteo.texte} : rafale max ${r.meteo.rafale_max_kmh} km/h` : r.meteo.texte}</span>
    </div>
  );
}

// « D'où vient l'électricité ? » : les sources (barre empilée, parts en %), le chemin pas à pas, et pourquoi
function DouVient({ o, restituees }: { o: Origine; restituees: (string | null)[] }) {
  const nom = (x: Origine["sources"][number]) => (x.noms.length ? x.noms.join(" et ") : `Production raccordée à ${x.poste}`);
  return (
    <div className="plan-origine">
      <h4>D'où viendrait l'électricité de {o.poste} ?</h4>
      <div className="plan-barre" role="img" aria-label={o.sources.map((x) => `${nom(x)} ${x.part_pct} %`).join(", ")}>
        {o.sources.map((x, i) => (
          <span key={x.poste} style={{ width: `${x.part_pct}%`, background: i === 0 ? C.secours : C.grisClair, color: i === 0 ? "#fff" : C.encre }}>
            {x.part_pct >= 12 ? `${x.part_pct} %` : ""}
          </span>
        ))}
      </div>
      <ul className="plan-sources">
        {o.sources.map((x, i) => <li key={x.poste}><b>{nom(x)}</b>{i === 0 ? " (source principale)" : ""} ({x.poste}) : {x.part_pct} %, soit {mw(x.mw)}</li>)}
      </ul>
      <p className="plan-titre-court">Le chemin principal, de la source au poste ({o.km.toLocaleString("fr-FR")} km de lignes) :</p>
      <ol className="plan-chemin">
        <li className="source">{o.source_principale} <span>{nom(o.sources[0])}</span></li>
        {o.chemin.map((c) => (
          <li key={c.ligne} className="troncon">
            <span className="trait">↓</span> ligne {c.ligne} : <b>{c.mw.toLocaleString("fr-FR")} MW</b>, chargée à {Math.round(c.charge_pct)} %
            {restituees.includes(c.ligne) && <em className="plan-a-restituer"> — à restituer</em>}
            <div className="arrivee">{c.vers === o.poste ? <><b>{c.vers}</b> (le poste à réalimenter)</> : c.vers}</div>
          </li>
        ))}
      </ol>
      {!o.complet && <p className="discret">Le chemin affiché est simplifié : l'électricité arrive aussi par d'autres lignes.</p>}
      <p className="plan-pourquoi"><b>Pourquoi cette source ?</b> {o.pourquoi}</p>
    </div>
  );
}

function CarteSolution({ s, active, onClick }: { s: SolutionSecours; active: boolean; onClick: () => void }) {
  const restants = s.restent_coupes.length + s.restent_menaces.length;
  return (
    <button role="radio" aria-checked={active} className={active ? "plan-solution active" : "plan-solution"} onClick={onClick}>
      <span className="plan-rang">{s.rang}</span>
      <span className="plan-corps">
        <span className="plan-actions">{s.actions.map((a) => a.libelle).join(" + ")}</span>
        <span className="plan-chiffres">
          <b>{duree(s.delai_h)}</b> · {pluriel(s.nb_actions, "action")}
          {s.charge_max_pct !== null && <> · charge max {Math.round(s.charge_max_pct)} %</>}
          {s.tension_min_pu !== null && <> · tension min {Math.round(s.tension_min_pu * 90)} kV</>}
        </span>
        <span className={s.complete ? "plan-statut ok" : "plan-statut"}>
          {s.etat_cible === "sur" ? "Réalimenté et protégé contre une panne de plus" : s.etat_cible === "fragile" ? "Réalimenté, mais une panne de plus le couperait" : s.etat_cible === "coupe" ? "Reste coupé" : s.complete ? "Sécurité N-1 rétablie" : `Reste ${pluriel(restants, "poste")} à risque`}
          {!s.complete && s.surcharges.length > 0 && " · surcharge"}
          {s.origine && ` · source : ${s.origine.sources[0].noms[0] ?? s.origine.source_principale}`}
        </span>
      </span>
    </button>
  );
}

// La frise des étapes : de l'événement (0) au réseau sécurisé
function Etapes({ s }: { s: SolutionSecours }) {
  const fin = Math.max(...s.etapes.map((e) => e.t_h), 0.25);
  return (
    <div className="plan-etapes">
      <h4>Déroulé du plan</h4>
      <div className="plan-axe" aria-hidden>
        {s.etapes.map((e, i) => <span key={i} className={`plan-jalon ${e.type}`} style={{ left: `${(e.t_h / fin) * 100}%` }} title={e.texte} />)}
      </div>
      <ol>
        {s.etapes.map((e, i) => <li key={i} className={e.type}><b>{e.t_h === 0 ? "T0" : `T0 + ${duree(e.t_h)}`}</b> {e.texte}</li>)}
      </ol>
      {s.hta.some((h) => h.liens.length) && <Hta liste={s.hta} />}
    </div>
  );
}

function Hta({ liste }: { liste: ReponseSecours["attente_hta"] & object }) {
  return (
    <div className="plan-hta">
      <strong>En attendant : reprise par le réseau 20 kV</strong>
      <ul>
        {liste.map((h) => (
          <li key={h.poste}>{h.poste} : {h.texte}
            {h.liens.length > 0 && <> — {h.liens.map((l) => `${l.secours ?? "voisins"} ${mw(l.mw)} (${l.delai_min} min)`).join(", ")}</>}
            {h.paliers && <em> · remettre la charge par paliers</em>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Avant (carte de droite) / après (carte de gauche) : les chiffres qui comptent
function AvantApres({ avant, apres }: { avant: Situation; apres: Situation }) {
  const ligne = (titre: string, a: number | null, b: number | null, couleur: string) => (
    <div className="plan-kpi"><span>{titre}</span><b style={{ color: (a ?? 0) > 0 ? couleur : undefined }}>{a ?? "—"}</b><i>→</i>
      <b style={{ color: (b ?? 0) > 0 ? couleur : C.encre }}>{b ?? "—"}</b></div>
  );
  return (
    <div className="plan-avant-apres" aria-label="Avant et après le plan">
      {ligne("Postes sans alimentation", avant.kpis.postes_sans_alimentation, apres.kpis.postes_sans_alimentation, C.rouge)}
      {ligne("Postes exposés (N-1)", avant.kpis.postes_menaces, apres.kpis.postes_menaces, C.orange)}
      {ligne("Ouvrages indisponibles", avant.kpis.ouvrages_indisponibles, apres.kpis.ouvrages_indisponibles, C.texte)}
    </div>
  );
}

function LegendeApres() {
  return (
    <div className="legende">
      <span>Couleurs habituelles : l'état du réseau une fois le plan exécuté (avant : carte de droite)</span>
      <span>⚡ Source principale</span>
      <span><i style={{ borderTop: `2px solid ${C.secours}` }} />Chemin de l'électricité</span>
      <span><b className="rond" style={{ background: "#fff", boxShadow: `0 0 0 3px ${C.secours}` }} />Poste réalimenté</span>
    </div>
  );
}

function LegendeSecours() {
  const trait = (style: React.CSSProperties) => <i style={{ borderTopWidth: 3, borderTopStyle: "solid", ...style }} />;
  return (
    <div className="legende">
      <span>⚡ Source principale</span>
      <span>{trait({ borderColor: C.secours, borderTopStyle: "dashed", borderTopWidth: 5 })}Chemin de l'électricité (➤ sens du courant)</span>
      <span><b className="badge-legende">⏱</b>Ligne en travaux à restituer</span>
      <span>{trait({ borderColor: C.secours, borderTopStyle: "dotted", borderTopWidth: 2 })}Reprise 20 kV</span>
      <span><b className="rond" style={{ background: "#fff", boxShadow: `0 0 0 3px ${C.secours}` }} />Poste à réalimenter</span>
      <span>{trait({ borderColor: C.rouge })}Ligne surchargée</span>
    </div>
  );
}
