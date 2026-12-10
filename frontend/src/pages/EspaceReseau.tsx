// Les scénarios, les simulations, la sélection et les plans de secours sont conservés dans l’URL.
// La vue réseau présente un dossier latéral ; la comparaison réutilise le même panneau deux fois.
// Les fiches, annotations, graphiques et analyses restent fournis par les composants métier.
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import PanneauCarte from "../composants/PanneauCarte";
import SimulationOuvrages from "../composants/SimulationOuvrages";
import { usePreferences } from "../preferences";
import { lireScenarioUrl } from "../scenario-url";
import "../network-workspace.css";
import Details, { type Colonne } from "../composants/Details";
import ComparaisonDetaillee from "../composants/ComparaisonDetaillee";
import PanneauSecours from "../composants/PanneauSecours";
import { type Vue } from "../composants/CarteReseau";
import { FONDS, type FondCarte, lisible, mw, decaler, instantParDefaut, invaliderPeriode, usePeriodeEtat, useSituation, type OptionsSecours, type Scenario, type Selection } from "../api";

const liste = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);
export default function EspaceReseau({ mode = "reseau" }: { mode?: "reseau" | "comparaison" }) {
  const navigate = useNavigate();
  const { preferences, setPreferences } = usePreferences();
  const { fond, transits, equipements, risques } = preferences;
  const [dossierElargi, setDossierElargi] = useState(false);
  const [url, setUrl] = useSearchParams();
  const { periode, erreur: erreurPeriode } = usePeriodeEtat();
  const [vue, setVue] = useState<Vue | undefined>(undefined);
  const [recentrage, setRecentrage] = useState(0);
  const espace = useRef<HTMLDivElement>(null);
  const [differences, setDifferences] = useState(true);
  const [recherche, setRecherche] = useState("");

  // Première visite : on se place sur une date parlante du prévisionnel
  const instantA = url.get("a") ?? url.get("instant")?.slice(0, 16);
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
  const selection: Selection = sel && /^(poste|ligne|equipement):.+/.test(sel) ? { type: sel.split(":")[0] as "poste" | "ligne" | "equipement", nom: sel.split(":").slice(1).join(":") } : null;
  const choisir = (s: Selection) => majUrl({ sel: s ? `${s.type}:${s.nom}` : null, historique: null });

  const dossierDisponible = scenarioA !== null;
  function montrerDossier() {
    const panneau = espace.current?.querySelector<HTMLElement>("[data-network-dossier]");
    if (!panneau) return;
    panneau.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    panneau.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!sel || !window.matchMedia("(max-width: 850px)").matches) return;
    const frame = requestAnimationFrame(montrerDossier);
    return () => cancelAnimationFrame(frame);
  }, [sel, dossierDisponible]);

  const A = useSituation(ca.erreur ? null : scenarioA);
  const B = useSituation(cb.erreur ? null : scenarioB);

  useEffect(() => {
    const id = url.get("ligne_id");
    const ligne = id && A.situation?.lignes.find((l) => String(l.id) === id);
    if (ligne) majUrl({ sel: `ligne:${ligne.nom}`, ligne_id: null });
    if ((url.get("comparer") || mode === "comparaison") && scenarioA && !url.get("b") && !url.get("secours")) {
      majUrl({ b: decaler(scenarioA.instant, 24), fb: url.get("fa"), pb: url.get("pa"), cb: url.get("ca"), rb: url.get("ra"), comparer: null });
    }
  }, [A.situation, instantA, url, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  function comparer() {
    if (!scenarioA) return;
    const n = new URLSearchParams(url);
    n.set("a", scenarioA.instant);
    n.set("b", decaler(scenarioA.instant, 24));
    for (const prefixe of ["f", "p", "c", "r"]) {
      const valeur = url.get(`${prefixe}a`);
      if (valeur) n.set(`${prefixe}b`, valeur); else n.delete(`${prefixe}b`);
    }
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
    <div className="erreur" role="alert">{ca.erreur || erreurPeriode} {ca.erreur ? <button onClick={() => majUrl({a: periode ? instantParDefaut(periode) : null, ca: null})}>Corriger le scénario A</button> : <button onClick={invaliderPeriode}>Réessayer</button>}</div>
  ) : <p className="discret" role="status">Chargement des données…</p>;
  const compare = scenarioB !== null;
  const colonnes: Colonne[] = [{ nom: compare ? "A" : null, scenario: scenarioA, situation: A.situation, erreur: ca.erreur || A.erreur, onScenario: ecrire("a") }];
  if (scenarioB) colonnes.push({ nom: "B", scenario: scenarioB, situation: B.situation, erreur: cb.erreur || B.erreur, onScenario: ecrire("b") });
  const candidats: { label: string; selection: Exclude<Selection, null> }[] = [
    ...(A.situation?.postes ?? []).map((p) => ({ label: `Poste · ${p.nom}`, selection: { type: "poste" as const, nom: p.nom } })),
    ...(A.situation?.lignes ?? []).map((l) => ({ label: `Ligne · ${l.nom}`, selection: { type: "ligne" as const, nom: l.nom } })),
    ...(A.situation?.equipements ?? []).map((e) => ({ label: `Équipement · ${e.libelle}`, selection: { type: "equipement" as const, nom: e.id } })),
  ];
  const resultat = candidats.find((c) => c.label === recherche || c.selection.nom === recherche);

  const s = A.situation;
  const modifications = scenarioA.fictifs.length + scenarioA.pertes.length + scenarioA.consignations.length;
  const secours = (poste: string) => majUrl({ secours: poste, sc: null, b: null, fb: null, pb: null, cb: null, rb: null });
  const champsCarte = { selection, onSelection: choisir, vue, onVue: setVue, recentrage, differences, transits, equipements, fond, risques };
  const dossier = <Details colonnes={colonnes} selection={selection} onSelection={choisir} historiqueInitial={url.get("historique") === "1"} />;

  return (
    <div ref={espace} className={`network-workspace ${compare ? "network-comparison" : ""} ${secoursOuvert ? "network-rescue-workspace" : ""}`}>
      <div className="network-toolbar">
        <form className="network-search" onSubmit={(e) => { e.preventDefault(); if (resultat) { choisir(resultat.selection); setRecherche(""); } }}>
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
              <label>Fond cartographique<select value={fond} onChange={(e) => setPreferences({ fond: e.target.value as FondCarte })}>{FONDS.map((f) => <option key={f.valeur} value={f.valeur}>{f.libelle}</option>)}</select></label>
              <label><input type="checkbox" checked={transits} onChange={(e) => setPreferences({ transits: e.target.checked })} /> Transits historiques</label>
              <label><input type="checkbox" checked={equipements} onChange={(e) => setPreferences({ equipements: e.target.checked })} /> Équipements des postes</label>
              <label><input type="checkbox" checked={risques} onChange={(e) => setPreferences({ risques: e.target.checked })} /> Alertes N-1</label>
              {compare && <label><input type="checkbox" checked={differences} onChange={(e) => setDifferences(e.target.checked)} /> Estomper les éléments identiques</label>}
              <p>Les transits mesurés ne sont pas recalculés en simulation.</p>
            </div>
          </details>
          <button onClick={() => { setVue(undefined); setRecentrage((v) => v + 1); }}>Recentrer</button>
        </div>
      </div>

      {selection && <button className="network-mobile-selection" onClick={montrerDossier}>Sélection : {selection.nom}<span>Voir le dossier ↓</span></button>}
      {cb.erreur && <div className="erreur" role="alert">Scénario B : {cb.erreur} <button onClick={() => majUrl({ b: decaler(scenarioA.instant, 24), cb: null })}>Corriger le scénario B</button></div>}
      {scenarioB && !secoursOuvert && <div className="network-comparison-tools">
        <div><h2>Comparer deux situations</h2><p>Dates et simulations indépendantes · déplacements synchronisés</p></div>
        <div className="network-comparison-shortcuts"><button onClick={permuter}>Permuter A / B</button><button onClick={() => ecrire("b")({ ...scenarioB, instant: decaler(scenarioA.instant, 24) })}>B = A + 1 jour</button><button onClick={() => ecrire("b")({ ...scenarioB, instant: decaler(scenarioA.instant, 168) })}>+ 1 semaine</button><button onClick={() => ecrire("b")({ ...scenarioB, instant: decaler(scenarioA.instant, -8760) })}>− 1 an</button></div>
      </div>}

      <div className={`${compare || secoursOuvert ? "network-dual-body" : "network-single-body"} ${dossierElargi ? "network-dossier-expanded" : ""}`}>
        {!compare && !secoursOuvert && <aside className="network-dossier" aria-label="Dossier du réseau" data-network-dossier tabIndex={-1}>
          <header className="network-dossier-header">
            <div className="network-dossier-eyebrow"><span>{selection ? "Dossier d’ouvrage" : "Situation du réseau"}</span><button className="lien" aria-pressed={dossierElargi} onClick={() => setDossierElargi(!dossierElargi)}>{dossierElargi ? "Réduire" : "Agrandir"}</button></div>
            <h2>{lisible(scenarioA.instant)}</h2>
            <div className="network-period-switch" role="group" aria-label="Période de consultation">
              {periode?.historique && <button aria-pressed={!!s?.donnees.libelle.toLowerCase().includes("histor")} onClick={() => ecrire("a")({ ...scenarioA, instant: periode.historique!.debut.slice(0, 16) })}>Historique</button>}
              {periode?.prevision && <button aria-pressed={!!s?.donnees.libelle.toLowerCase().includes("prévision")} onClick={() => ecrire("a")({ ...scenarioA, instant: periode.prevision!.debut.slice(0, 16) })}>Prévisionnel</button>}
            </div>
            <p className="network-source-label">{s?.donnees.libelle ?? "Chargement…"}{s && ` · semaine ${s.semaine} · secours ${s.saison === "hiver" ? "hiver" : "été"}`}</p>
          </header>
          <div className="network-dossier-scroll">
            {!selection && s && <div className="network-overview">
              <div className={`network-overview-message network-status-${s.message.niveau}`}><strong>{s.message.situation}</strong><p>{s.message.probleme}</p></div>
              <dl className="network-key-figures">
                <div><dt>Indisponibles</dt><dd>{s.kpis.ouvrages_indisponibles}</dd></div>
                <div><dt>Postes coupés</dt><dd className={s.kpis.postes_sans_alimentation ? "network-danger" : ""}>{s.kpis.postes_sans_alimentation ?? "—"}</dd></div>
                <div><dt>Exposés N-1</dt><dd className={s.kpis.postes_menaces ? "network-warning" : ""}>{s.kpis.postes_menaces ?? "—"}</dd></div>
                <div><dt>Pire déficit</dt><dd>{mw(s.kpis.deficit_max_mw)}</dd></div>
              </dl>
              <p className="network-action-note">{s.message.action}</p>
            </div>}
            {selection?.type === "poste" && s?.postes.find((p) => p.nom === selection.nom)?.statut === "sans_alimentation" && <button className="network-rescue-button" onClick={() => secours(selection.nom)}>Chercher un plan de secours</button>}
            <details className="network-dossier-simulation"><summary>Simuler une indisponibilité{modifications ? ` · ${modifications}` : ""}</summary><SimulationOuvrages scenario={scenarioA} onScenario={ecrire("a")} /></details>
            {dossier}
          </div>
          <footer className="network-dossier-footer"><button onClick={comparer}>Comparer avec une autre situation <span aria-hidden="true">↗</span></button></footer>
        </aside>}
        {secoursOuvert && <div className="network-rescue-scroll"><PanneauSecours key={posteSecours} poste={posteSecours!} scenario={scenarioA} situation={A.situation} options={optionsSecours} onOptions={ecrireSecours} onFermer={fermerSecours} selection={selection} onSelection={choisir} vue={vue} onVue={setVue} fond={fond} /></div>}
        <PanneauCarte nom={compare && !secoursOuvert ? "A" : null} scenario={scenarioA} onScenario={ecrire("a")} situation={A.situation} erreur={ca.erreur || A.erreur} autre={B.situation} {...champsCarte} onSecours={secours} afficherSimulation={secoursOuvert} />
        {!secoursOuvert && scenarioB && <PanneauCarte nom="B" scenario={scenarioB} onScenario={ecrire("b")} situation={B.situation} erreur={cb.erreur || B.erreur} autre={A.situation} {...champsCarte} onFermer={fermerComparaison} />}
      </div>
      {(compare || secoursOuvert) && <details className="network-full-dossier" open={selection !== null} data-network-dossier tabIndex={-1}>
        <summary>{selection ? `Dossier · ${selection.nom}` : "Synthèse détaillée, ouvrages et contraintes"}</summary>
        {dossier}
      </details>}
      {A.situation && B.situation && !secoursOuvert && <div className="network-differences"><ComparaisonDetaillee a={A.situation} b={B.situation} onSelection={choisir} /></div>}
    </div>
  );
}
