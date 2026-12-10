// La barre du temps : l'année de l'instant choisi, colorée selon le risque (gris = rien à signaler,
// orange = risque N-1, rouge = postes coupés). On voit d'un coup d'œil les périodes fragiles,
// on clique pour s'y rendre, et les boutons sautent au changement ou à l'alerte suivante.
// ▶ fait défiler l'année automatiquement, d'un changement d'état au suivant (une étape par seconde).
import { useEffect, useId, useRef, useState } from "react";
import { C, decaler, lisible, parametres, useChargement, versTexte, type Scenario, type Segment } from "../api";

const COULEUR = { vert: C.grisClair, orange: C.orange, rouge: C.rouge };

type Props = { scenario: Scenario; onInstant: (instant: string) => void };

export default function Frise({ scenario, onInstant }: Props) {
  const annee = new Date(scenario.instant).getFullYear();
  const debut = new Date(annee, 0, 1).getTime(), fin = new Date(annee + 1, 0, 1).getTime();
  const [survol, setSurvol] = useState<{ cle: string; s: Segment } | null>(null);
  const barre = useRef<SVGSVGElement>(null);
  const motifId = useId();
  const cle = `${annee}|${scenario.fictifs.join()}|${scenario.pertes.join()}`;
  const simu = parametres(scenario);
  delete simu.instant; // La frise ne dépend que de l'année et de la simulation.
  const { donnees: segments, erreur } = useChargement<Segment[]>("/frise", {
    debut: `${annee}-01-01T00:00`, fin: `${annee + 1}-01-01T00:00`, ...simu,
  });
  const info = segments && survol?.cle === cle ? survol.s : null;

  const t = new Date(scenario.instant).getTime();
  const x = (d: number) => ((d - debut) / (fin - debut)) * 1000;
  const versInstant = (evt: React.MouseEvent) => {
    const r = barre.current!.getBoundingClientRect();
    const d = new Date(debut + ((evt.clientX - r.left) / r.width) * (fin - debut));
    d.setMinutes(0, 0, 0);
    return d;
  };
  const segmentA = (d: number) => segments?.find((s) => new Date(s.debut).getTime() <= d && d < new Date(s.fin).getTime());

  // Navigation : changement d'état précédent / suivant, alerte suivante
  const bornes = (segments ?? []).map((s) => new Date(s.debut).getTime());
  const precedent = [...bornes].reverse().find((b) => b < t);
  const suivant = bornes.find((b) => b > t);
  const alerte = segments?.find((s) => s.couvert !== false && s.niveau !== "vert" && new Date(s.debut).getTime() > t);
  const aller = (d: number | undefined) => d !== undefined && onInstant(versTexte(new Date(d)));

  // Lecture automatique : on avance au changement suivant toutes les secondes, et on s'arrête à la fin.
  const [demandee, setLecture] = useState(false);
  const lecture = demandee && suivant !== undefined;   // arrivée au bout de l'année : la lecture s'arrête d'elle-même
  useEffect(() => {
    if (!lecture) return;
    const minuterie = setTimeout(() => onInstant(versTexte(new Date(suivant))), 1000);
    return () => clearTimeout(minuterie);
  }, [lecture, suivant]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="frise">
      <div className="frise-boutons">
        <button title={lecture ? "Arrêter la lecture" : "Faire défiler les changements d'état"} aria-pressed={lecture}
          disabled={!segments || suivant === undefined} onClick={() => setLecture(!lecture)}>{lecture ? "⏸" : "▶"}</button>
        <button title="Changement d'état précédent" disabled={precedent === undefined} onClick={() => aller(precedent)}>⏮</button>
        <button title="Une heure avant" onClick={() => onInstant(decaler(scenario.instant, -1))}>−1 h</button>
        <input type="datetime-local" aria-label="Date et heure du scénario" value={scenario.instant} onChange={(e) => e.target.value && onInstant(e.target.value)} />
        <button title="Une heure après" onClick={() => onInstant(decaler(scenario.instant, 1))}>+1 h</button>
        <button title="Changement d'état suivant" disabled={suivant === undefined} onClick={() => aller(suivant)}>⏭</button>
        <button title="Prochaine période à risque" disabled={!alerte} onClick={() => alerte && aller(new Date(alerte.debut).getTime())}>
          ⚠ alerte suivante
        </button>
      </div>
      <svg ref={barre} viewBox="0 0 1000 22" preserveAspectRatio="none" className="frise-barre"
        onClick={(e) => onInstant(versTexte(versInstant(e)))}
        onMouseMove={(e) => { const s = segmentA(versInstant(e).getTime()); setSurvol(s ? { cle, s } : null); }}
        onMouseLeave={() => setSurvol(null)}>
        <defs><pattern id={motifId} width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#F3F3F0" /><path d="M0 8L8 0" stroke={C.gris} strokeWidth="1" /></pattern></defs>
        {!segments && <rect x={0} y={6} width={1000} height={10} fill={C.grisClair} opacity={0.5} />}
        {segments?.map((s) => (
          <rect key={s.debut} x={x(new Date(s.debut).getTime())} y={6} height={10}
            width={Math.max(x(new Date(s.fin).getTime()) - x(new Date(s.debut).getTime()), s.niveau === "vert" || s.couvert === false ? 0 : 1.5)}
            fill={s.couvert === false ? `url(#${motifId})` : COULEUR[s.niveau]} />
        ))}
        <line x1={x(t)} x2={x(t)} y1={0} y2={22} stroke={C.encre} strokeWidth={3} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="frise-mois">
        {["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."].map((m) => <span key={m}>{m}</span>)}
      </div>
      <div className="frise-info">
        {erreur ? <span className="erreur" role="alert">Frise : {erreur}</span> : info ? (
          <>Du {lisible(info.debut)} au {lisible(info.fin)} : {info.couvert === false ? "hors couverture des données (hachures), risque non évalué" : <>{info.indisponibles} ouvrage(s) indisponible(s)
            {(info.postes_sans_alimentation ?? 0) > 0 && `, ${info.postes_sans_alimentation} poste(s) sans alimentation`}
            {(info.postes_menaces ?? 0) > 0 && `, ${info.postes_menaces} poste(s) menacé(s)`}</>}</>
        ) : segments?.length === 0 ? <>Aucune période à afficher pour {annee}.</> : segments ? (
          <>{annee} : {segments.filter((s) => s.couvert !== false && s.niveau !== "vert").length} période(s) à risque · hachures : hors couverture — cliquez pour changer de date</>
        ) : <>Calcul des risques sur {annee}…</>}
      </div>
    </div>
  );
}
