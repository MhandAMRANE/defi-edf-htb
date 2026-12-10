// La barre du temps : l'année de l'instant choisi, colorée selon le risque (gris = rien à signaler,
// orange = risque N-1, rouge = postes coupés). On voit d'un coup d'œil les périodes fragiles,
// on clique pour s'y rendre, et les boutons sautent au changement ou à l'alerte suivante.
import { useEffect, useId, useRef, useState } from "react";
import { C, decaler, lisible, parametres, useChargement, usePeriode, versTexte, type Scenario, type Segment } from "../api";

const COULEUR = { vert: C.grisClair, orange: C.orange, rouge: C.rouge };

type Props = { scenario: Scenario; onInstant: (instant: string) => void; attendre: boolean };

export default function Frise({ scenario, onInstant, attendre }: Props) {
  const periode = usePeriode();
  const [lecture, setLecture] = useState(false);
  const annee = new Date(scenario.instant).getFullYear();
  const debut = new Date(annee, 0, 1).getTime(), fin = new Date(annee + 1, 0, 1).getTime();
  const [survol, setSurvol] = useState<{ cle: string; s: Segment } | null>(null);
  const barre = useRef<SVGSVGElement>(null);
  const motifId = useId();
  const cle = JSON.stringify([annee, scenario.fictifs, scenario.pertes, scenario.consignations]);
  const simu = parametres(scenario);
  delete simu.instant; // La frise ne dépend que de l'année et de la simulation.
  const { donnees: segments, erreur } = useChargement<Segment[]>("/frise", {
    debut: `${annee}-01-01T00:00`, fin: `${annee + 1}-01-01T00:00`, ...simu,
  });
  const info = segments && survol?.cle === cle ? survol.s : null;
  const borneMax = periode?.fin ? new Date(periode.fin).getTime() - 3_600_000 : fin - 3_600_000;
  const heuresAnnee = Math.round((fin - debut) / 3_600_000);
  useEffect(() => {
    if (!lecture || attendre) return;
    const minuterie = window.setTimeout(() => {
      const prochain = decaler(scenario.instant, 6);
      if (new Date(prochain).getTime() > borneMax) setLecture(false);
      else onInstant(prochain);
    }, 1000);
    return () => window.clearTimeout(minuterie);
  }, [lecture, attendre, scenario.instant, borneMax, onInstant]);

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

  return (
    <div className="frise">
      <div className="frise-boutons">
        <button title="Changement d'état précédent" disabled={precedent === undefined} onClick={() => aller(precedent)}>⏮</button>
        <button onClick={() => setLecture((v) => !v)} aria-pressed={lecture}>{lecture ? "⏸ Pause" : "▶ Lecture"}</button>
        <button title="Une heure avant" onClick={() => onInstant(decaler(scenario.instant, -1))}>−1 h</button>
        <input type="datetime-local" aria-label="Date et heure du scénario" value={scenario.instant} onChange={(e) => e.target.value && onInstant(e.target.value)} />
        <button title="Une heure après" onClick={() => onInstant(decaler(scenario.instant, 1))}>+1 h</button>
        <button title="Changement d'état suivant" disabled={suivant === undefined} onClick={() => aller(suivant)}>⏭</button>
        <button title="Prochaine période à risque" disabled={!alerte} onClick={() => alerte && aller(new Date(alerte.debut).getTime())}>
          ⚠ alerte suivante
        </button>
        {periode?.historique && <button onClick={() => onInstant(versTexte(new Date(periode.historique!.debut)))}>Historique</button>}
        {periode?.prevision && <button onClick={() => onInstant(versTexte(new Date(periode.prevision!.debut)))}>Prévisionnel</button>}
      </div>
      <input className="frise-range" type="range" aria-label="Parcourir les dates de l’année" min={0} max={heuresAnnee - 1} step={1} value={Math.floor((t - debut) / 3_600_000)} onChange={(e) => onInstant(versTexte(new Date(debut + Number(e.target.value) * 3_600_000)))} />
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
