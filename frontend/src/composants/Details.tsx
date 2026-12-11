// Le panneau sous les cartes : le détail de ce qui est sélectionné.
//   - rien de sélectionné : la synthèse (ouvrages indisponibles et leurs contraintes, alertes N-1 classées) ;
//   - un poste : indicateurs, schéma interne cliquable, secours, consommation de l'année, chemins d'alimentation ;
//   - une ligne : état, transit, contraintes, consignations, conséquences si elle tombait.
// En comparaison : une colonne par scénario (A | B), avec la même sélection, et un bloc « Différences ».
import { lazy, Suspense, useId, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import type { AdresseLecture } from "../reseau/useAdresseLecture";
import SchemaPoste from "./SchemaPoste";
import ActionsOuvrage from "./ActionsOuvrage";
import IndicateurDossier, { BlocDossier } from "./IndicateurDossier";
import Icone from "./Icone";
import { EtiquetteEtat, EtiquettePoste, RepereTexte } from "./ReperesMetier";
import { useNomsPostes } from "./noms-postes";
import BilanReseau from "./BilanReseau";
import ZoneChargementStable from "./ZoneChargementStable";
import { BarreSecours, Courbe } from "./Graphiques";
import {
  C, lisible, mw, parametres, useChargement,
  type DetailLigne, type DetailPoste, type Scenario, type Selection, type Situation,
} from "../api";

const HistoriqueLigne = lazy(() => import("./HistoriqueLigne"));

export type Colonne = { nom: "A" | "B" | null; scenario: Scenario; situation: Situation | null; erreur: string; onScenario: (s: Scenario) => void };
type Props = { colonnes: Colonne[]; selection: Selection; titreSelection?: string; onSelection: (s: Selection) => void; onCadrerLigne?: (nom: string) => void; historiqueInitial?: boolean };

export default function Details({ colonnes, selection, titreSelection, onSelection, onCadrerLigne, historiqueInitial = false }: Props) {
  return (
    <section className="details">
      <div className="details-titre">
        <h2>{!selection ? "Synthèse" : selection.type === "ligne" ? `Ligne ${titreSelection ?? selection.nom}` : titreSelection ?? selection.nom}</h2>
        {selection && <button className="lien" onClick={() => onSelection(null)}>← Revenir à la synthèse</button>}
      </div>
      <div className={colonnes.length > 1 ? "colonnes deux" : "colonnes"}>
        {colonnes.map(c => <ColonneDetails key={c.nom ?? "seul"} colonne={c} selection={selection} onSelection={onSelection}
          onCadrerLigne={onCadrerLigne} historiqueInitial={historiqueInitial} />)}
      </div>
    </section>
  );
}

type DetailCharge<T> = { donnees: T | null; erreur: string; chargement: boolean; instantAffiche: string };

// La colonne persiste quand l'ouvrage change : sa réservation connaît aussi
// l'attente de /detail, indépendamment de la situation réseau déjà chargée.
function ColonneDetails({ colonne: c, selection, onSelection, onCadrerLigne, historiqueInitial }: {
  colonne: Colonne; selection: Selection; onSelection: Props["onSelection"];
  onCadrerLigne: Props["onCadrerLigne"]; historiqueInitial: boolean;
}) {
  const poste = useDetail<DetailPoste>("/detail/poste", selection?.type === "poste" ? selection.nom : "", c, selection?.type === "poste");
  const ligne = useDetail<DetailLigne>("/detail/ligne", selection?.type === "ligne" ? selection.nom : "", c, selection?.type === "ligne");
  const attendreSituation = !c.situation && !c.erreur && (!selection || selection.type === "equipement");
  return <div className="colonne">
    {c.nom && <h3><span className="lettre">{c.nom}</span> {c.situation ? lisible(c.situation.instant) : "…"}</h3>}
    <ZoneChargementStable busy={attendreSituation || poste.chargement || ligne.chargement}>
      {!c.situation && (!selection || selection.type === "equipement") && (c.erreur ? <p className="erreur" role="alert">{c.erreur}</p> : <p className="discret" role="status">Chargement…</p>)}
      {!selection && c.situation && <Synthese situation={c.situation} onSelection={onSelection} onScenario={c.onScenario} scenario={c.scenario} />}
      {selection?.type === "poste" && <FichePoste key={selection.nom} nom={selection.nom} colonne={c} detail={poste} />}
      {selection?.type === "ligne" && <FicheLigne key={selection.nom} nom={selection.nom} colonne={c} detail={ligne} onSelection={onSelection} onCadrerLigne={onCadrerLigne} historiqueInitial={historiqueInitial} />}
      {c.situation && selection?.type === "equipement" && <FicheEquipement id={selection.nom} colonne={c} onSelection={onSelection} />}
    </ZoneChargementStable>
  </div>;
}

// ---------------------------------------------------------------- utilitaires
function useDetail<T>(chemin: string, nom: string, c: Colonne, actif = true) {
  const requete = useChargement<T>(chemin, actif ? { nom, ...parametres(c.scenario) } : null);
  const [precedent, setPrecedent] = useState<{ nom: string; instant: string; donnees: T } | null>(null);
  if (precedent && (!actif || precedent.nom !== nom)) setPrecedent(null);
  if (requete.donnees !== null && (precedent?.donnees !== requete.donnees || precedent.nom !== nom)) {
    setPrecedent({ nom, instant: c.scenario.instant, donnees: requete.donnees });
  }
  const enAttente = requete.chargement && precedent?.nom === nom ? precedent : null;
  return { ...requete, donnees: requete.donnees ?? enAttente?.donnees ?? null, instantAffiche: enAttente?.instant ?? c.scenario.instant };
}

function DateFiche({ instant, chargement }: { instant: string; chargement: boolean }) {
  return <p className="discret">Données du <time dateTime={instant}>{lisible(instant)}</time>{chargement && " · Actualisation…"}</p>;
}

// Boutons pour consigner fictivement un ouvrage, simuler sa perte, ou annuler
function Actions({ id, colonne, chargement = false }: { id: string; colonne: Colonne; chargement?: boolean }) {
  return <ActionsOuvrage id={id} scenario={colonne.scenario} situation={colonne.situation}
    onScenario={colonne.situation && !chargement ? colonne.onScenario : undefined} />;
}

// ---------------------------------------------------------------- synthèse
function Synthese({ situation: s, onSelection, onScenario, scenario }: {
  situation: Situation; onSelection: (s: Selection) => void; onScenario: (s: Scenario) => void; scenario: Scenario;
}) {
  const [tout, setTout] = useState(false);
  const risques = tout ? s.risques : s.risques.slice(0, 7);          // 7 éléments maximum par vue
  const max = Math.max(...s.risques.map((r) => r.conso_mw ?? 0), 1);


  return (
    <div className="synthese">
      <div className="dossier-grille">
        <div className="dossier-pile">
          {s.coupes.length > 0 && (
            <BlocDossier titre="Postes sans alimentation" icone="alimentation">
              {s.coupes.map((c) => (
                <div key={c.poste} className="ligne-liste">
                  <button className="lien" onClick={() => onSelection({ type: "poste", nom: c.poste })}>{c.poste}</button><BarreSecours s={c} />
                </div>
              ))}
            </BlocDossier>
          )}

          <BlocDossier titre={`Effet d’une perte supplémentaire${s.donnees.couvert ? ` · ${s.risques.length} ouvrage(s) critique(s)` : ""}`} icone="contraintes">
            {!s.donnees.couvert && <p className="discret">Effet d’une perte supplémentaire non évalué : cette date n’est pas couverte par les données.</p>}
            {s.donnees.couvert && s.risques.length === 0 && <p className="discret">Aucune nouvelle exposition à une perte supplémentaire. Fragilités structurelles exclues.</p>}
            {s.risques.length > 0 && <p className="discret">Consommation exposée · déficit de secours en rouge · tri par déficit.</p>}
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
          </BlocDossier>
        </div>

        <BlocDossier titre={`Ouvrages indisponibles (${s.indisponibles.length})`} icone="equipement">
          {s.indisponibles.length === 0 && <p className="discret">{s.donnees.couvert ? "Aucun : tout le réseau est en service." : "Aucune indisponibilité explicite. L’état réel du réseau reste inconnu hors couverture."}</p>}
          {s.indisponibles.map((o) => (
            <div key={o.id} className="ligne-liste">
              <div><button className="lien" onClick={() => onSelection(o.type === "ligne" && o.ligne
                ? { type: "ligne", nom: o.ligne }
                : { type: "equipement", nom: o.id })}>{o.libelle}</button> <EtiquetteEtat etat={o.etat} /></div>
              <div className="discret">{o.origine === "simulation" ? "Simulation" : `${o.origine}${o.fin ? ` · jusqu'au ${lisible(o.fin)}` : ""}`}</div>
              {o.motif && <RepereTexte nature="motif">{o.motif}</RepereTexte>}
              {o.contraintes.length > 0 && (
                <ul className="contraintes">{o.contraintes.map((t, i) => <li key={i}>{t}</li>)}</ul>
              )}
            </div>
          ))}

        </BlocDossier>
        {s.bilan_postes && <BlocDossier titre="Consommation et secours" icone="consommation" className="dossier-bloc-large">
          <BilanReseau postes={s.bilan_postes} semaine={s.semaine} saison={s.saison} couvert={s.donnees.couvert} onSelection={onSelection} />
        </BlocDossier>}
      </div>
    </div>
  );
}

// Seuls les clics explicites dans un sous-schéma mémorisent le focus d’export.
// La sélection principale reste le poste ou la ligne ; la date animée est conservée.
function useFocusSchema(cote: "A" | "B" | null) {
  const adresse = useOutletContext<AdresseLecture>();
  const [, setUrl] = useSearchParams();
  return (ouvrage: string) => {
    setUrl(precedente => {
      const prochaine = new URLSearchParams(adresse.enLecture ? adresse.url : precedente);
      const parent = prochaine.get("sel");
      if (parent) {
        prochaine.set("focus", ouvrage);
        prochaine.set("focus_sel", parent);
        prochaine.set("focus_cote", cote === "B" ? "b" : "a");
      }
      return prochaine;
    }, { replace: true, preventScrollReset: true });
  };
}

// ---------------------------------------------------------------- fiche poste
function FichePoste({ nom, colonne, detail }: { nom: string; colonne: Colonne; detail: DetailCharge<DetailPoste> }) {
  const secteur = useNomsPostes().ville(nom);
  const { donnees: d, erreur, chargement, instantAffiche } = detail;
  const [choisi, setChoisi] = useState<string | null>(null);
  const memoriserFocus = useFocusSchema(colonne.nom);
  const choisir = (ouvrage: string) => { setChoisi(ouvrage); memoriserFocus(ouvrage); };
  if (erreur) return <p className="erreur" role="alert">{erreur}</p>;
  if (!d) return <p className="discret" role="status">Chargement…</p>;
  const r = d.reprise;
  const nouvelles = d.menaces.filter((m) => m.nouveau);
  const libelleChoisi = choisi && (choisi.startsWith("JDB") ? "Jeu de barres" : choisi.startsWith("DJC") ? "Disjoncteur de couplage"
    : choisi.startsWith("DJT") ? "Disjoncteur de transformateur" : "Disjoncteur de ligne");

  return (
    <div className="fiche fiche-poste" aria-busy={chargement}>
      <DateFiche instant={instantAffiche} chargement={chargement} />
      <dl className="dossier-kpis dossier-kpis-principaux">
        <IndicateurDossier icone="alimentation" titre="Alimentation" valeur={
          <EtiquettePoste statut={d.alimente === null ? "inconnu" : d.alimente ? "alimente" : "sans_alimentation"} menace={nouvelles.length > 0} />
        } />
        <IndicateurDossier icone="reseau" titre="Chemins d'alimentation" valeur={d.chemins.nombre === null ? "—" : String(d.chemins.nombre)} couleur={d.chemins.nombre !== null && d.chemins.nombre <= 1 && d.alimente ? C.orange : undefined} />
        <IndicateurDossier icone="consommation" titre={`Consommation · semaine ${d.semaine}`} valeur={mw(r.conso_mw)} />
        <IndicateurDossier icone="secours" titre={`Secours · ${d.saison === "hiver" ? "hiver" : "été"}`} valeur={mw(r.reprise_mw)} />
      </dl>
      {d.avertissements?.length > 0 && <div className="avertissements"><ul>{d.avertissements.map((avertissement, i) => <li key={i}>{avertissement}</li>)}</ul></div>}
      <div className="dossier-grille">
        <BlocDossier titre="Identification du poste" icone="poste" className="dossier-bloc-large">
          <dl className="dossier-kpis">
            {secteur && <IndicateurDossier titre="Ville repère" icone="localisation" valeur={secteur} compact />}
            {d.code && <IndicateurDossier titre="Référence" icone="reference" valeur={<code>{d.code}</code>} compact />}
            <IndicateurDossier titre="Tension nominale" icone="tension" valeur={d.tension_kv == null ? "—" : `${d.tension_kv} kV`} />
            {d.lat != null && d.lon != null && <IndicateurDossier titre="Coordonnées WGS84" icone="localisation" compact
              valeur={`${d.lat.toLocaleString("fr-FR", { maximumFractionDigits: 5 })} / ${d.lon.toLocaleString("fr-FR", { maximumFractionDigits: 5 })}`} />}
          </dl>
        </BlocDossier>
        <div className="dossier-pile">
          <BlocDossier titre="Schéma du poste" icone="schema">
            <p className="discret">Disjoncteur : carré plein = fermé ; carré vide = ouvert.</p>
            <SchemaPoste schema={d.schema} choisi={choisi} onOuvrage={choisir} />
            {choisi && (
              <div className="choisi">
                <b>{libelleChoisi}</b> <code>{choisi}</code>
                <Actions id={choisi} colonne={colonne} chargement={chargement} />
              </div>
            )}
            {d.hypothese && <p className="hypothese">{d.hypothese}</p>}
          </BlocDossier>
          <BlocDossier titre={`Chemins d'alimentation indépendants (${d.chemins.nombre ?? "—"})`} icone="reseau">
            {d.chemins.nombre === null && <p className="discret">Non évalués : date hors couverture des données.</p>}
            {d.chemins.nombre === 0 && <p style={{ color: C.rouge }}>Aucun chemin : le poste n'est relié à aucune source.</p>}
            {d.chemins.nombre === 1 && <p style={{ color: C.orange }}>Un seul chemin : la perte d'un de ses ouvrages coupe le poste.</p>}
            <ol className="chemins">
              {d.chemins.chemins.map((ch, i) => (
                <li key={i}>{ch.map((e, j) => <span key={j} className={e.poste ? "etape-poste" : "etape-ligne"}>{e.poste ?? e.ligne}</span>)}</li>
              ))}
            </ol>
          </BlocDossier>
          <BlocDossier titre="Ouvrages dont la perte couperait ce poste" icone="contraintes">
            {d.alimente === null ? <p className="discret">Menaces non évaluées : date hors couverture des données.</p>
              : !d.alimente ? <p style={{ color: C.rouge }}>Poste déjà sans alimentation.</p>
              : d.menaces.length === 0 ? <p className="discret">Aucun : le poste résiste à la perte de n'importe quel ouvrage.</p> : (
                <ul className="menaces">
                  {d.menaces.map((m) => (
                    <li key={m.ouvrage}>{m.nouveau ? <b style={{ color: C.orange }}>{m.court}</b> : m.court}
                      <span className="discret">{m.nouveau ? " — créé par les indisponibilités actuelles" : " — fragilité permanente du réseau (antenne)"}</span></li>
                  ))}
                </ul>
            )}
            {nouvelles.length === 0 && d.menaces.length > 0 && <p className="discret">Aucun risque nouveau à cette date.</p>}
          </BlocDossier>
        </div>
        <div className="dossier-pile">
          <BlocDossier titre="Secours si le poste est coupé (F4)" icone="secours">
            <BarreSecours s={r} />
          </BlocDossier>
          <BlocDossier titre="Consommation annuelle et limites de secours" icone="consommation">
            <p className="discret">Pointe de consommation par semaine, en MW.</p>
            <Courbe points={d.consommation_annuelle.map((c) => ({ x: c.semaine, y: c.mw, etiquette: `Semaine ${c.semaine}` }))}
              seuils={[
                ...(d.limites_reprise?.hiver != null ? [{ y: d.limites_reprise.hiver, libelle: `secours hiver ${d.limites_reprise.hiver} MW` }] : []),
                ...(d.limites_reprise?.ete != null ? [{ y: d.limites_reprise.ete, libelle: `secours été ${d.limites_reprise.ete} MW` }] : []),
              ]}
              repere={d.semaine} />
          </BlocDossier>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- fiche ligne
function FicheLigne({ nom, colonne, detail, onSelection, onCadrerLigne, historiqueInitial }: { nom: string; colonne: Colonne; detail: DetailCharge<DetailLigne>; onSelection: (s: Selection) => void; onCadrerLigne?: (nom: string) => void; historiqueInitial: boolean }) {
  const [section, setSection] = useState<"situation" | "historique" | "chantier">(historiqueInitial ? "historique" : "situation");
  const identifiant = useId();
  const noms = useNomsPostes();
  const { donnees: d, erreur, chargement, instantAffiche } = detail;
  if (erreur) return <p className="erreur" role="alert">{erreur}</p>;
  if (!d) return <p className="discret" role="status">Chargement…</p>;
  const c = d.consignations;
  const instant = new Date(instantAffiche).getTime();
  const deficit = d.si_perte.postes.reduce((t, p) => t + (p.deficit_mw ?? 0), 0);

  return (
    <div className="fiche fiche-ligne" aria-busy={chargement}>
      <DateFiche instant={instantAffiche} chargement={chargement} />
      <div className="options fiche-navigation" role="group" aria-label="Sections de la fiche ligne">
        <button aria-pressed={section === "situation"} aria-controls={identifiant} onClick={() => setSection("situation")}>Situation de la ligne</button>
        <button aria-pressed={section === "historique"} aria-controls={identifiant} onClick={() => setSection("historique")}>Historique et disponibilité</button>
        <button aria-pressed={section === "chantier"} aria-controls={identifiant} onClick={() => setSection("chantier")}>Préparer un chantier</button>
      </div>
      <div className="dossier-reperes">
        <dl>
          <div><dt><Icone nom="tension" />Tension nominale</dt><dd>{d.tension_kv == null ? "—" : `${d.tension_kv} kV`}</dd></div>
          {d.code && <div><dt><Icone nom="reference" />Référence</dt><dd><code>{d.code}</code></dd></div>}
        </dl>
        {onCadrerLigne && <button className="lien" onClick={() => onCadrerLigne(nom)}>Cadrer la ligne sur la carte</button>}
      </div>
      <div id={identifiant}>
        {section === "situation" ? <>
          {d.avertissements?.length > 0 && <div className="avertissements"><ul>{d.avertissements.map((avertissement, i) => <li key={i}>{avertissement}</li>)}</ul></div>}
          <dl className="dossier-kpis dossier-kpis-principaux">
            <IndicateurDossier icone="etat" titre="État" valeur={<EtiquetteEtat etat={d.etat} />} />
            <IndicateurDossier icone="transit" titre="Transit" valeur={d.transit_mw === null ? "—" : mw(d.transit_mw)} />
            <IndicateurDossier icone="distance" titre="Longueur (vol d'oiseau)" valeur={`${d.longueur_km} km`} />
            <IndicateurDossier icone="poste" titre={d.etat === "en_service" || d.etat === "degrade" || !d.couvert ? "Postes coupés si perte" : "Postes coupés par son absence"} valeur={!d.couvert ? "Non évalué" : d.si_perte.postes.length}
              couleur={d.si_perte.postes.length ? (deficit ? C.rouge : C.orange) : undefined} />
          </dl>
          <div className="dossier-grille">
            <BlocDossier titre="Identification de la ligne" icone="reseau" className="dossier-bloc-large">
              <dl className="dossier-kpis">
                <IndicateurDossier titre="Poste de départ" icone="poste" compact valeur={
                  <button className="lien" onClick={() => onSelection({ type: "poste", nom: d.depart })}>{noms.poste(d.depart)}</button>
                } />
                <IndicateurDossier titre="Poste d’arrivée" icone="poste" compact valeur={
                  <button className="lien" onClick={() => onSelection({ type: "poste", nom: d.arrivee })}>{noms.poste(d.arrivee)}</button>
                } />
              </dl>
              {d.ouverte_par && <p className="discret">Ouverte car <code>{d.ouverte_par}</code> est hors service.</p>}
              <Actions id={d.ouvrage} colonne={colonne} chargement={chargement} />
            </BlocDossier>
            <div className="dossier-ligne-analyse dossier-bloc-large">
              <div className="dossier-pile dossier-ligne-graphiques">
                <BlocDossier titre="Schémas des postes aux extrémités" icone="schema" className="dossier-ligne-schemas">
                  <div className="colonnes deux">
                    {[d.depart, d.arrivee].map(poste => <SchemaExtremite key={poste} nom={poste} colonne={colonne} onSelection={onSelection} />)}
                  </div>

                </BlocDossier>
                <BlocDossier titre="Transit autour de l'instant (± 3 jours)" icone="transit">
                  <Courbe points={d.courbe_transit.map((p) => ({ x: new Date(p.instant).getTime(), y: p.mw, etiquette: lisible(p.instant) }))}
                    repere={instant} />
                  {d.courbe_transit.length === 0 && <p className="discret">Aucune mesure de transit disponible sur cette période.</p>}
                </BlocDossier>
              </div>
              <div className="dossier-pile dossier-ligne-informations">
                <BlocDossier titre="Contraintes pendant la consignation" icone="contraintes">
                  {d.contraintes.length === 0 ? <p className="discret">Aucune contrainte renseignée.</p> : (
                    <ul className={`contraintes ${!["en_service", "degrade", "inconnu"].includes(d.etat) ? "actives" : ""}`}>{d.contraintes.map((t, i) => <li key={i}>{t}</li>)}</ul>
                  )}

                </BlocDossier>
                <BlocDossier titre={d.etat === "en_service" || d.etat === "degrade" || !d.couvert ? "Conséquence d’une panne supplémentaire" : "Postes privés d'alimentation par son absence"} icone="alimentation">
                  {!d.couvert ? <p className="discret">Conséquences non évaluées : date hors couverture des données.</p> : d.si_perte.postes.length === 0 ? <p className="discret">Aucun poste coupé : d'autres chemins existent.</p> : (
                    d.si_perte.postes.map((p) => (
                      <div key={p.poste} className="ligne-liste">
                        <button className="lien" onClick={() => onSelection({ type: "poste", nom: p.poste })}>{p.poste}</button><BarreSecours s={p} />
                      </div>
                    ))
                  )}

                </BlocDossier>
                <BlocDossier titre={`Consignations de la ligne (${c.nombre_total} au total)`} icone="historique">
                  <table>
                    <tbody>
                      {([["Précédente", c.precedente], ["En cours", c.en_cours], ["Suivante", c.suivante]] as const).map(([t, p]) => (
                        <tr key={t}>
                          <td>{t}</td>
                          <td>
                            {p ? `${lisible(p.debut)} → ${lisible(p.fin)}` : "—"}
                            {p?.motif && <RepereTexte nature="motif">{p.motif}</RepereTexte>}
                          </td>
                          <td className="discret">{p?.source ?? ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                </BlocDossier>
              </div>
            </div>
          </div>
        </> : <Suspense fallback={<p role="status">Chargement des outils de la ligne…</p>}>
          <HistoriqueLigne ligneId={d.id} instant={instantAffiche} section={section} />
        </Suspense>}
      </div>
    </div>
  );
}

function SchemaExtremite({ nom, colonne, onSelection }: { nom: string; colonne: Colonne; onSelection: (s: Selection) => void }) {
  const libelle = useNomsPostes().poste(nom);
  const { donnees: detail, erreur, chargement, instantAffiche } = useDetail<DetailPoste>("/detail/poste", nom, colonne);
  const [choisi, setChoisi] = useState<string | null>(null);
  const memoriserFocus = useFocusSchema(colonne.nom);
  const choisir = (ouvrage: string) => { setChoisi(ouvrage); memoriserFocus(ouvrage); };
  return <section className="colonne" aria-label={`Schéma du poste ${libelle}`} aria-busy={chargement}>
    <h4><button className="lien" onClick={() => onSelection({ type: "poste", nom })}>{libelle}</button></h4>
    {erreur ? <p className="erreur" role="alert">{erreur}</p> : !detail ? <p role="status">Chargement du schéma…</p> : <>
      <DateFiche instant={instantAffiche} chargement={chargement} />
      <SchemaPoste schema={detail.schema} choisi={choisi} onOuvrage={choisir} />
      {choisi && <div className="choisi"><code>{choisi}</code><Actions id={choisi} colonne={colonne} chargement={chargement} /></div>}
      {detail.hypothese && <p className="hypothese">{detail.hypothese}</p>}
    </>}
  </section>;
}

const TYPES_EQUIPEMENT: Record<string, string> = {
  transformateur: "Transformateur",
  jeu_de_barres: "Jeu de barres",
  disjoncteur_couplage: "Disjoncteur de couplage",
  disjoncteur_ligne: "Disjoncteur de ligne",
  disjoncteur_transfo: "Disjoncteur de transformateur",
};

function FicheEquipement({ id, colonne, onSelection }: { id: string; colonne: Colonne; onSelection: (s: Selection) => void }) {
  const noms = useNomsPostes();
  const equipement = colonne.situation?.equipements?.find(ouvrage => ouvrage.id === id);
  if (!equipement) return <p className="discret">Aucune donnée pour l’équipement <code>{id}</code> dans cette situation.</p>;

  const nomPoste = equipement.poste;
  return (
    <div className="fiche fiche-equipement">
      <dl className="dossier-kpis dossier-kpis-principaux">
        <IndicateurDossier titre="État" icone="etat" valeur={<EtiquetteEtat etat={equipement.etat} />} />
        <IndicateurDossier titre="Type d’équipement" icone="equipement" valeur={TYPES_EQUIPEMENT[equipement.type] ?? equipement.type.replaceAll("_", " ")} compact />
        <IndicateurDossier titre="Poste de rattachement" icone="poste" compact valeur={nomPoste
          ? <button className="lien" type="button" onClick={() => onSelection({ type: "poste", nom: nomPoste })}>{noms.poste(nomPoste)}</button>
          : "Non renseigné"} />
        <IndicateurDossier titre="Référence" icone="reference" valeur={<code>{equipement.id}</code>} compact />
      </dl>
      <BlocDossier titre="Simulation" icone="equipement">
        <Actions id={id} colonne={colonne} />
      </BlocDossier>
    </div>
  );
}
