// Un « panneau » = un scénario affiché : la date et la barre du temps, la simulation, les 4 indicateurs,
// la phrase de synthèse et la carte. En comparaison, il y en a deux côte à côte (A et B).
// Lecture en pyramide inversée : les chiffres clés en haut, la carte au milieu, le détail sous les cartes.
import CarteReseau, { Legende, type Vue } from "./CarteReseau";
import Constats from "./Constats";
import Frise from "./Frise";
import SimulationOuvrages from "./SimulationOuvrages";
import { C, lienExport, parametres, useChargement, type FondCarte, type Grandeurs, type Scenario, type Selection, type Situation } from "../api";
import LegendeModes from "./ModesCarte";
import { filtreActif, type FiltrePostes, type ModeLignes, type ModePostes } from "../modes";

// Un indicateur : gris quand tout va bien, coloré seulement s'il signale un problème.
// En comparaison, l'écart avec l'autre scénario est affiché à côté.
function Kpi({ titre, valeur, autre, alerte, unite = "" }: { titre: string; valeur: number | null; autre?: number | null; alerte?: string; unite?: string }) {
  const ecart = valeur !== null && autre != null ? Math.round((valeur - autre) * 10) / 10 : null;
  const couleur = alerte && valeur !== null && valeur > 0 ? alerte : undefined;
  return (
    <div className="kpi" style={couleur ? { borderColor: couleur } : undefined}>
      <span>{titre}</span>
      <strong style={couleur ? { color: couleur } : undefined}>
        {valeur === null ? "—" : `${valeur.toLocaleString("fr-FR")}${unite}`}
      </strong>
      {ecart !== null && <small>{ecart === 0 ? "= autre date" : `${ecart > 0 ? "+" : ""}${ecart.toLocaleString("fr-FR")} vs autre date`}</small>}
    </div>
  );
}

type Props = {
  nom: "A" | "B" | null;                 // null quand il n'y a qu'une carte
  scenario: Scenario; onScenario: (s: Scenario) => void;
  situation: Situation | null; autre: Situation | null; erreur: string;
  selection: Selection; onSelection: (s: Selection) => void;
  vue?: Vue; onVue?: (v: Vue) => void;
  differences: boolean; transits: boolean; equipements: boolean; fond: FondCarte; risques: boolean;
  modeLignes: ModeLignes; modePostes: ModePostes; filtre: FiltrePostes;
  onFermer?: () => void;
  onComparer?: (s: Scenario) => void;  // constat de réunion : comparer la date regardée avec celle du constat
  onSecours?: (poste: string) => void;  // ouvre le panneau « Plan de secours » pour un poste coupé (clic sur un point rouge)
};

export default function PanneauCarte(p: Props) {
  const s = p.situation;
  const comparable = !!s?.donnees.couvert && !!p.autre?.donnees.couvert;
  const k = s?.kpis, ka = p.autre?.kpis;
  // grandeurs électriques : chargées seulement si un mode autre que « État » ou un filtre de postes est choisi
  const besoin = (p.modeLignes !== "etat" && p.modeLignes !== "mesure") || p.modePostes !== "etat" || filtreActif(p.filtre);
  const g = useChargement<Grandeurs>("/grandeurs", besoin && s?.donnees.couvert ? parametres(p.scenario) : null);
  const couleurMessage = s ? { vert: C.gris, orange: C.orange, rouge: C.rouge }[s.message.niveau] : C.gris;

  return (
    <section className="panneau">
      <div className="panneau-titre">
        {p.nom && <span className="lettre">{p.nom}</span>}
        <span className="periode">{s?.donnees.libelle ?? "…"}{s && <> · semaine {s.semaine} · limites de reprise {s.saison === "hiver" ? "hiver" : "été"}</>}</span>
        {p.onFermer && <button className="lien" onClick={p.onFermer}>Fermer la comparaison ×</button>}
      </div>

      <Frise scenario={p.scenario} attendre={!s} onInstant={(instant) => p.onScenario({ ...p.scenario, instant })}
        onVoir={p.onScenario} onComparer={p.onComparer} />
      <SimulationOuvrages scenario={p.scenario} onScenario={p.onScenario} />

      {p.erreur && <div className="erreur" role="alert">{p.erreur}</div>}
      {!s && !p.erreur && <p className="discret" role="status">Chargement de la situation…</p>}
      {s && k && (
        <>
          {s.avertissements?.length > 0 && (
            <div className="avertissements" role="status"><strong>Limites des données</strong><ul>{s.avertissements.map((avertissement, i) => <li key={i}>{avertissement}</li>)}</ul></div>
          )}
          <div className="kpis">
            <Kpi titre="Ouvrages indisponibles" valeur={k.ouvrages_indisponibles} autre={ka?.ouvrages_indisponibles} />
            <Kpi titre="Postes sans alimentation" valeur={k.postes_sans_alimentation} autre={ka?.postes_sans_alimentation} alerte={C.rouge} />
            <Kpi titre="Postes nouvellement exposés (N-1)" valeur={k.postes_menaces} autre={ka?.postes_menaces} alerte={C.orange} />
            <Kpi titre="Pire déficit de secours" valeur={k.deficit_max_mw} autre={ka?.deficit_max_mw} alerte={C.rouge} unite=" MW" />
          </div>
          <div className="message" style={{ borderColor: couleurMessage }}>
            <p>{s.message.situation}</p>
            <p><b>Problème.</b> {s.message.probleme}</p>
            <p className="discret"><b>Action.</b> {s.message.action}</p>
            {p.onSecours && s.coupes.length > 0 && (
              <p className="discret">Cliquez sur un poste rouge pour chercher comment le réalimenter.</p>
            )}
          </div>
          <Constats scenario={p.scenario} situation={s} onComparer={p.onComparer} />
          {(p.scenario.restitues?.length ?? 0) > 0 && (
            <p className="restitues">Plan de secours appliqué — restitué{p.scenario.restitues!.length > 1 ? "s" : ""} : {p.scenario.restitues!.map((i) => (i.startsWith("L:") ? `Ligne ${i.slice(2)}` : i)).join(", ")}{" "}
              <button className="lien" onClick={() => p.onScenario({ ...p.scenario, restitues: [] })}>Annuler</button></p>
          )}
          <p className="discret">Cliquez sur un poste ou une ligne pour afficher ses informations et son détail.</p>
          <CarteReseau situation={s} autre={p.differences && comparable ? p.autre : null} selection={p.selection} onSelection={p.onSelection}
            transits={p.transits} afficherEquipements={p.equipements} afficherFond={p.fond} afficherRisques={p.risques} vue={p.vue} onVue={p.onVue} hauteur={p.nom ? 540 : 600} onSecours={p.onSecours}
            modeLignes={p.modeLignes} modePostes={p.modePostes} filtre={p.filtre} grandeurs={g.donnees} />
          {besoin && g.chargement && <p className="discret" role="status">Calcul des grandeurs électriques…</p>}
          {besoin && g.erreur && <div className="erreur" role="alert">{g.erreur}</div>}
          {besoin && !s.donnees.couvert && <p className="discret">Date hors couverture : les grandeurs électriques ne peuvent pas être calculées.</p>}
          <div className="sous-carte">
            <div>
              <Legende comparaison={p.differences && comparable} couvert={s.donnees.couvert} />
              <LegendeModes lignes={p.modeLignes} postes={p.modePostes} filtre={p.filtre} grandeurs={g.donnees} />
            </div>
            <div className="exports">
              Exporter :
              <a href={lienExport("/rapport", p.scenario)} target="_blank" rel="noreferrer">Rapport (HTML / PDF)</a>
              <a href={lienExport("/rapport", p.scenario, { format: "docx" })}>Word</a>
              <a href={lienExport("/export/carte", p.scenario)}>Carte SVG</a>
              <a href={lienExport("/export/carte", p.scenario, { format: "png" })}>Carte PNG</a>
              <a href={lienExport("/export/etat", { ...p.scenario, fictifs: [], pertes: [], consignations: [] })}>État de référence CSV</a>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
