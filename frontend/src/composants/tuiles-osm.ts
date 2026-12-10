import type { Map, TileLayer } from "leaflet";

const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

export function activerTuilesOsm(carte: Map, tuiles: TileLayer) {
  if (carte.hasLayer(tuiles)) {
    // Leaflet réutilise les images du cadrage et complète la grille si la vue a bougé.
    for (const [type, ecouter] of Object.entries(tuiles.getEvents?.() ?? {})) carte.on(type, ecouter, tuiles);
    carte.fire("viewreset");
  } else {
    tuiles.addTo(carte);
  }

  carte.attributionControl?.addAttribution(ATTRIBUTION);
  const evenements = Object.entries(tuiles.getEvents?.() ?? {});
  return () => {
    // Les fonds locaux gardent la dernière grille masquée, sans demander de tuiles.
    for (const [type, ecouter] of evenements) carte.off(type, ecouter, tuiles);
    carte.attributionControl?.removeAttribution(ATTRIBUTION);
  };
}
