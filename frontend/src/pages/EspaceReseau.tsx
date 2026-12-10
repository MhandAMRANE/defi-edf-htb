// L'écran principal. Une carte du réseau à une date ; le bouton « + Comparer » fait venir une 2e carte
// (la 1re se décale à gauche), avec sa propre date et sa propre simulation. Les différences ressortent
// sur chaque carte (ce qui est identique est estompé). Sous les cartes : le détail de ce qui est cliqué.
//
// Les dates, simulations et la sélection sont dans l'adresse de la page : on peut la copier, la partager,
// revenir en arrière avec le navigateur.
import { FILTRE_VIDE, MODES_LIGNES, MODES_POSTES, filtreActif, type FiltrePostes, type ModeLignes, type ModePostes } from "../modes";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import PanneauCarte from "../composants/PanneauCarte";
import Details, { type Colonne } from "../composants/Details";
import ComparaisonDetaillee from "../composants/ComparaisonDetaillee";
import PanneauSecours from "../composants/PanneauSecours";
import { type Vue } from "../composants/CarteReseau";
import { FONDS, type FondCarte, decaler, instantParDefaut, invaliderPeriode, usePeriodeEtat, useSituation, type ConsignationDatee, type OptionsSecours, type Scenario, type Selection } from "../api";

const liste = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);
function plages(v: string | null): { liste: ConsignationDatee[]; erreur: string } {
  if (!v) return { liste: [], erreur: "" };
  try {
    const valeurs = JSON.parse(v);
    if (!Array.isArray(valeurs) || valeurs.some((c) => !c || typeof c.id !== "string" || typeof c.debut !== "string" || typeof c.fin !== "string")) throw new Error();
    return { liste: valeurs.map(({ id, debut, fin }) => ({ id, debut, fin })), erreur: "" };
  } catch { return { liste: [], erreur: "Le lien contient une liste de consignations datées invalide." }; }
}

export default function EspaceReseau() {
  const [url, setUrl] = useSearchParams();
  const { periode, erreur: erreurPeriode } = usePeriodeEtat();
  const [vue, setVue] = useState<Vue>({ centre: [42.15, 9.1], zoom: 7.75 });
  const [differences, setDifferences] = useState(true);
  const transits = false;   // épaisseur selon le transit mesuré : désormais un mode des lignes
  const [equipements, setEquipements] = useState(false);
  // fond de carte : mémorisé dans le navigateur ; par défaut le contour local (lisible et sans connexion)
  const [fond, setFondEtat] = useState<FondCarte>(() => {
    const f = localStorage.getItem("fond-carte");
    return FONDS.some((x) => x.valeur === f) ? (f as FondCarte) : "contour";
  });
  const setFond = (f: FondCarte) => { setFondEtat(f); localStorage.setItem("fond-carte", f); };
  const [risques, setRisques] = useState(true);
  // Modes d'affichage : la carte s'ouvre toujours sur l'état du réseau (consignations, N-1)
  const [modeLignes, setModeLignes] = useState<ModeLignes>("etat");
  const [modePostes, setModePostes] = useState<ModePostes>("etat");
  const [filtre, setFiltre] = useState<FiltrePostes>(FILTRE_VIDE);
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

  const ca = plages(url.get("ca")), cb = plages(url.get("cb"));
  const scenarioA: Scenario | null = instantA ? { instant: instantA, fictifs: liste(url.get("fa")), pertes: liste(url.get("pa")), consignations: ca.liste, restitues: liste(url.get("ra")) } : null;
  const scenarioB: Scenario | null = url.get("b") ? { instant: url.get("b")!, fictifs: liste(url.get("fb")), pertes: liste(url.get("pb")), consignations: cb.liste, restitues: liste(url.get("rb")) } : null;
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

  const A = useSituation(ca.erreur ? null : scenarioA);
  const B = useSituation(cb.erreur ? null : scenarioB);

  useEffect(() => {
    const id = url.get("ligne_id");
    const ligne = id && A.situation?.lignes.find((l) => String(l.id) === id);
    if (ligne) majUrl({ sel: `ligne:${ligne.nom}`, ligne_id: null });
    if (url.get("comparer") && instantA && !url.get("b")) majUrl({ b: decaler(instantA, 24), comparer: null });
  }, [A.situation, instantA, url]); // eslint-disable-line react-hooks/exhaustive-deps

  // « + Comparer » : la 2e carte part de la même situation, une semaine plus tard
  function comparer() {
    if (!scenarioA) return;
    const d = new Date(scenarioA.instant);
    d.setDate(d.getDate() + 7);
    const b = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}${scenarioA.instant.slice(10)}`;
    majUrl({ b, fb: url.get("fa"), pb: url.get("pa"), cb: url.get("ca"), rb: url.get("ra"), secours: null });
  }

  if (!scenarioA) return erreurPeriode ? (
    <div className="erreur" role="alert">{erreurPeriode} <button onClick={invaliderPeriode}>Réessayer</button></div>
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

  return (
    <>
      <form className="recherche-ouvrage" onSubmit={(e) => { e.preventDefault(); if (resultat) { choisir(resultat.selection); setRecherche(""); } }}>
        <label htmlFor="recherche-ouvrage">Rechercher un ouvrage</label>
        <input id="recherche-ouvrage" list="ouvrages-recherche" placeholder="Poste, ligne ou équipement…" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
        <datalist id="ouvrages-recherche">{candidats.map((c) => <option key={`${c.selection.type}:${c.selection.nom}`} value={c.label} />)}</datalist>
        <button disabled={!resultat}>Consulter</button>
      </form>
      <div className="options">
        <label><input type="checkbox" checked={equipements} onChange={(e) => setEquipements(e.target.checked)} /> Équipements</label>
        <label>Fond de carte{" "}
          <select value={fond} onChange={(e) => setFond(e.target.value as FondCarte)}>
            {FONDS.map((f) => <option key={f.valeur} value={f.valeur}>{f.libelle}</option>)}
          </select>
        </label>
        <label><input type="checkbox" checked={risques} onChange={(e) => setRisques(e.target.checked)} /> Alertes N-1</label>
        {compare && <label><input type="checkbox" checked={differences} onChange={(e) => setDifferences(e.target.checked)} /> Estomper ce qui ne change pas</label>}
      </div>
      <fieldset className="modes-carte">
        <legend>Afficher sur la carte</legend>
        <label>Lignes{" "}
          <select value={modeLignes} onChange={(e) => setModeLignes(e.target.value as ModeLignes)}>
            {MODES_LIGNES.map((m) => <option key={m.valeur} value={m.valeur}>{m.libelle}</option>)}
          </select>
        </label>
        <label>Postes{" "}
          <select value={modePostes} onChange={(e) => setModePostes(e.target.value as ModePostes)}>
            {MODES_POSTES.map((m) => <option key={m.valeur} value={m.valeur}>{m.libelle}</option>)}
          </select>
        </label>
        <span className="modes-filtre">Ne montrer que les postes :
          <label><input type="checkbox" checked={filtre.producteurs} onChange={(e) => setFiltre({ ...filtre, producteurs: e.target.checked })} /> producteurs</label>
          <label><input type="checkbox" checked={filtre.couplage} onChange={(e) => setFiltre({ ...filtre, couplage: e.target.checked })} /> à plusieurs jeux de barres</label>
          <label><input type="checkbox" checked={filtre.transfos3} onChange={(e) => setFiltre({ ...filtre, transfos3: e.target.checked })} /> à 3 transformateurs ou plus</label>
        </span>
        {(modeLignes !== "etat" || modePostes !== "etat" || filtreActif(filtre)) && (
          <button type="button" className="lien" onClick={() => { setModeLignes("etat"); setModePostes("etat"); setFiltre(FILTRE_VIDE); }}>Revenir à l'état du réseau</button>
        )}
      </fieldset>
      <p className="discret">N-1 : évaluer la tenue du réseau après la perte d’un ouvrage supplémentaire. Les mesures de transit ne sont pas recalculées en simulation.</p>
      {scenarioB && <div className="raccourcis-comparaison">Comparer A avec : <button onClick={() => ecrire("b")({ ...scenarioB, instant: decaler(scenarioA.instant, 24) })}>A + 1 jour</button> <button onClick={() => ecrire("b")({ ...scenarioB, instant: decaler(scenarioA.instant, 168) })}>A + 1 semaine</button> <button onClick={() => ecrire("b")({ ...scenarioB, instant: decaler(scenarioA.instant, -8760) })}>A − 1 an</button></div>}
      <div className={secoursOuvert ? "cartes secours" : compare ? "cartes deux" : "cartes"}>
        {secoursOuvert && (
          <PanneauSecours key={posteSecours} poste={posteSecours!} scenario={scenarioA} situation={A.situation} options={optionsSecours} onOptions={ecrireSecours}
            onFermer={fermerSecours} selection={selection} onSelection={choisir} vue={vue} onVue={setVue} fond={fond} />
        )}
        <PanneauCarte nom={compare ? "A" : null} scenario={scenarioA} onScenario={ecrire("a")} situation={A.situation} erreur={ca.erreur || A.erreur}
          autre={B.situation} selection={selection} onSelection={choisir} vue={compare || secoursOuvert ? vue : undefined} onVue={setVue}
          differences={differences} transits={transits} equipements={equipements} fond={fond} risques={risques} modeLignes={modeLignes} modePostes={modePostes} filtre={filtre}
          onSecours={(poste) => majUrl({ secours: poste, sc: null, b: null, fb: null, pb: null, cb: null, rb: null })}
          onComparer={(s) => majUrl({ b: s.instant, fb: s.fictifs.join(",") || null, pb: s.pertes.join(",") || null,
            cb: s.consignations.length ? JSON.stringify(s.consignations) : null, rb: s.restitues?.join(",") || null, secours: null })} />
        {secoursOuvert ? null : scenarioB ? (
          <PanneauCarte nom="B" scenario={scenarioB} onScenario={ecrire("b")} situation={B.situation} erreur={cb.erreur || B.erreur}
            autre={A.situation} selection={selection} onSelection={choisir} vue={vue} onVue={setVue}
            differences={differences} transits={transits} equipements={equipements} fond={fond} risques={risques} modeLignes={modeLignes} modePostes={modePostes} filtre={filtre} onFermer={() => majUrl({ b: null, fb: null, pb: null, cb: null, rb: null })} />
        ) : (
          <button className="ajout-comparaison" onClick={comparer}>
            <span>+</span>Comparer avec une autre date ou une autre simulation
          </button>
        )}
      </div>
      {A.situation && B.situation && <ComparaisonDetaillee a={A.situation} b={B.situation} onSelection={choisir} />}
      <Details colonnes={colonnes} selection={selection} onSelection={choisir} historiqueInitial={url.get("historique") === "1"} />
    </>
  );
}
