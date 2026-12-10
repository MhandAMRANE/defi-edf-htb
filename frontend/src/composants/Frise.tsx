// La barre du temps : l'année de l'instant choisi, colorée selon le risque (gris = rien à signaler,
// orange = risque N-1, rouge = postes coupés). On voit d'un coup d'œil les périodes fragiles,
// on clique pour s'y rendre, et les boutons sautent au changement ou à l'alerte suivante.
import { useEffect, useRef, useState } from "react";
import { C, decaler, get, lisible, parametres, versTexte, type Scenario, type Segment } from "../api";

const COULEUR = { vert: C.grisClair, orange: C.orange, rouge: C.rouge };

type Props = { scenario: Scenario; onInstant: (instant: string) => void };

export default function Frise({ scenario, onInstant }: Props) {
  const annee = new Date(scenario.instant).getFullYear();
  const debut = new Date(annee, 0, 1).getTime(), fin = new Date(annee + 1, 0, 1).getTime();
  const [segments, setSegments] = useState<Segment[] | null>(null);
  const [survol, setSurvol] = useState<{ x: number; s: Segment } | null>(null);
  const barre = useRef<SVGSVGElement>(null);
  const cle = `${annee}|${scenario.fictifs.join()}|${scenario.pertes.join()}`;

  useEffect(() => {
    let actif = true;
    setSegments(null);
    const { instant: _, ...simu } = parametres(scenario);     // la frise ne dépend que de l'année et de la simulation
    get<Segment[]>("/frise", { debut: `${annee}-01-01T00:00`, fin: `${annee + 1}-01-01T00:00`, ...simu })
      .then((s) => actif && setSegments(s)).catch(() => {});
    return () => { actif = false; };
  }, [cle]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const alerte = segments?.find((s) => s.niveau !== "vert" && new Date(s.debut).getTime() > t);
  const aller = (d: number | undefined) => d !== undefined && onInstant(versTexte(new Date(d)));

  return (
    <div className="frise">
      <div className="frise-boutons">
        <button title="Changement d'état précédent" disabled={precedent === undefined} onClick={() => aller(precedent)}>⏮</button>
        <button title="Une heure avant" onClick={() => onInstant(decaler(scenario.instant, -1))}>−1 h</button>
        <input type="datetime-local" value={scenario.instant} onChange={(e) => e.target.value && onInstant(e.target.value)} />
        <button title="Une heure après" onClick={() => onInstant(decaler(scenario.instant, 1))}>+1 h</button>
        <button title="Changement d'état suivant" disabled={suivant === undefined} onClick={() => aller(suivant)}>⏭</button>
        <button title="Prochaine période à risque" disabled={!alerte} onClick={() => alerte && aller(new Date(alerte.debut).getTime())}>
          ⚠ alerte suivante
        </button>
      </div>
      <svg ref={barre} viewBox="0 0 1000 22" preserveAspectRatio="none" className="frise-barre"
        onClick={(e) => onInstant(versTexte(versInstant(e)))}
        onMouseMove={(e) => { const d = versInstant(e).getTime(); const s = segmentA(d); if (s) setSurvol({ x: x(d), s }); }}
        onMouseLeave={() => setSurvol(null)}>
        {!segments && <rect x={0} y={6} width={1000} height={10} fill={C.grisClair} opacity={0.5} />}
        {segments?.map((s) => (
          <rect key={s.debut} x={x(new Date(s.debut).getTime())} y={6} height={10}
            width={Math.max(x(new Date(s.fin).getTime()) - x(new Date(s.debut).getTime()), s.niveau === "vert" ? 0 : 1.5)}
            fill={COULEUR[s.niveau]} />
        ))}
        <line x1={x(t)} x2={x(t)} y1={0} y2={22} stroke={C.encre} strokeWidth={3} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="frise-mois">
        {["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."].map((m) => <span key={m}>{m}</span>)}
      </div>
      <div className="frise-info">
        {survol ? (
          <>Du {lisible(survol.s.debut)} au {lisible(survol.s.fin)} : {survol.s.indisponibles} ouvrage(s) indisponible(s)
            {survol.s.postes_sans_alimentation > 0 && `, ${survol.s.postes_sans_alimentation} poste(s) sans alimentation`}
            {survol.s.postes_menaces > 0 && `, ${survol.s.postes_menaces} poste(s) menacé(s)`}</>
        ) : segments ? (
          <>{annee} : {segments.filter((s) => s.niveau !== "vert").length} période(s) à risque — cliquez sur la barre pour vous y rendre</>
        ) : <>Calcul des risques sur {annee}…</>}
      </div>
    </div>
  );
}
