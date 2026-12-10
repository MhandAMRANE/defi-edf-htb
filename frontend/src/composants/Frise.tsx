// La barre du temps : l'année de l'instant choisi, colorée selon le risque (gris = rien à signaler,
// orange = risque N-1, rouge = postes coupés). On voit d'un coup d'œil les périodes fragiles,
// on clique pour s'y rendre, et les boutons sautent au changement ou à l'alerte suivante.
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import DateScenario from "./DateScenario";
import { arretIntermediaire, programmerLecture } from "../lecture-temporelle";
import { C, decaler, lisible, parametres, useChargement, type Periode, type Scenario, type Segment } from "../api";

const tempsCivil = (instant: string) => Date.parse(`${instant}Z`);
const formatCivil = (temps: number) => new Date(temps).toISOString().slice(0, 16);

const COULEUR = { vert: C.grisClair, orange: C.orange, rouge: C.rouge };

type Props = {
  scenario: Scenario; onInstant: (instant: string) => void; onPas: (instant: string) => void; attendre: boolean; periode: Periode | null; pas: string | null;
  lecture: boolean; onLecture: (active: boolean) => void; afficherDate?: boolean; afficherPeriodes?: boolean;
  preparer: (scenario: Scenario, signal: AbortSignal) => Promise<void>;
};

export default function Frise({ scenario, onInstant, onPas, preparer, attendre, periode, pas, lecture, onLecture, afficherDate = true, afficherPeriodes = true }: Props) {
  const [erreurLecture, setErreurLecture] = useState<{ cle: string; texte: string } | null>(null);
  const [attenteLente, setAttenteLente] = useState<string | null>(null);
  const annee = scenario.instant.slice(0, 4);
  const anneeSuivante = String(Number(annee) + 1).padStart(4, "0");
  const debut = tempsCivil(`${annee}-01-01T00:00`), fin = tempsCivil(`${anneeSuivante}-01-01T00:00`);
  const [survol, setSurvol] = useState<{ cle: string; s: Segment } | null>(null);
  const barre = useRef<SVGSVGElement>(null);
  const motifId = useId();
  const cle = JSON.stringify([annee, scenario.fictifs, scenario.pertes, scenario.consignations, scenario.restitues]);
  const simu = parametres(scenario);
  delete simu.instant; // La frise ne dépend que de l'année et de la simulation.
  const { donnees: segments, erreur } = useChargement<Segment[]>("/frise", {
    debut: `${annee}-01-01T00:00`, fin: `${anneeSuivante}-01-01T00:00`, ...simu,
  });
  const info = segments && survol?.cle === cle ? survol.s : null;
  const heuresAnnee = Math.round((fin - debut) / 3_600_000);
  const t = tempsCivil(scenario.instant);
  const x = (d: number) => ((d - debut) / (fin - debut)) * 1000;
  const versInstant = (evt: React.MouseEvent) => {
    const r = barre.current!.getBoundingClientRect();
    const d = new Date(debut + ((evt.clientX - r.left) / r.width) * (fin - debut));
    d.setUTCMinutes(0, 0, 0);
    return Math.max(debut, Math.min(fin - 3_600_000, d.getTime()));
  };
  const segmentA = (d: number) => segments?.find((s) => tempsCivil(s.debut) <= d && d < tempsCivil(s.fin));

  // Navigation : changement d'état précédent / suivant, alerte suivante
  const bornes = (segments ?? []).map((s) => tempsCivil(s.debut));
  const precedent = [...bornes].reverse().find((b) => b < t);
  const suivant = bornes.find((b) => b > t);
  const alerte = segments?.find((s) => s.couvert !== false && s.niveau !== "vert" && tempsCivil(s.debut) > t);
  const prochain = arretIntermediaire(pas, suivant);
  const contexte = JSON.stringify([scenario.instant, cle]);
  const etape = JSON.stringify([contexte, prochain]);
  const chargementLent = lecture && attenteLente === etape;
  const preparerSuivant = useEffectEvent((instant: string, signal: AbortSignal) => preparer({ ...scenario, instant }, signal));
  const publier = useEffectEvent((instant: string, origine: string) => {
    if (lecture && !attendre && contexte === origine) onPas(instant);
  });
  const arreter = useEffectEvent((raison?: unknown) => {
    onLecture(false);
    if (raison) setErreurLecture({ cle: contexte, texte: raison instanceof Error ? raison.message : String(raison) });
  });
  useEffect(() => {
    if (!lecture || !prochain || attendre) return;
    return programmerLecture(signal => preparerSuivant(prochain, signal), () => publier(prochain, contexte), arreter, () => setAttenteLente(etape));
  }, [lecture, attendre, contexte, prochain, etape]);

  const choisir = (instant: string) => {
    onLecture(false);
    setErreurLecture(null);
    onInstant(instant);
  };
  const aller = (d: number | undefined) => d !== undefined && choisir(formatCivil(d));

  return (
    <div className="frise">
      <div className="frise-boutons">
        {afficherDate && <DateScenario instant={scenario.instant} libelle="Date et heure du scénario" onEdition={() => onLecture(false)} onValider={choisir} />}
        <div className="frise-commandes" role="group" aria-label="Déplacer la date d’une heure">
          <button title="Une heure avant" onClick={() => choisir(decaler(scenario.instant, -1))}>−1 h</button>
          <button title="Une heure après" onClick={() => choisir(decaler(scenario.instant, 1))}>+1 h</button>
        </div>
        <div className="frise-commandes" role="group" aria-label="Lecture et changements d’état">
          <button title="Changement d'état précédent" aria-label="Changement d’état précédent" disabled={precedent === undefined} onClick={() => aller(precedent)}>⏮</button>
          <span title={lecture ? "Suspendre la lecture" : attendre || !periode ? "Chargement de la situation et des dates disponibles" : !prochain ? "Aucun créneau suivant dans cette période de données" : "Avancer de 6 heures maximum et s’arrêter à chaque changement connu"}>
            <button disabled={!lecture && (attendre || !prochain)} onClick={() => { setErreurLecture(null); setAttenteLente(null); onLecture(!lecture); }}
              aria-pressed={lecture}>{lecture ? "⏸ Pause" : "▶ Lecture"}</button>
          </span>
          <button title="Changement d'état suivant" aria-label="Changement d’état suivant" disabled={suivant === undefined} onClick={() => aller(suivant)}>⏭</button>
        </div>
        <button title="Prochaine période à risque" disabled={!alerte} onClick={() => alerte && aller(tempsCivil(alerte.debut))}>Alerte suivante</button>
        {afficherPeriodes && (periode?.historique || periode?.prevision) && <div className="frise-commandes" role="group" aria-label="Période à consulter">
          {periode.historique && <button onClick={() => choisir(periode.historique!.debut.slice(0, 16))}>Historique</button>}
          {periode.prevision && <button onClick={() => choisir(periode.prevision!.debut.slice(0, 16))}>Prévisionnel</button>}
        </div>}
      </div>
      <input className="frise-range" type="range" aria-label="Parcourir les dates de l’année" min={0} max={heuresAnnee - 1} step={1} value={Math.floor((t - debut) / 3_600_000)} onChange={(e) => choisir(formatCivil(debut + Number(e.target.value) * 3_600_000))} />
      <svg ref={barre} viewBox="0 0 1000 22" preserveAspectRatio="none" className="frise-barre"
        onClick={(e) => choisir(formatCivil(versInstant(e)))}
        onMouseMove={(e) => { const s = segmentA(versInstant(e)); setSurvol(s ? { cle, s } : null); }}
        onMouseLeave={() => setSurvol(null)}>
        <defs><pattern id={motifId} width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#F3F3F0" /><path d="M0 8L8 0" stroke={C.gris} strokeWidth="1" /></pattern></defs>
        {!segments && <rect x={0} y={6} width={1000} height={10} fill={C.grisClair} opacity={0.5} />}
        {segments?.map((s) => (
          <rect key={s.debut} x={x(tempsCivil(s.debut))} y={6} height={10}
            width={Math.max(x(tempsCivil(s.fin)) - x(tempsCivil(s.debut)), s.niveau === "vert" || s.couvert === false ? 0 : 1.5)}
            fill={s.couvert === false ? `url(#${motifId})` : COULEUR[s.niveau]} />
        ))}
        <line x1={x(t)} x2={x(t)} y1={0} y2={22} stroke={C.encre} strokeWidth={3} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="frise-mois">
        {["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."].map((m) => <span key={m}>{m}</span>)}
      </div>
      <div className="frise-info">
        {chargementLent && <span className="frise-attente" role="status">Chargement de la situation suivante…</span>}
        <div style={chargementLent ? { visibility: "hidden" } : undefined}>
        {erreurLecture?.cle === contexte ? <span className="erreur" role="alert">Lecture interrompue. {erreurLecture.texte}</span> : erreur ? <span className="erreur" role="alert">Frise : {erreur}</span> : info ? (
          <>Du {lisible(info.debut)} au {lisible(info.fin)} : {info.couvert === false ? "hors couverture des données (hachures), risque non évalué" : <>{info.indisponibles} ouvrage(s) indisponible(s)
            {(info.postes_sans_alimentation ?? 0) > 0 && `, ${info.postes_sans_alimentation} poste(s) sans alimentation`}
            {(info.postes_menaces ?? 0) > 0 && `, ${info.postes_menaces} poste(s) menacé(s)`}</>}</>
        ) : segments?.length === 0 ? <>Aucune période à afficher pour {annee}.</> : segments && segments.every(s => s.couvert === false) ? <>Année {annee} hors couverture · risque non évalué.</> : segments ? (
          <>{annee} : {segments.filter((s) => s.couvert !== false && s.niveau !== "vert").length} période(s) à risque · hachures : hors couverture — cliquez pour changer de date</>
        ) : <>Calcul des risques sur {annee}…</>}
        </div>
      </div>
    </div>
  );
}
