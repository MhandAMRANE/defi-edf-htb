import type { GeoJsonObject } from "geojson";

export const ATTRIBUTION_CORSE =
  'Contour Corse : <a href="https://www.data.gouv.fr/datasets/contours-administratifs" target="_blank" rel="noopener noreferrer">data.gouv.fr · IGN Admin Express</a> — <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener noreferrer">ODbL 1.0</a>';

let chargement: Promise<GeoJsonObject> | null = null;

export function chargerContour(): Promise<GeoJsonObject> {
  chargement ??= fetch(`${import.meta.env.BASE_URL}contour-corse.geojson`)
    .then((reponse) => {
      if (!reponse.ok) throw new Error("Contour local indisponible");
      return reponse.json() as Promise<GeoJsonObject>;
    })
    .catch((erreur) => {
      chargement = null;
      throw erreur;
    });
  return chargement;
}
