import type { LatLngTuple, PathOptions } from "leaflet";

export const memePoint = (a: LatLngTuple, b: LatLngTuple) => a[0] === b[0] && a[1] === b[1];
export const memeParcours = (a: LatLngTuple[], b: LatLngTuple[]) => a.length === b.length && a.every((point, i) => memePoint(point, b[i]));
export function memeStyle(a?: PathOptions, b?: PathOptions) {
  if (!a || !b) return a === b;
  const cles = Object.keys(a) as (keyof PathOptions)[];
  return cles.length === Object.keys(b).length && cles.every(cle => a[cle] === b[cle] && Object.hasOwn(b, cle));
}
