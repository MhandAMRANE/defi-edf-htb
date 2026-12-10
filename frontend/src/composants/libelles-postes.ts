import { CORSE_BOUNDS } from "./limites-corse.ts";

// Repères de lecture de la carte. Coordonnées des mairies issues de l’API
// Découpage administratif (champ mairie), arrondies au centième de degré.
// https://geo.api.gouv.fr/decoupage-administratif/communes
const SECTEURS = [
  { libelle: "Secteur d’Ajaccio", lat: 41.92, lon: 8.74 },
  { libelle: "Secteur de Bastia", lat: 42.70, lon: 9.45 },
  { libelle: "Secteur de Calvi", lat: 42.57, lon: 8.76 },
  { libelle: "Secteur de Corte", lat: 42.31, lon: 9.15 },
  { libelle: "Secteur de Porto-Vecchio", lat: 41.59, lon: 9.28 },
];

export function libellePoste({ nom, lat, lon }: { nom: string; lat?: number | null; lon?: number | null }): string {
  const [[sud, ouest], [nord, est]] = CORSE_BOUNDS;
  if (typeof lat !== "number" || typeof lon !== "number" ||
      !(lat >= sud && lat <= nord && lon >= ouest && lon <= est)) return nom;

  // Distance dans le plan tangent local, suffisante à l’échelle de l’île.
  const echelleLongitude = Math.cos(lat * Math.PI / 180);
  let secteur = SECTEURS[0];
  let minimum = Infinity;
  for (const candidat of SECTEURS) {
    const distance = (lat - candidat.lat) ** 2 + ((lon - candidat.lon) * echelleLongitude) ** 2;
    if (distance < minimum) {
      minimum = distance;
      secteur = candidat;
    }
  }
  return `${secteur.libelle} · ${nom}`;
}
