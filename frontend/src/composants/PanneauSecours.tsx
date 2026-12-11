// Le panneau « Plan de secours » : il s'ouvre à GAUCHE de la carte quand on clique sur un poste coupé (point
// rouge) puis sur « Chercher comment le réalimenter ». Il propose des solutions POUR CE POSTE (ouvrages en
// travaux à restituer, reprise par le réseau 20 kV en attendant), chacune vérifiée électriquement, et montre
// d'où viendrait son électricité et par quelles lignes elle arriverait.
//
// Le panneau ordonne les données utiles à la décision : cible, capacités, choix du réseau et déroulé.
// « Appliquer ce plan » le simule sur la carte DE GAUCHE (le réseau après le plan), la carte de droite gardant
// la situation de départ : on compare avant / après côte à côte. Rien n'est enregistré.
import { useState } from "react";
import ZoneChargementStable from "./ZoneChargementStable";
import "../secours-workspace.css";
import { useNomsPostes } from "./noms-postes";
import CarteReseau, { type Vue } from "./CarteReseau";
import { comparerImpactMeteo } from "../impact-meteo-secours";
import { C, duree, mw, parametres, lisible, type FondCarte, type PlanHTA, type RepriseHTA, scenarioApres, useChargement, useSituation, type OptionsSecours, type Origine, type ReponseSecours, type Scenario, type Selection, type Situation, type SolutionSecours } from "../api";

type Props = {
  poste: string; scenario: Scenario; situation: Situation | null; erreurSituation?: string;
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
  const attenteSituation = !p.situation && !p.erreurSituation;
  const enChargement = chargement || attenteSituation;
  // Les champs restent montés pendant le recalcul ; aucun ancien plan n'est affiché.
  const contexteParametres = JSON.stringify([p.poste, parametres(p.scenario)]);
  const [listesPrecedentes, setListesPrecedentes] = useState<(Pick<ReponseSecours, "restituables" | "non_restituables"> & { ouvrir: boolean; bloques: string[]; contexte: string }) | null>(null);
  if (r && r.restituables !== listesPrecedentes?.restituables) {
    setListesPrecedentes({ restituables: r.restituables, non_restituables: r.non_restituables, ouvrir: r.solutions.length === 0, bloques: [...o.bloques], contexte: contexteParametres });
  }
  const listes = r ? { restituables: r.restituables, non_restituables: r.non_restituables, ouvrir: r.solutions.length === 0, bloques: o.bloques, contexte: contexteParametres } : listesPrecedentes;
  const contexteValide = listes?.contexte === contexteParametres;
  const [parametresOuverts, setParametresOuverts] = useState<boolean | null>(null);
  const solution = r?.solutions[Math.min(o.choix, Math.max(0, (r?.solutions.length ?? 1) - 1))] ?? null;
  const maj = (changements: Partial<OptionsSecours>) => { setApres(null); p.onOptions({ ...o, ...changements, choix: changements.choix ?? 0 }); };
  // la solution appliquée sur la carte de gauche (null : on montre le plan lui-même)
  const [apres, setApres] = useState<string | null>(null);
  const applique = solution && apres === solution.id ? solution : null;
  const { situation: reseauApres, erreur: erreurApres } = useSituation(applique ? scenarioApres(p.scenario, applique) : null);
  // Deux façons de réalimenter un poste coupé, présentées séparément : le 90 kV (HTB) ou le 20 kV des voisins (HTA).
  // Sans solution HTB, on montre directement le 20 kV.
  const reprise = r?.probleme.cible?.statut === "coupe" ? r.hta?.postes.find((h) => h.poste === p.poste) ?? null : null;
  const [choixReseau, setReseau] = useState<"htb" | "hta" | null>(null);
  const reseau = choixReseau ?? (r && r.solutions.length === 0 && reprise ? "hta" : "htb");
  const sourceMeteo = r && r.meteo.source !== "aucune" ? [r.meteo.modele || "Open-Meteo", r.meteo.heure ? lisible(r.meteo.heure) : ""].filter(Boolean).join(" · ") : "Météo indisponible";
  const limitesAffichees = r?.limites.filter(limite => !/^(Grandeurs électriques créées|Les réglages des protections|Production placée sur les sites publics de production)/.test(limite)) ?? [];

  return (
    <section className="panneau plan-secours rescue-workspace" aria-label="Plan de secours">
      <header className="rescue-header">
        <div>
          <p className="rescue-eyebrow">SECOURS</p>
          <h2>{noms.poste(p.poste)}</h2>
          <p className="rescue-context">Situation du {lisible(p.scenario.instant)} <span>· Simulation</span></p>
        </div>
        <button type="button" className="rescue-close" onClick={p.onFermer} aria-label="Fermer le plan de secours">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </header>
      <ZoneChargementStable busy={enChargement}>
      {(erreur || p.erreurSituation) && <div className="erreur" role="alert">{erreur || p.erreurSituation}</div>}
      {enChargement && <div className="rescue-loading" role="status"><span />{chargement ? "Calcul des plans de secours…" : "Chargement de la situation…"}</div>}
      {r && <>
        <Depart r={r} />
        {reprise && <div className="plan-reseaux" role="tablist" aria-label="Réseau de réalimentation">
          <button type="button" role="tab" aria-selected={reseau === "htb"} onClick={() => setReseau("htb")}>
            <span>90 kV <small>Réseau HTB</small></span>
            <span className="rescue-tab-detail">{r.solutions.length ? pluriel(r.solutions.length, "solution") : "Aucune solution"}</span>
          </button>
          <button type="button" role="tab" aria-selected={reseau === "hta"} onClick={() => setReseau("hta")}>
            <span>20 kV <small>Voisins HTA</small></span>
            <span className="rescue-tab-detail">{reprise.liens.length ? `${reprise.part_pct ?? 0} % repris` : "Aucun voisin"}</span>
          </button>
        </div>}
        {reprise && reseau === "hta" ? (
          <RepriseVoisins key={reprise.poste} h={reprise} plan={r.hta!} situation={p.situation} onSelection={p.onSelection} fond={p.fond} />
        ) : <div className="rescue-htb">
          {!r.probleme.a_traiter ? <div className="rescue-empty"><h3>Réseau alimenté</h3><p>{r.texte}</p></div>
            : r.solutions.length === 0 ? <div className="rescue-empty"><h3>Aucun plan HTB disponible</h3><p>{r.texte}</p></div>
            : <section className="rescue-section rescue-choices">
              <div className="rescue-section-title"><h3>Plans de restitution</h3><span>{sourceMeteo}</span></div>
              <div className="rescue-weather-explanation">
                <p><strong>Impact météo · ensemble du réseau</strong> — puissance coupée attendue selon les taux journaliers du modèle, sous les conditions à l’heure choisie sur la carte. C’est une estimation, pas une coupure certaine.</p>
                <p><strong>Aérien :</strong> vent, foudre, neige et verglas. <strong>Souterrain :</strong> chaleur. Pour une ligne mixte, chaque portion est pondérée par sa longueur.</p>
              </div>
              <div className="plan-solutions" role="radiogroup" aria-label="Solutions de secours">
                {r.solutions.map((s, i) => <CarteSolution key={s.id} s={s} avant={r.probleme.risque_mw} sourceMeteo={r.meteo.source} active={s === solution} onClick={() => maj({ choix: i })} />)}
              </div>
            </section>}
          {solution && p.situation && <>
            <section className="rescue-htb-visual rescue-section">
              <div className="rescue-section-title rescue-map-title"><h3>Configuration du réseau</h3>
                {!applique && <button className="plan-appliquer" onClick={() => setApres(solution.id)}>Appliquer <span aria-hidden="true">→</span></button>}
                {applique && <span className="rescue-applied">Simulation appliquée</span>}
              </div>
              <div className="plan-onglets" role="tablist" aria-label="Affichage de la carte du plan">
                <button role="tab" aria-selected={!applique} onClick={() => setApres(null)}>Parcours de l’électricité</button>
                <button role="tab" aria-selected={!!applique} onClick={() => setApres(solution.id)}>Après le plan</button>
              </div>
              <ZoneChargementStable busy={!!applique && !reseauApres && !erreurApres}>
              {applique ? reseauApres ? <>
                <AvantApres avant={p.situation} apres={reseauApres} />
                <CarteReseau key={`apres:${solution.id}`} situation={reseauApres} scenario={scenarioApres(p.scenario, solution)} plan={solution} discret selection={p.selection} onSelection={p.onSelection}
                  afficherFond={p.fond} vue={p.vue} onVue={p.onVue} hauteur={400} />
              </> : erreurApres ? <div className="erreur" role="alert">{erreurApres}</div> : <div className="rescue-map-loading" role="status">Calcul du réseau après le plan…</div>
                : <CarteReseau key={solution.id} situation={p.situation} scenario={p.scenario} plan={solution} selection={p.selection} onSelection={p.onSelection} afficherFond={p.fond} hauteur={400} />}
              </ZoneChargementStable>
            </section>
            {solution.origine && <DouVient o={solution.origine} restituees={solution.actions.map((a) => a.ligne)} />}
            <Etapes s={solution} />
            {solution.avertissements.length > 0 && <div className="plan-alertes"><strong>Points de vigilance</strong>
              <ul>{solution.avertissements.map((a, i) => <li key={i}>{a}</li>)}</ul></div>}
          </>}
          {r.ecartees.length > 0 && <details className="plan-ecartees"><summary>Plans écartés ({r.ecartees.length})</summary>
            <ul>{r.ecartees.map((e, i) => <li key={i}>{e.actions.join(" + ")} : {e.raisons.join(", ")}</li>)}</ul></details>}
        </div>}
      </>}
      </ZoneChargementStable>
      {listes && (listes.restituables.length > 0 || o.bloques.length > 0) && <details className="plan-travaux"
        open={parametresOuverts ?? (listes.ouvrir && reseau === "htb")}
        onToggle={event => setParametresOuverts(event.currentTarget.open)}>
          <summary>Paramètres de restitution <span>{listes.restituables.length + o.bloques.length} ouvrage(s)</span></summary>
          <div className="rescue-table-scroll" tabIndex={0} role="region" aria-label="Délais et exclusions des ouvrages">
            <table><thead><tr><th>Ouvrage</th><th>Délai</th><th>Exclure</th></tr></thead><tbody>
              {[...listes.restituables, ...listes.non_restituables.filter(x => o.bloques.includes(x.ouvrage) || (!r && listes.bloques.includes(x.ouvrage))).map(x => ({ ouvrage: x.ouvrage, libelle: x.libelle, delai_h: o.delais[x.ouvrage] ?? NaN }))].map(x => <tr key={x.ouvrage}>
                <td>{x.libelle}</td><td><div className="rescue-delay-input"><input type="number" min={0} max={720} step={0.5} aria-label={`Délai de restitution de ${x.libelle} (heures)`} disabled={!contexteValide || o.bloques.includes(x.ouvrage)}
                  value={Number.isFinite(o.delais[x.ouvrage] ?? x.delai_h) ? (o.delais[x.ouvrage] ?? x.delai_h) : ""} onChange={e => maj({ delais: { ...o.delais, [x.ouvrage]: Number(e.target.value) } })} /><span>h</span></div></td>
                <td><input type="checkbox" aria-label={`${x.libelle} non restituable`} disabled={!contexteValide} checked={o.bloques.includes(x.ouvrage)} onChange={e => maj({ bloques: e.target.checked ? [...o.bloques, x.ouvrage] : o.bloques.filter(b => b !== x.ouvrage) })} /></td>
              </tr>)}
            </tbody></table>
          </div>
          {listes.non_restituables.filter(x => !o.bloques.includes(x.ouvrage)).length > 0 && <p className="rescue-caption">Non restituables : {listes.non_restituables.filter(x => !o.bloques.includes(x.ouvrage)).map(x => `${x.libelle} (${x.raison})`).join(", ")}</p>}
        </details>}
      <ZoneChargementStable busy={enChargement}>
        {r && limitesAffichees.length > 0 && <details className="plan-limites"><summary>Données et hypothèses</summary><ul>{limitesAffichees.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}
      </ZoneChargementStable>
    </section>
  );
}

function Depart({ r }: { r: ReponseSecours }) {
  const c = r.probleme.cible;
  const conditions = r.meteo.conditions;
  const mesure = (valeur: number | null | undefined, unite: string) => typeof valeur === "number" && Number.isFinite(valeur) ? `${valeur.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ${unite}` : "Inconnu";
  const presence = (valeur: boolean | null | undefined) => valeur === true ? "Oui" : valeur === false ? "Non" : "Inconnu";
  const etat = c?.statut === "coupe" ? "Alimentation interrompue" : c?.statut === "ok" ? "Alimenté · perte supplémentaire supportée" : "Alimenté · exposé à une perte de plus";
  return <div className="rescue-status-row">
    <span className={`rescue-status rescue-status-${c?.statut ?? "ok"}`}><i aria-hidden="true" />{etat}</span>
    <details className="rescue-weather"><summary>Conditions météo</summary>
      <p>{r.meteo.texte || "Aucune donnée météo exploitable pour estimer le risque à cette heure."}</p>
      <p><strong>Conditions au poste :</strong> température {mesure(conditions?.temperature_c, "°C")} · rafales {mesure(conditions?.rafale_kmh, "km/h")}</p>
      <p><strong>Orage :</strong> {presence(conditions?.orage)} · <strong>Neige :</strong> {presence(conditions?.neige)} · <strong>Verglas :</strong> {presence(conditions?.verglas)}</p>
      {r.meteo.couverture && <p>{r.meteo.couverture.lignes_renseignees} / {r.meteo.couverture.lignes_total} lignes renseignées. Une donnée manquante sur une ligne active rend l’estimation inconnue.</p>}
      <p>Mêmes grille Open-Meteo, modèle et heure que la carte météo. La température correspond à l’heure choisie, au poste sélectionné ; le risque est évalué au milieu de chaque ligne. Les indications d’orage, de neige et de verglas sont déduites des codes météo.</p>
      <p>Les probabilités combinent un taux de défaut de fond et les effets météo selon la pose des lignes. Les taux journaliers du modèle sont appliqués aux conditions de cette heure ; les coefficients restent des hypothèses à valider sur l’historique des incidents. Une valeur absente reste inconnue, comme sur la carte.</p>
    </details>
    {c && c.statut !== "coupe" && c.statut !== "ok" && <p className="rescue-caption">Perte supplémentaire critique : {c.par.map(x => x.replace(/^L:/, "")).join(", ")}.</p>}
  </div>;
}

// Les sources et le parcours restent consultables, après la carte.
function DouVient({ o, restituees }: { o: Origine; restituees: (string | null)[] }) {
  const nom = (x: Origine["sources"][number]) => x.noms.length ? x.noms.join(" et ") : `Production à ${x.poste}`;
  return <section className="rescue-section plan-origine">
    <div className="rescue-section-title"><h3>Production contributrice</h3><span>{mw(o.conso_mw)} vers {o.poste}</span></div>
    <div className="plan-barre" role="img" aria-label={o.sources.map(x => `${nom(x)} ${x.part_pct} %`).join(", ")}>
      {o.sources.map((x, i) => <span key={x.poste} style={{ width: `${x.part_pct}%`, background: i === 0 ? "#1761cb" : "#8eaccf" }} />)}
    </div>
    <ul className="rescue-donors">{o.sources.map((x, i) => <li key={x.poste}><span><b>{nom(x)}</b><small>{x.poste}{i === 0 ? " · source principale" : ""}</small></span><strong>{x.part_pct} %</strong><span>{mw(x.mw)}</span></li>)}</ul>
    <details className="rescue-route"><summary>Parcours principal <span>{o.chemin.length} ligne(s) · {o.km.toLocaleString("fr-FR")} km</span></summary>
      <ol className="plan-chemin"><li className="source">{o.source_principale} <span>{nom(o.sources[0])}</span></li>
        {o.chemin.map(c => <li key={c.ligne} className="troncon"><span className="trait" aria-hidden="true">↓</span><span>{c.ligne} <b>{mw(c.mw)}</b> · charge {Math.round(c.charge_pct)} %
          {restituees.includes(c.ligne) && <em className="plan-a-restituer"> · à restituer</em>}<span className="arrivee">{c.vers}{c.vers === o.poste ? " · poste cible" : ""}</span></span></li>)}
      </ol>
      {!o.complet && <p className="rescue-caption">Parcours partiel.</p>}
    </details>
  </section>;
}

function CarteSolution({ s, avant, sourceMeteo, active, onClick }: { s: SolutionSecours; avant: number | null; sourceMeteo: string; active: boolean; onClick: () => void }) {
  const restants = s.restent_coupes.length + s.restent_menaces.length;
  const etat = s.etat_cible === "sur" ? "Réalimenté · tenue à une perte supplémentaire rétablie" : s.etat_cible === "fragile" ? "Réalimenté · reste exposé à une perte de plus" : s.etat_cible === "coupe" ? "Reste coupé" : s.complete ? "tenue à une perte supplémentaire rétablie" : `${pluriel(restants, "poste")} à risque`;
  const impact = comparerImpactMeteo(avant, s.risque_mw, sourceMeteo);
  return <button role="radio" aria-checked={active} className={`plan-solution${active ? " active" : ""}`} onClick={onClick}>
    <span className="plan-rang">{s.rang}</span>
    <span className="rescue-solution-delay"><b>{duree(s.delai_h)}</b><small>{pluriel(s.nb_actions, "action")}</small></span>
    <span className="plan-corps"><span className="plan-actions">{s.actions.map(a => a.libelle).join(" + ")}</span>
      <span className={`plan-statut${s.complete ? " ok" : ""}`}>{etat}{!s.complete && s.surcharges.length > 0 && " · surcharge"}</span>
      <span className="plan-chiffres">{[s.charge_max_pct !== null && `Charge max ${Math.round(s.charge_max_pct)} %`, s.tension_min_pu !== null && `Tension min ${Math.round(s.tension_min_pu * 90)} kV`, s.origine && `Source : ${s.origine.sources[0].noms[0] ?? s.origine.source_principale}`].filter(Boolean).join(" · ")}</span>
      <span className={`rescue-weather-impact rescue-weather-impact-${impact.evolution}`}>
        <span className="rescue-weather-label">Risque météo estimé</span>
        <span className="rescue-weather-values"><span>Avant <b>{impact.avant}</b></span><span aria-hidden="true">→</span><span>Après <b>{impact.apres}</b></span></span>
        <span className="rescue-weather-change">{impact.explication}</span>
      </span>
    </span>
  </button>;
}

function Etapes({ s }: { s: SolutionSecours }) {
  return <section className="rescue-section plan-etapes"><div className="rescue-section-title"><h3>Chronologie</h3><span>{duree(s.delai_h)} · {pluriel(s.nb_actions, "action")}</span></div>
    <ol className="rescue-timeline">{s.etapes.map((e, i) => <li key={i} className={e.type}><time>{e.t_h === 0 ? "T0" : `+ ${duree(e.t_h)}`}</time><span>{e.type === "hta" && <b className="rescue-network-tag">20 kV</b>}{e.texte}</span></li>)}</ol>
  </section>;
}

function BilanReprise({ h }: { h: RepriseHTA }) {
  const valeur = (v: number | null) => v == null ? "—" : v.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
  return <dl className="rescue-balance" aria-label="Bilan de la reprise HTA">
    <div><dt>Demande</dt><dd>{valeur(h.conso_mw)}<small>MW</small></dd></div>
    <div className="rescue-balance-restored"><dt>Reprise HTA</dt><dd>{valeur(h.reprise_mw)}<small>MW</small></dd></div>
    <div className={(h.deficit_mw ?? 0) > 0 ? "rescue-balance-deficit" : ""}><dt>À couvrir</dt><dd>{valeur(h.deficit_mw)}<small>MW</small></dd></div>
  </dl>;
}

function RepriseVoisins({ h, plan, situation, onSelection, fond }: {
  h: RepriseHTA; plan: PlanHTA; situation: Situation | null; onSelection: (s: Selection) => void; fond: FondCarte;
}) {
  const [selectionCarte, setSelectionCarte] = useState<Selection>(null);
  const choisirSurCarte = (selection: Selection) => {
    setSelectionCarte(selection);
    onSelection(selection);
  };
  const libelles = useNomsPostes();
  const conso = h.conso_mw ?? 0;
  return <div className="plan-hta">
    <BilanReprise h={h} />
    {!h.liens.length ? <div className="rescue-empty"><h3>{h.conso_mw === null ? "Demande inconnue" : "Aucun voisin disponible"}</h3><p>{h.conso_mw === null ? "La consommation n’est pas connue pour cette semaine." : `Les postes voisins alimentés ne peuvent pas reprendre ${libelles.poste(h.poste)} par le réseau 20 kV.`}</p></div> : <>
      <section className="rescue-section rescue-hta-map"><div className="rescue-section-title"><h3>Reprise HTA</h3><span>{h.part_pct ?? "—"} % de la demande · {duree((h.fin_min ?? 0) / 60)}</span></div>
        {situation && <CarteReseau key={`hta:${h.poste}`} situation={situation} reprise={h} selection={selectionCarte} onSelection={choisirSurCarte} afficherFond={fond} hauteur={360} />}
        <div className="rescue-map-key"><span><i className="rescue-map-line" />Liaisons 20 kV · MW</span><span>HTB hors tension</span></div>
      </section>
      <div className="rescue-data-grid">
        <section className="rescue-section"><div className="rescue-section-title"><h3>Postes de secours</h3><span>{pluriel(h.liens.length, "liaison")}</span></div>
          <div className="plan-barre" role="img" aria-label={`${h.liens.map(l => `${l.secours ? libelles.poste(l.secours) : "Voisins"} ${mw(l.mw)}`).join(", ")}${h.deficit_mw ? `, manque ${mw(h.deficit_mw)}` : ""}`}>
            {h.liens.map((l, i) => <span key={l.secours ?? i} style={{ width: `${conso ? 100 * l.mw / conso : 0}%`, background: i % 2 ? "#759ac8" : "#1761cb" }} />)}
            {(h.deficit_mw ?? 0) > 0 && <span style={{ width: `${conso ? 100 * h.deficit_mw! / conso : 0}%`, background: "#d8dee8" }} />}
          </div>
          <ul className="rescue-donors">{h.liens.map((l, i) => <li key={l.secours ?? i}><span><b>{l.secours ? libelles.poste(l.secours) : "Voisins"}</b><small>{l.telecommande === null ? "Mode de manœuvre inconnu" : l.telecommande ? "Télécommande" : "Manœuvre sur place"}{l.limite ? ` · ${l.limite}` : ""}</small></span><strong>{mw(l.mw)}</strong><span>{l.delai_min} min</span></li>)}</ul>
        </section>
        <section className="rescue-section"><div className="rescue-section-title"><h3>Chronologie</h3><span>{h.paliers ? "Par paliers" : "Manœuvre directe"}</span></div>
          <ol className="rescue-timeline rescue-hta-timeline">{h.etapes?.filter(e => e.mw >= 0.05).map((e, i) => {
            const manoeuvres = h.liens.filter(l => l.delai_min === e.t_min);
            return <li key={i}><time>+ {duree(e.t_min / 60)}</time><span><b>{i === 0 ? `${mw(e.mw)} remis` : `+ ${mw(e.mw)}`}</b>{manoeuvres.length > 0 && <small>{manoeuvres.map(l => l.secours ? libelles.poste(l.secours) : "Voisins").join(", ")}</small>}</span><strong>{mw(e.cumul_mw)}</strong></li>;
          })}</ol>
        </section>
      </div>
    </>}
    {(h.deficit_mw ?? 0) > 0 && (h.propositions?.length ?? 0) > 0 && <section className="rescue-section plan-deficit"><div className="rescue-section-title"><h3>Déficit résiduel · {mw(h.deficit_mw)}</h3></div>
      <ul>{h.propositions!.map(x => <li key={x.type}><span className="rescue-network-tag">{x.type === "delestage" ? "Délestage" : "Groupes mobiles"}</span><p>{x.texte}</p></li>)}</ul></section>}
    <details className="rescue-hta-assumptions"><summary>Hypothèses de la reprise 20 kV</summary>
      {plan.limitations.length > 0 && <p>Contraintes HTB : {plan.limitations.map(x => `${x.ligne} (${Math.round(x.charge_pct)} % sans limitation)`).join(", ")}.</p>}
      <p>{plan.hypothese}</p>
    </details>
  </div>;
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
      {ligne("Postes exposés à une perte supplémentaire", avant.kpis.postes_menaces, apres.kpis.postes_menaces, C.orange)}
      {ligne("Ouvrages indisponibles", avant.kpis.ouvrages_indisponibles, apres.kpis.ouvrages_indisponibles, C.texte)}
    </div>
  );
}
