// Petits graphiques SVG du panneau de détail (pas de bibliothèque : peu de code, rendu net, contrôle total).
// Règles : axe à zéro pour les barres, un seul axe vertical, traits fins, gris par défaut, couleur pour le problème,
// survol avec info-bulle.
import { useState } from "react";
import { C, mw, type Secours } from "../api";

// ---------- Barre horizontale : consommation du poste face à la capacité de secours ----------
// La barre grise = ce que le poste consomme cette semaine ; le trait vertical = ce que les secours peuvent reprendre.
// La partie au-delà du trait (le déficit) est rouge.
export function BarreSecours({ s, max }: { s: Secours; max?: number }) {
  if (s.conso_mw === null || s.reprise_mw === null || s.statut === "inconnu") return <div><p className="discret">Consommation : {mw(s.conso_mw)} · secours : {mw(s.reprise_mw)}. {s.texte}</p><OptionsSecours s={s} /></div>;
  const reprise = s.reprise_mw ?? 0;
  const echelle = max && max > 0 ? max : Math.max(s.conso_mw, reprise, 1) * 1.1;
  const pct = (v: number) => `${(Math.min(v, echelle) / echelle) * 100}%`;
  const couvert = Math.min(s.conso_mw, reprise);
  return (
    <div className="barre-secours" title={`Consommation ${mw(s.conso_mw)} · reprise possible ${mw(s.reprise_mw)}`}>
      <div className="piste">
        <div className="rempli" style={{ width: pct(couvert), background: C.gris }} />
        {s.conso_mw > reprise && (
          <div className="rempli" style={{ left: pct(couvert), width: `calc(${pct(s.conso_mw)} - ${pct(couvert)})`, background: C.rouge }} />
        )}
        {s.reprise_mw !== null && <div className="seuil" style={{ left: pct(reprise) }} />}
      </div>
      <div className="barre-texte">
        <span>{mw(s.conso_mw)} consommés</span>
        <span>secours {mw(s.reprise_mw)}</span>
        <strong style={{ color: s.deficit_mw ? C.rouge : C.texte }}>
          {s.statut === "total" ? "secours total" : s.deficit_mw ? `déficit ${mw(s.deficit_mw)}` : s.texte}
        </strong>
      </div>
      <OptionsSecours s={s} />
    </div>
  );
}

function OptionsSecours({ s }: { s: Secours }) {
  if (!s.options?.length) return null;
  const options = [...s.options].sort((a, b) => (a.deficit_mw ?? Infinity) - (b.deficit_mw ?? Infinity) || (b.reprise_mw ?? -1) - (a.reprise_mw ?? -1));
  return <details className="options-secours"><summary>Options fictives de secours, classées par déficit</summary><ol>{options.map((o) => <li key={o.id}>{o.libelle} · reprise {mw(o.reprise_mw)} · déficit {mw(o.deficit_mw)}</li>)}</ol></details>;
}

// ---------- Courbe avec survol (consommation de l'année, transit autour de l'instant) ----------
type Point = { x: number; y: number; etiquette: string };
type Seuil = { y: number; libelle: string };

export function Courbe({ points, seuils = [], repere, unite = "MW", hauteur = 120 }:
  { points: Point[]; seuils?: Seuil[]; repere?: number; unite?: string; hauteur?: number }) {
  const [survol, setSurvol] = useState<Point | null>(null);
  if (points.length === 0) return <p className="discret">Pas de données pour cette période.</p>;
  const L = 520, H = hauteur, g = 34, b = 18;                  // largeur, hauteur, marge gauche (axe), marge basse
  const xs = points.map((p) => p.x), x0 = Math.min(...xs), x1 = Math.max(...xs);
  if (points.length === 1) return <p>{points[0].etiquette} · {mw(points[0].y)}</p>;
  const valeurs = [...points.map((p) => p.y), ...seuils.map((s) => s.y)];
  const yMin = Math.min(0, ...valeurs) * 1.1;
  const yMax = Math.max(0, ...valeurs) * 1.1 || (yMin === 0 ? 1 : 0);
  const X = (x: number) => g + ((x - x0) / (x1 - x0 || 1)) * (L - g - 8);
  const Y = (y: number) => H - b - ((y - yMin) / (yMax - yMin)) * (H - b - 8);
  const chemin = points.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join("");
  const graduations = yMin < 0 && yMax > 0 ? [yMin, 0, yMax] : [yMin, (yMin + yMax) / 2, yMax];

  const surMouvement = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = x0 + (((e.clientX - r.left) / r.width) * L - g) / (L - g - 8) * (x1 - x0);
    setSurvol(points.reduce((a, p) => (Math.abs(p.x - x) < Math.abs(a.x - x) ? p : a)));
  };

  return (
    <div className="courbe">
      <svg viewBox={`0 0 ${L} ${H}`} onMouseMove={surMouvement} onMouseLeave={() => setSurvol(null)}>
        {graduations.map((v) => (
          <g key={v}>
            <line x1={g} x2={L - 8} y1={Y(v)} y2={Y(v)} stroke={C.grisClair} />
            <text x={g - 4} y={Y(v) + 3} textAnchor="end" className="axe">{v.toLocaleString("fr-FR", { maximumSignificantDigits: 3 })}</text>
          </g>
        ))}
        <text x={2} y={10} className="axe">{unite}</text>
        {seuils.map((s) => (
          <g key={s.libelle}>
            <line x1={g} x2={L - 8} y1={Y(s.y)} y2={Y(s.y)} stroke={C.encre} strokeDasharray="4 3" strokeWidth={1} />
            <title>{s.libelle}</title>
          </g>
        ))}
        {repere !== undefined && repere >= x0 && repere <= x1 && (
          <line x1={X(repere)} x2={X(repere)} y1={4} y2={H - b} stroke={C.encre} strokeWidth={1.5} />
        )}
        <path d={chemin} fill="none" stroke={C.texte} strokeWidth={2} strokeLinejoin="round" />
        {survol && (
          <g>
            <line x1={X(survol.x)} x2={X(survol.x)} y1={4} y2={H - b} stroke={C.gris} />
            <circle cx={X(survol.x)} cy={Y(survol.y)} r={4} fill={C.encre} stroke="#fff" strokeWidth={2} />
          </g>
        )}
      </svg>
      {seuils.length > 0 && <ul className="courbe-seuils" aria-label="Seuils de la courbe">{seuils.map(s => <li key={s.libelle}><i aria-hidden="true" />{s.libelle}</li>)}</ul>}
      <div className="courbe-info">{survol ? `${survol.etiquette} : ${mw(survol.y)}` : " "}</div>
    </div>
  );
}
