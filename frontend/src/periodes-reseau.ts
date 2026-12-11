import type { Periode } from "./api";
import { instantLocal } from "./scenario-url.ts";

const jour = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

// Les bornes de l’API peuvent aller de la minute à la microseconde. Compléter
// les champs absents permet de comparer ces heures civiles sans les arrondir.
function instantComplet(iso: string) {
  return iso + "0000-00-00T00:00:00.000000".slice(iso.length);
}

export function plageDeConsultation(plage: Periode["historique"], instant: string) {
  if (!plage) return null;
  const debut = instantLocal(plage.debut), fin = instantLocal(plage.fin);
  const premier = instantComplet(plage.debut), exclu = instantComplet(plage.fin);
  if (debut === null || fin === null || premier >= exclu) return null;
  const actuel = instantComplet(instant);
  const dernierJour = exclu.endsWith("T00:00:00.000000") ? fin - 1 : fin;
  return {
    active: instantLocal(instant) !== null && premier <= actuel && actuel < exclu,
    jours: jour.formatRange(debut, dernierJour),
    precision: `Du ${jour.format(debut)} à ${plage.debut.slice(11)} au ${jour.format(fin)} à ${plage.fin.slice(11)} (fin exclue).`,
  };
}

/** Le raccourci prévisionnel reprend le premier chantier conseillé, dans sa couverture. */
export function instantDeConsultation(plage: Periode["prevision"], conseille?: string | null): string | null {
  if (!plage || !plageDeConsultation(plage, plage.debut)) return null;
  return conseille && plageDeConsultation(plage, conseille)?.active ? conseille.slice(0, 16) : plage.debut.slice(0, 16);
}
