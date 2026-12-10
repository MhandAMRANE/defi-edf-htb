import { useEffect } from "react";
import { latLngBounds, point } from "leaflet";
import { useMap } from "react-leaflet";

import { CORSE_BOUNDS, ZOOM_MIN_CORSE, ZOOM_MAX_CORSE } from "./limites-corse";

/** Maintient les déplacements et le dézoom dans le territoire de consultation. */
export default function LimitesCorse() {
  const carte = useMap();
  useEffect(() => {
    const limites = latLngBounds(CORSE_BOUNDS);
    function actualiser() {
      const taille = carte.getSize();
      if (taille.x === 0 || taille.y === 0) return;
      const marge = point(Math.min(80, taille.x / 4), Math.min(80, taille.y / 4));
      carte.setMinZoom(Math.max(ZOOM_MIN_CORSE, Math.min(ZOOM_MAX_CORSE, carte.getBoundsZoom(limites, false, marge))));
      carte.panInsideBounds(limites, { animate: false });
    }

    carte.setMaxZoom(ZOOM_MAX_CORSE);
    // Leaflet applique aussi cette borne aux déplacements des vues A/B synchronisées.
    carte.setMaxBounds(limites);
    actualiser();
    carte.on("resize", actualiser);
    const observation = new ResizeObserver(actualiser);
    observation.observe(carte.getContainer());
    return () => {
      observation.disconnect();
      carte.off("resize", actualiser);
    };
  }, [carte]);
  return null;
}
