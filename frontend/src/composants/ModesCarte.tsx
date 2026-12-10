// Légende des modes d'affichage de la carte (voir modes.ts)
import { C, type Grandeurs } from "../api";
import { CONSO, ECHELLES, MODES_LIGNES, POSE, PROD, TENSION, filtreActif, nombre, rayonMw, type FiltrePostes, type ModeLignes, type ModePostes } from "../modes";

export default function LegendeModes({ lignes, postes, filtre, grandeurs }: { lignes: ModeLignes; postes: ModePostes; filtre: FiltrePostes; grandeurs: Grandeurs | null }) {
  if (lignes === "etat" && postes === "etat" && !filtreActif(filtre)) return null;
  const trait = (couleur: string, largeur = 3, tirets?: string) => (
    <svg width="22" height="8" aria-hidden><line x1="0" y1="4" x2="22" y2="4" stroke={couleur} strokeWidth={largeur} strokeDasharray={tirets} /></svg>
  );
  const rond = (couleur: string, r = 5, bord = C.encre) => <svg width={2 * r + 2} height={2 * r + 2} aria-hidden><circle cx={r + 1} cy={r + 1} r={r} fill={couleur} stroke={bord} strokeWidth="1" /></svg>;
  const r = grandeurs?.resume;
  return (
    <div className="legende legende-mode">
      {(lignes === "charge" || lignes === "transit" || lignes === "courant") && <>
        <b>{MODES_LIGNES.find((m) => m.valeur === lignes)!.libelle}</b>
        {ECHELLES[lignes].map((p, i) => <span key={p.libelle}>{trait(p.couleur, 2 + i * 1.3)}{p.libelle}</span>)}
      </>}
      {lignes === "pose" && <><b>Lignes</b>{Object.values(POSE).map((p) => <span key={p.libelle}>{trait(p.couleur, 3, p.tirets)}{p.libelle}</span>)}</>}
      {postes === "tension" && <><b>Tension des postes</b>{TENSION.map((p) => <span key={p.libelle}>{rond(p.couleur)}{p.libelle}</span>)}</>}
      {(postes === "conso" || postes === "production") && <>
        <b>{postes === "conso" ? "Consommation" : "Production"}</b>
        {[5, 20, 50].map((mw) => <span key={mw}>{rond(postes === "conso" ? CONSO : PROD, rayonMw(mw), "#fff")}{mw} MW</span>)}
      </>}
      {filtreActif(filtre) && <span className="discret">Postes non retenus par le filtre : estompés</span>}
      {r && (lignes !== "etat" || postes !== "etat") && (
        <span className="discret">
          Production {nombre(r.production_mw)} MW · consommation {nombre(r.conso_mw)} MW · pertes {nombre(r.pertes_mw)} MW
          {r.tension_min_kv !== null && ` · tension ${nombre(r.tension_min_kv)} à ${nombre(r.tension_max_kv!)} kV`}
          {r.charge_max_pct !== null && ` · charge max ${nombre(r.charge_max_pct)} %`}. Valeurs calculées, pas des mesures.
        </span>
      )}
    </div>
  );
}
