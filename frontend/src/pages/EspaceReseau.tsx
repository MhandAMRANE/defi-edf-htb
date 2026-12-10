// Les scénarios, les simulations, la sélection et les plans de secours sont conservés dans l’URL.
// La vue réseau présente un dossier latéral ; la comparaison réutilise le même panneau deux fois.
// Les fiches, annotations, graphiques et analyses restent fournis par les composants métier.
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import PanneauCarte from "../composants/PanneauCarte";
import { FILTRE_VIDE, MODES_LIGNES, MODES_POSTES, filtreActif, type FiltrePostes, type ModeLignes, type ModePostes } from "../modes";
import { usePreferences } from "../preferences";
import { anneePrecedente, initialiserComparaison, lireScenarioUrl, instantLocal } from "../scenario-url";
import "../network-workspace.css";
import { type Colonne } from "../composants/Details";
import DossierReseau, { type OngletDossier } from "../reseau/DossierReseau";
import ComparaisonDetaillee from "../composants/ComparaisonDetaillee";
import PanneauSecours from "../composants/PanneauSecours";
import { type Vue } from "../composants/CarteReseau";
import { FONDS, type FondCarte, lisible, mw, decaler, instantParDefaut, invaliderPeriode, usePeriodeEtat, useSituation, type OptionsSecours, type Scenario, type Selection } from "../api";

const liste = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);
export default function EspaceReseau({ mode = "reseau" }: { mode?: "reseau" | "comparaison" }) {
  const navigate = useNavigate();
  const { preferences, setPreferences } = usePreferences();
  const { fond, transits, equipements, risques } = preferences;
  // Modes d'affichage : la carte s'ouvre toujours sur l'état du réseau (consignations, N-1)
  const [modeLignes, setModeLignes] = useState<ModeLignes>("etat");
  const [modePostes, setModePostes] = useState<ModePostes>("etat");
  const [filtre, setFiltre] = useState<FiltrePostes>(FILTRE_VIDE);
  const modesActifs = modeLignes !== "etat" || modePostes !== "etat" || filtreActif(filtre);
  const [url, setUrl] = useSearchParams();
  const [deploiement, setDeploiement] = useState<{ selection: string | null; posteReduit: string | null }>({ selection: null, posteReduit: null });
  const [dossier, setDossier] = useState<{ selection: string | null; onglet: OngletDossier }>({ selection: url.get("sel"), onglet: url.get("sel") ? "ouvrage" : "synthese" });
  const { periode, erreur: erreurPeriode } = usePeriodeEtat();
  const [vue, setVue] = useState<Vue | undefined>(undefined);
  const [cadrageLigne, setCadrageLigne] = useState<{ nom: string }>();
  const [recentrage, setRecentrage] = useState(0);
  const espace = useRef<HTMLDivElement>(null);
  const [differences, setDifferences] = useState(true);
  const [recherche, setRecherche] = useState("");

  // Première visite : on se place sur une date parlante du prévisionnel
  const instantA = url.get("a") || url.get("instant")?.slice(0, 16);
  useEffect(() => {
    if (!instantA && periode) majUrl({ a: instantParDefaut(periode) });
  }, [instantA, periode]); // eslint-disable-line react-hooks/exhaustive-deps

  function majUrl(changements: Record<string, string | null>) {
    const n = new URLSearchParams(url);
    if (!n.get("a") && instantA) n.set("a", instantA);
    n.delete("instant");
    for (const [k, v] of Object.entries(changements)) {
      if (v) n.set(k, v);
      else n.delete(k);
    }
    setUrl(n, { replace: true });
  }

  const ca = lireScenarioUrl(url, "a"), cb = lireScenarioUrl(url, "b");
  const scenarioA = ca.scenario, scenarioB = cb.scenario;
  const ecrire = (cote: "a" | "b") => (s: Scenario) =>
    majUrl({ [cote]: s.instant, [`f${cote}`]: s.fictifs.join(",") || null, [`p${cote}`]: s.pertes.join(",") || null, [`c${cote}`]: s.consignations.length ? JSON.stringify(s.consignations) : null, [`r${cote}`]: s.restitues?.join(",") || null });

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
    setDossier({ selection: cle, onglet: s ? "ouvrage" : "synthese" });
    majUrl({ sel: cle, historique: null });
  }
  function consulter(s: Selection) {
    choisir(s);
    requestAnimationFrame(() => montrerDossier());
  }
  function corriger(cote: "a" | "b", defaut: string | null) {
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

  function comparer() {
    const n = initialiserComparaison(url, url.has("comparer") ? 1 : 7);
    n.delete("secours");
    navigate({ pathname: "/comparaison", search: `?${n}` });
  }
  function fermerComparaison() {
    const n = new URLSearchParams(url);
    for (const cle of ["b", "fb", "pb", "cb", "rb", "comparer"]) n.delete(cle);
    navigate({ pathname: "/", search: `?${n}` });
  }
  function permuter() {
    if (!scenarioB) return;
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
  const colonnes: Colonne[] = [{ nom: compare ? "A" : null, scenario: scenarioA, situation: A.situation, erreur: ca.erreur || A.erreur, onScenario: ecrire("a") }];
  if (scenarioB && compare) colonnes.push({ nom: "B", scenario: scenarioB, situation: B.situation, erreur: cb.erreur || B.erreur, onScenario: ecrire("b") });
  const candidats: { label: string; selection: Exclude<Selection, null> }[] = [
    ...(A.situation?.postes ?? []).map((p) => ({ label: `Poste · ${p.nom}`, selection: { type: "poste" as const, nom: p.nom } })),
    ...(A.situation?.lignes ?? []).map((l) => ({ label: `Ligne · ${l.nom}`, selection: { type: "ligne" as const, nom: l.nom } })),
    ...(A.situation?.equipements ?? []).map((e) => ({ label: `Équipement · ${e.libelle}`, selection: { type: "equipement" as const, nom: e.id } })),
  ];
  const resultat = candidats.find((c) => c.label === recherche || c.selection.nom === recherche);

  const s = A.situation;
  const secours = (poste: string) => majUrl({ secours: poste, sc: null, st: null, se: null, sb: null, sd: null });
  function cadrerLigne(nom: string) {
    setCadrageLigne({ nom });
    const carte = espace.current?.querySelector<HTMLElement>(".network-map-surface .leaflet-container");
    carte?.focus({ preventScroll: true });
    carte?.scrollIntoView({ block: "center" });
  }
  const champsCarte = { posteReduit, onPosteReduit: partagerPosteReduit, cadrageLigne, selection, onSelection: choisir, vue, onVue: setVue, recentrage, differences, transits, equipements, fond, risques, modeLignes, modePostes, filtre };

  return (
    <div ref={espace} className={`network-workspace ${compare ? "network-comparison" : ""} ${secoursOuvert ? "network-rescue-workspace" : ""}`}>
      <h1 className="platform-sr-only">{compare ? "Comparer deux situations du réseau HTB Corse" : "Carte du réseau HTB Corse"}</h1>
      <div className="network-toolbar">
        <form className="network-search" onSubmit={(e) => { e.preventDefault(); if (resultat) { consulter(resultat.selection); setRecherche(""); } }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg>
          <input id="recherche-ouvrage" aria-label="Rechercher un ouvrage" list="ouvrages-recherche" placeholder="Rechercher un poste, une ligne, un équipement…" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
          <datalist id="ouvrages-recherche">{candidats.map((c) => <option key={`${c.selection.type}:${c.selection.nom}`} value={c.label} />)}</datalist>
          <button disabled={!resultat}>Consulter</button>
        </form>
        <div className="network-toolbar-actions">
          <span className="network-territory">Corse · HTB</span>
          <details className="network-layers">
            <summary>Couches et fond de carte</summary>
            <div className="network-layers-content">
              <label>Fond cartographique<select aria-label="Fond cartographique" value={fond} onChange={(e) => setPreferences({ fond: e.target.value as FondCarte })}>{FONDS.map((f) => <option key={f.valeur} value={f.valeur}>{f.libelle}</option>)}</select></label>
              <label><input type="checkbox" aria-label="Transits historiques" checked={transits} onChange={(e) => setPreferences({ transits: e.target.checked })} /> Transits historiques</label>
              <label><input type="checkbox" aria-label="Équipements des postes" checked={equipements} onChange={(e) => setPreferences({ equipements: e.target.checked })} /> Équipements des postes</label>
              <label><input type="checkbox" aria-label="Alertes N-1" checked={risques} onChange={(e) => setPreferences({ risques: e.target.checked })} /> Alertes N-1</label>
              {compare && <label><input type="checkbox" aria-label="Estomper les éléments identiques" checked={differences} onChange={(e) => setDifferences(e.target.checked)} /> Estomper les éléments identiques</label>}
              <p>Les transits mesurés ne sont pas recalculés en simulation.</p>
            </div>
          </details>
          <details className="network-layers network-modes">
            <summary className={modesActifs ? "network-modes-actif" : undefined}>
              {modesActifs ? `Affichage : ${[modeLignes !== "etat" && MODES_LIGNES.find((m) => m.valeur === modeLignes)!.libelle, modePostes !== "etat" && MODES_POSTES.find((m) => m.valeur === modePostes)!.libelle, filtreActif(filtre) && "filtre"].filter(Boolean).join(" · ")}` : "Afficher sur la carte"}
            </summary>
            <div className="network-layers-content">
              <label>Lignes<select aria-label="Mode d'affichage des lignes" value={modeLignes} onChange={(e) => setModeLignes(e.target.value as ModeLignes)}>{MODES_LIGNES.map((m) => <option key={m.valeur} value={m.valeur}>{m.libelle}</option>)}</select></label>
              <label className="network-modes-pile">Postes<select aria-label="Mode d'affichage des postes" value={modePostes} onChange={(e) => setModePostes(e.target.value as ModePostes)}>{MODES_POSTES.map((m) => <option key={m.valeur} value={m.valeur}>{m.libelle}</option>)}</select></label>
              <p className="network-modes-titre">Ne montrer que les postes :</p>
              <label><input type="checkbox" checked={filtre.producteurs} onChange={(e) => setFiltre({ ...filtre, producteurs: e.target.checked })} /> producteurs</label>
              <label><input type="checkbox" checked={filtre.couplage} onChange={(e) => setFiltre({ ...filtre, couplage: e.target.checked })} /> à plusieurs jeux de barres</label>
              <label><input type="checkbox" checked={filtre.transfos3} onChange={(e) => setFiltre({ ...filtre, transfos3: e.target.checked })} /> à 3 transformateurs ou plus</label>
              {modesActifs && <button type="button" className="lien" onClick={() => { setModeLignes("etat"); setModePostes("etat"); setFiltre(FILTRE_VIDE); }}>Revenir à l'état du réseau</button>}
              <p>Valeurs calculées (écoulement de charge), pas des mesures. Les consignations restent dessinées dans tous les modes.</p>
            </div>
          </details>
          <button onClick={() => { choisir(null); setVue(undefined); setRecentrage((v) => v + 1); }}>Recentrer</button>
        </div>
      </div>

      {selection && <button className="network-mobile-selection" onClick={() => montrerDossier("ouvrage")}>Sélection : {selection.nom}<span>Voir le dossier ↓</span></button>}
      {url.has("ligne_id") && A.situation && !A.situation.lignes.some(l => String(l.id) === url.get("ligne_id")) &&
        <p className="erreur" role="alert">La ligne de ce lien est absente du jeu chargé. <button onClick={() => { majUrl({ ligne_id: null, historique: null }); document.getElementById("recherche-ouvrage")?.focus(); }}>Rechercher un autre ouvrage</button></p>}
      {cb.erreur && <div className="erreur" role="alert">Scénario B : {cb.erreur} <button onClick={() => corriger("b", decaler(scenarioA.instant, 24))}>Corriger le scénario B</button></div>}
      {scenarioB && !secoursOuvert && <div className="network-comparison-tools">
        <div><h2>Comparer deux situations</h2><p>Dates et simulations indépendantes · déplacements synchronisés</p></div>
        <div className="network-comparison-shortcuts"><button onClick={permuter}>Permuter A / B</button><button onClick={() => ecrire("b")({ ...scenarioB, instant: decaler(scenarioA.instant, 24) })}>B = A + 1 jour</button><button onClick={() => ecrire("b")({ ...scenarioB, instant: decaler(scenarioA.instant, 168) })}>+ 1 semaine</button><button onClick={() => ecrire("b")({ ...scenarioB, instant: anneePrecedente(scenarioA.instant) })}>− 1 an</button></div>
      </div>}

      <div className={compare || secoursOuvert ? "network-dual-body" : "network-single-body"}>
        {!compare && !secoursOuvert && <aside className="network-dossier" aria-label="Situation du réseau">
          <header className="network-dossier-header">
            <div className="network-dossier-eyebrow"><span>Situation du réseau</span></div>
            <h2>{lisible(scenarioA.instant)}</h2>
            <div className="network-period-switch" role="group" aria-label="Période de consultation">
              {periode?.historique && <button aria-pressed={!!s?.donnees.libelle.toLowerCase().includes("histor")} onClick={() => ecrire("a")({ ...scenarioA, instant: periode.historique!.debut.slice(0, 16) })}>Historique</button>}
              {periode?.prevision && <button aria-pressed={!!s?.donnees.libelle.toLowerCase().includes("prévision")} onClick={() => ecrire("a")({ ...scenarioA, instant: periode.prevision!.debut.slice(0, 16) })}>Prévisionnel</button>}
            </div>
            <p className="network-source-label">{s?.donnees.libelle ?? "Chargement…"}{s && ` · semaine ${s.semaine} · secours ${s.saison === "hiver" ? "hiver" : "été"}`}</p>
          </header>
          <div className="network-dossier-scroll">
            {s && <div className="network-overview">
              <div className={`network-overview-message network-status-${s.message.niveau}`}><strong>{s.message.situation}</strong><p>{s.message.probleme}</p></div>
              <dl className="network-key-figures">
                <div><dt>Indisponibles</dt><dd>{s.kpis.ouvrages_indisponibles}</dd></div>
                <div><dt>Postes coupés</dt><dd className={s.kpis.postes_sans_alimentation ? "network-danger" : ""}>{s.kpis.postes_sans_alimentation ?? "—"}</dd></div>
                <div><dt>Exposés N-1</dt><dd className={s.kpis.postes_menaces ? "network-warning" : ""}>{s.kpis.postes_menaces ?? "—"}</dd></div>
                {s.robustesse && <div><dt>Robustesse</dt><dd>{s.donnees.couvert && s.robustesse.score != null ? `${s.robustesse.score} / 100` : "—"}</dd></div>}
                <div><dt>Pire déficit</dt><dd>{mw(s.kpis.deficit_max_mw)}</dd></div>
              </dl>
              <p className="network-action-note">{s.message.action}</p>
            </div>}
          </div>
          <footer className="network-dossier-footer">
            {selection && <button onClick={() => montrerDossier("ouvrage")}>Consulter {selection.nom} <span aria-hidden="true">↓</span></button>}
            <button onClick={() => montrerDossier("synthese")}>Synthèse et contraintes <span aria-hidden="true">↓</span></button>
            {s && s.donnees.couvert && s.message.niveau !== "vert" && <button className="network-pourquoi" onClick={() => montrerDossier("causalite")}>Pourquoi ? Analyse causale <span aria-hidden="true">↓</span></button>}
            <button onClick={() => montrerDossier("simulation")}>Simuler une indisponibilité <span aria-hidden="true">↓</span></button>
            <button onClick={comparer}>Comparer deux situations <span aria-hidden="true">↗</span></button>
          </footer>
        </aside>}
        {secoursOuvert && <div className="network-rescue-scroll"><PanneauSecours key={posteSecours} poste={posteSecours!} scenario={scenarioA} situation={A.situation} options={optionsSecours} onOptions={ecrireSecours} onFermer={fermerSecours} selection={selection} onSelection={choisir} vue={vue} onVue={setVue} fond={fond} /></div>}
        <PanneauCarte nom={compare && !secoursOuvert ? "A" : null} scenario={scenarioA} onScenario={ecrire("a")} situation={A.situation} erreur={ca.erreur || A.erreur} autre={B.situation} {...champsCarte} onSecours={secours} onComparer={(s: Scenario) => majUrl({ b: s.instant, fb: s.fictifs.join(",") || null, pb: s.pertes.join(",") || null, cb: s.consignations.length ? JSON.stringify(s.consignations) : null, rb: s.restitues?.join(",") || null, secours: null })} onDossier={() => montrerDossier("ouvrage")} onPourquoi={() => montrerDossier("causalite")} afficherSimulation={secoursOuvert} />
        {!secoursOuvert && scenarioB && <PanneauCarte nom="B" scenario={scenarioB} onScenario={ecrire("b")} situation={B.situation} erreur={cb.erreur || B.erreur} autre={A.situation} {...champsCarte} onFermer={fermerComparaison} onDossier={() => montrerDossier("ouvrage")} />}
      </div>
      <DossierReseau colonnes={colonnes} selection={selection} onSelection={choisir} onglet={ongletDossier}
        onCadrerLigne={cadrerLigne} onOnglet={setOngletDossier} historiqueInitial={url.get("historique") === "1"} onSecours={secours} />
      {A.situation && B.situation && !secoursOuvert && <div className="network-differences"><ComparaisonDetaillee a={A.situation} b={B.situation} onSelection={consulter} /></div>}
    </div>
  );
}
