export type MeteoCreneau = { etat: "complete" | "partielle" | "indisponible"; sources: string[]; heures_evaluees: number; heures_totales: number; pose: "aerien" | "souterrain" | "aero_souterrain" | null; temperature_max_c: number | null; rafale_max_kmh: number | null; phenomenes: string[]; indice: number | null; raison: string | null; heure_critique: string | null };
export type Creneau = { debut: string; fin: string; score_minimum: number; niveau: string; message: string; meteo?: MeteoCreneau };
export function plageRechercheCreneaux(instant: string) {
  const debut = `${instant.slice(0, 10)}T00:00`;
  return { debut, fin: decalerHeures(debut, 7 * 24) };
}
function indiceConnu(m?: MeteoCreneau): m is MeteoCreneau & { indice: number } {
  return m?.etat === "complete" && typeof m.indice === "number" && Number.isFinite(m.indice) && m.indice >= 0 && m.indice <= 100;
}
export function indiceMeteoCreneau(meteo?: MeteoCreneau): string {
  if (!indiceConnu(meteo)) return "Inconnu";
  if (meteo.indice > 0 && meteo.indice < .001) return "< 0,001 %";
  return `${meteo.indice.toLocaleString("fr-FR", { maximumFractionDigits: 3 })} %`;
}
export function creneauMieuxClasse(creneau: Creneau, rang: number): boolean {
  return rang === 0 && Number.isFinite(creneau.score_minimum) && creneau.score_minimum >= 0 && creneau.score_minimum <= 100 && indiceConnu(creneau.meteo);
}
import { decalerHeures } from "./scenario-url.ts";
