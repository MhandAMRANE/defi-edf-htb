// Le panneau sous les cartes : le détail de ce qui est sélectionné.
//   - rien de sélectionné : la synthèse (ouvrages indisponibles et leurs contraintes, alertes N-1 classées) ;
//   - un poste : indicateurs, schéma interne cliquable, secours, consommation de l'année, chemins d'alimentation ;
//   - une ligne : état, transit, contraintes, consignations, conséquences si elle tombait.
// En comparaison : une colonne par scénario (A | B), avec la même sélection, et un bloc « Différences ».
import { lazy, Suspense, useId, useState } from "react";
import Annotations from "./Annotations";
import SchemaPoste from "./SchemaPoste";
import ActionsOuvrage from "./ActionsOuvrage";
import BilanReseau from "./BilanReseau";
import { BarreSecours, Courbe } from "./Graphiques";
import {
  C, LIBELLE_ETAT, lisible, mw, parametres, useChargement,
  type DetailLigne, type DetailPoste, type Scenario, type Selection, type Situation,
} from "../api";

const HistoriqueLigne = lazy(() => import("./HistoriqueLigne"));

export type Colonne = { nom: "A" | "B" | null; scenario: Scenario; situation: Situation | null; erreur: string; onScenario: (s: Scenario) => void };
type Props = { colonnes: Colonne[]; selection: Selection; titreSelection?: string; onSelection: (s: Selection) => void; onCadrerLigne?: (nom: string) => void; historiqueInitial?: boolean };

export default function Details({ colonnes, selection, titreSelection, onSelection, onCadrerLigne, historiqueInitial = false }: Props) {
  return (
    <section className="details">
      <div className="details-titre">
        <h2>{!selection ? "Synthèse" : selection.type === "poste" ? titreSelection ?? selection.nom
          : selection.type === "ligne" ? `Ligne ${selection.nom}`
          : `Équipement ${colonnes[0].situation?.equipements?.find(e => e.id === selection.nom)?.libelle ?? selection.nom}`}</h2>
        {selection && <button className="lien" onClick={() => onSelection(null)}>← Revenir à la synthèse</button>}
        {!selection && <span className="discret">Cliquez sur un poste ou une ligne de la carte pour voir son détail.</span>}
      </div>
      <div className={colonnes.length > 1 ? "colonnes deux" : "colonnes"}>
        {colonnes.map((c) => (
          <div key={c.nom ?? "seul"} className="colonne">
            {c.nom && <h3><span className="lettre">{c.nom}</span> {c.situation ? lisible(c.situation.instant) : "…"}</h3>}
            {!c.situation && (!selection || selection.type === "equipement") && (c.erreur ? <p className="erreur" role="alert">{c.erreur}</p> : <p className="discret" role="status">Chargement…</p>)}
            {!selection && c.situation && <Synthese key={c.scenario.instant} situation={c.situation} onSelection={onSelection} onScenario={c.onScenario} scenario={c.scenario} />}
            {selection?.type === "poste" && <FichePoste key={selection.nom} nom={selection.nom} colonne={c} />}
            {selection?.type === "ligne" && <FicheLigne key={selection.nom} nom={selection.nom} colonne={c} onSelection={onSelection} onCadrerLigne={onCadrerLigne} historiqueInitial={historiqueInitial} />}
            {c.situation && selection?.type === "equipement" && <FicheEquipement id={selection.nom} colonne={c} onSelection={onSelection} />}
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- utilitaires
function useDetail<T>(chemin: string, nom: string, c: Colonne) {
  return useChargement<T>(chemin, { nom, ...parametres(c.scenario) });
}

// Boutons pour consigner fictivement un ouvrage, simuler sa perte, ou annuler
function Actions({ id, colonne }: { id: string; colonne: Colonne }) {
  return <ActionsOuvrage id={id} scenario={colonne.scenario} situation={colonne.situation} onScenario={colonne.onScenario} />;
}

const Mini = ({ titre, valeur, couleur }: { titre: string; valeur: string; couleur?: string }) => (
  <div className="mini"><span>{titre}</span><strong style={{ color: couleur }}>{valeur}</strong></div>
);

// ---------------------------------------------------------------- synthèse
function Synthese({ situation: s, onSelection, onScenario, scenario }: {
  situation: Situation; onSelection: (s: Selection) => void; onScenario: (s: Scenario) => void; scenario: Scenario;
}) {
  const [tout, setTout] = useState(false);
  const risques = tout ? s.risques : s.risques.slice(0, 7);          // 7 éléments maximum par vue
  const max = Math.max(...s.risques.map((r) => r.conso_mw ?? 0), 1);


  return (
    <div className="synthese">
      {s.coupes.length > 0 && (
        <>
          <h4 style={{ color: C.rouge }}>Postes sans alimentation</h4>
          {s.coupes.map((c) => (
            <div key={c.poste} className="ligne-liste">
              <button className="lien" onClick={() => onSelection({ type: "poste", nom: c.poste })}>{c.poste}</button><BarreSecours s={c} />
            </div>
          ))}
        </>
      )}

      <h4>Ouvrages indisponibles ({s.indisponibles.length})</h4>
      {s.indisponibles.length === 0 && <p className="discret">{s.donnees.couvert ? "Aucun : tout le réseau est en service." : "Aucune indisponibilité explicite. L’état réel du réseau reste inconnu hors couverture."}</p>}
      {s.indisponibles.map((o) => (
        <div key={o.id} className="ligne-liste">
          <div><button className="lien" onClick={() => onSelection(o.type === "ligne" && o.ligne
            ? { type: "ligne", nom: o.ligne }
            : { type: "equipement", nom: o.id })}>{o.libelle}</button> <span className={`etiquette-etat ${o.etat}`}>{LIBELLE_ETAT[o.etat]}</span></div>
          <div className="discret">{o.origine === "simulation" ? "ajouté par vous" : `${o.origine}${o.fin ? ` · jusqu'au ${lisible(o.fin)}` : ""}`}</div>
          {o.contraintes.length > 0 && (
            <ul className="contraintes">{o.contraintes.map((t, i) => <li key={i}>{t}</li>)}</ul>
          )}
        </div>
      ))}

      <h4>Effet d’une perte supplémentaire (N-1) {s.donnees.couvert && <>({s.risques.length} ouvrage{s.risques.length > 1 ? "s" : ""} critique{s.risques.length > 1 ? "s" : ""})</>}</h4>
      {!s.donnees.couvert && <p className="discret">Risque N-1 non évalué : cette date n’est pas couverte par les données.</p>}
      {s.donnees.couvert && s.risques.length === 0 && <p className="discret">Aucune vulnérabilité supplémentaire créée par les indisponibilités de ce scénario. Les fragilités permanentes restent détaillées dans les fiches des postes.</p>}
      {s.risques.length > 0 && <p className="discret">Vulnérabilités supplémentaires : consommation exposée (barre) et part non reprise par les secours (rouge), classées par déficit.</p>}
      {risques.map((r) => {
        const cible: Selection = r.type === "ligne" ? { type: "ligne", nom: r.court } : { type: "equipement", nom: r.ouvrage };
        return (
          <div key={r.ouvrage} className="risque"
            title={r.postes.map((p) => `${p.poste} : ${p.texte}`).join("\n")}>
            <button className="lien risque-nom" onClick={() => onSelection(cible)}>{r.court}</button>
            {r.conso_mw !== null && r.deficit_mw !== null ? <span className="risque-barre">
              <i style={{ width: `${((r.conso_mw - r.deficit_mw) / max) * 100}%`, background: C.gris }} />
              <i style={{ width: `${(r.deficit_mw / max) * 100}%`, background: C.rouge }} />
            </span> : <span className="discret">Données de secours incomplètes</span>}
            <span className="risque-valeur">
              {r.nb_postes} poste{r.nb_postes > 1 ? "s" : ""} · {mw(r.conso_mw)}
              {r.deficit_mw !== null && r.deficit_mw > 0 && <b style={{ color: C.rouge }}> · déficit {mw(r.deficit_mw)}</b>}
              {" "}<button className="lien" onClick={() => {
                onScenario({ ...scenario, pertes: [...new Set([...scenario.pertes, r.ouvrage])] });
              }}>Simuler cette perte supplémentaire</button>
            </span>
          </div>
        );
      })}
      {s.risques.length > 7 && <button className="lien" onClick={() => setTout(!tout)}>{tout ? "Voir moins" : `Voir les ${s.risques.length}`}</button>}
      {s.bilan_postes && <BilanReseau postes={s.bilan_postes} semaine={s.semaine} saison={s.saison} couvert={s.donnees.couvert} onSelection={onSelection} />}
    </div>
  );
}

// ---------------------------------------------------------------- fiche poste
function FichePoste({ nom, colonne }: { nom: string; colonne: Colonne }) {
  const { donnees: d, erreur } = useDetail<DetailPoste>("/detail/poste", nom, colonne);
  const [choisi, setChoisi] = useState<string | null>(null);
  if (erreur) return <p className="erreur" role="alert">{erreur}</p>;
  if (!d) return <p className="discret" role="status">Chargement…</p>;
  const r = d.reprise;
  const nouvelles = d.menaces.filter((m) => m.nouveau);
  const libelleChoisi = choisi && (choisi.startsWith("JDB") ? "Jeu de barres" : choisi.startsWith("DJC") ? "Disjoncteur de couplage"
    : choisi.startsWith("DJT") ? "Disjoncteur de transformateur" : "Disjoncteur de ligne");

  return (
    <div className="fiche">
      <p className="discret">Tension nominale {d.tension_kv === undefined ? "—" : `${d.tension_kv} kV`}{d.code && <> · Référence <code>{d.code}</code></>}
        {d.lat !== undefined && d.lon !== undefined && <> · Coordonnées WGS84 {d.lat.toLocaleString("fr-FR", { maximumFractionDigits: 5 })} / {d.lon.toLocaleString("fr-FR", { maximumFractionDigits: 5 })}</>}
      </p>
      {d.avertissements?.length > 0 && <div className="avertissements"><ul>{d.avertissements.map((avertissement, i) => <li key={i}>{avertissement}</li>)}</ul></div>}
      <div className="minis">
        <Mini titre="Alimentation" valeur={d.alimente === null ? "Inconnue" : d.alimente ? "Alimenté" : "Coupé"} couleur={d.alimente === false ? C.rouge : undefined} />
        <Mini titre="Chemins d'alimentation" valeur={d.chemins.nombre === null ? "—" : String(d.chemins.nombre)} couleur={d.chemins.nombre !== null && d.chemins.nombre <= 1 && d.alimente ? C.orange : undefined} />
        <Mini titre={`Conso. semaine ${d.semaine}`} valeur={mw(r.conso_mw)} />
        <Mini titre={`Secours (${d.saison === "hiver" ? "hiver" : "été"})`} valeur={mw(r.reprise_mw)} />
      </div>

      <h4>Secours si le poste est coupé (F4)</h4>
      <BarreSecours s={r} />

      <h4>Schéma du poste</h4>
      <p className="discret">Cliquez sur un jeu de barres ou un disjoncteur (carré plein = fermé, vide = ouvert).</p>
      <SchemaPoste schema={d.schema} choisi={choisi} onOuvrage={setChoisi} />
      {choisi && (
        <div className="choisi">
          <b>{libelleChoisi}</b> <code>{choisi}</code>
          <Actions id={choisi} colonne={colonne} />
        </div>
      )}
      <p className="hypothese">{d.hypothese}</p>

      <Annotations ouvrage={`P:${d.nom}`} annotations={d.annotations ?? []} instant={colonne.scenario.instant} />

      <h4>Chemins d'alimentation indépendants ({d.chemins.nombre ?? "—"})</h4>
      {d.chemins.nombre === null && <p className="discret">Non évalués : date hors couverture des données.</p>}
      {d.chemins.nombre === 0 && <p style={{ color: C.rouge }}>Aucun chemin : le poste n'est relié à aucune source.</p>}
      {d.chemins.nombre === 1 && <p style={{ color: C.orange }}>Un seul chemin : la perte d'un de ses ouvrages coupe le poste.</p>}
      <ol className="chemins">
        {d.chemins.chemins.map((ch, i) => (
          <li key={i}>{ch.map((e, j) => <span key={j} className={e.poste ? "etape-poste" : "etape-ligne"}>{e.poste ?? e.ligne}</span>)}</li>
        ))}
      </ol>

      <h4>Ouvrages dont la perte couperait ce poste</h4>
      {d.alimente === null ? <p className="discret">Menaces non évaluées : date hors couverture des données.</p>
        : !d.alimente ? <p style={{ color: C.rouge }}>Le poste est déjà coupé : voir les ouvrages indisponibles qui l'isolent.</p>
        : d.menaces.length === 0 ? <p className="discret">Aucun : le poste résiste à la perte de n'importe quel ouvrage.</p> : (
        <ul className="menaces">
          {d.menaces.map((m) => (
            <li key={m.ouvrage}>{m.nouveau ? <b style={{ color: C.orange }}>{m.court}</b> : m.court}
              <span className="discret">{m.nouveau ? " — créé par les indisponibilités actuelles" : " — fragilité permanente du réseau (antenne)"}</span></li>
          ))}
        </ul>
      )}
      {nouvelles.length === 0 && d.menaces.length > 0 && <p className="discret">Aucun risque nouveau à cette date.</p>}

      <h4>Consommation de l'année (pointe hebdomadaire) et limites de secours</h4>
      <Courbe points={d.consommation_annuelle.map((c) => ({ x: c.semaine, y: c.mw, etiquette: `Semaine ${c.semaine}` }))}
        seuils={[
          ...(d.limites_reprise?.hiver != null ? [{ y: d.limites_reprise.hiver, libelle: `secours hiver ${d.limites_reprise.hiver} MW` }] : []),
          ...(d.limites_reprise?.ete != null ? [{ y: d.limites_reprise.ete, libelle: `secours été ${d.limites_reprise.ete} MW` }] : []),
        ]}
        repere={d.semaine} />
    </div>
  );
}

// ---------------------------------------------------------------- fiche ligne
function FicheLigne({ nom, colonne, onSelection, onCadrerLigne, historiqueInitial }: { nom: string; colonne: Colonne; onSelection: (s: Selection) => void; onCadrerLigne?: (nom: string) => void; historiqueInitial: boolean }) {
  const [section, setSection] = useState<"situation" | "historique" | "chantier">(historiqueInitial ? "historique" : "situation");
  const identifiant = useId();
  const { donnees: d, erreur } = useDetail<DetailLigne>("/detail/ligne", nom, colonne);
  if (erreur) return <p className="erreur" role="alert">{erreur}</p>;
  if (!d) return <p className="discret" role="status">Chargement…</p>;
  const c = d.consignations;
  const instant = new Date(colonne.scenario.instant).getTime();
  const deficit = d.si_perte.postes.reduce((t, p) => t + (p.deficit_mw ?? 0), 0);

  return (
    <div className="fiche">
      <div className="options fiche-navigation" role="group" aria-label="Sections de la fiche ligne">
        <button aria-pressed={section === "situation"} aria-controls={identifiant} onClick={() => setSection("situation")}>Situation de la ligne</button>
        <button aria-pressed={section === "historique"} aria-controls={identifiant} onClick={() => setSection("historique")}>Historique et disponibilité</button>
        <button aria-pressed={section === "chantier"} aria-controls={identifiant} onClick={() => setSection("chantier")}>Préparer un chantier</button>
      </div>
      <p className="discret">Tension nominale {d.tension_kv === undefined ? "—" : `${d.tension_kv} kV`}{d.code && <> · Référence <code>{d.code}</code></>}</p>
      {onCadrerLigne && <button className="lien" onClick={() => onCadrerLigne(nom)}>Cadrer la ligne sur la carte</button>}
      <div id={identifiant}>
      {section === "situation" ? <>
      {d.avertissements?.length > 0 && <div className="avertissements"><ul>{d.avertissements.map((avertissement, i) => <li key={i}>{avertissement}</li>)}</ul></div>}
      <div className="minis">
        <Mini titre="État" valeur={LIBELLE_ETAT[d.etat]} couleur={d.etat === "en_service" || d.etat === "inconnu" ? undefined : d.etat === "perte" || d.etat === "panne" ? C.rouge : d.etat === "degrade" ? C.sarcelle : d.etat === "hors_service" ? C.texte : C.bleu} />
        <Mini titre="Transit" valeur={d.transit_mw === null ? "—" : mw(d.transit_mw)} />
        <Mini titre="Longueur (vol d'oiseau)" valeur={`${d.longueur_km} km`} />
        <Mini titre={d.etat === "en_service" || d.etat === "degrade" || !d.couvert ? "Si elle tombait" : "Coupés par son absence"} valeur={!d.couvert ? "Non évalué" : d.si_perte.postes.length ? `${d.si_perte.postes.length} poste(s) coupé(s)` : "aucun poste coupé"}
          couleur={d.si_perte.postes.length ? (deficit ? C.rouge : C.orange) : undefined} />
      </div>
      <p className="discret">
        Entre <button className="lien" onClick={() => onSelection({ type: "poste", nom: d.depart })}>{d.depart}</button> et{" "}
        <button className="lien" onClick={() => onSelection({ type: "poste", nom: d.arrivee })}>{d.arrivee}</button>
        {d.ouverte_par && <> · ouverte car <code>{d.ouverte_par}</code> est hors service</>}
      </p>
      <Actions id={d.ouvrage} colonne={colonne} />

      <h4>Schémas des postes aux extrémités</h4>
      <div className="colonnes deux">
        {[d.depart, d.arrivee].map(poste => <SchemaExtremite key={poste} nom={poste} colonne={colonne} onSelection={onSelection} />)}
      </div>

      <Annotations ouvrage={d.ouvrage} annotations={d.annotations ?? []} instant={colonne.scenario.instant} />

      <h4>Contraintes à respecter pendant sa consignation</h4>
      {d.contraintes.length === 0 ? <p className="discret">Aucune contrainte renseignée.</p> : (
        <ul className={`contraintes ${!["en_service", "degrade", "inconnu"].includes(d.etat) ? "actives" : ""}`}>{d.contraintes.map((t, i) => <li key={i}>{t}</li>)}</ul>
      )}

      <h4>{d.etat === "en_service" || d.etat === "degrade" || !d.couvert ? "Conséquence si elle tombait (N-1)" : "Postes privés d'alimentation par son absence"}</h4>
      {!d.couvert ? <p className="discret">Conséquences non évaluées : date hors couverture des données.</p> : d.si_perte.postes.length === 0 ? <p className="discret">Aucun poste coupé : d'autres chemins existent.</p> : (
        d.si_perte.postes.map((p) => (
          <div key={p.poste} className="ligne-liste">
            <button className="lien" onClick={() => onSelection({ type: "poste", nom: p.poste })}>{p.poste}</button><BarreSecours s={p} />
          </div>
        ))
      )}

      <h4>Consignations de la ligne ({c.nombre_total} au total)</h4>
      <table>
        <tbody>
          {([["Précédente", c.precedente], ["En cours", c.en_cours], ["Suivante", c.suivante]] as const).map(([t, p]) => (
            <tr key={t}><td>{t}</td><td>{p ? `${lisible(p.debut)} → ${lisible(p.fin)}` : "—"}</td><td className="discret">{p?.source ?? ""}</td></tr>
          ))}
        </tbody>
      </table>

      <h4>Transit autour de l'instant (± 3 jours)</h4>
      <Courbe points={d.courbe_transit.map((p) => ({ x: new Date(p.instant).getTime(), y: p.mw, etiquette: lisible(p.instant) }))}
        repere={instant} />
      {d.courbe_transit.length === 0 && <p className="discret">Aucune mesure de transit disponible sur cette période.</p>}
      </> : <Suspense fallback={<p role="status">Chargement des outils de la ligne…</p>}>
        <HistoriqueLigne ligneId={d.id} instant={colonne.scenario.instant} section={section} />
      </Suspense>}
      </div>
    </div>
  );
}

function SchemaExtremite({ nom, colonne, onSelection }: { nom: string; colonne: Colonne; onSelection: (s: Selection) => void }) {
  const { donnees: detail, erreur } = useDetail<DetailPoste>("/detail/poste", nom, colonne);
  const [choisi, setChoisi] = useState<string | null>(null);
  return <section className="colonne" aria-label={`Schéma du poste ${nom}`}>
    <h4><button className="lien" onClick={() => onSelection({ type: "poste", nom })}>{nom}</button></h4>
    {erreur ? <p className="erreur" role="alert">{erreur}</p> : !detail ? <p role="status">Chargement du schéma…</p> : <>
      <SchemaPoste schema={detail.schema} choisi={choisi} onOuvrage={setChoisi} />
      {choisi && <div className="choisi"><code>{choisi}</code><Actions id={choisi} colonne={colonne} /></div>}
      <p className="hypothese">{detail.hypothese}</p>
    </>}
  </section>;
}

function FicheEquipement({ id, colonne, onSelection }: { id: string; colonne: Colonne; onSelection: (s: Selection) => void }) {
  const e = colonne.situation?.equipements?.find((ouvrage) => ouvrage.id === id);
  if (!e) return <p className="discret">Cet équipement n’est pas présent dans cette situation.</p>;
  return <div className="fiche"><div className="minis"><Mini titre="État" valeur={LIBELLE_ETAT[e.etat]} /><Mini titre="Type" valeur={e.type.replaceAll("_", " ")} /></div><p>{e.libelle} · <code>{e.id}</code></p>{e.poste && <p>Poste <button className="lien" onClick={() => onSelection({ type: "poste", nom: e.poste! })}>{e.poste}</button></p>}<Actions id={id} colonne={colonne} /></div>;
}
