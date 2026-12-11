import { useEffect, useMemo, useRef } from "react";
import { DomUtil } from "leaflet";
import { useMap } from "react-leaflet";
import type { GeoJsonObject, Geometry } from "geojson";
import { lisible, usePeriode, type Situation } from "../api";
import { couleurHeatmap, intensiteHeatmap, MAX_CONSOMMATION_MW, pointsHeatmap, semaineSuivanteHeatmap, type MetriqueHeatmap } from "../heatmap";
import { ATTRIBUTION_CORSE } from "./contour-corse";
import "./heatmap.css";
import AideHeatmap from "./AideHeatmap";

export type ModeHeatmap = MetriqueHeatmap | null;

export function CommandesHeatmap({ mode, onMode, situation, actualisation, contourPret, erreurContour, onReessayer, onInstant }: {
  mode: ModeHeatmap; onMode: (mode: ModeHeatmap) => void; situation: Situation; actualisation: boolean;
  contourPret: boolean; erreurContour: boolean; onReessayer: () => void; onInstant?: (instant: string) => void;
}) {
  const nombre = mode ? pointsHeatmap(situation, mode).length : 0;
  const periode = usePeriode();
  const suivant = mode === "consommation" && !nombre && situation.donnees.couvert ? semaineSuivanteHeatmap(situation.instant, periode) : null;
  const commandes = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = commandes.current;
    const cadre = element?.closest<HTMLElement>(".carte-cadre");
    if (!element || !cadre) return;
    const mesurer = () => cadre.style.setProperty("--hauteur-commandes-heatmap", `${element.getBoundingClientRect().height}px`);
    mesurer();
    const observation = new ResizeObserver(mesurer);
    observation.observe(element);
    return () => { observation.disconnect(); cadre.style.removeProperty("--hauteur-commandes-heatmap"); };
  }, []);
  return <div ref={commandes} className="carte-affichage">
    <div className="carte-affichage-commandes">
      <div className="carte-affichage-modes" role="group" aria-label="Type de carte">
        <button type="button" aria-pressed={mode === null} onClick={() => onMode(null)}>Réseau</button>
        <button type="button" aria-pressed={mode !== null} onClick={() => onMode(mode ?? "consommation")}>Heatmap</button>
      </div>
      {mode && <label className="heatmap-metrique">Afficher
        <select aria-label="Donnée de la heatmap" value={mode} onChange={event => onMode(event.target.value as MetriqueHeatmap)}>
          <option value="consommation">Consommation · MW</option>
          <option value="risque">Risque d’alimentation</option>
        </select>
      </label>}
      {mode && <AideHeatmap mode={mode} />}
    </div>
    {mode && <div className="heatmap-information">
      <div className="heatmap-echelle" aria-label={mode === "consommation" ? `Échelle fixe de 0 à ${MAX_CONSOMMATION_MW} mégawatts et plus` : "Bleu : alimenté, jaune : menacé N moins 1, rouge : sans alimentation"}>
        <span className="heatmap-gradient" aria-hidden="true" />
        <div>{mode === "consommation" ? <><span>0</span><span>{MAX_CONSOMMATION_MW / 2} MW</span><span>≥ {MAX_CONSOMMATION_MW} MW</span></> : <><span>Alimenté</span><span>Menacé</span><span>Coupé</span></>}</div>
      </div>
      <p className="heatmap-instant">{lisible(situation.instant)}{actualisation && " · actualisation…"}</p>
      {mode === "risque" && <p className="heatmap-repere">Couleurs = alimentation et exposition à une perte supplémentaire.</p>}
      {(!situation.donnees.couvert || !nombre || erreurContour || !contourPret || mode === "risque") && <p className="heatmap-explication" role="status">{!situation.donnees.couvert ? "Hors couverture : heatmap indisponible." : !nombre ? <>
        {mode === "consommation" ? `Aucune consommation renseignée pour la semaine ${situation.semaine}.` : "Aucune valeur connue pour cette date."}
        {suivant && onInstant && <>{" "}<button className="lien" type="button" disabled={actualisation} onClick={() => onInstant(suivant)}>Voir la semaine suivante</button></>}
      </> : erreurContour ? <>Contour de la heatmap indisponible. <button className="lien" type="button" onClick={onReessayer}>Réessayer</button></> : !contourPret ? "Chargement de la heatmap…" : "État et exposition à une perte supplémentaire des postes"}</p>}
    </div>}
  </div>;
}

/** Une couche visuelle : les ouvrages au-dessus gardent leurs clics et leurs valeurs exactes. */
export default function CarteHeatmap({ situation, metrique, contour }: { situation: Situation; metrique: MetriqueHeatmap; contour: GeoJsonObject | null }) {
  const carte = useMap();
  const toile = useRef<HTMLCanvasElement | null>(null);
  const animation = useRef(0);
  const precedente = useRef<MetriqueHeatmap | null>(null);
  const points = useMemo(() => pointsHeatmap(situation, metrique), [situation, metrique]);

  useEffect(() => {
    const pane = carte.getPane("heatmap-reseau") ?? carte.createPane("heatmap-reseau");
    pane.style.zIndex = "300";
    pane.style.pointerEvents = "none";
    const canvas = document.createElement("canvas");
    canvas.className = "heatmap-toile leaflet-zoom-hide";
    canvas.setAttribute("aria-hidden", "true");
    pane.appendChild(canvas);
    carte.attributionControl?.addAttribution(ATTRIBUTION_CORSE);
    toile.current = canvas;
    return () => {
      cancelAnimationFrame(animation.current);
      canvas.remove();
      carte.attributionControl?.removeAttribution(ATTRIBUTION_CORSE);
      toile.current = null;
    };
  }, [carte]);

  useEffect(() => {
    const canvas = toile.current;
    if (!canvas) return;
    // Chaque échantillon porte une valeur, pas une densité : deux postes proches
    // ne doivent pas créer une surconsommation ou un risque artificiel.
    const dessiner = (animer = false) => {
      cancelAnimationFrame(animation.current);
      const taille = carte.getSize();
      const largeur = Math.ceil(taille.x), hauteur = Math.ceil(taille.y);
      if (largeur <= 0 || hauteur <= 0) return;
      const avant = document.createElement("canvas");
      avant.width = canvas.width; avant.height = canvas.height;
      avant.getContext("2d")?.drawImage(canvas, 0, 0);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.ceil(largeur * ratio); canvas.height = Math.ceil(hauteur * ratio);
      canvas.style.width = `${largeur}px`; canvas.style.height = `${hauteur}px`;
      DomUtil.setPosition(canvas, carte.containerPointToLayerPoint([0, 0]));
      const contexte = canvas.getContext("2d");
      if (!contexte || !points.length) return;
      // Sans contour, attendre : aucune zone ne doit suggérer une mesure en mer.
      if (!contour) return;
      const masque = new Path2D();
      const tracer = (geometry: Geometry) => {
        if (geometry.type === "GeometryCollection") return geometry.geometries.forEach(tracer);
        const polygones = geometry.type === "MultiPolygon" ? geometry.coordinates : geometry.type === "Polygon" ? [geometry.coordinates] : [];
        for (const polygone of polygones) for (const anneau of polygone) {
          anneau.forEach(([lon, lat], index) => {
            const pixel = carte.latLngToContainerPoint([lat, lon]);
            if (index === 0) masque.moveTo(pixel.x, pixel.y); else masque.lineTo(pixel.x, pixel.y);
          });
          masque.closePath();
        }
      };
      const geo = contour as GeoJSON.GeoJSON;
      if (geo.type === "FeatureCollection") geo.features.forEach(feature => { if (feature.geometry) tracer(feature.geometry); });
      else if (geo.type === "Feature") { if (geo.geometry) tracer(geo.geometry); }
      else tracer(geo);
      const maille = 5;
      const champ = document.createElement("canvas");
      champ.width = Math.ceil(largeur / maille); champ.height = Math.ceil(hauteur / maille);
      const ctx = champ.getContext("2d");
      if (!ctx) return;
      const image = ctx.createImageData(champ.width, champ.height);
      const echantillons = points.map(p => ({ pixel: carte.latLngToContainerPoint([p.lat, p.lon]), valeur: intensiteHeatmap(p.valeur, metrique) }));
      // Portée géographique constante (~35 km), indépendante du zoom et de la date.
      const centre = carte.getCenter();
      const rayon = Math.max(1, carte.latLngToContainerPoint(centre).distanceTo(carte.latLngToContainerPoint([centre.lat + .32, centre.lng])));
      const rayon2 = rayon * rayon;
      for (let y = 0; y < champ.height; y++) for (let x = 0; x < champ.width; x++) {
        let poids = 0, total = 0, presence = 0;
        for (const e of echantillons) {
          const distance2 = (e.pixel.x - (x + .5) * maille) ** 2 + (e.pixel.y - (y + .5) * maille) ** 2;
          if (distance2 >= rayon2) continue;
          const influence = (1 - distance2 / rayon2) ** 2;
          // Pondération par proximité : la couleur reste fidèle au poste au centre
          // d’une zone, même lorsqu’il est entouré de postes à faible valeur.
          const ponderation = influence / Math.max(distance2, rayon2 * .0004);
          poids += ponderation; total += ponderation * e.valeur;
          presence = Math.max(presence, influence);
        }
        if (!poids) continue;
        const couleur = couleurHeatmap(total / poids);
        const index = (y * champ.width + x) * 4;
        image.data[index] = couleur[0]; image.data[index + 1] = couleur[1]; image.data[index + 2] = couleur[2];
        image.data[index + 3] = Math.round(200 * Math.min(1, presence * 3));
      }
      ctx.putImageData(image, 0, 0);
      const cible = document.createElement("canvas");
      cible.width = canvas.width; cible.height = canvas.height;
      const ctxCible = cible.getContext("2d")!;
      ctxCible.scale(ratio, ratio);
      ctxCible.clip(masque, "evenodd");
      ctxCible.imageSmoothingEnabled = true;
      ctxCible.drawImage(champ, 0, 0, largeur, hauteur);
      const debut = performance.now();
      const fluide = animer && avant.width === canvas.width && avant.height === canvas.height && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const afficher = () => {
        const progression = fluide ? Math.min(1, (performance.now() - debut) / 420) : 1;
        contexte.clearRect(0, 0, canvas.width, canvas.height);
        contexte.globalAlpha = 1 - progression;
        contexte.drawImage(avant, 0, 0);
        contexte.globalAlpha = progression;
        contexte.drawImage(cible, 0, 0);
        contexte.globalAlpha = 1;
        if (progression < 1) animation.current = requestAnimationFrame(afficher);
      };
      afficher();
    };
    dessiner(precedente.current === metrique);
    precedente.current = metrique;
    const actualiser = () => dessiner();
    carte.on("moveend zoomend resize viewreset", actualiser);
    return () => {
      cancelAnimationFrame(animation.current);
      carte.off("moveend zoomend resize viewreset", actualiser);
    };
  }, [carte, points, contour, metrique]);
  return null;
}
