// Légende des modes d'affichage de la carte (voir modes.ts)
import { C, type Grandeurs } from "../api";
import { CONSO, ECHELLES, MODES_LIGNES, POSE, PROD, TENSION, filtreActif, rayonMw, type FiltrePostes, type ModeLignes, type ModePostes } from "../modes";

export default function LegendeModes({ lignes, postes, filtre, grandeurs, couvert }: { lignes: ModeLignes; postes: ModePostes; filtre: FiltrePostes; grandeurs: Grandeurs | null; couvert: boolean }) {
  if (lignes === "etat" && postes === "etat" && !filtreActif(filtre)) return null;
  const trait = (couleur: string, largeur = 3, tirets?: string) => (
    <svg width="22" height="8" aria-hidden><line x1="0" y1="4" x2="22" y2="4" stroke={couleur} strokeWidth={largeur} strokeDasharray={tirets} /></svg>
  );
  const rond = (couleur: string, r = 5, bord = C.encre) => <svg width={2 * r + 2} height={2 * r + 2} aria-hidden><circle cx={r + 1} cy={r + 1} r={r} fill={couleur} stroke={bord} strokeWidth="1" /></svg>;
  const calculsActifs = couvert && !!grandeurs;
  const modeCalcule = (lignes !== "etat" && lignes !== "mesure") || postes !== "etat";
  return (
    <div className="legende legende-mode">
      {calculsActifs && (lignes === "charge" || lignes === "transit" || lignes === "courant") && <>
        <b>{MODES_LIGNES.find((m) => m.valeur === lignes)!.libelle}</b>
        {ECHELLES[lignes].map((p, i) => <span key={p.libelle}>{trait(p.couleur, 2 + i * 1.3)}{p.libelle}</span>)}
      </>}
      {calculsActifs && lignes === "pose" && <><b>Lignes</b>{Object.values(POSE).map((p) => <span key={p.libelle}>{trait(p.couleur, 3, p.tirets)}{p.libelle}</span>)}</>}
      {calculsActifs && postes === "tension" && <><b>Tension des postes</b>{TENSION.map((p) => <span key={p.libelle}>{rond(p.couleur)}{p.libelle}</span>)}</>}
      {calculsActifs && (postes === "conso" || postes === "production") && <>
        <b>{postes === "conso" ? "Consommation" : "Production"}</b>
        {[5, 20, 50].map((mw) => <span key={mw}>{rond(postes === "conso" ? CONSO : PROD, rayonMw(mw), "#fff")}{mw} MW</span>)}
      </>}
      {filtreActif(filtre) && <span className="discret">Postes non retenus par le filtre : estompés</span>}
      {!calculsActifs && modeCalcule && <span className="discret">{couvert ? "Calculs en attente : la carte conserve les états des ouvrages." : "Hors couverture : les modes calculés ne sont pas appliqués."}</span>}

    </div>
  );
}
