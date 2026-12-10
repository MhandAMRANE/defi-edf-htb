import { useLayoutEffect, useState } from "react";
import { tileLayer } from "leaflet";
import { useMap } from "react-leaflet";
import { activerTuilesOsm } from "./tuiles-osm";

export default function FondOpenStreetMap({ visible }: { visible: boolean }) {
  const carte = useMap();
  const [tuiles] = useState(() => tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    className: "fond-carte",
    updateWhenIdle: true,
  }));

  useLayoutEffect(() => () => { tuiles.remove(); }, [tuiles]);
  useLayoutEffect(() => {
    if (visible) return activerTuilesOsm(carte, tuiles);
  }, [carte, tuiles, visible]);

  return null;
}
