// La carte du réseau, réutilisée par 3 écrans (Vue réseau, Comparer, Détail d'une ligne).
// On lui donne l'état des lignes et elle colore chaque ligne ; elle ne fait aucun appel à l'API.
import { useEffect } from "react";
import {
  MapContainer,
  TileLayer,
  Polyline,
  CircleMarker,
  Tooltip,
  Popup,
  useMap,
  useMapEvents,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import {
  COULEURS,
  LIBELLES,
  type EtatLigne,
  type Feature,
  type Equipement,
} from "../api";

// Position d'une carte : son centre [lat, lon] et son niveau de zoom
export type Vue = { centre: [number, number]; zoom: number };

// Petit composant invisible, placé DANS la carte, qui la synchronise avec une position partagée :
// - quand l'utilisateur bouge la carte, il prévient le parent (onVueChange) ;
// - quand la position partagée change (l'autre carte a bougé), il déplace cette carte.
function Synchro({
  vue,
  onVueChange,
}: {
  vue: Vue;
  onVueChange: (v: Vue) => void;
}) {
  const carte = useMap();
  useMapEvents({
    moveend: () => {
      const c = carte.getCenter();
      const nouvelle: Vue = { centre: [c.lat, c.lng], zoom: carte.getZoom() };
      // on ne prévient que si la position a vraiment changé (sinon les deux cartes se renverraient la balle)
      if (
        nouvelle.zoom !== vue.zoom ||
        Math.abs(nouvelle.centre[0] - vue.centre[0]) > 1e-6 ||
        Math.abs(nouvelle.centre[1] - vue.centre[1]) > 1e-6
      ) {
        onVueChange(nouvelle);
      }
    },
  });
  useEffect(() => {
    carte.setView(vue.centre, vue.zoom, { animate: false });
  }, [carte, vue]);
  return null;
}

// Petit composant invisible qui cadre la carte sur une liste de points (ex. la ligne choisie)
function Cadrer({ points }: { points: [number, number][] }) {
  const carte = useMap();
  const cle = JSON.stringify(points);
  useEffect(() => {
    if (points.length)
      carte.fitBounds(points, { padding: [24, 24], maxZoom: 10 });
  }, [carte, cle]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// Deux circuits entre les mêmes postes (« Poste11-Poste21_A » et « _B ») se superposeraient :
// on écarte légèrement le A d'un côté et le B de l'autre, perpendiculairement à la ligne.
function decaler2eCircuit(
  nom: string,
  points: [number, number][],
): [number, number][] {
  const sens = nom.endsWith("_A") ? 1 : nom.endsWith("_B") ? -1 : 0;
  if (!sens || points.length < 2) return points;
  const [[lat1, lon1], [lat2, lon2]] = [points[0], points.at(-1)!];
  const longueur = Math.hypot(lat2 - lat1, lon2 - lon1) || 1;
  const ecart = 0.006 * sens; // environ 600 m
  const [dLat, dLon] = [
    (-(lon2 - lon1) / longueur) * ecart,
    ((lat2 - lat1) / longueur) * ecart,
  ];
  return points.map(([lat, lon]) => [lat + dLat, lon + dLon]);
}

type Props = {
  reseau: Feature[]; // postes et lignes (GeoJSON de /reseau)
  etats?: EtatLigne[]; // état de chaque ligne à l'instant choisi
  postesARisque?: string[];
  equipements?: Equipement[];
  afficherNoms?: boolean;
  afficherTransits?: boolean;
  afficherFond?: boolean;
  onClicPoste?: (id: number) => void;
  onClicEquipement?: (id: string) => void;
  postesIsoles?: string[]; // postes à dessiner en rouge
  lignesSurlignees?: number[]; // lignes à mettre en évidence (comparaison, fiche)
  onClicLigne?: (id: number) => void; // que faire quand on clique sur une ligne
  hauteur?: number;
  vue?: Vue; // facultatif : position partagée avec une autre carte
  onVueChange?: (v: Vue) => void;
};

export default function CarteReseau({
  reseau,
  etats = [],
  postesARisque = [],
  equipements = [],
  afficherNoms = false,
  afficherTransits = false,
  afficherFond = true,
  onClicPoste,
  onClicEquipement,
  postesIsoles = [],
  lignesSurlignees = [],
  onClicLigne,
  hauteur = 520,
  vue,
  onVueChange,
}: Props) {
  const etatDe = (id: number) => etats.find((e) => e.ligne_id === id);
  const lignes = reseau.filter((f) => f.properties.objet === "ligne");
  const postes = reseau.filter((f) => f.properties.objet === "poste");
  const surlignage = lignesSurlignees.length > 0;

  return (
    <MapContainer
      center={[42.15, 9.1]}
      zoom={8}
      zoomSnap={0.25}
      style={{ height: hauteur }}
      className="carte"
    >
      {afficherFond && (
        <TileLayer
          attribution="&copy; OpenStreetMap"
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
      )}
      {vue && onVueChange && <Synchro vue={vue} onVueChange={onVueChange} />}
      {/* Sans position imposée : on cadre la carte sur l'ensemble des postes */}
      {!vue && lignesSurlignees.length !== 1 && (
        <Cadrer
          points={postes.map(
            (f) =>
              [f.geometry.coordinates[1], f.geometry.coordinates[0]] as [
                number,
                number,
              ],
          )}
        />
      )}
      {/* Une seule ligne mise en évidence (fiche d'une ligne) : on zoome dessus */}
      {!vue && lignesSurlignees.length === 1 && (
        <Cadrer
          points={(
            lignes.find((f) => f.properties.id === lignesSurlignees[0])
              ?.geometry.coordinates ?? []
          ).map(([lon, lat]: number[]) => [lat, lon])}
        />
      )}

      {lignes.map((f) => {
        const id = f.properties.id;
        const e = etatDe(id);
        const etat = e?.etat ?? "inconnu";
        const enAvant = lignesSurlignees.includes(id);
        // GeoJSON donne [longitude, latitude] ; Leaflet attend [latitude, longitude]
        const points = decaler2eCircuit(
          f.properties.nom,
          f.geometry.coordinates.map(([lon, lat]: number[]) => [lat, lon]),
        );
        return (
          <Polyline
            key={id}
            positions={points}
            eventHandlers={{ click: () => onClicLigne?.(id) }}
            pathOptions={{
              color:
                e?.connectee === false && etat === "en_service"
                  ? COULEURS.hors_service
                  : COULEURS[etat],
              weight: enAvant ? 9 : etat === "en_service" ? 4 : 7,
              // si on surligne certaines lignes, les autres deviennent pâles
              opacity: surlignage && !enAvant ? 0.3 : 1,
              dashArray:
                etat === "travaux" || e?.connectee === false
                  ? "10 8"
                  : undefined,
            }}
          >
            <Tooltip
              key={`${afficherNoms}-${afficherTransits}`}
              permanent={afficherNoms || afficherTransits}
              direction={
                f.properties.nom.endsWith("_A")
                  ? "top"
                  : f.properties.nom.endsWith("_B")
                    ? "bottom"
                    : "center"
              }
              className="etiquette-ligne"
            >
              {afficherNoms || !afficherTransits ? f.properties.nom : ""}
              {afficherTransits ? ` · ${e?.transit_mw ?? "—"} MW` : ""}
            </Tooltip>
            <Popup>
              <strong>{f.properties.nom}</strong>
              <p>
                {LIBELLES[etat]}
                {e?.motif ? ` : ${e.motif}` : ""}
              </p>
              {e?.annotation && <p>{e.annotation}</p>}
              {e?.contraintes_actives?.map((c) => (
                <p key={c}>{c}</p>
              ))}
              <button onClick={() => onClicLigne?.(id)}>
                Consulter cet ouvrage
              </button>
            </Popup>
          </Polyline>
        );
      })}

      {postes.map((f) => {
        const [lon, lat] = f.geometry.coordinates;
        const isole = postesIsoles.includes(f.properties.nom);
        const risque = postesARisque.includes(f.properties.nom);
        return (
          <CircleMarker
            key={`p${f.properties.id}`}
            center={[lat, lon]}
            radius={isole || risque ? 10 : 6}
            eventHandlers={{ click: () => onClicPoste?.(f.properties.id) }}
            pathOptions={{
              color: isole ? "#E24B4A" : risque ? "#ba7517" : "#2C2C2A",
              fillColor: isole ? "#E24B4A" : risque ? "#fce5b5" : "#fff",
              fillOpacity: 1,
            }}
          >
            <Tooltip
              key={String(afficherNoms)}
              permanent={afficherNoms}
              direction="top"
            >
              {f.properties.nom} ({f.properties.tension_kv} kV)
              {isole ? " : ISOLÉ" : risque ? " : RISQUE N-1" : ""}
            </Tooltip>
          </CircleMarker>
        );
      })}
      {equipements.map((e, i) => {
        const p = postes.find((p) => p.properties.nom === e.poste);
        if (!p) return null;
        const [lon, lat] = p.geometry.coordinates;
        return (
          <CircleMarker
            key={`e-${e.id}`}
            center={[lat + 0.013 + (i % 3) * 0.007, lon + 0.015]}
            radius={5}
            pathOptions={{
              color: COULEURS[e.etat],
              fillColor: COULEURS[e.etat],
              fillOpacity: 1,
            }}
            eventHandlers={{ click: () => onClicEquipement?.(e.id) }}
          >
            <Tooltip>
              {e.nom} · {e.type} · {LIBELLES[e.etat]}
            </Tooltip>
            <Popup>
              <strong>{e.nom}</strong>
              <p>
                {e.type} · {e.poste} · {LIBELLES[e.etat]}
              </p>
              <button onClick={() => onClicEquipement?.(e.id)}>
                Consulter cet équipement
              </button>
            </Popup>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
