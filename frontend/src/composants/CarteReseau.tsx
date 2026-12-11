// Carte de la situation et déploiement du poste sélectionné dans le même graphe.
//
// Codage visuel (principe : 90 % de gris, la couleur seulement pour ce qui demande l'attention) :
//   ligne en service        gris fin            (épaisseur ∝ transit si la couche « transits » est activée)
//   ligne critique (N-1)    orange              sa perte couperait des postes
//   consignée (travaux)     bleu, tirets        fictive : bleu, pointillés ; perte simulée : rouge, pointillés
//   poste normal            petit rond blanc
//   poste menacé (N-1)      rond orange, plus gros
//   poste sans alimentation rond rouge, encore plus gros
// Les noms et les informations du réseau s'affichent uniquement au clic.
//   équipement interne consigné : contour bleu épais
// En comparaison, ce qui est identique sur l'autre carte est estompé (figure / fond) : seules les différences ressortent.
import { Fragment, useEffect, useRef, useState, useSyncExternalStore, useCallback, type ReactNode } from "react";
import { CRS, latLng, point, divIcon, type Map as CarteLeaflet } from "leaflet";
import { MapContainer, Marker, Pane, ScaleControl, Tooltip, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { FILTRE_VIDE, filtreActif, retenu, styleLigneMode, stylePosteMode, texteLigne, textePoste, type FiltrePostes, type ModeLignes, type ModePostes } from "../modes";
import { C, LIBELLE_ETAT, duree, mw, type FondCarte, type Grandeurs, type RepriseHTA, type Annotation, type LigneSituation, type PosteSituation, type Selection, type Situation, type SolutionSecours, type Scenario, type DetailPoste, parametres, useChargement } from "../api";
import FondCorse from "./FondCorse";
import PopupCarte from "./PopupCarte";
import { useContourHeatmap } from "./useContourHeatmap";
import CarteTemperature from "./CarteTemperature";
import CarteHeatmap, { CommandesHeatmap, type ModeHeatmap } from "./CarteHeatmap";
import LegendeCarte from "./LegendeCarte";
import { PointCarte, TraceLigne } from "./TracesCarte";
import FondOpenStreetMap from "./FondOpenStreetMap";
import PosteSurCarte from "./PosteSurCarte";
import { useNomsPostes } from "./noms-postes";
import DeploiementPoste, { type EmprisePoste } from "./DeploiementPoste";
import { dispositionPoste, ENTETE_POSTE, raccordPoste, pointSurParcours } from "./geometrie-poste";
import LimitesCorse from "./LimitesCorse";
import { clavierOuvrage } from "./accessibilite-carte";
import { CORSE_BOUNDS, ZOOM_MAX_CORSE } from "./limites-corse";
import "../map-tools.css";

export type Vue = { centre: [number, number]; zoom: number };

// Gère la vue de la carte :
//  - au départ le conteneur cadre les postes ; un redimensionnement préserve la vue ;
//  - en comparaison, quand l'utilisateur déplace une carte, l'autre suit (onVue / vue partagée).
// Les déplacements faits par le programme ne sont pas renvoyés à l'autre carte (sinon elles se renverraient la balle).
function GestionVue({ cadre, vue, onVue, recentrage, posteDeplie, cadrageLigne, pointsLigne }: { cadre: [number, number][]; vue?: Vue; onVue?: (v: Vue) => void; recentrage?: number; posteDeplie: boolean; cadrageLigne?: { nom: string }; pointsLigne?: [number, number][] }) {
  const carte = useMap();
  const auto = useRef(false);
  const programme = (action: () => void) => { auto.current = true; action(); auto.current = false; };
  const publierVue = () => {
    const centre = carte.getCenter();
    onVue?.({ centre: [centre.lat, centre.lng], zoom: carte.getZoom() });
  };
  useMapEvents({
    moveend: () => { if (!auto.current) publierVue(); },
  });
  useEffect(() => {
    const obs = new ResizeObserver(() => programme(() => {
      // Leaflet compense la différence de taille pour conserver le centre géographique.
      carte.invalidateSize({ pan: true, animate: false });
      carte.getContainer().style.setProperty("--hauteur-carte", `${carte.getContainer().clientHeight}px`);
      // le calque des lignes et postes doit être recalé sur le fond après ce changement de taille
      requestAnimationFrame(() => {
        if (!carte.getPane("mapPane")) return;
        programme(() => carte.fire("viewreset").fire("moveend"));
        publierVue();
      });
    }));
    obs.observe(carte.getContainer());
    return () => obs.disconnect();
  }, [carte]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (recentrage === undefined || (recentrage === 0 && posteDeplie)) return;
    programme(() => {
      carte.invalidateSize({ pan: false });
      carte.fitBounds(cadre, { padding: [40, 40], maxZoom: 10.5, animate: false });
    });
    // Le premier cadrage et le recentrage donnent aussi leur position à la carte B.
    publierVue();
  }, [carte, recentrage]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!vue) return;
    const c = carte.getCenter();
    if (carte.getZoom() !== vue.zoom || Math.abs(c.lat - vue.centre[0]) > 1e-6 || Math.abs(c.lng - vue.centre[1]) > 1e-6)
      programme(() => carte.setView(vue.centre, vue.zoom, { animate: false }));
  }, [carte, vue]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!cadrageLigne || !pointsLigne?.length) return;
    programme(() => carte.fitBounds(pointsLigne, { padding: [48, 48], maxZoom: 12, animate: false }));
    publierVue();
  }, [carte, cadrageLigne]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

type PositionsLigne = (ligne: LigneSituation, postes: Record<string, PosteSituation>) => [number, number][];

// Les circuits parallèles restent séparés de dix pixels, à toutes les échelles.
// Leur zone de clic de huit pixels laisse chaque circuit accessible séparément.
function positions(ligne: LigneSituation, postes: Record<string, PosteSituation>, carte: CarteLeaflet, zoom: number): [number, number][] {
  const a = postes[ligne.depart], b = postes[ligne.arrivee];
  const sens = ligne.nom.endsWith("_A") ? 1 : ligne.nom.endsWith("_B") ? -1 : 0;
  const debut = carte.project([a.lat, a.lon], zoom), fin = carte.project([b.lat, b.lon], zoom);
  const longueur = debut.distanceTo(fin) || 1;
  const dx = -(fin.y - debut.y) / longueur * 5 * sens;
  const dy = (fin.x - debut.x) / longueur * 5 * sens;
  return [debut, fin].map(point => {
    const position = carte.unproject([point.x + dx, point.y + dy], zoom);
    return [position.lat, position.lng];
  });
}

// La projection se recalcule après un zoom, à l'intérieur du contexte Leaflet.
function GeometrieCircuits({ poste, detail, voisins, cadrageAutomatique, children }: { poste: PosteSituation | null; detail: DetailPoste | null; voisins: PosteSituation[]; cadrageAutomatique: boolean; children: (positionsLigne: PositionsLigne, emprise: EmprisePoste | null) => ReactNode }) {
  const carte = useMap();
  const suivreZoom = useCallback((actualiser: () => void) => {
    carte.on("zoomend viewreset", actualiser);
    return () => { carte.off("zoomend viewreset", actualiser); };
  }, [carte]);
  const zoom = useSyncExternalStore(suivreZoom, () => carte.getZoom());
  const [taille, setTaille] = useState(carte.getSize());
  useMapEvents({ resize: () => setTaille(carte.getSize()) });
  // En comparaison, GestionVue possède seule la caméra partagée. Masquer un schéma
  // en changeant de fond ne doit ni restaurer une ancienne vue ni recentrer une carte.
  // Dans Réseau, la vue de départ appartient à la sélection.
  useEffect(() => {
    if (!cadrageAutomatique || !poste) return;
    const precedente = { centre: carte.getCenter(), zoom: carte.getZoom() };
    return () => {
      if (carte.getPane("mapPane")) carte.setView(precedente.centre, precedente.zoom, { animate: false });
    };
  }, [carte, poste?.nom, cadrageAutomatique]); // eslint-disable-line react-hooks/exhaustive-deps

  const carteMesurable = taille.x > 0 && taille.y > 0;
  // Seule l'ouverture du poste déclenche le cadrage. Les changements de hauteur
  // de l'inspecteur reprojettent le schéma sans déplacer la vue de l'utilisateur.
  useEffect(() => {
    if (!cadrageAutomatique || !carteMesurable || !poste || !detail?.schema.jeux_de_barres.length) return;
    const disposition = dispositionPoste(detail.schema);
    const dimensions = carte.getSize();
    let cible = Math.max(carte.getZoom(), 11.5);
    // Protéger l'emprise maximale et permettre le centrage des postes côtiers
    // sans que maxBounds décale la caméra au changement de taille de la carte.
    for (; cible < ZOOM_MAX_CORSE; cible += .25) {
      const centre = carte.project([poste.lat, poste.lon], cible);
      const sudOuest = carte.project(CORSE_BOUNDS[0], cible);
      const nordEst = carte.project(CORSE_BOUNDS[1], cible);
      const demiLargeur = dimensions.x / 2 + 2, demiHauteur = dimensions.y / 2 + 2;
      const viewportDansCorse = centre.x - demiLargeur >= sudOuest.x && centre.x + demiLargeur <= nordEst.x
        && centre.y - demiHauteur >= nordEst.y && centre.y + demiHauteur <= sudOuest.y;
      const gauche = centre.x - disposition.largeur / 2 - 18;
      const haut = centre.y - (ENTETE_POSTE + 92 + (detail.schema.jeux_de_barres.length - 1) * 22) - 18;
      const masqueVoisin = voisins.some(voisin => {
        if (voisin.nom === poste.nom) return false;
        const position = carte.project([voisin.lat, voisin.lon], cible);
        return position.x > gauche && position.x < gauche + disposition.largeur + 36
          && position.y > haut && position.y < haut + disposition.hauteur + ENTETE_POSTE + 36;
      });
      if (viewportDansCorse && !masqueVoisin) break;
    }
    carte.setView([poste.lat, poste.lon], Math.min(cible, ZOOM_MAX_CORSE), { animate: false });
  }, [carte, poste?.nom, detail?.schema.jeux_de_barres.length, carteMesurable, cadrageAutomatique]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!poste || !detail?.schema.jeux_de_barres.length) return children((l, p) => positions(l, p, carte, zoom), null);
  const disposition = dispositionPoste(detail.schema);
  const echelle = Math.min(1, (taille.x - 56) / disposition.largeur, (taille.y - 100) / (disposition.hauteur + ENTETE_POSTE));
  const centre = carte.project([poste.lat, poste.lon], zoom);
  const cadre = { x: centre.x - disposition.largeur * echelle / 2,
    y: centre.y - (ENTETE_POSTE + 92 + (detail.schema.jeux_de_barres.length - 1) * 22) * echelle,
    largeur: disposition.largeur * echelle, hauteur: (disposition.hauteur + ENTETE_POSTE) * echelle };
  const geo = (point: { x: number; y: number }): [number, number] => {
    const p = carte.unproject([point.x, point.y], zoom); return [p.lat, p.lng];
  };
  const emprise: EmprisePoste = { ancre: [poste.lat, poste.lon], echelle };
  const circuit: PositionsLigne = (ligne, postes) => {
    const base = positions(ligne, postes, carte, zoom);
    const borne = disposition.bornes[ligne.nom];
    if (!borne || (ligne.depart !== poste.nom && ligne.arrivee !== poste.nom)) return base;
    const port = { x: cadre.x + borne.x * echelle, y: cadre.y + (borne.y + ENTETE_POSTE) * echelle };
    const voisin = carte.project(base[ligne.depart === poste.nom ? 1 : 0], zoom);
    const parcours = raccordPoste(port, voisin, cadre).map(geo);
    return ligne.depart === poste.nom ? parcours : parcours.reverse();
  };
  return children(circuit, emprise);
}

function repereCircuit(positions: [number, number][], fraction: number) {
  const pixels = positions.map(p => CRS.EPSG3857.latLngToPoint(latLng(p), 0));
  const repere = pointSurParcours(pixels, fraction);
  const geo = (p: { x: number; y: number }): [number, number] => {
    const l = CRS.EPSG3857.pointToLatLng(point(p.x, p.y), 0); return [l.lat, l.lng];
  };
  return { position: geo(repere.point), de: geo(repere.debut), vers: geo(repere.fin) };
}

function styleLigne(l: LigneSituation, transits: boolean, risques: boolean) {
  const largeur = transits && l.transit_mw !== null ? 1.5 + l.transit_mw / 6 : 2.5;
  switch (l.etat) {
    case "panne": return { color: C.rouge, weight: 4 };
    case "hors_service": return { color: C.texte, weight: 3, dashArray: "7 5" };
    case "degrade": return { color: C.sarcelle, weight: Math.max(largeur, 3.5), dashArray: "10 4 2 4" };
    case "inconnu": return { color: C.gris, weight: 2.5, dashArray: "3 5" };
    case "consigne": return { color: C.bleu, weight: 4, dashArray: "9 6" };
    case "consigne_fictif": return { color: C.bleu, weight: 4, dashArray: "1 7", lineCap: "round" as const };
    case "perte": return { color: C.rouge, weight: 4, dashArray: "1 7", lineCap: "round" as const };
    case "ouverte": return { color: C.bleu, weight: 2, dashArray: "3 5" };
    default: return l.critique && risques ? { color: C.orange, weight: Math.max(largeur, 3.5) } : { color: C.gris, weight: largeur };
  }
}

function stylePoste(p: PosteSituation, risques: boolean) {
  const interne = p.equipements_indisponibles.length > 0;
  const contour = { color: interne ? C.bleu : C.texte, weight: interne ? 3 : 1.2 };
  if (p.statut === "inconnu") return { rayon: 6, ...contour, fillColor: C.grisClair };
  if (p.statut === "sans_alimentation") return { rayon: 10, ...contour, fillColor: C.rouge };
  if (p.menace && risques) return { rayon: 7.5, ...contour, fillColor: C.orange };
  return { rayon: 5, ...contour, fillColor: "#fff" };
}

// ---- Plan de secours (panneau Secours) : on montre d'où vient l'électricité du poste choisi et par où elle passe
//   chemin source -> poste      prune épais, tirets animés dans le sens du courant, flèches
//   ligne à restituer           pastille ⏱ du délai
//   ligne surchargée            rouge
//   liaison 20 kV (HTA)         prune fin pointillé
//   source principale           ⚡ ; poste choisi : anneau prune
// Tout le reste passe au second plan (estompé).
function styleLigneSecours(l: LigneSituation, plan: SolutionSecours) {
  const info = plan.lignes[l.nom];
  const surLeChemin = plan.origine?.chemin.some((c) => c.ligne === l.nom);
  if (info && info.charge_pct > 100) return { style: { color: C.rouge, weight: 5 }, opacite: 1 };
  if (surLeChemin) return { style: { color: C.secours, weight: 6, dashArray: "10 8", className: "flux-secours" }, opacite: 1 };
  if (info?.role === "restituee") return { style: { color: C.secours, weight: 4, dashArray: "2 6" }, opacite: 1 };
  const base = styleLigne(l, false, false);
  return { style: base, opacite: l.etat === "en_service" ? 0.3 : 0.55 };
}
function stylePosteSecours(p: PosteSituation, plan: SolutionSecours) {
  const role = plan.postes[p.nom]?.role;
  const contour = { color: C.texte, weight: 1.2 };
  const cible = plan.origine?.poste === p.nom;
  const surLeChemin = plan.origine?.chemin.some((c) => c.de === p.nom || c.vers === p.nom);
  if (role === "coupe") return { rayon: cible ? 10 : 7, ...contour, fillColor: C.rouge, opacite: cible ? 1 : 0.5 };
  if (cible) return { rayon: 7, ...contour, fillColor: role === "menace" ? C.orange : "#fff", opacite: 1 };
  if (surLeChemin) return { rayon: 5.5, color: C.secours, weight: 2, fillColor: "#fff", opacite: 1 };
  return { rayon: 4.5, ...contour, fillColor: "#fff", opacite: 0.4 };
}
// Flèche du sens du courant, au milieu d'une ligne (angle mesuré à l'écran, sens horaire depuis l'est)
function fleche(de: [number, number], vers: [number, number], petite = false) {
  const angle = (-Math.atan2(vers[0] - de[0], (vers[1] - de[1]) * Math.cos((de[0] * Math.PI) / 180)) * 180) / Math.PI;
  return divIcon({ className: petite ? "fleche-secours petite" : "fleche-secours", html: `<span style="transform:rotate(${angle}deg)">➤</span>`, iconSize: [18, 18], iconAnchor: [9, 9] });
}
const SOURCE = divIcon({ className: "source-secours", html: "⚡", iconSize: [26, 26], iconAnchor: [13, 13] });
function stylePosteHta(p: PosteSituation, cible: string, voisins: Set<string>) {
  const contour = { color: C.texte, weight: 1.2 };
  if (p.nom === cible) return { rayon: 10, ...contour, fillColor: C.rouge, opacite: 1 };
  if (voisins.has(p.nom)) return { rayon: 7, color: C.secours, weight: 3, fillColor: "#fff", opacite: 1 };
  return { rayon: 4.5, ...contour, fillColor: "#fff", opacite: 0.4 };
}
const badge = (texte: string, genre: "htb" | "hta" = "htb") => genre === "hta"
  ? divIcon({ className: "badge-secours hta", html: texte, iconSize: [96, 20], iconAnchor: [48, 10] })
  : divIcon({ className: "badge-secours", html: texte, iconSize: [54, 20], iconAnchor: [27, 10] });

// Ce qui compte pour la comparaison : une ligne ou un poste « a changé » si son état diffère sur l'autre carte
// La pastille d'annotation : petite bulle cliquable, toujours visible (une info-bulle ne se voit qu'au survol)
const BULLE = divIcon({ className: "bulle-annotation", html: "💬", iconSize: [20, 20], iconAnchor: [10, 10] });
const BULLE_POSTE = divIcon({ className: "bulle-annotation", html: "💬", iconSize: [20, 20], iconAnchor: [-6, 22] });

function ListeNotes({ notes }: { notes: Annotation[] }) {
  return (
    <ul className="notes-popup">
      {notes.map((a, i) => <li key={a.id ?? `cfg${i}`}>{a.degrade && <b>Dégradée · </b>}{a.texte} <i>— {a.auteur}</i></li>)}
    </ul>
  );
}

const signatureLigne = (l: LigneSituation) => `${l.etat}|${l.critique}|${l.annotation ?? ""}|${l.motif ?? ""}|${l.ouverte_par ?? ""}`;
const signaturePoste = (p: PosteSituation) => `${p.statut}|${p.menace}|${p.equipements_indisponibles.join()}`;

type Props = {
  situation: Situation;
  scenario?: Scenario;
  onScenario?: (scenario: Scenario) => void;
  autre?: Situation | null;           // l'autre situation (comparaison) : ce qui est identique est estompé
  selection: Selection;
  onSelection: (s: Selection) => void;
  transits?: boolean;
  afficherMeteo?: boolean; afficherEquipements?: boolean; afficherFond?: FondCarte; afficherRisques?: boolean; actualisation?: boolean;
  vue?: Vue; onVue?: (v: Vue) => void;
  recentrage?: number;
  cadrageLigne?: { nom: string };
  cadrageAutomatiquePoste?: boolean;
  posteReduit?: string | null;
  onPosteReduit?: (nom: string | null) => void;
  hauteur: number | string;
  plan?: SolutionSecours | null;      // panneau Secours : la solution à dessiner par-dessus la situation
  discret?: boolean;                  // réseau APRÈS le plan : couleurs habituelles, le chemin de l'électricité en simple filet
  onDossier?: () => void;
  onSecours?: (poste: string) => void; // commande du poste coupé déployé dans le graphe
  reprise?: RepriseHTA | null;        // reprise par le 20 kV : le réseau 90 kV passe au second plan, les liaisons 20 kV en avant
  modeLignes?: ModeLignes; modePostes?: ModePostes; filtre?: FiltrePostes;
  grandeurs?: Grandeurs | null;       // valeurs calculées pour les modes autres que « État »
};

export default function CarteReseau({ situation, scenario, onScenario, autre, selection, onSelection, transits = false, actualisation = false, afficherEquipements = false, afficherFond = "contour", afficherRisques = true, afficherMeteo = false, vue, onVue, recentrage, cadrageLigne, cadrageAutomatiquePoste = true, posteReduit: posteReduitControle, onPosteReduit, hauteur, plan, discret = false, onDossier, onSecours, reprise, modeLignes = "etat", modePostes = "etat", filtre = FILTRE_VIDE, grandeurs = null }: Props) {
  const mode = !plan && !reprise;
  const filtrer = mode && filtreActif(filtre);
  const [pleinEcran, setPleinEcran] = useState(false);
  const [heatmap, setHeatmap] = useState<ModeHeatmap>(null);
  const contourHeatmap = useContourHeatmap(!!heatmap && mode);
  const espaceCarte = useRef<HTMLDivElement>(null);
  const noms = useNomsPostes();
  const [equipementChoisi, setEquipementChoisi] = useState<{ poste: string; id: string } | null>(null);
  const [posteReduitLocal, setPosteReduitLocal] = useState<string | null>(null);
  const posteReduit = posteReduitControle === undefined ? posteReduitLocal : posteReduitControle;
  const setPosteReduit = (nom: string | null) => { setPosteReduitLocal(nom); onPosteReduit?.(nom); };
  const posteAFocaliser = useRef<string | null>(null);
  const posteClavier = useRef<string | null>(null);
  const posteSelectionne = selection?.type === "poste" ? selection.nom : selection?.type === "equipement" ? situation.equipements.find(e => e.id === selection.nom)?.poste ?? null : null;
  const posteDeplie = !(afficherMeteo && mode) && posteSelectionne && posteReduit !== posteSelectionne ? situation.postes.find(p => p.nom === posteSelectionne) ?? null : null;
  const scenarioEffectif = scenario ?? { instant: situation.instant, fictifs: situation.fictifs, pertes: situation.pertes, consignations: [] };
  const { donnees: detailPoste, erreur: erreurPoste, chargement: chargementPoste } = useChargement<DetailPoste>("/detail/poste", posteDeplie ? { nom: posteDeplie.nom, ...parametres(scenarioEffectif) } : null);
  const [dernierDetail, setDernierDetail] = useState(detailPoste);
  if (detailPoste && detailPoste !== dernierDetail) setDernierDetail(detailPoste);
  const schemaPoste = detailPoste ?? (chargementPoste && dernierDetail?.nom === posteDeplie?.nom ? dernierDetail : null);
  const choisirPoste = (nom: string) => { setPosteReduit(null); onSelection({ type: "poste", nom }); };
  const reduirePoste = (nom: string) => { posteAFocaliser.current = nom; setPosteReduit(nom); };
  useEffect(() => {
    if (!posteDeplie || !schemaPoste || posteClavier.current !== posteDeplie.nom) return;
    const frame = requestAnimationFrame(() => {
      const bouton = espaceCarte.current?.querySelector<SVGElement>(".poste-deploye [role='button']");
      if (bouton) { bouton.focus({ preventScroll: true }); posteClavier.current = null; }
    });
    return () => cancelAnimationFrame(frame);
  }, [posteDeplie, schemaPoste]);

  const cleSelection = `${selection?.type ?? ""}:${selection?.nom ?? ""}`;
  const [selectionPrecedente, setSelectionPrecedente] = useState(cleSelection);
  if (cleSelection !== selectionPrecedente) {
    setSelectionPrecedente(cleSelection);
    setPosteReduitLocal(null);
    setEquipementChoisi(selection?.type === "equipement" && posteSelectionne ? { poste: posteSelectionne, id: selection.nom } : null);
  }
  const choisiInterne = equipementChoisi?.poste === posteDeplie?.nom ? equipementChoisi?.id ?? null : selection?.type === "equipement" ? selection.nom : null;
  useEffect(() => {
    if (!pleinEcran) return;
    function quitter(event: KeyboardEvent) {
      if (event.key === "Escape") setPleinEcran(false);
    }
    window.addEventListener("keydown", quitter);
    return () => window.removeEventListener("keydown", quitter);
  }, [pleinEcran]);
  const ouvrirDossier = onDossier ? () => { setPleinEcran(false); onDossier(); } : undefined;
  const postes = Object.fromEntries(situation.postes.map((p) => [p.nom, p]));
  const ligneACadrer = cadrageLigne && situation.lignes.find(ligne => ligne.nom === cadrageLigne.nom);
  const pointsLigne = ligneACadrer && postes[ligneACadrer.depart] && postes[ligneACadrer.arrivee]
    ? [postes[ligneACadrer.depart], postes[ligneACadrer.arrivee]].map(poste => [poste.lat, poste.lon] as [number, number]) : undefined;
  // avec un plan de secours, on cadre sur ce qui compte : la source, le chemin, le poste et ses liaisons 20 kV
  const voisins = new Set(reprise?.liens.map((l) => l.secours).filter((x): x is string => !!x) ?? []);
  const utiles = reprise ? new Set([reprise.poste, ...voisins])
    : plan?.origine ? new Set([plan.origine.poste, ...plan.origine.chemin.flatMap((c) => [c.de, c.vers])]) : null;
  const cadre = situation.postes.filter((p) => discret || !utiles || utiles.has(p.nom)).map((p) => [p.lat, p.lon] as [number, number]);
  const lignesAutre = autre ? Object.fromEntries(autre.lignes.map((l) => [l.nom, signatureLigne(l)])) : null;
  const postesAutre = autre ? Object.fromEntries(autre.postes.map((p) => [p.nom, signaturePoste(p)])) : null;
  const estompee = (l: LigneSituation) => lignesAutre !== null && lignesAutre[l.nom] === signatureLigne(l);
  const estompe = (p: PosteSituation) => postesAutre !== null && postesAutre[p.nom] === signaturePoste(p);
  const choisi = (type: "poste" | "ligne" | "equipement", nom: string) => selection?.type === type && selection.nom === nom;

  // On dessine d'abord le fond (gris), puis ce qui ressort, pour que les alertes soient au-dessus
  const ordre = (l: LigneSituation) => (l.etat !== "en_service" ? 2 : l.critique ? 1 : 0);
  const lignes = situation.lignes.filter((l) => postes[l.depart] && postes[l.arrivee]).sort((a, b) => ordre(a) - ordre(b));

  if (cadre.length === 0) return <p className="discret">Aucun poste à afficher sur la carte.</p>;

  return (
    <div ref={espaceCarte} className={`carte-cadre fond-${afficherMeteo && mode ? "meteo" : afficherFond}${pleinEcran ? " carte-plein-ecran" : ""}`} style={pleinEcran ? undefined : { height: hauteur }}>
      {mode && !afficherMeteo && <CommandesHeatmap mode={heatmap} onMode={setHeatmap} situation={situation} actualisation={actualisation} contourPret={!!contourHeatmap.contour} erreurContour={contourHeatmap.erreur} onReessayer={contourHeatmap.reessayer} onInstant={onScenario ? instant => onScenario({ ...scenarioEffectif, instant }) : undefined} />}
      {mode && afficherMeteo && <div className="carte-affichage meteo-bandeau"><strong>Carte des températures</strong><span>Météo à la date du réseau · °C</span></div>}
      <button type="button" className="carte-agrandir" aria-pressed={pleinEcran} onClick={() => setPleinEcran(!pleinEcran)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d={pleinEcran ? "M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6" : "M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"} /></svg>
        {pleinEcran ? "Quitter le plein écran" : "Agrandir la carte"}
      </button>
    <MapContainer bounds={cadre} boundsOptions={{ padding: [40, 40], maxZoom: 10.5 }}
      maxBounds={CORSE_BOUNDS} maxBoundsViscosity={1} maxZoom={ZOOM_MAX_CORSE}
      fadeAnimation={false} zoomAnimation={false} markerZoomAnimation={false} zoomSnap={0.25} scrollWheelZoom style={{ height: "100%" }} className="carte">
      {/* Contour de la Corse : fichier local, s'affiche sans connexion */}
      <FondCorse visible={afficherMeteo && mode || afficherFond !== "blanc"} />
      <FondOpenStreetMap visible={afficherFond === "osm"} />
      {afficherMeteo && mode && <CarteTemperature instant={situation.instant}/>}
      {heatmap && mode && !afficherMeteo && <CarteHeatmap situation={situation} metrique={heatmap} contour={contourHeatmap.contour} />}
      <ScaleControl position="bottomleft" imperial={false} />
      <LegendeCarte mode={plan ? (discret ? "apres" : "secours") : "reseau"} comparaison={!!autre} situation={situation} modeLignes={modeLignes} modePostes={modePostes} filtre={filtre} grandeurs={grandeurs} risques={afficherRisques} transits={transits} equipements={afficherEquipements} posteDeplie={posteDeplie?.nom ?? null} />
      <LimitesCorse />
      <GestionVue cadre={cadre} posteDeplie={!!posteDeplie} vue={vue} onVue={onVue} recentrage={recentrage} cadrageLigne={cadrageLigne} pointsLigne={pointsLigne} />

      <GeometrieCircuits poste={posteDeplie} detail={schemaPoste} voisins={situation.postes} cadrageAutomatique={cadrageAutomatiquePoste}>{(positionsLigne, emprise) => {
        const traces = lignes.map(ligne => ({ ligne, points: positionsLigne(ligne, postes) }));
        return <>
          <Pane name="bordures-circuits" className="bordures-circuits" style={{ zIndex: 350, pointerEvents: "none" }}>
            {traces.map(({ ligne, points }) => (
              <TraceLigne key={ligne.nom} positions={points} interactive={false}
                pathOptions={{ color: "#fff", weight: 6, opacity: estompee(ligne) ? 0.15 : 0.8 }} />
            ))}
          </Pane>
          {traces.map(({ ligne: l, points }) => {
            const etape = plan?.origine?.chemin.find((c) => c.ligne === l.nom);
            // sur le chemin de secours, la ligne est dessinée dans le sens du courant (les tirets avancent avec lui)
            const pos = etape && etape.de === l.arrivee ? [...points].reverse() : points;
            const gl = grandeurs?.lignes[l.nom];
            const sm = mode && l.etat === "en_service" ? styleLigneMode(modeLignes, gl) : null;
            const fond = estompee(l) && !sm;
            const secours = reprise ? { style: styleLigne(l, false, false), opacite: 0.3 } : plan && !discret ? styleLigneSecours(l, plan) : null;
            const info = plan?.lignes[l.nom];
            const action = discret ? undefined : plan?.actions.find((a) => a.ligne === l.nom);
            const milieu = etape || l.annotations?.length ? repereCircuit(pos, .5) : null;
            return (
              <Fragment key={l.nom}>
                {choisi("ligne", l.nom) && <TraceLigne positions={pos} interactive={false} pathOptions={{ color: C.encre, weight: 12, opacity: 0.25 }} />}
                {action && <TraceLigne positions={pos} interactive={false} pathOptions={{ color: C.secours, weight: 14, opacity: 0.2 }} />}
                <TraceLigne className="circuit-reseau-trait" positions={pos} interactive={false} pathOptions={secours ? { ...secours.style, opacity: secours.opacite } : { ...(sm ?? styleLigne(l, transits || (mode && modeLignes === "mesure"), afficherRisques && (!mode || modeLignes === "etat"))), opacity: fond ? 0.2 : filtrer ? 0.6 : 1 }} />
                {etape && discret && <TraceLigne positions={pos} interactive={false} pathOptions={{ color: C.secours, weight: 2, opacity: 0.9 }} />}
                {etape && milieu && <Marker position={milieu.position} icon={fleche(milieu.de, milieu.vers, discret)} interactive={false} />}
                {action && <Marker position={repereCircuit(pos, .7).position} icon={badge(`⏱ ${duree(action.fin_h)}`)} interactive={false} />}
                {/* La zone de clic porte la fenêtre : elle est au-dessus du trait visible. */}
                <TraceLigne positions={pos} pathOptions={{ opacity: 0, weight: 8 }}
                  eventHandlers={{ ...clavierOuvrage(`Consulter la ligne ${noms.texte(l.nom)}`), click: () => onSelection({ type: "ligne", nom: l.nom }) }}>
                  <Tooltip sticky>{noms.texte(l.nom)}</Tooltip>
                  <PopupCarte maxWidth={320}>
                    <strong>{noms.texte(l.nom)}</strong> — {action ? `à restituer (${duree(action.duree_h)} de travail, équipe ${action.equipe})` : LIBELLE_ETAT[l.etat]}
                    <p>{noms.poste(l.depart)} → {noms.poste(l.arrivee)}</p>
                    {etape && <p><strong>Chemin de secours : {etape.mw.toLocaleString("fr-FR")} MW de {etape.de} vers {etape.vers}</strong></p>}
                    {info && <p>Avec ce plan : {Math.abs(info.p_mw).toLocaleString("fr-FR")} MW, charge {info.charge_pct.toLocaleString("fr-FR")} % de {info.s_max_mva} MVA{info.delta_mw ? ` (${info.delta_mw > 0 ? "+" : ""}${info.delta_mw.toLocaleString("fr-FR")} MW)` : ""}</p>}
                    {l.transit_mw !== null && <p>Transit mesuré : {mw(l.transit_mw)}</p>}
                    {mode && texteLigne(gl).map(texte => <p key={texte}>{texte}</p>)}
                    {l.ouverte_par && <p>Ouverte par {l.ouverte_par}</p>}
                    {l.annotations?.length > 0 && <ListeNotes notes={l.annotations} />}
                    {l.motif && <p>{l.motif}</p>}
                    {l.contraintes?.length > 0 && <><strong>Contraintes actives</strong><ul>{l.contraintes.map((c, i) => <li key={i}>{c}</li>)}</ul></>}
                    {l.critique && <p>Une perte supplémentaire de cette ligne déconnecterait : {l.postes_menaces.join(", ")}</p>}
                    {ouvrirDossier && <button className="ouvrir-dossier" onClick={ouvrirDossier}>Ouvrir la fiche de la ligne</button>}
                  </PopupCarte>
                </TraceLigne>
                {l.annotations?.length > 0 && milieu && (
                  <Marker position={milieu.position} icon={BULLE} opacity={fond ? 0.3 : 1}
                    title={`${noms.texte(l.nom)} : ${l.annotations.length} annotation(s)`} keyboard
                    eventHandlers={{ click: () => onSelection({ type: "ligne", nom: l.nom }) }}>
                    <PopupCarte maxWidth={320}><strong>{noms.texte(l.nom)}</strong><ListeNotes notes={l.annotations} />{ouvrirDossier && <button className="ouvrir-dossier" onClick={ouvrirDossier}>Ouvrir la fiche de la ligne</button>}</PopupCarte>
                  </Marker>
                )}
              </Fragment>
            );
          })}
          {posteDeplie && schemaPoste && emprise && <DeploiementPoste libelle={noms.poste(posteDeplie.nom)} detail={schemaPoste} emprise={emprise} choisi={choisiInterne}
            onOuvrage={id => setEquipementChoisi({ poste: schemaPoste.nom, id })} onFermer={() => reduirePoste(schemaPoste.nom)} onDossier={ouvrirDossier} />}
        </>;
      }}</GeometrieCircuits>

      {reprise?.liens.filter(l => l.secours && postes[l.secours] && postes[reprise.poste]).map(l => {
        const a = postes[l.secours!], b = postes[reprise.poste];
        return <Fragment key={`hta:${l.secours}`}>
          <TraceLigne positions={[[a.lat, a.lon], [b.lat, b.lon]]} pathOptions={{ color: C.secours, weight: 3 + l.mw / 2, dashArray: "1 9", lineCap: "round" }}>
            <PopupCarte>Reprise par le réseau 20 kV : <strong>{noms.poste(l.secours!)} vers {noms.poste(reprise.poste)}</strong><p>{mw(l.mw)} en {l.delai_min} min ({l.telecommande ? "télécommandé" : "manœuvre sur place"}){l.limite ? ` · limité par : ${l.limite}` : ""}</p></PopupCarte>
          </TraceLigne>
          <Marker position={[a.lat * .45 + b.lat * .55, a.lon * .45 + b.lon * .55]} icon={badge(`${mw(l.mw)} · ${l.delai_min} min`, "hta")} interactive={false} />
        </Fragment>;
      })}

      {situation.postes.map((p) => {
        const libelle = noms.poste(p.nom);
        const clavier = clavierOuvrage(`Déployer le poste ${libelle}`);
        const sp = reprise ? stylePosteHta(p, reprise.poste, voisins) : plan && !discret ? stylePosteSecours(p, plan) : null;
        const gp = grandeurs?.postes[p.nom];
        const sm = mode ? stylePosteMode(modePostes, gp) : null;
        const s = sp ?? sm ?? stylePoste(p, afficherRisques && (!mode || modePostes === "etat"));
        const hors = filtrer && !retenu(filtre, gp);
        const fond = sp ? sp.opacite < 1 : hors || (estompe(p) && !sm);
        return (
          <Fragment key={p.nom}>
            {(reprise ? reprise.poste === p.nom : plan?.origine?.poste === p.nom) && (
              <PointCarte center={[p.lat, p.lon]} radius={s.rayon + 5} interactive={false} pathOptions={{ color: C.secours, weight: 3, fill: false }} />
            )}
            {!reprise && plan?.origine?.source_principale === p.nom && (
              <Marker position={[p.lat, p.lon]} icon={SOURCE} title={`Source principale : ${plan.origine.sources[0].noms.join(", ") || p.nom}`} keyboard={false}
                eventHandlers={{ click: () => choisirPoste(p.nom) }} />
            )}
            {choisi("poste", p.nom) && posteDeplie?.nom !== p.nom && (
              <PointCarte center={[p.lat, p.lon]} radius={s.rayon + 6} interactive={false} pathOptions={{ color: C.encre, weight: 2, fill: false }} />
            )}
            {posteDeplie?.nom !== p.nom || !schemaPoste ? <PointCarte center={[p.lat, p.lon]} radius={s.rayon}
              pathOptions={{ color: s.color, weight: s.weight, fillColor: s.fillColor, fillOpacity: sp ? sp.opacite : 1, opacity: sp ? sp.opacite : fond ? 0.25 : 1 }}
              eventHandlers={{ ...clavier,
                add: event => {
                  clavier.add?.(event);
                  if (posteAFocaliser.current !== p.nom) return;
                  const element = event.target.getElement() as SVGElement | undefined;
                  posteAFocaliser.current = null;
                  requestAnimationFrame(() => { if (element?.isConnected) element.focus({ preventScroll: true }); });
                },
                keydown: event => {
                  if (event.originalEvent.key === "Enter" || event.originalEvent.key === " ") posteClavier.current = p.nom;
                  clavier.keydown?.(event);
                },
                click: () => choisirPoste(p.nom) }}>
              <Tooltip direction="top" offset={[0, -6]}><strong>{libelle}</strong>{mode && gp && (modePostes !== "etat" || modeLignes !== "etat" || filtrer) && textePoste(gp).map(texte => <div key={texte}>{texte}</div>)}</Tooltip>
              {afficherMeteo && mode && <PopupCarte maxWidth={320}>
                <strong>{libelle}</strong>
                <p>{p.statut === "sans_alimentation" ? "Sans alimentation" : p.statut === "inconnu" ? "Alimentation inconnue" : p.menace ? "Alimenté · exposé à une perte supplémentaire" : "Alimenté"}</p>
                {ouvrirDossier && <button className="ouvrir-dossier" onClick={ouvrirDossier}>Ouvrir la fiche du poste</button>}
              </PopupCarte>}
            </PointCarte> : null}
            {p.annotations?.length > 0 && posteDeplie?.nom !== p.nom && (
              <Marker position={[p.lat, p.lon]} icon={BULLE_POSTE} opacity={fond ? 0.3 : 1}
                title={`${libelle} : ${p.annotations.length} annotation(s)`} keyboard
                eventHandlers={{ click: () => choisirPoste(p.nom) }}>
                <PopupCarte maxWidth={320}><strong>{libelle}</strong><ListeNotes notes={p.annotations} />{ouvrirDossier && <button className="ouvrir-dossier" onClick={ouvrirDossier}>Ouvrir la fiche du poste</button>}</PopupCarte>
              </Marker>
            )}
          </Fragment>
        );
      })}
      {afficherEquipements && (situation.equipements ?? []).map((e) => {
        const p = e.poste ? postes[e.poste] : null;
        if (!p || posteDeplie?.nom === p.nom) return null;
        const voisins = situation.equipements.filter((v) => v.poste === e.poste);
        const angle = (voisins.findIndex((v) => v.id === e.id) / Math.max(voisins.length, 1)) * 2 * Math.PI;
        const centre: [number, number] = [p.lat + Math.cos(angle) * 0.016, p.lon + Math.sin(angle) * 0.022];
        const couleur = e.etat === "panne" || e.etat === "perte" ? C.rouge : e.etat === "en_service" ? C.texte : e.etat === "inconnu" || e.etat === "hors_service" ? C.gris : e.etat === "degrade" ? C.sarcelle : C.bleu;
        return <PointCarte key={`equip:${e.id}`} center={centre} radius={choisi("equipement", e.id) ? 7 : 4.5} pathOptions={{ color: couleur, weight: choisi("equipement", e.id) ? 3 : 1.5, fillColor: couleur, fillOpacity: e.etat === "en_service" ? 0.3 : 0.85 }} eventHandlers={{ ...clavierOuvrage(`Consulter ${noms.texte(e.libelle)}`), click: () => onSelection({ type: "equipement", nom: e.id }) }}><PopupCarte maxWidth={320}><strong>{noms.texte(e.libelle)}</strong><p>{e.type.replaceAll("_", " ")} · {noms.poste(p.nom)}</p><p>{LIBELLE_ETAT[e.etat]}</p>{ouvrirDossier && <button className="ouvrir-dossier" onClick={ouvrirDossier}>Ouvrir la fiche de l’équipement</button>}</PopupCarte></PointCarte>;
      })}
    </MapContainer>
    {posteDeplie && <PosteSurCarte detail={schemaPoste} erreur={erreurPoste} actualisation={actualisation || chargementPoste}
      afficherActions={Boolean(onScenario) || actualisation} poste={posteDeplie} scenario={scenarioEffectif} situation={situation}
      choisi={choisiInterne} planPoste={plan?.postes[posteDeplie.nom]} onScenario={onScenario} onReduire={() => reduirePoste(posteDeplie.nom)} onDossier={ouvrirDossier}
      onSecours={onSecours && !plan && posteDeplie.statut === "sans_alimentation" ? () => { setPleinEcran(false); onSecours(posteDeplie.nom); } : undefined} />}
    </div>
  );
}
