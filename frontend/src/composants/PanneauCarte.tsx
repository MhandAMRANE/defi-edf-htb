import type { TypeCarteComparaison } from "../cartographie-comparaison";
import ConfigurationReseau from "./ConfigurationReseau";
import { useCallback, useEffect, useEffectEvent, useId, useRef, useState, type MouseEvent } from "react";
import { Link, useLocation, useOutletContext } from "react-router-dom";
import { destinationRapport } from "../rapport-contexte";
import type { AdresseLecture } from "../reseau/useAdresseLecture";
import CarteReseau, { type Vue } from "./CarteReseau";
import { useNomsPostes } from "./noms-postes";
import DateScenario from "./DateScenario";
import IndicateurDossier from "./IndicateurDossier";
import PeriodesReseau from "./PeriodesReseau";
import Frise from "./Frise";
import { filtreActif, FILTRE_VIDE, type FiltrePostes, type ModeLignes, type ModePostes } from "../modes";
import { prochainInstantLecture } from "../lecture-temporelle";
import SimulationOuvrages from "./SimulationOuvrages";
import ZoneChargementStable from "./ZoneChargementStable";
import { C, parametres, useChargement, usePeriode, type Grandeurs, type FondCarte, type Scenario, type Selection, type Situation } from "../api";
import "../relecture.css";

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
  differences: boolean; transits: boolean; equipements: boolean; fond: FondCarte; risques: boolean; meteo?: boolean;
  modeLignes?: ModeLignes; modePostes?: ModePostes; filtre?: FiltrePostes;   // modes d'affichage (défaut : état)
  typeCarte?: TypeCarteComparaison;
  onTypeCarte?: (type: TypeCarteComparaison) => void;
  onFermer?: () => void;
  onComparer?: (s: Scenario) => void;  // constat de réunion : comparer la date regardée avec celle du constat
  onDossier?: () => void;
  onPourquoi?: () => void;   // ouvre l'analyse causale (« Pourquoi ? »)
  onSecours?: (poste: string) => void;
  afficherSimulation?: boolean;
  actionsLaterales?: boolean;
  pauseLecture?: number;
  relectureExterne?: { ouverte: boolean; onChanger: (ouverte: boolean) => void; retour: () => void; id: string };
};

const nombre = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const ecartSigne = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1, signDisplay: "exceptZero" });

function Indicateur({ titre, icone, valeur, autre, couleur, unite = "" }: {
  titre: string; icone: string; valeur: number | null; autre?: number | null; couleur?: string; unite?: string;
}) {
  const ecart = valeur !== null && autre != null ? Math.round((valeur - autre) * 10) / 10 : null;
  const valeurAffichee = valeur === null ? "—" : nombre.format(valeur) + unite;
  const delta = ecart !== null && ecart !== 0 ? `${ecartSigne.format(ecart)} vs autre date` : "";
  return <IndicateurDossier titre={titre} icone={icone} couleur={valeur ? couleur : undefined} valeur={<>
    {valeurAffichee}
    <small className="network-scenario-delta" aria-hidden={!delta || undefined}>{delta || "\u00a0"}</small>
  </>} />;
}

// La carte et ses commandes temporelles restent montées pendant la consultation du dossier.
// La comparaison utilise exactement le même panneau et le même moteur de scénario.
export default function PanneauCarte(p: Props) {
  const noms = useNomsPostes();
  const adresse = useOutletContext<AdresseLecture>();
  const { pathname } = useLocation();
  const s = p.situation;
  // Une action métier invalide immédiatement la lecture, y compris un pas préchargé.
  const pauseLecture = p.pauseLecture ?? 0;
  const [lectureDemandee, setLectureDemandee] = useState({ active: false, pause: pauseLecture });
  const lecture = lectureDemandee.active && lectureDemandee.pause === pauseLecture;
  const setLecture = useCallback((active: boolean) => setLectureDemandee({ active, pause: pauseLecture }), [pauseLecture]);
  const [relectureLocale, setRelectureLocale] = useState(false);
  const relectureOuverte = p.relectureExterne?.ouverte ?? relectureLocale;
  const changerRelecture = (ouverte: boolean) => p.relectureExterne ? p.relectureExterne.onChanger(ouverte) : setRelectureLocale(ouverte);
  const idLocalRelecture = useId();
  const relectureId = p.relectureExterne?.id ?? idLocalRelecture;
  const boutonRelecture = useRef<HTMLButtonElement>(null);
  const panneauRelecture = useRef<HTMLElement>(null);
  const periode = usePeriode();
  const pas = prochainInstantLecture(p.scenario.instant, periode);
  if (lecture && (p.erreur || !pas)) setLecture(false);
  const precedente = useRef(false);
  const memoriserPause = useEffectEvent(p.onFinLecture);
  useEffect(() => {
    if (precedente.current && !lecture) memoriserPause();
    precedente.current = lecture;
  }, [lecture]);
  useEffect(() => {
    if (relectureOuverte || !lecture) return;
    const animation = requestAnimationFrame(() => setLecture(false));
    return () => cancelAnimationFrame(animation);
  }, [relectureOuverte, lecture, setLecture]);
  const [simulationConsultee, setSimulationConsultee] = useState(false);
  const [derniereSituation, setDerniereSituation] = useState(s);
  if (s && s !== derniereSituation) setDerniereSituation(s);
  const situationCarte = s ?? (p.erreur ? null : derniereSituation);
  const comparable = !!s?.donnees.couvert && !!p.autre?.donnees.couvert;
  const kpisAutres = comparable ? p.autre?.kpis : undefined;
  // grandeurs électriques : chargées seulement si un mode autre que « État » ou un filtre de postes est choisi
  const modeLignes = p.modeLignes ?? "etat", modePostes = p.modePostes ?? "etat", filtre = p.filtre ?? FILTRE_VIDE;
  const besoin = (modeLignes !== "etat" && modeLignes !== "mesure") || modePostes !== "etat" || filtreActif(filtre);
  const g = useChargement<Grandeurs>("/grandeurs", besoin && s?.donnees.couvert ? parametres(p.scenario) : null);
  const simulations = p.scenario.fictifs.length + p.scenario.pertes.length + p.scenario.consignations.length;
  const actualisation = !s && !p.erreur;
  const cleSelection = p.selection ? `${p.selection.type}:${p.selection.nom}` : "";

  useEffect(() => {
    if (!relectureOuverte) return;
    const animationsReduites = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const minuterie = window.setTimeout(() => {
      const panneau = panneauRelecture.current;
      if (panneau && panneau.getBoundingClientRect().bottom > window.innerHeight - 8) {
        panneau.scrollIntoView({ block: "end", behavior: animationsReduites ? "auto" : "smooth" });
      }
    }, animationsReduites ? 0 : 300);
    return () => window.clearTimeout(minuterie);
  }, [relectureOuverte, cleSelection, p.posteReduit]);

  function fermerRelecture() {
    setLecture(false);
    changerRelecture(false);
    if (p.relectureExterne) p.relectureExterne.retour();
    else boutonRelecture.current?.focus({ preventScroll: true });
  }

  function memoriserAvantExport(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) adresse.memoriserDepart();
  }

  return (
    <section className={`network-map-panel ${p.nom ? "network-map-panel-compare" : ""}`} data-replay-open={relectureOuverte} aria-label={p.nom ? `Situation ${p.nom}` : "Carte du réseau"}>
      {p.nom && <header className="network-scenario-header">
        <div className="network-scenario-title">
          <span className="lettre">{p.nom}</span>
          <div className="network-scenario-date">
            <DateScenario instant={p.scenario.instant} libelle={`Situation ${p.nom}`} afficherLibelle onEdition={() => setLecture(false)} onValider={p.onInstant} />
            <span>{s?.donnees.libelle ?? (p.erreur ? "Données indisponibles" : "Chargement…")}</span>
          </div>
        </div>
        <div className="network-scenario-actions">
          {p.typeCarte && p.onTypeCarte && <label className="network-scenario-map-type">Fond
            <select aria-label={`Fond de la carte ${p.nom}`} value={p.typeCarte} onChange={event => p.onTypeCarte?.(event.target.value as TypeCarteComparaison)}>
              <option value="osm">Carte réelle · OSM</option>
              <option value="meteo">Météo · températures</option>
              <option value="contour">Contour de la Corse</option>
              <option value="blanc">Fond blanc</option>
            </select>
          </label>}
          {p.onFermer && <button className="lien" onClick={p.onFermer}>Fermer ×</button>}
        </div>
      </header>}
      {p.nom && <div className="network-scenario-periods">
        <PeriodesReseau periode={periode} instant={p.scenario.instant} onInstant={instant => { setLecture(false); p.onInstant(instant); }} />
        {s && <ConfigurationReseau situation={s} />}
      </div>}
      {p.nom && <dl className="dossier-kpis network-scenario-summary" aria-label={`Indicateurs de la situation ${p.nom}`} aria-busy={!s && !p.erreur}>
        <Indicateur titre="Indisponibles" icone="equipement" valeur={s?.kpis.ouvrages_indisponibles ?? null} autre={kpisAutres?.ouvrages_indisponibles} />
        <Indicateur titre="Postes coupés" icone="alimentation" valeur={s?.kpis.postes_sans_alimentation ?? null} autre={kpisAutres?.postes_sans_alimentation} couleur={C.rouge} />
        <Indicateur titre="Exposés en plus" icone="contraintes" valeur={s?.kpis.postes_menaces ?? null} autre={kpisAutres?.postes_menaces} couleur={C.orange} />
        <Indicateur titre="Robustesse" icone="etat" valeur={s?.donnees.couvert ? s.robustesse?.score ?? null : null} autre={comparable ? p.autre?.robustesse?.score : null} unite="/100" />
        <Indicateur titre="Pire déficit" icone="secours" valeur={s?.kpis.deficit_max_mw ?? null} autre={kpisAutres?.deficit_max_mw} couleur={C.rouge} unite=" MW" />
      </dl>}
      {(p.nom || p.afficherSimulation) && <details className="network-panel-simulation" onToggle={e => { if (e.currentTarget.open) setSimulationConsultee(true); }}><summary>Simulation {p.nom}{simulations > 0 ? ` · ${simulations} modification${simulations > 1 ? "s" : ""}` : ""}</summary>{simulationConsultee && <SimulationOuvrages scenario={p.scenario} onScenario={p.onScenario} />}</details>}
      {p.nom && s && <details className="network-scenario-explanation"><summary>Diagnostic</summary><p>{s.message.probleme}</p></details>}
      {p.erreur && <div className="erreur" role="alert">{p.erreur}</div>}
      {!situationCarte && !p.erreur && <p className="network-loading" role="status">Chargement de la situation…</p>}
      {situationCarte && <div className="network-map-surface" aria-busy={!s}>
          <CarteReseau actualisation={!s} posteReduit={p.posteReduit} onPosteReduit={p.onPosteReduit} cadrageLigne={p.cadrageLigne} situation={situationCarte} scenario={p.scenario} onScenario={s ? p.onScenario : undefined} autre={p.differences && comparable ? p.autre : null} selection={p.selection} onSelection={p.onSelection}
            cadrageAutomatiquePoste={!p.nom} transits={p.transits} afficherEquipements={p.equipements} afficherFond={p.fond} afficherRisques={p.risques} afficherMeteo={p.meteo} vue={p.vue} onVue={p.onVue} recentrage={p.recentrage} hauteur={p.nom ? "auto" : "100%"} onDossier={p.onDossier} onSecours={p.onSecours}
            modeLignes={modeLignes} modePostes={modePostes} filtre={filtre} grandeurs={g.donnees} />
          {!s && <p className="network-map-refresh" role="status">Actualisation du réseau…</p>}
        </div>}
        <ZoneChargementStable busy={actualisation} className="network-map-information">
        {s && <div className="network-map-info">
          <p className={`network-map-status network-status-${s.message.niveau}`}><span aria-hidden="true" />{s.donnees.couvert ? s.message.situation : "Date hors couverture des données"}
            {p.onPourquoi && s.donnees.couvert && s.message.niveau !== "vert" && <button className="network-pourquoi-carte" onClick={p.onPourquoi}>Pourquoi ?</button>}</p>
          {besoin && g.chargement && <p className="discret" role="status">Calcul des grandeurs électriques…</p>}
          {besoin && g.erreur && <div className="erreur" role="alert">{g.erreur}</div>}
          {besoin && !s.donnees.couvert && <p className="discret">Hors couverture · grandeurs indisponibles.</p>}
          {s.avertissements.length > 0 && <details className="network-data-warning"><summary>Limites des données ({s.avertissements.length})</summary><ul>{s.avertissements.map((avertissement, i) => <li key={i}>{avertissement}</li>)}</ul></details>}
        </div>}
        </ZoneChargementStable>
        <div className="network-time-console" data-empty={!!p.actionsLaterales && !relectureOuverte && !(p.scenario.restitues?.length)}>
          <div className="network-replay" onKeyDown={event => {
            if (event.target instanceof Element && event.target.closest("dialog[open]")) return;
            if (event.key === "Escape" && relectureOuverte && !event.defaultPrevented) {
              event.preventDefault();
              event.stopPropagation();
              fermerRelecture();
            }
          }}>
            {!p.actionsLaterales && <div className="network-replay-command">
              <button ref={boutonRelecture} type="button" className="network-replay-toggle" aria-expanded={relectureOuverte} aria-controls={relectureId}
                onClick={() => {
                  if (relectureOuverte) fermerRelecture();
                  else changerRelecture(true);
                }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="12" cy="12" r="8" /><path d="M12 7v5l3 2" /></svg>
                Relecture
                <svg className="network-replay-chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m3 7 3-3 3 3" /></svg>
              </button>
              <time dateTime={p.scenario.instant}>{p.scenario.instant.slice(8, 10)}/{p.scenario.instant.slice(5, 7)}/{p.scenario.instant.slice(0, 4)} · {p.scenario.instant.slice(11, 16)}</time>
            </div>}
            <section id={relectureId} ref={panneauRelecture} className="network-replay-panel" data-open={relectureOuverte} aria-hidden={!relectureOuverte} inert={!relectureOuverte} aria-labelledby={`${relectureId}-titre`}>
              <header className="network-replay-header">
                <h2 id={`${relectureId}-titre`}>Relecture{p.nom ? ` · ${p.nom}` : ""}</h2>
                <button type="button" className="network-replay-close" onClick={fermerRelecture} aria-label="Fermer la relecture">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
                </button>
              </header>
              {relectureOuverte && <Frise afficherDate afficherPeriodes={!!p.afficherSimulation} scenario={p.scenario} attendre={!s} periode={periode} pas={pas}
                lecture={lecture} onLecture={setLecture} onInstant={p.onInstant} onPas={p.onPas} preparer={p.preparer}
                onVoir={scenario => { setLecture(false); p.onScenario(scenario); }} onComparer={p.onComparer} />}
            </section>
          </div>
          {(p.scenario.restitues?.length ?? 0) > 0 && <p className="restitues">Plan appliqué : {p.scenario.restitues!.map(noms.texte).join(", ")} <button className="lien" onClick={() => p.onScenario({ ...p.scenario, restitues: [] })}>Annuler les restitutions</button></p>}
          {!p.actionsLaterales && <ZoneChargementStable busy={actualisation}>
          {s && <div className="network-map-footer">
            <Link className="network-quick-exports" onClick={memoriserAvantExport} to={destinationRapport(adresse.url, {
              origine: pathname, cote: p.nom === "B" ? "b" : "a", scenario: p.scenario, selection: p.selection,
            })}>Exporter cette situation</Link>
          </div>}
          </ZoneChargementStable>}
        </div>
    </section>
  );
}
