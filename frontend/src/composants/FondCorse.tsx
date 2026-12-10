// Contour local de la seule région 94, édition 2026, généralisation 1000 m.
// Source et dérivation sont aussi conservées dans le GeoJSON livré au jury.
import { useEffect, useState } from "react";
import { GeoJSON, Pane } from "react-leaflet";
import type { PathOptions } from "leaflet";
import type { GeoJsonObject } from "geojson";

export const ATTRIBUTION_CORSE =
  'Contour Corse : <a href="https://www.data.gouv.fr/datasets/contours-administratifs" target="_blank" rel="noopener noreferrer">data.gouv.fr · IGN Admin Express</a> — <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener noreferrer">ODbL 1.0</a>';

const STYLE_CONTOUR: PathOptions = { color: "#a5afa4", weight: 1.2, fillColor: "#eef0e7", fillOpacity: 1, opacity: 1 };

let chargement: Promise<GeoJsonObject> | null = null;

function chargerContour(): Promise<GeoJsonObject> {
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

// Sous les tuiles OSM et les ouvrages : visible sans accès Internet.
// Aucun clic, infobulle ni donnée d'infrastructure dans ce fond administratif.
export default function FondCorse({ visible }: { visible: boolean }) {
  const [contour, setContour] = useState<GeoJsonObject | null>(null);
  useEffect(() => {
    if (!visible || contour) return;
    let actif = true;
    chargerContour().then((donnees) => { if (actif) setContour(donnees); }).catch(() => {});
    return () => { actif = false; };
  }, [visible, contour]);
  return (
    <Pane name="fond-corse-local" style={{ zIndex: 190, pointerEvents: "none" }}>
      {visible && contour && <GeoJSON data={contour} interactive={false} attribution={ATTRIBUTION_CORSE}
        style={STYLE_CONTOUR} />}
    </Pane>
  );
}
