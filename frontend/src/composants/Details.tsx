// Le panneau sous les cartes : le détail de ce qui est sélectionné.
//   - rien de sélectionné : la synthèse (ouvrages indisponibles et leurs contraintes, alertes N-1 classées) ;
//   - un poste : indicateurs, schéma interne cliquable, secours, consommation de l'année, chemins d'alimentation ;
//   - une ligne : état, transit, contraintes, consignations, conséquences si elle tombait, aide au chantier.
// Postes et lignes ont leurs annotations (notes des utilisateurs) ; une ligne peut y être déclarée dégradée.
// En comparaison : une colonne par scénario (A | B), avec la même sélection, et un bloc « Différences ».
import { useState } from "react";
import Annotations from "./Annotations";
import Chantier from "./Chantier";
import SchemaPoste from "./SchemaPoste";
import { BarreSecours, Courbe } from "./Graphiques";
import {
  C, LIBELLE_ETAT, lisible, mw, parametres, useChargement,
  type DetailLigne, type DetailPoste, type Scenario, type Selection, type Situation,
} from "../api";

export type Colonne = { nom: "A" | "B" | null; scenario: Scenario; situation: Situation | null; erreur: string; onScenario: (s: Scenario) => void };
type Props = { colonnes: Colonne[]; selection: Selection; onSelection: (s: Selection) => void };

export default function Details({ colonnes, selection, onSelection }: Props) {
  const [a, b] = colonnes;
  return (
    <section className="details">
      <div className="details-titre">
        <h2>{selection ? `${selection.type === "poste" ? "Poste" : "Ligne"} ${selection.nom}` : "Synthèse"}</h2>
        {selection && <button className="lien" onClick={() => onSelection(null)}>← Revenir à la synthèse</button>}
        {!selection && <span className="discret">Cliquez sur un poste ou une ligne de la carte pour voir son détail.</span>}
      </div>
      {!selection && b?.situation?.donnees.couvert && a.situation?.donnees.couvert && <Differences a={a.situation} b={b.situation} onSelection={onSelection} />}
      <div className={colonnes.length > 1 ? "colonnes deux" : "colonnes"}>
        {colonnes.map((c) => (
          <div key={c.nom ?? "seul"} className="colonne">
            {c.nom && <h3><span className="lettre">{c.nom}</span> {c.situation ? lisible(c.situation.instant) : "…"}</h3>}
            {!c.situation && (c.erreur ? <p className="erreur" role="alert">{c.erreur}</p> : <p className="discret" role="status">Chargement…</p>)}
            {!selection && c.situation && <Synthese key={c.scenario.instant} situation={c.situation} onSelection={onSelection} />}
            {c.situation && selection?.type === "poste" && <FichePoste key={selection.nom} nom={selection.nom} colonne={c} />}
            {c.situation && selection?.type === "ligne" && <FicheLigne key={selection.nom} nom={selection.nom} colonne={c} onSelection={onSelection} />}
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
  const s = colonne.scenario;
  const dans = s.fictifs.includes(id) ? "fictifs" : s.pertes.includes(id) ? "pertes" : null;
  const reel = colonne.situation?.indisponibles.some((o) => o.id === id && o.etat === "consigne");
  const mettre = (champ: "fictifs" | "pertes") => colonne.onScenario({ ...s, [champ]: [...s[champ], id] });
  const retirer = () => colonne.onScenario({ ...s, fictifs: s.fictifs.filter((x) => x !== id), pertes: s.pertes.filter((x) => x !== id) });
  if (reel) return <p className="discret">Consigné d'après les données EDF à cette date.</p>;
  return (
    <div className="actions-ouvrage">
      {dans ? <button onClick={retirer}>Remettre en service</button> : (
        <>
          <button onClick={() => mettre("fictifs")}>Consigner (fictif)</button>
          <button onClick={() => mettre("pertes")}>Simuler sa perte</button>
        </>
      )}
    </div>
  );
}

const Mini = ({ titre, valeur, couleur }: { titre: string; valeur: string; couleur?: string }) => (
  <div className="mini"><span>{titre}</span><strong style={{ color: couleur }}>{valeur}</strong></div>
);

// ---------------------------------------------------------------- synthèse
function Synthese({ situation: s, onSelection }: { situation: Situation; onSelection: (s: Selection) => void }) {
  const [tout, setTout] = useState(false);
  const risques = tout ? s.risques : s.risques.slice(0, 7);          // 7 éléments maximum par vue
  const max = Math.max(...s.risques.map((r) => r.conso_mw ?? 0), 1);
  const choisirOuvrage = (ligne: string | null, poste: string | null) =>
    ligne ? onSelection({ type: "ligne", nom: ligne }) : poste && onSelection({ type: "poste", nom: poste });

  return (
    <div className="synthese">
      {s.coupes.length > 0 && (
        <>
          <h4 style={{ color: C.rouge }}>⚠ Postes sans alimentation</h4>
          {s.coupes.map((c) => (
            <div key={c.poste} className="ligne-liste cliquable" onClick={() => onSelection({ type: "poste", nom: c.poste })}>
              <b>{c.poste}</b><BarreSecours s={c} />
            </div>
          ))}
        </>
      )}

      <h4>Ouvrages indisponibles ({s.indisponibles.length})</h4>
      {s.indisponibles.length === 0 && <p className="discret">{s.donnees.couvert ? "Aucun : tout le réseau est en service." : "Aucune indisponibilité explicite. L’état réel du réseau reste inconnu hors couverture."}</p>}
      {s.indisponibles.map((o) => (
        <div key={o.id} className="ligne-liste cliquable" onClick={() => choisirOuvrage(o.ligne, o.poste)}>
          <div><b>{o.libelle}</b> <span className={`etiquette-etat ${o.etat}`}>{LIBELLE_ETAT[o.etat]}</span></div>
          <div className="discret">{o.origine === "simulation" ? "ajouté par vous" : `${o.origine}${o.fin ? ` · jusqu'au ${lisible(o.fin)}` : ""}`}</div>
          {o.contraintes.length > 0 && (
            <ul className="contraintes">{o.contraintes.map((t, i) => <li key={i}>{t}</li>)}</ul>
          )}
        </div>
      ))}

      <h4>Si un ouvrage de plus tombait… {s.donnees.couvert && <>({s.risques.length} ouvrage{s.risques.length > 1 ? "s" : ""} critique{s.risques.length > 1 ? "s" : ""})</>}</h4>
      {!s.donnees.couvert && <p className="discret">Risque N-1 non évalué : cette date n’est pas couverte par les données.</p>}
      {s.donnees.couvert && s.risques.length === 0 && <p className="discret">Aucun : chaque poste garde au moins un autre chemin d'alimentation.</p>}
      {s.risques.length > 0 && <p className="discret">Consommation coupée (barre) et part non reprise par les secours (rouge), classées par déficit.</p>}
      {risques.map((r) => {
        const ligne = r.type === "ligne" ? r.court : null;
        const poste = r.postes.length ? r.postes[0].poste : null;
        return (
          <div key={r.ouvrage} className="risque cliquable" onClick={() => choisirOuvrage(ligne, poste)}
            title={r.postes.map((p) => `${p.poste} : ${p.texte}`).join("\n")}>
            <span className="risque-nom">{r.court}</span>
            {r.conso_mw !== null && r.deficit_mw !== null ? <span className="risque-barre">
              <i style={{ width: `${((r.conso_mw - r.deficit_mw) / max) * 100}%`, background: C.gris }} />
              <i style={{ width: `${(r.deficit_mw / max) * 100}%`, background: C.rouge }} />
            </span> : <span className="discret">Données de secours incomplètes</span>}
            <span className="risque-valeur">
              {r.nb_postes} poste{r.nb_postes > 1 ? "s" : ""} · {mw(r.conso_mw)}
              {r.deficit_mw !== null && r.deficit_mw > 0 && <b style={{ color: C.rouge }}> · déficit {mw(r.deficit_mw)}</b>}
            </span>
          </div>
        );
      })}
      {s.risques.length > 7 && <button className="lien" onClick={() => setTout(!tout)}>{tout ? "Voir moins" : `Voir les ${s.risques.length}`}</button>}
    </div>
  );
}

// Ce qui change entre A et B, en une ligne par catégorie
function Differences({ a, b, onSelection }: { a: Situation; b: Situation; onSelection: (s: Selection) => void }) {
  const ens = (s: Situation) => new Set(s.indisponibles.map((o) => o.libelle));
  const menaces = (s: Situation) => new Set(s.postes.filter((p) => p.menace).map((p) => p.nom));
  const coupes = (s: Situation) => new Set(s.coupes.map((c) => c.poste));
  const moins = (x: Set<string>, y: Set<string>) => [...x].filter((v) => !y.has(v));
  const lignes: [string, string[], string[], boolean][] = [
    ["Ouvrages indisponibles", moins(ens(a), ens(b)), moins(ens(b), ens(a)), false],
    ["Postes menacés (N-1)", moins(menaces(a), menaces(b)), moins(menaces(b), menaces(a)), true],
    ["Postes sans alimentation", moins(coupes(a), coupes(b)), moins(coupes(b), coupes(a)), true],
  ];
  const liste = (noms: string[], postes: boolean) => noms.length === 0 ? <span className="discret">—</span> :
    noms.map((n) => postes
      ? <button key={n} className="lien" onClick={() => onSelection({ type: "poste", nom: n })}>{n}</button>
      : <span key={n} className="nom">{n}</span>);
  return (
    <div className="differences">
      <h4>Différences entre A et B</h4>
      <table>
        <thead><tr><th></th><th>Seulement en A</th><th>Seulement en B</th></tr></thead>
        <tbody>{lignes.map(([t, x, y, p]) => <tr key={t}><td>{t}</td><td>{liste(x, p)}</td><td>{liste(y, p)}</td></tr>)}</tbody>
      </table>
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
      {d.avertissements?.length > 0 && <div className="avertissements"><ul>{d.avertissements.map((avertissement, i) => <li key={i}>{avertissement}</li>)}</ul></div>}
      <div className="minis">
        <Mini titre="Alimentation" valeur={d.alimente === null ? "Inconnue" : d.alimente ? "Alimenté" : "⚠ Coupé"} couleur={d.alimente === false ? C.rouge : undefined} />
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

      <Annotations ouvrage={`P:${d.nom}`} annotations={d.annotations} instant={colonne.scenario.instant} />

      <h4>Chemins d'alimentation indépendants ({d.chemins.nombre ?? "—"})</h4>
      {d.chemins.nombre === null && <p className="discret">Non évalués : date hors couverture des données.</p>}
      {d.chemins.nombre === 0 && <p style={{ color: C.rouge }}>Aucun chemin : le poste n'est relié à aucune source.</p>}
      {d.chemins.nombre === 1 && <p style={{ color: C.orange }}>⚠ Un seul chemin : la perte d'un de ses ouvrages coupe le poste.</p>}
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
            <li key={m.ouvrage}>{m.nouveau ? <b style={{ color: C.orange }}>⚠ {m.court}</b> : m.court}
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
function FicheLigne({ nom, colonne, onSelection }: { nom: string; colonne: Colonne; onSelection: (s: Selection) => void }) {
  const { donnees: d, erreur } = useDetail<DetailLigne>("/detail/ligne", nom, colonne);
  if (erreur) return <p className="erreur" role="alert">{erreur}</p>;
  if (!d) return <p className="discret" role="status">Chargement…</p>;
  const c = d.consignations;
  const instant = new Date(colonne.scenario.instant).getTime();
  const deficit = d.si_perte.postes.reduce((t, p) => t + (p.deficit_mw ?? 0), 0);

  return (
    <div className="fiche">
      {d.avertissements?.length > 0 && <div className="avertissements"><ul>{d.avertissements.map((avertissement, i) => <li key={i}>{avertissement}</li>)}</ul></div>}
      <div className="minis">
        <Mini titre="État" valeur={LIBELLE_ETAT[d.etat]} couleur={d.etat === "en_service" || d.etat === "inconnu" ? undefined : d.etat === "perte" ? C.rouge : d.etat === "degrade" ? C.sarcelle : C.bleu} />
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

      <Annotations ouvrage={d.ouvrage} annotations={d.annotations} instant={colonne.scenario.instant} />

      <h4>Contraintes à respecter pendant sa consignation</h4>
      {d.contraintes.length === 0 ? <p className="discret">Aucune contrainte renseignée.</p> : (
        <ul className={`contraintes ${d.etat !== "en_service" ? "actives" : ""}`}>{d.contraintes.map((t, i) => <li key={i}>{t}</li>)}</ul>
      )}

      <h4>{d.etat === "en_service" || d.etat === "degrade" || !d.couvert ? "Conséquence si elle tombait (N-1)" : "Postes privés d'alimentation par son absence"}</h4>
      {!d.couvert ? <p className="discret">Conséquences non évaluées : date hors couverture des données.</p> : d.si_perte.postes.length === 0 ? <p className="discret">Aucun poste coupé : d'autres chemins existent.</p> : (
        d.si_perte.postes.map((p) => (
          <div key={p.poste} className="ligne-liste cliquable" onClick={() => onSelection({ type: "poste", nom: p.poste })}>
            <b>{p.poste}</b><BarreSecours s={p} />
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
      {d.courbe_transit.length === 0 && <p className="discret">Les transits ne sont fournis que pour l'historique 2025.</p>}

      <Chantier ligneId={d.id} instant={colonne.scenario.instant} />
    </div>
  );
}
