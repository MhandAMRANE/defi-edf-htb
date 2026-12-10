import { useEffect, useState } from "react";
import type { GeoJsonObject } from "geojson";
import { chargerContour } from "./contour-corse";

export function useContourHeatmap(actif: boolean) {
  const [contour, setContour] = useState<GeoJsonObject | null>(null);
  const [erreur, setErreur] = useState(false);
  const [tentative, setTentative] = useState(0);
  useEffect(() => {
    if (!actif || contour) return;
    let courant = true;
    chargerContour().then(data => { if (courant) { setContour(data); setErreur(false); } })
      .catch(() => { if (courant) setErreur(true); });
    return () => { courant = false; };
  }, [actif, contour, tentative]);
  return { contour, erreur, reessayer: () => { setErreur(false); setTentative(t => t + 1); } };
}
