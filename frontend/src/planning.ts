// Les dates du planning sont des heures civiles Europe/Paris sans décalage UTC.
// La projection sur le calendrier traite chaque jour comme une colonne égale.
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
