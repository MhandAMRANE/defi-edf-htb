import { useEffect, useEffectEvent, useRef, useState } from "react";
import CarteReseau, { type Vue } from "./CarteReseau";
import { useNomsPostes } from "./noms-postes";
import DateScenario from "./DateScenario";
import Frise from "./Frise";
import { prochainInstantLecture } from "../lecture-temporelle";
import SimulationOuvrages from "./SimulationOuvrages";
import { lienExport, usePeriode, type FondCarte, type Scenario, type Selection, type Situation } from "../api";

type Props = {
  nom: "A" | "B" | null;
  scenario: Scenario; onScenario: (s: Scenario) => void;
  onInstant: (instant: string) => void; onPas: (instant: string) => void; onFinLecture: () => void;
  preparer: (scenario: Scenario, signal: AbortSignal) => Promise<void>;
  situation: Situation | null; autre: Situation | null; erreur: string;
  selection: Selection; onSelection: (s: Selection) => void;
  cadrageLigne?: { nom: string };
  posteReduit?: string | null;
  onPosteReduit?: (nom: string | null) => void;
  vue?: Vue; onVue?: (v: Vue) => void; recentrage?: number;
  differences: boolean; transits: boolean; equipements: boolean; fond: FondCarte; risques: boolean;
  onFermer?: () => void;
  onDossier?: () => void;
  onSecours?: (poste: string) => void;
  afficherSimulation?: boolean;
};

const nombre = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const ecartSigne = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1, signDisplay: "exceptZero" });

function Indicateur({ titre, valeur, autre, alerte, unite }: {
  titre: string; valeur: number | null; autre?: number | null; alerte?: string; unite?: string;
}) {
  const ecart = valeur !== null && autre != null ? Math.round((valeur - autre) * 10) / 10 : null;
  return <div className={valeur ? alerte : undefined}>
    <dt>{titre}</dt>
    <dd><b>{valeur === null ? "—" : `${nombre.format(valeur)}${unite ? ` ${unite}` : ""}`}</b></dd>
    {ecart !== null && ecart !== 0 && <dd className="network-scenario-delta">{ecartSigne.format(ecart)} vs autre date</dd>}
  </div>;
}

// La carte et ses commandes temporelles restent montées pendant la consultation du dossier.
// La comparaison utilise exactement le même panneau et le même moteur de scénario.
export default function PanneauCarte(p: Props) {
  const noms = useNomsPostes();
  const s = p.situation;
  const [lecture, setLecture] = useState(false);
  const periode = usePeriode();
  const pas = prochainInstantLecture(p.scenario.instant, periode);
  if (lecture && (p.erreur || !pas)) setLecture(false);
  const precedente = useRef(false);
  const memoriserPause = useEffectEvent(p.onFinLecture);
  useEffect(() => {
    if (precedente.current && !lecture) memoriserPause();
    precedente.current = lecture;
  }, [lecture]);
  const [simulationConsultee, setSimulationConsultee] = useState(false);
  const [derniereSituation, setDerniereSituation] = useState(s);
  if (s && s !== derniereSituation) setDerniereSituation(s);
  const situationCarte = s ?? (p.erreur ? null : derniereSituation);
  const comparable = !!s?.donnees.couvert && !!p.autre?.donnees.couvert;
  const kpisAutres = comparable ? p.autre?.kpis : undefined;
  const simulations = p.scenario.fictifs.length + p.scenario.pertes.length + p.scenario.consignations.length;

  return (
    <section className={`network-map-panel ${p.nom ? "network-map-panel-compare" : ""}`} aria-label={p.nom ? `Situation ${p.nom}` : "Carte du réseau"}>
      {p.nom && <header className="network-scenario-header">
        <div className="network-scenario-title"><span className="lettre">{p.nom}</span><div><DateScenario instant={p.scenario.instant} libelle={`Situation ${p.nom}`} afficherLibelle onEdition={() => setLecture(false)} onValider={p.onInstant} /><span>{s?.donnees.libelle ?? "Chargement…"}</span></div></div>
        {p.onFermer && <button className="lien" onClick={p.onFermer}>Fermer ×</button>}
      </header>}
      {p.nom && s && <dl className="network-scenario-summary">
        <Indicateur titre="Indisponibles" valeur={s.kpis.ouvrages_indisponibles} autre={kpisAutres?.ouvrages_indisponibles} />
        <Indicateur titre="Postes coupés" valeur={s.kpis.postes_sans_alimentation} autre={kpisAutres?.postes_sans_alimentation} alerte="network-danger" />
        <Indicateur titre="Exposés N-1" valeur={s.kpis.postes_menaces} autre={kpisAutres?.postes_menaces} alerte="network-warning" />
        {s.robustesse && <Indicateur titre="Robustesse" valeur={s.donnees.couvert ? s.robustesse.score : null} autre={comparable ? p.autre?.robustesse?.score : null} unite="/100" />}
        <Indicateur titre="Pire déficit" valeur={s.kpis.deficit_max_mw} autre={kpisAutres?.deficit_max_mw} alerte="network-danger" unite="MW" />
      </dl>}
      {(p.nom || p.afficherSimulation) && <details className="network-panel-simulation" onToggle={e => { if (e.currentTarget.open) setSimulationConsultee(true); }}><summary>Simulation {p.nom}{simulations > 0 ? ` · ${simulations} modification(s)` : " · ajouter un ouvrage"}</summary>{simulationConsultee && <SimulationOuvrages scenario={p.scenario} onScenario={p.onScenario} />}</details>}
      {p.nom && s && <details className="network-scenario-explanation"><summary>Lecture de la situation</summary><p>{s.message.probleme}</p><p>{s.message.action}</p></details>}
      {p.erreur && <div className="erreur" role="alert">{p.erreur}</div>}
      {!situationCarte && !p.erreur && <p className="network-loading" role="status">Chargement de la situation…</p>}
      {situationCarte && <div className="network-map-surface" aria-busy={!s}>
          <CarteReseau actualisation={!s} posteReduit={p.posteReduit} onPosteReduit={p.onPosteReduit} cadrageLigne={p.cadrageLigne} situation={situationCarte} scenario={p.scenario} onScenario={s ? p.onScenario : undefined} autre={p.differences && comparable ? p.autre : null} selection={p.selection} onSelection={p.onSelection}
            transits={p.transits} afficherEquipements={p.equipements} afficherFond={p.fond} afficherRisques={p.risques} vue={p.vue} onVue={p.onVue} recentrage={p.recentrage} hauteur={p.nom ? "auto" : "100%"} onDossier={p.onDossier} onSecours={p.onSecours} />
          {!s && <p className="network-map-refresh" role="status">Actualisation du réseau…</p>}
        </div>}
        {s && <div className="network-map-info">
          <p className={`network-map-status network-status-${s.message.niveau}`}><span aria-hidden="true" />{s.donnees.couvert ? s.message.situation : "Date hors couverture des données"}</p>
          {s.avertissements.length > 0 && <details className="network-data-warning"><summary>Limites des données ({s.avertissements.length})</summary><ul>{s.avertissements.map((avertissement, i) => <li key={i}>{avertissement}</li>)}</ul></details>}
        </div>}
        <div className="network-time-console">
          <Frise afficherDate={!p.nom} scenario={p.scenario} attendre={!s} periode={periode} pas={pas}
            lecture={lecture} onLecture={setLecture} onInstant={p.onInstant} onPas={p.onPas} preparer={p.preparer} />
          {(p.scenario.restitues?.length ?? 0) > 0 && <p className="restitues">Plan appliqué : {p.scenario.restitues!.map(noms.texte).join(", ")} <button className="lien" onClick={() => p.onScenario({ ...p.scenario, restitues: [] })}>Annuler les restitutions</button></p>}
          {s && <div className="network-map-footer">
            <details className="network-quick-exports"><summary>Exporter cette situation</summary><div className="exports">
              <a href={lienExport("/rapport", p.scenario)} target="_blank" rel="noreferrer">Rapport HTML / impression PDF</a>
              <a href={lienExport("/rapport", p.scenario, { format: "docx" })}>Word</a>
              <a href={lienExport("/export/carte", p.scenario)}>Carte SVG</a>
              <a href={lienExport("/export/carte", p.scenario, { format: "png" })}>Carte PNG</a>
              <a href={lienExport("/export/etat", { ...p.scenario, fictifs: [], pertes: [], consignations: [], restitues: [] })}>État de référence CSV</a>
            </div></details>
          </div>}
        </div>
    </section>
  );
}
