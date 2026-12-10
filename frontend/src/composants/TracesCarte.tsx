import { useState } from "react";
import { CircleMarker, Polyline, type CircleMarkerProps, type PolylineProps } from "react-leaflet";
import type { LatLngTuple } from "leaflet";
import { memeParcours, memePoint, memeStyle } from "./valeurs-trace";

// React Leaflet déclenche une écriture SVG dès qu'une référence de coordonnées
// ou de style change. Deux réponses pour des dates différentes peuvent avoir
// exactement le même tracé. Les événements et le contenu du popup restent à jour.
function useValeurTrace<T>(valeur: T, egale: (a: T, b: T) => boolean): T {
  const [precedente, setPrecedente] = useState(valeur);
  if (valeur === precedente || egale(valeur, precedente)) return precedente;
  setPrecedente(valeur);
  return valeur;
}

export function TraceLigne({ positions, pathOptions, ...props }: Omit<PolylineProps, "positions"> & { positions: LatLngTuple[] }) {
  const parcours = useValeurTrace(positions, memeParcours);
  const style = useValeurTrace(pathOptions, memeStyle);
  return <Polyline {...props} positions={parcours} pathOptions={style} />;
}

export function PointCarte({ center, pathOptions, ...props }: Omit<CircleMarkerProps, "center"> & { center: LatLngTuple }) {
  const centre = useValeurTrace(center, memePoint);
  const style = useValeurTrace(pathOptions, memeStyle);
  return <CircleMarker {...props} center={centre} pathOptions={style} />;
}
