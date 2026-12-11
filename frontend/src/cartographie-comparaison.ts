import type { FondCarte } from "./api";

export type TypeCarteComparaison = FondCarte | "meteo";
const TYPES_CARTES = new Set(["meteo", "osm", "contour", "blanc"]);

// Les liens existants héritent des préférences ; un choix explicite reste propre au côté.
export function lireTypeCarteComparaison(url: URLSearchParams, cote: "a" | "b", preferences: { fond: FondCarte; meteo: boolean }): TypeCarteComparaison {
  const valeur = url.get(`carte_${cote}`);
  return valeur && TYPES_CARTES.has(valeur) ? valeur as TypeCarteComparaison : preferences.meteo ? "meteo" : preferences.fond;
}

export function couchesTypeCarte(type: TypeCarteComparaison): { fond: FondCarte; meteo: boolean } {
  return { fond: type === "meteo" ? "contour" : type, meteo: type === "meteo" };
}
