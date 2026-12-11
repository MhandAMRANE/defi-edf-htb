import type { Periode, Situation } from "./api.ts";
import { plageDeConsultation } from "./periodes-reseau.ts";
import { instantLocal } from "./scenario-url.ts";

export type MetriqueHeatmap = "consommation" | "risque";
export type PointHeatmap = { nom: string; lat: number; lon: number; valeur: number };
// Une échelle commune à toutes les dates et aux deux panneaux de comparaison.
// Le dépassement reste affiché dans les données du poste ; seule la couleur sature.
export const MAX_CONSOMMATION_MW = 50;

export function pointsHeatmap(situation: Situation, metrique: MetriqueHeatmap): PointHeatmap[] {
  if (!situation.donnees.couvert) return [];
  const points: PointHeatmap[] = [];
  for (const poste of situation.postes) {
    if (!Number.isFinite(poste.lat) || !Number.isFinite(poste.lon)
      || Math.abs(poste.lat) > 90 || Math.abs(poste.lon) > 180) continue;
    let valeur: number | null;
    if (metrique === "consommation") {
      valeur = poste.secours.conso_mw;
    } else {
      // Un poste coupé prime toujours sur une éventuelle menace N-1.
      valeur = poste.statut === "sans_alimentation" ? 1
        : poste.statut === "alimente" ? (poste.menace ? 0.55 : 0) : null;
    }
    if (typeof valeur !== "number" || !Number.isFinite(valeur) || valeur < 0) continue;
    points.push({ nom: poste.nom, lat: poste.lat, lon: poste.lon, valeur });
  }
  return points;
}

function borner(valeur: number): number {
  return typeof valeur !== "number" || Number.isNaN(valeur) ? 0 : Math.max(0, Math.min(1, valeur));
}

export function intensiteHeatmap(valeur: number, metrique: MetriqueHeatmap): number {
  return borner(metrique === "consommation" ? valeur / MAX_CONSOMMATION_MW : valeur);
}

const PALETTE: [number, number, number][] = [
  [30, 91, 184], [28, 180, 203], [246, 224, 75], [242, 145, 49], [204, 43, 51],
];

/** Dégradé continu : bleu, cyan, jaune, orange, rouge. */
export function couleurHeatmap(intensite: number): [number, number, number] {
  const position = borner(intensite) * (PALETTE.length - 1);
  const index = Math.min(Math.floor(position), PALETTE.length - 2);
  const fraction = position - index;
  const debut = PALETTE[index], fin = PALETTE[index + 1];
  return [0, 1, 2].map(canal => Math.round(debut[canal] + (fin[canal] - debut[canal]) * fraction)) as [number, number, number];
}

/** Prochaine semaine civile, proposée seulement si elle reste dans les données couvertes. */
export function semaineSuivanteHeatmap(instant: string, periode: Periode | null): string | null {
  const temps = instantLocal(instant);
  if (temps === null || !periode) return null;
  const date = new Date(temps);
  date.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7 || 7));
  date.setUTCHours(0, 0, 0, 0);
  const suivant = date.toISOString().slice(0, 16);
  const plages = [periode.historique, periode.prevision];
  if (!plages.some(Boolean) && periode.debut && periode.fin) plages.push({ debut: periode.debut, fin: periode.fin });
  return plages.some(plage => plageDeConsultation(plage, suivant)?.active) ? suivant : null;
}
