// Les dates du planning sont des heures civiles Europe/Paris sans décalage UTC.
// La projection sur le calendrier traite chaque jour comme une colonne égale.
import type { Periode } from "./api";
import { instantLocal } from "./scenario-url.ts";

function lireDate(instant: string): Date | null {
  const texte = /^\d{4}-\d{2}-\d{2}$/.test(instant) ? `${instant}T00:00` : instant;
  const timestamp = instantLocal(texte);
  return timestamp === null ? null : new Date(timestamp);
}

export function debutSemaine(instant: string): string | null {
  const date = lireDate(instant);
  if (!date) return null;
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  date.setUTCHours(0, 0, 0, 0);
  return date.toISOString().slice(0, 16);
}

export function decalerJours(instant: string, jours: number): string | null {
  const date = lireDate(instant);
  if (!date) return null;
  date.setUTCDate(date.getUTCDate() + jours);
  return date.toISOString().slice(0, 16);
}

export function positionCalendrier(debut: string, fin: string | null, semaine: string, finSemaine: string): { left: number; width: number } | null {
  const d = lireDate(debut)?.getTime();
  const f = fin === null ? Infinity : lireDate(fin)?.getTime();
  const a = lireDate(semaine)?.getTime();
  const b = lireDate(finSemaine)?.getTime();
  if (d === undefined || f === undefined || a === undefined || b === undefined || b <= a) return null;
  const start = Math.max(d, a), end = Math.min(f, b);
  if (end <= start) return null;
  const left = (start - a) / (b - a) * 100;
  return { left, width: Math.min(100 - left, Math.max(0.35, (end - start) / (b - a) * 100)) };
}


/** Conserve la file de travail lors de l’examen d’un événement sur le réseau. */
export function lienSituationPlanning(url: URLSearchParams, evenement: { instant: string; nom?: string }, semaine: string | null): string {
  const instant = semaine && evenement.instant < semaine ? semaine : evenement.instant;
  const params = new URLSearchParams({ a: instant.slice(0, 16) });
  if (semaine) params.set("semaine", semaine);
  for (const cle of ["planning_etat", "planning_recherche"]) {
    const valeur = url.get(cle);
    if (valeur) params.set(cle, valeur);
  }
  if (evenement.nom) params.set("sel", `ligne:${evenement.nom}`);
  return `/?${params}`;
}

/** Mesure l’union des plages disponibles, sans confondre une lacune et zéro chantier. */
export function couverturePlanning(periode: Periode, debut: string, fin: string): "complete" | "partielle" | "absente" {
  const a = instantLocal(debut), b = instantLocal(fin);
  if (a === null || b === null || b <= a) return "absente";
  const bornes = [periode.historique, periode.prevision].filter(plage => plage !== undefined);
  if (!bornes.length && periode.debut && periode.fin) bornes.push({ debut: periode.debut, fin: periode.fin });
  const plages = bornes.flatMap(plage => {
    const d = instantLocal(plage.debut), f = instantLocal(plage.fin);
    return d === null || f === null || f <= a || d >= b || f <= d ? [] : [[Math.max(a, d), Math.min(b, f)]];
  }).sort((gauche, droite) => gauche[0] - droite[0]);
  let couvert = 0, curseur = a;
  for (const [d, f] of plages) {
    couvert += Math.max(0, f - Math.max(curseur, d));
    curseur = Math.max(curseur, f);
  }
  return couvert === 0 ? "absente" : couvert < b - a ? "partielle" : "complete";
}
