import { couchesTypeCarte, lireTypeCarteComparaison } from "../cartographie-comparaison";
import ConfigurationReseau from "../composants/ConfigurationReseau";
// Les scénarios, les simulations, la sélection et les plans de secours sont conservés dans l’URL.
// La vue réseau présente un dossier latéral ; la comparaison réutilise le même panneau deux fois.
// Les fiches, annotations, graphiques et analyses restent fournis par les composants métier.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import type { AdresseLecture } from "../reseau/useAdresseLecture";
import PanneauCarte from "../composants/PanneauCarte";
import { DialogueConstat } from "../composants/Constats";
import { destinationRapport } from "../rapport-contexte";
import { FILTRE_VIDE, MODES_LIGNES, MODES_POSTES, filtreActif, type FiltrePostes, type ModeLignes, type ModePostes } from "../modes";
import IndicateurDossier from "../composants/IndicateurDossier";
import PeriodesReseau from "../composants/PeriodesReseau";
import Icone from "../composants/Icone";
import { useNomsPostes } from "../composants/noms-postes";
import { usePreferences } from "../preferences";
import { anneePrecedente, initialiserComparaison, lireScenarioUrl, instantLocal } from "../scenario-url";
import "../network-workspace.css";
import { type Colonne } from "../composants/Details";
import DossierReseau, { type OngletDossier } from "../reseau/DossierReseau";
import RechercheOuvrage from "../reseau/RechercheOuvrage";
import ComparaisonDetaillee from "../composants/ComparaisonDetaillee";
import PanneauSecours from "../composants/PanneauSecours";
import ZoneChargementStable from "../composants/ZoneChargementStable";
import { type Vue } from "../composants/CarteReseau";
import { C, FONDS, type FondCarte, lisible, mw, decaler, instantParDefaut, invaliderPeriode, usePeriodeEtat, useSituation, type OptionsSecours, type Scenario, type Selection } from "../api";
import "../network-refinement.css";
import "../network-sidebar-compact.css";

const liste = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);

export default function EspaceReseau({ mode = "reseau" }: { mode?: "reseau" | "comparaison" }) {
  const navigate = useNavigate();
  const noms = useNomsPostes();
  const { preferences, setPreferences } = usePreferences();
  const { fond, transits, equipements, risques, meteo } = preferences;
  const [modeLignes, setModeLignes] = useState<ModeLignes>("etat");
  const [modePostes, setModePostes] = useState<ModePostes>("etat");
  const [filtre, setFiltre] = useState<FiltrePostes>(FILTRE_VIDE);
  const modesActifs = modeLignes !== "etat" || modePostes !== "etat" || filtreActif(filtre);
  const [, setUrl] = useSearchParams();
  const { url, avancer, enLecture, memoriserDepart } = useOutletContext<AdresseLecture>();
  // Conserver les changements de sélection et de scénario émis dans le même rendu.
  const urlCourante = useRef(url);
  useLayoutEffect(() => { urlCourante.current = url; }, [url]);
  const memoriserPause = () => {
    if (enLecture) setUrl(urlCourante.current, { replace: true, preventScrollReset: true });
  };
  const [deploiement, setDeploiement] = useState<{ selection: string | null; posteReduit: string | null }>({ selection: null, posteReduit: null });
  const [dossier, setDossier] = useState<{ selection: string | null; onglet: OngletDossier }>({ selection: url.get("sel"), onglet: url.get("sel") ? "ouvrage" : "synthese" });
  const { periode, erreur: erreurPeriode } = usePeriodeEtat();
  const [vue, setVue] = useState<Vue | undefined>(undefined);
  const [cadrageLigne, setCadrageLigne] = useState<{ nom: string }>();
  const [recentrage, setRecentrage] = useState(0);
  const espace = useRef<HTMLDivElement>(null);
  const [differences, setDifferences] = useState(true);
  const [relectureSimple, setRelectureSimple] = useState(false);
  const [pauseLecture, setPauseLecture] = useState(0);
  const demanderPauseLecture = () => setPauseLecture(pause => pause + 1);
  const boutonRelectureSidebar = useRef<HTMLButtonElement>(null);
  const [dialogueConstatOuvert, setDialogueConstatOuvert] = useState(false);
  const [demandeAnnotation, setDemandeAnnotation] = useState<{ id: number; selection: string | null } | null>(null);
  const compteurAnnotation = useRef(0);

  // Première visite : on se place sur une date parlante du prévisionnel
  const instantA = url.get("a") || url.get("instant")?.slice(0, 16);
  useEffect(() => {
    if (!instantA && periode) majUrl({ a: instantParDefaut(periode) });
  }, [instantA, periode]); // eslint-disable-line react-hooks/exhaustive-deps

  function majUrl(changements: Record<string, string | null>) {
    const n = new URLSearchParams(urlCourante.current);
    const ancienInstant = n.get("instant")?.slice(0, 16);
    if (!n.get("a") && ancienInstant) n.set("a", ancienInstant);
    n.delete("instant");
    for (const [k, v] of Object.entries(changements)) {
      if (v) n.set(k, v);
      else n.delete(k);
    }
    urlCourante.current = n;
    setUrl(n, { replace: true });
  }

  const ca = lireScenarioUrl(url, "a"), cb = lireScenarioUrl(url, "b");
  const scenarioA = ca.scenario, scenarioB = cb.scenario;
  const ecrire = (cote: "a" | "b", s: Scenario) => {
    demanderPauseLecture();
    majUrl({ [cote]: s.instant, [`f${cote}`]: s.fictifs.join(",") || null, [`p${cote}`]: s.pertes.join(",") || null, [`c${cote}`]: s.consignations.length ? JSON.stringify(s.consignations) : null, [`r${cote}`]: s.restitues?.join(",") || null });
  };

  // Plan de secours (panneau de gauche) : ses réglages sont aussi dans l'adresse
  const posteSecours = url.get("secours");     // le poste coupé dont on cherche le secours
  const optionsSecours: OptionsSecours = {
    bloques: liste(url.get("sb")), choix: Number(url.get("sc")) || 0,
    delais: Object.fromEntries(liste(url.get("sd")).map((x) => x.split("=")).filter(([k, v]) => k && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)])),
  };
  const ecrireSecours = (o: OptionsSecours) => majUrl({
    sb: o.bloques.join(",") || null, sc: o.choix ? String(o.choix) : null,
    sd: Object.entries(o.delais).map(([k, v]) => `${k}=${v}`).join(",") || null,
  });
  const fermerSecours = () => majUrl({ secours: null, st: null, se: null, sb: null, sc: null, sd: null });
  const secoursOuvert = !!posteSecours;

  const sel = url.get("sel");
  const posteReduit = deploiement.selection === sel ? deploiement.posteReduit : null;
  const partagerPosteReduit = (nom: string | null) => setDeploiement({ selection: sel, posteReduit: nom });
  const selection: Selection = sel && /^(poste|ligne|equipement):.+/.test(sel) ? { type: sel.split(":")[0] as "poste" | "ligne" | "equipement", nom: sel.split(":").slice(1).join(":") } : null;
  function choisir(s: Selection) {
    const cle = s ? `${s.type}:${s.nom}` : null;
    setDemandeAnnotation(null);
    setDossier({ selection: cle, onglet: s ? "ouvrage" : "synthese" });
    majUrl({ sel: cle, historique: null });
  }
  function consulter(s: Selection) {
    choisir(s);
    requestAnimationFrame(() => montrerDossier());
  }
  function corriger(cote: "a" | "b", defaut: string | null) {
    demanderPauseLecture();
    const instant = cote === "a" ? instantA : url.get("b");
    majUrl(instant && instantLocal(instant) !== null ? { [`c${cote}`]: null } : { [cote]: defaut });
  }

  const ongletDossier = dossier.selection === sel ? dossier.onglet : sel ? "ouvrage" : "synthese";
  const setOngletDossier = (onglet: OngletDossier) => setDossier({ selection: sel, onglet });

  function montrerDossier(onglet?: OngletDossier) {
    if (onglet) setOngletDossier(onglet);
    const panneau = espace.current?.querySelector<HTMLElement>("[data-network-dossier]");
    if (!panneau) return;
    panneau.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    panneau.focus({ preventScroll: true });
  }

  const A = useSituation(ca.erreur ? null : scenarioA);
  const B = useSituation(cb.erreur || secoursOuvert ? null : scenarioB);

  useEffect(() => {
    let n = new URLSearchParams(url);
    const id = n.get("ligne_id");
    const ligne = id && A.situation?.lignes.find((l) => String(l.id) === id);
    if (ligne) {
      n.set("sel", `ligne:${ligne.nom}`);
      n.delete("ligne_id");
      requestAnimationFrame(() => {
        const panneau = espace.current?.querySelector<HTMLElement>("[data-network-dossier]");
        panneau?.focus({ preventScroll: true });
        panneau?.scrollIntoView({ block: "start" });
      });
    }
    if (!n.has("secours") && (n.has("comparer") || mode === "comparaison")) {
      n = initialiserComparaison(n, n.has("comparer") ? 1 : 7);
    }
    if (n.toString() !== url.toString()) setUrl(n, { replace: true });
  }, [A.situation, url, mode, setUrl]);

  function fermerComparaison() {
    demanderPauseLecture();
    memoriserDepart();
    const n = new URLSearchParams(url);
    for (const cle of ["b", "fb", "pb", "cb", "rb", "comparer", "carte_a", "carte_b"]) n.delete(cle);
    navigate({ pathname: "/", search: `?${n}` });
  }
  function permuter() {
    if (!scenarioB) return;
    demanderPauseLecture();
    const changements: Record<string, string | null> = { a: scenarioB.instant, b: scenarioA!.instant };
    for (const prefixe of ["f", "p", "c", "r"]) {
      changements[`${prefixe}a`] = url.get(`${prefixe}b`);
      changements[`${prefixe}b`] = url.get(`${prefixe}a`);
    }
    majUrl(changements);
  }

  if (!scenarioA) return ca.erreur || erreurPeriode ? (
    <div className="erreur" role="alert">{ca.erreur || erreurPeriode} {ca.erreur ? <button onClick={() => corriger("a", periode ? instantParDefaut(periode) : null)}>Corriger le scénario A</button> : <button onClick={invaliderPeriode}>Réessayer</button>}</div>
  ) : <p className="discret" role="status">Chargement des données…</p>;
  const compare = scenarioB !== null && !secoursOuvert;
  const actionsLaterales = !compare && !secoursOuvert;
  const typeCarteA = lireTypeCarteComparaison(url, "a", preferences);
  const typeCarteB = lireTypeCarteComparaison(url, "b", preferences);
  const colonnes: Colonne[] = [
    { nom: compare ? "A" : null, scenario: scenarioA, situation: A.situation, erreur: ca.erreur || A.erreur, onScenario: s => ecrire("a", s) },
    ...(scenarioB && compare ? [{ nom: "B" as const, scenario: scenarioB, situation: B.situation, erreur: cb.erreur || B.erreur, onScenario: (s: Scenario) => ecrire("b", s) }] : []),
  ];
  const titreSelection = selection?.type === "poste"
    ? noms.poste(selection.nom)
    : selection?.type === "equipement"
      ? noms.texte(A.situation?.equipements?.find(e => e.id === selection.nom)?.libelle
        ?? B.situation?.equipements?.find(e => e.id === selection.nom)?.libelle
        ?? selection.nom)
      : selection ? noms.texte(selection.nom) : undefined;

  const s = A.situation;
  const secours = (poste: string) => majUrl({ secours: poste, sc: null, st: null, se: null, sb: null, sd: null });
  function cadrerLigne(nom: string) {
    setCadrageLigne({ nom });
    const carte = espace.current?.querySelector<HTMLElement>(".network-map-surface .leaflet-container");
    carte?.focus({ preventScroll: true });
    carte?.scrollIntoView({ block: "center" });
  }
  function comparerConstat(regardee: Scenario, constat: Scenario) {
    ecrire("a", regardee);
    ecrire("b", constat);
    majUrl({ secours: null });
    if (mode !== "comparaison") navigate({ pathname: "/comparaison", search: `?${urlCourante.current}` });
  }
  const champsCarte = { pauseLecture, posteReduit, onPosteReduit: partagerPosteReduit, cadrageLigne, selection, onSelection: choisir, vue, onVue: setVue, recentrage, differences, transits, equipements, fond, risques, meteo, modeLignes, modePostes, filtre };

  return (
    <div ref={espace} className={`network-workspace ${compare ? "network-comparison" : ""} ${secoursOuvert ? "network-rescue-workspace" : ""}`}>
      <h1 className="platform-sr-only">{compare ? "Comparer deux situations du réseau HTB Corse" : "Carte du réseau HTB Corse"}</h1>
      <div className="network-toolbar">
        <RechercheOuvrage situation={A.situation ?? B.situation} erreur={A.erreur || B.erreur} onConsulter={consulter} />
        <div className="network-toolbar-actions">
          <span className="network-territory">Corse · HTB</span>
          <details className="network-layers">
            <summary><Icone nom="parametres" /><span>Couches</span></summary>
            <div className="network-layers-content">
              <strong className="network-menu-title">Couches</strong>
              <strong className="network-menu-title">Cartographie</strong>
              {compare ? <p>Choisissez le fond dans l’en-tête de chaque carte A / B.</p> : <>
              <label>Fond cartographique<select aria-label="Fond cartographique" value={fond} onChange={(e) => setPreferences({ fond: e.target.value as FondCarte })}>{FONDS.map((f) => <option key={f.valeur} value={f.valeur}>{f.libelle}</option>)}</select></label>
              <label><input type="checkbox" aria-label="Carte météo à la date du réseau" checked={meteo} onChange={e=>setPreferences({meteo:e.target.checked})}/> Météo · températures à la date du réseau</label>
              </>}
              <label><input type="checkbox" aria-label="Transits historiques" checked={transits} onChange={(e) => setPreferences({ transits: e.target.checked })} /> Transits historiques</label>
              <label><input type="checkbox" aria-label="Équipements des postes" checked={equipements} onChange={(e) => setPreferences({ equipements: e.target.checked })} /> Équipements des postes</label>
              <label><input type="checkbox" aria-label="Perte supplémentaire" checked={risques} onChange={(e) => setPreferences({ risques: e.target.checked })} /> Perte supplémentaire</label>
              {compare && <label><input type="checkbox" aria-label="Estomper les éléments identiques" checked={differences} onChange={(e) => setDifferences(e.target.checked)} /> Estomper les éléments identiques</label>}
              <p>Transits historiques mesurés.</p>
            </div>
          </details>
          <details className="network-layers network-modes">
            <summary className={modesActifs ? "network-modes-actif" : undefined} aria-label="Afficher sur la carte">
              <Icone nom="consommation" /><span>{modesActifs ? "Affichage actif" : "Affichage"}</span>
            </summary>
            <div className="network-layers-content">
              <strong className="network-menu-title">Affichage</strong>
              <label>Lignes<select aria-label="Mode d'affichage des lignes" value={modeLignes} onChange={(e) => setModeLignes(e.target.value as ModeLignes)}>{MODES_LIGNES.map((m) => <option key={m.valeur} value={m.valeur}>{m.libelle}</option>)}</select></label>
              <label className="network-modes-pile">Postes<select aria-label="Mode d'affichage des postes" value={modePostes} onChange={(e) => setModePostes(e.target.value as ModePostes)}>{MODES_POSTES.map((m) => <option key={m.valeur} value={m.valeur}>{m.libelle}</option>)}</select></label>
              <p className="network-modes-titre">Filtres postes</p>
              <label><input type="checkbox" checked={filtre.producteurs} onChange={(e) => setFiltre({ ...filtre, producteurs: e.target.checked })} /> producteurs</label>
              <label><input type="checkbox" checked={filtre.couplage} onChange={(e) => setFiltre({ ...filtre, couplage: e.target.checked })} /> à plusieurs jeux de barres</label>
              <label><input type="checkbox" checked={filtre.transfos3} onChange={(e) => setFiltre({ ...filtre, transfos3: e.target.checked })} /> à 3 transformateurs ou plus</label>
              {modesActifs && <button type="button" className="lien" onClick={() => { setModeLignes("etat"); setModePostes("etat"); setFiltre(FILTRE_VIDE); }}>Revenir à l'état du réseau</button>}
              <p>Flux calculés · caractéristiques hypothétiques.</p>
            </div>
          </details>
          <button className="network-recenter" onClick={() => { choisir(null); setVue(undefined); setRecentrage((v) => v + 1); }}><Icone nom="localisation" /><span>Recentrer</span></button>
        </div>
      </div>

      {selection && <button className="network-mobile-selection" onClick={() => montrerDossier("ouvrage")}>Sélection : {titreSelection}<span>Voir le dossier ↓</span></button>}
      {url.has("ligne_id") && A.situation && !A.situation.lignes.some(l => String(l.id) === url.get("ligne_id")) &&
        <p className="erreur" role="alert">La ligne de ce lien est absente du jeu chargé. <button onClick={() => { majUrl({ ligne_id: null, historique: null }); document.getElementById("type-recherche-ouvrage")?.focus(); }}>Rechercher un autre ouvrage</button></p>}
      {cb.erreur && <div className="erreur" role="alert">Scénario B : {cb.erreur} <button onClick={() => corriger("b", decaler(scenarioA.instant, 24))}>Corriger le scénario B</button></div>}
      {scenarioB && !secoursOuvert && <div className="network-comparison-tools">
        <div><h2>Comparaison A / B</h2></div>
        <div className="network-comparison-shortcuts"><button onClick={permuter}>Permuter A / B</button><button onClick={() => ecrire("b", { ...scenarioB, instant: decaler(scenarioA.instant, 24) })}>B = A + 1 jour</button><button onClick={() => ecrire("b", { ...scenarioB, instant: decaler(scenarioA.instant, 168) })}>+ 1 semaine</button><button onClick={() => ecrire("b", { ...scenarioB, instant: anneePrecedente(scenarioA.instant) })}>− 1 an</button></div>
      </div>}

      <div className={compare || secoursOuvert ? "network-dual-body" : "network-single-body"}>
        {!compare && !secoursOuvert && <aside className="network-dossier" aria-label="Situation du réseau">
          <header className="network-dossier-header">
            <div className="network-dossier-eyebrow"><Icone nom="reseau" /><span>Situation du réseau</span></div>
            <h2>{lisible(scenarioA.instant)}</h2>
            <PeriodesReseau compact periode={periode} instant={scenarioA.instant} onInstant={instant => ecrire("a", { ...scenarioA, instant })} />
            {s && <ConfigurationReseau situation={s} />}
            <p className="network-source-label">{s?.donnees.libelle ?? (A.erreur ? "Données indisponibles" : "Chargement…")}{s && ` · semaine ${s.semaine} · secours ${s.saison === "hiver" ? "hiver" : "été"}`}</p>
          </header>
          <div className="network-dossier-scroll">
            <ZoneChargementStable busy={!s && !A.erreur && !ca.erreur}>
            {s && <div className="network-overview">
              <details className={`network-overview-message network-status-${s.message.niveau}`} open={s.message.niveau !== "vert"}>
                <summary><Icone nom={s.message.niveau === "vert" ? "etat" : "contraintes"} /><strong>{s.message.situation}</strong></summary>
                <p>{s.message.probleme}</p>
              </details>
              <dl className="network-key-figures" aria-label="Indicateurs de la situation du réseau">
                <IndicateurDossier titre="Indisponibles" icone="equipement" valeur={s.kpis.ouvrages_indisponibles} />
                <IndicateurDossier titre="Postes coupés" icone="alimentation" valeur={s.kpis.postes_sans_alimentation ?? "—"} couleur={s.kpis.postes_sans_alimentation ? C.rouge : undefined} />
                <IndicateurDossier titre="Exposés en plus" icone="contraintes" valeur={s.kpis.postes_menaces ?? "—"} couleur={s.kpis.postes_menaces ? C.orange : undefined} />
                {s.robustesse && <IndicateurDossier titre="Robustesse" icone="etat" valeur={s.donnees.couvert && s.robustesse.score != null ? <>{s.robustesse.score}<small>/ 100</small></> : "—"} />}
                <IndicateurDossier titre="Pire déficit" icone="secours" valeur={mw(s.kpis.deficit_max_mw)} couleur={s.kpis.deficit_max_mw ? C.rouge : undefined} />
              </dl>
              <div className="network-dossier-actions" role="group" aria-label="Actions sur la situation">
                <button ref={boutonRelectureSidebar} type="button" aria-controls="network-replay-single" aria-expanded={relectureSimple}
                  onClick={() => setRelectureSimple(ouverte => !ouverte)}><Icone nom="historique" />Relecture</button>
                <button type="button" onClick={() => { memoriserDepart(); navigate(destinationRapport(urlCourante.current, { origine: "/", cote: "a", scenario: scenarioA, selection })); }}><Icone nom="export" />Exporter</button>
                <button type="button" disabled={!s.signature} title={!s.signature ? "Situation hors couverture des données" : undefined}
                  onClick={() => { demanderPauseLecture(); setDialogueConstatOuvert(true); }}><Icone nom="annotations" />Ajouter un constat</button>
                <button type="button" onClick={() => { demanderPauseLecture(); setDemandeAnnotation({ id: ++compteurAnnotation.current, selection: sel }); }}><Icone nom="annotations" />Ajouter une annotation</button>
              </div>
            </div>}
            </ZoneChargementStable>
          </div>
        </aside>}
        {secoursOuvert && <div className="network-rescue-scroll"><PanneauSecours key={posteSecours} poste={posteSecours!} scenario={scenarioA} situation={A.situation} erreurSituation={ca.erreur || A.erreur} options={optionsSecours} onOptions={ecrireSecours} onFermer={fermerSecours} selection={selection} onSelection={choisir} vue={vue} onVue={setVue} fond={fond} /></div>}
        <PanneauCarte nom={compare && !secoursOuvert ? "A" : null} scenario={scenarioA} onScenario={s => ecrire("a", s)} onInstant={instant => { demanderPauseLecture(); majUrl({ a: instant }); }} onPas={instant => avancer("a", instant)} onFinLecture={memoriserPause} preparer={A.preparer} situation={A.situation} erreur={ca.erreur || A.erreur} autre={B.situation} {...champsCarte} {...(compare ? couchesTypeCarte(typeCarteA) : {})} typeCarte={compare ? typeCarteA : undefined} onTypeCarte={type => majUrl({ carte_a: type })} onSecours={secours} onComparer={constat => comparerConstat(scenarioA, constat)} onDossier={() => montrerDossier("ouvrage")} onPourquoi={() => montrerDossier("causalite")} afficherSimulation={secoursOuvert}
          actionsLaterales={actionsLaterales} relectureExterne={actionsLaterales ? { ouverte: relectureSimple, onChanger: setRelectureSimple, retour: () => boutonRelectureSidebar.current?.focus({ preventScroll: true }), id: "network-replay-single" } : undefined} />
        {!secoursOuvert && scenarioB && <PanneauCarte nom="B" scenario={scenarioB} onScenario={s => ecrire("b", s)} onInstant={instant => { demanderPauseLecture(); majUrl({ b: instant }); }} onPas={instant => avancer("b", instant)} onFinLecture={memoriserPause} preparer={B.preparer} situation={B.situation} erreur={cb.erreur || B.erreur} autre={A.situation} {...champsCarte} {...couchesTypeCarte(typeCarteB)} typeCarte={typeCarteB} onTypeCarte={type => majUrl({ carte_b: type })} onComparer={constat => comparerConstat(scenarioB, constat)} onFermer={fermerComparaison} onDossier={() => montrerDossier("ouvrage")} onPourquoi={() => montrerDossier("causalite")} />}
      </div>
      <DossierReseau colonnes={colonnes} selection={selection} titreSelection={titreSelection} onSelection={choisir} onglet={ongletDossier}
        onCadrerLigne={cadrerLigne} onOnglet={setOngletDossier} historiqueInitial={url.get("historique") === "1"} onSecours={secours} onComparerConstat={comparerConstat}
        actionsLaterales={actionsLaterales} demandeAnnotation={demandeAnnotation} onEditionNotes={demanderPauseLecture} />
      {dialogueConstatOuvert && <DialogueConstat scenario={scenarioA} onFin={() => setDialogueConstatOuvert(false)} />}
      {scenarioB && !secoursOuvert && <ZoneChargementStable className="network-differences" busy={(!A.situation || !B.situation) && !A.erreur && !B.erreur && !ca.erreur && !cb.erreur}>
        {A.situation && B.situation && <ComparaisonDetaillee a={A.situation} b={B.situation} onSelection={consulter} />}
      </ZoneChargementStable>}
    </div>
  );
}
