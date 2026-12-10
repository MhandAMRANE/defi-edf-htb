// Un « panneau » = un scénario affiché : la date et la barre du temps, la simulation, les 4 indicateurs,
// la phrase de synthèse et la carte. En comparaison, il y en a deux côte à côte (A et B).
// Lecture en pyramide inversée : les chiffres clés en haut, la carte au milieu, le détail sous les cartes.
import { useEffect, useState } from "react";
import CarteReseau, { Legende, type Vue } from "./CarteReseau";
import Frise from "./Frise";
import { C, get, lienExport, type Scenario, type Selection, type Situation } from "../api";

export type Ouvrage = { id: string; type: string; libelle: string; poste: string | null; ligne: string | null };
let ouvragesEnCache: Promise<Ouvrage[]> | null = null;
export function useOuvrages(): Ouvrage[] {
  const [liste, setListe] = useState<Ouvrage[]>([]);
  useEffect(() => { (ouvragesEnCache ??= get<Ouvrage[]>("/ouvrages")).then(setListe).catch(() => {}); }, []);
  return liste;
}

// Un indicateur : gris quand tout va bien, coloré seulement s'il signale un problème.
// En comparaison, l'écart avec l'autre scénario est affiché à côté.
function Kpi({ titre, valeur, autre, alerte, unite = "" }: { titre: string; valeur: number; autre?: number; alerte?: string; unite?: string }) {
  const ecart = autre === undefined ? 0 : Math.round((valeur - autre) * 10) / 10;
  const couleur = alerte && valeur > 0 ? alerte : undefined;
  return (
    <div className="kpi" style={couleur ? { borderColor: couleur } : undefined}>
      <span>{titre}</span>
      <strong style={couleur ? { color: couleur } : undefined}>
        {couleur && "⚠ "}{valeur.toLocaleString("fr-FR")}{unite}
      </strong>
      {autre !== undefined && <small>{ecart === 0 ? "= autre date" : `${ecart > 0 ? "+" : ""}${ecart.toLocaleString("fr-FR")} vs autre date`}</small>}
    </div>
  );
}

// Ajouter une consignation fictive ou simuler la perte d'un ouvrage
function Simulation({ scenario, onScenario }: { scenario: Scenario; onScenario: (s: Scenario) => void }) {
  const ouvrages = useOuvrages();
  const [saisie, setSaisie] = useState("");
  const libelle = (id: string) => ouvrages.find((o) => o.id === id)?.libelle ?? id;
  const trouve = ouvrages.find((o) => o.libelle === saisie || o.id === saisie);
  const ajouter = (champ: "fictifs" | "pertes") => {
    if (!trouve) return;
    onScenario({ ...scenario, [champ]: [...new Set([...scenario[champ], trouve.id])] });
    setSaisie("");
  };
  const retirer = (champ: "fictifs" | "pertes", id: string) => onScenario({ ...scenario, [champ]: scenario[champ].filter((x) => x !== id) });

  return (
    <div className="simulation">
      <div className="ajout">
        <input list="liste-ouvrages" placeholder="Ligne, disjoncteur, jeu de barres, transformateur…" value={saisie}
          onChange={(e) => setSaisie(e.target.value)} />
        <datalist id="liste-ouvrages">{ouvrages.map((o) => <option key={o.id} value={o.libelle} />)}</datalist>
        <button disabled={!trouve} onClick={() => ajouter("fictifs")} title="Mettre l'ouvrage hors service pour travaux (fictif)">Consigner</button>
        <button disabled={!trouve} onClick={() => ajouter("pertes")} title="Simuler une panne de cet ouvrage">Simuler une perte</button>
      </div>
      {(scenario.fictifs.length > 0 || scenario.pertes.length > 0) && (
        <div className="puces">
          {scenario.fictifs.map((id) => (
            <span key={id} className="puce fictif">Consigné (fictif) : {libelle(id)}
              <button onClick={() => retirer("fictifs", id)} aria-label="Retirer">×</button></span>
          ))}
          {scenario.pertes.map((id) => (
            <span key={id} className="puce perte">Perte simulée : {libelle(id)}
              <button onClick={() => retirer("pertes", id)} aria-label="Retirer">×</button></span>
          ))}
          <button className="lien" onClick={() => onScenario({ ...scenario, fictifs: [], pertes: [] })}>Tout retirer</button>
        </div>
      )}
    </div>
  );
}

type Props = {
  nom: "A" | "B" | null;                 // null quand il n'y a qu'une carte
  scenario: Scenario; onScenario: (s: Scenario) => void;
  situation: Situation | null; autre: Situation | null; erreur: string;
  selection: Selection; onSelection: (s: Selection) => void;
  vue?: Vue; onVue?: (v: Vue) => void;
  differences: boolean; transits: boolean;
  onFermer?: () => void;
};

export default function PanneauCarte(p: Props) {
  const s = p.situation;
  const k = s?.kpis, ka = p.autre?.kpis;
  const couleurMessage = s ? { vert: C.gris, orange: C.orange, rouge: C.rouge }[s.message.niveau] : C.gris;

  return (
    <section className="panneau">
      <div className="panneau-titre">
        {p.nom && <span className="lettre">{p.nom}</span>}
        <span className="periode">{s?.donnees.libelle ?? "…"}{s && <> · semaine {s.semaine} · limites de reprise {s.saison === "hiver" ? "hiver" : "été"}</>}</span>
        {p.onFermer && <button className="lien" onClick={p.onFermer}>Fermer la comparaison ×</button>}
      </div>

      <Frise scenario={p.scenario} onInstant={(instant) => p.onScenario({ ...p.scenario, instant })} />
      <Simulation scenario={p.scenario} onScenario={p.onScenario} />

      {p.erreur && <div className="erreur">{p.erreur}</div>}
      {s && k && (
        <>
          <div className="kpis">
            <Kpi titre="Ouvrages indisponibles" valeur={k.ouvrages_indisponibles} autre={ka?.ouvrages_indisponibles} />
            <Kpi titre="Postes sans alimentation" valeur={k.postes_sans_alimentation} autre={ka?.postes_sans_alimentation} alerte={C.rouge} />
            <Kpi titre="Postes menacés (N-1)" valeur={k.postes_menaces} autre={ka?.postes_menaces} alerte={C.orange} />
            <Kpi titre="Pire déficit de secours" valeur={k.deficit_max_mw} autre={ka?.deficit_max_mw} alerte={C.rouge} unite=" MW" />
          </div>
          <div className="message" style={{ borderColor: couleurMessage }}>
            <p><b>Problème.</b> {s.message.probleme}</p>
            <p className="discret"><b>Action.</b> {s.message.action}</p>
          </div>
          <CarteReseau situation={s} autre={p.differences ? p.autre : null} selection={p.selection} onSelection={p.onSelection}
            transits={p.transits} vue={p.vue} onVue={p.onVue} hauteur={p.nom ? 540 : 600} />
          <div className="sous-carte">
            <Legende comparaison={p.differences && !!p.autre} />
            <div className="exports">
              Exporter :
              <a href={lienExport("/rapport", p.scenario)} target="_blank" rel="noreferrer">Rapport (HTML / PDF)</a>
              <a href={lienExport("/rapport", p.scenario, { format: "docx" })}>Word</a>
              <a href={lienExport("/export/carte", p.scenario)}>Carte SVG</a>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
