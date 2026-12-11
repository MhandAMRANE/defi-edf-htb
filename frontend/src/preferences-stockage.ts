import type { FondCarte } from "./api";

export type Preferences = { fond: FondCarte; transits: boolean; equipements: boolean; risques: boolean; meteo: boolean };
export const PREFERENCES_PAR_DEFAUT: Preferences = { fond: "osm", transits: false, equipements: false, risques: true, meteo: false };
const FONDS_VALIDES: Record<FondCarte, true> = { blanc: true, contour: true, osm: true };

function fondValide(fond: unknown): fond is FondCarte {
  return typeof fond === "string" && Object.hasOwn(FONDS_VALIDES, fond);
}

export function lirePreferences(stockage: Pick<Storage, "getItem">): Preferences {
  let valeur: unknown;
  let ancienFond: unknown;
  try { ancienFond = stockage.getItem("fond-carte"); } catch { /* Stockage indisponible. */ }
  try { valeur = JSON.parse(stockage.getItem("htb-preferences-v1") ?? "null"); } catch { /* Valeur corrompue ou stockage indisponible. */ }
  const objet = valeur && typeof valeur === "object" && !Array.isArray(valeur) ? valeur as Record<string, unknown> : {};
  return {
    fond: fondValide(objet.fond) ? objet.fond : fondValide(ancienFond) ? ancienFond : PREFERENCES_PAR_DEFAUT.fond,
    transits: typeof objet.transits === "boolean" ? objet.transits : PREFERENCES_PAR_DEFAUT.transits,
    equipements: typeof objet.equipements === "boolean" ? objet.equipements : PREFERENCES_PAR_DEFAUT.equipements,
    meteo: typeof objet.meteo === "boolean" ? objet.meteo : false,
    risques: typeof objet.risques === "boolean" ? objet.risques : PREFERENCES_PAR_DEFAUT.risques,
  };
}
