// L'écran principal. Une carte du réseau à une date ; le bouton « + Comparer » fait venir une 2e carte
// (la 1re se décale à gauche), avec sa propre date et sa propre simulation. Les différences ressortent
// sur chaque carte (ce qui est identique est estompé). Sous les cartes : le détail de ce qui est cliqué.
//
// Tout l'état est dans l'adresse de la page (a, fa, pa, b, fb, pb, sel) : on peut la copier, la partager,
// revenir en arrière avec le navigateur.
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import PanneauCarte from "../composants/PanneauCarte";
import Details, { type Colonne } from "../composants/Details";
import { type Vue } from "../composants/CarteReseau";
import { instantParDefaut, invaliderPeriode, usePeriodeEtat, useSituation, type Scenario, type Selection } from "../api";

const liste = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);

export default function EspaceReseau() {
  const [url, setUrl] = useSearchParams();
  const { periode, erreur: erreurPeriode } = usePeriodeEtat();
  const [vue, setVue] = useState<Vue>({ centre: [42.15, 9.1], zoom: 7.75 });
  const [differences, setDifferences] = useState(true);
  const [transits, setTransits] = useState(false);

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

  const scenarioA: Scenario | null = instantA ? { instant: instantA, fictifs: liste(url.get("fa")), pertes: liste(url.get("pa")) } : null;
  const scenarioB: Scenario | null = url.get("b") ? { instant: url.get("b")!, fictifs: liste(url.get("fb")), pertes: liste(url.get("pb")) } : null;
  const ecrire = (cote: "a" | "b") => (s: Scenario) =>
    majUrl({ [cote]: s.instant, [`f${cote}`]: s.fictifs.join(",") || null, [`p${cote}`]: s.pertes.join(",") || null });

  const sel = url.get("sel");
  const selection: Selection = sel && /^(poste|ligne):.+/.test(sel) ? { type: sel.startsWith("poste:") ? "poste" : "ligne", nom: sel.split(":").slice(1).join(":") } : null;
  const choisir = (s: Selection) => majUrl({ sel: s ? `${s.type}:${s.nom}` : null });

  const A = useSituation(scenarioA);
  const B = useSituation(scenarioB);

  // « + Comparer » : la 2e carte part de la même situation, une semaine plus tard
  function comparer() {
    if (!scenarioA) return;
    const d = new Date(scenarioA.instant);
    d.setDate(d.getDate() + 7);
    const b = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}${scenarioA.instant.slice(10)}`;
    majUrl({ b, fb: url.get("fa"), pb: url.get("pa") });
  }

  if (!scenarioA) return erreurPeriode ? (
    <div className="erreur" role="alert">{erreurPeriode} <button onClick={invaliderPeriode}>Réessayer</button></div>
  ) : <p className="discret" role="status">Chargement des données…</p>;
  const compare = scenarioB !== null;
  const colonnes: Colonne[] = [{ nom: compare ? "A" : null, scenario: scenarioA, situation: A.situation, erreur: A.erreur, onScenario: ecrire("a") }];
  if (scenarioB) colonnes.push({ nom: "B", scenario: scenarioB, situation: B.situation, erreur: B.erreur, onScenario: ecrire("b") });

  return (
    <>
      <div className="options">
        <label><input type="checkbox" checked={transits} onChange={(e) => setTransits(e.target.checked)} /> Épaisseur des lignes selon le transit (historique)</label>
        {compare && <label><input type="checkbox" checked={differences} onChange={(e) => setDifferences(e.target.checked)} /> Estomper ce qui ne change pas</label>}
      </div>
      <div className={compare ? "cartes deux" : "cartes"}>
        <PanneauCarte nom={compare ? "A" : null} scenario={scenarioA} onScenario={ecrire("a")} situation={A.situation} erreur={A.erreur}
          autre={B.situation} selection={selection} onSelection={choisir} vue={compare ? vue : undefined} onVue={setVue}
          differences={differences} transits={transits} />
        {scenarioB ? (
          <PanneauCarte nom="B" scenario={scenarioB} onScenario={ecrire("b")} situation={B.situation} erreur={B.erreur}
            autre={A.situation} selection={selection} onSelection={choisir} vue={vue} onVue={setVue}
            differences={differences} transits={transits} onFermer={() => majUrl({ b: null, fb: null, pb: null })} />
        ) : (
          <button className="ajout-comparaison" onClick={comparer}>
            <span>+</span>Comparer avec une autre date ou une autre simulation
          </button>
        )}
      </div>
      <Details colonnes={colonnes} selection={selection} onSelection={choisir} />
    </>
  );
}
