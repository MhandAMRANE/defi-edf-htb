// La carte du réseau dans l'état d'une situation. Elle ne fait aucun appel à l'API : on lui donne la situation.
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
import { Fragment, useEffect, useRef } from "react";
import { divIcon } from "leaflet";
import { FILTRE_VIDE, filtreActif, retenu, styleLigneMode, stylePosteMode, texteLigne, textePoste, type FiltrePostes, type ModeLignes, type ModePostes } from "../modes";
import { CircleMarker, MapContainer, Marker, Polyline, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { C, LIBELLE_ETAT, duree, mw, type FondCarte, type Grandeurs, type RepriseHTA, type Annotation, type LigneSituation, type PosteSituation, type Selection, type Situation, type SolutionSecours } from "../api";
import FondCorse from "./FondCorse";

export type Vue = { centre: [number, number]; zoom: number };

// Gère la vue de la carte :
//  - au départ et quand la taille du conteneur change, on cadre sur l'ensemble des postes ;
//  - en comparaison, quand l'utilisateur déplace une carte, l'autre suit (onVue / vue partagée).
// Les déplacements faits par le programme ne sont pas renvoyés à l'autre carte (sinon elles se renverraient la balle).
function GestionVue({ cadre, vue, onVue }: { cadre: [number, number][]; vue?: Vue; onVue?: (v: Vue) => void }) {
  const carte = useMap();
  const auto = useRef(false);
  const programme = (action: () => void) => { auto.current = true; action(); auto.current = false; };
  useMapEvents({
    moveend: () => {
      if (auto.current || !onVue) return;
      const c = carte.getCenter();
      onVue({ centre: [c.lat, c.lng], zoom: carte.getZoom() });
    },
  });
  useEffect(() => {
    const obs = new ResizeObserver(() => programme(() => {
      carte.invalidateSize({ pan: false });
      carte.fitBounds(cadre, { padding: [40, 40], maxZoom: 10.5, animate: false });
      // le calque des lignes et postes doit être recalé sur le fond après ce changement de taille
      requestAnimationFrame(() => programme(() => carte.fire("viewreset").fire("moveend")));
    }));
    obs.observe(carte.getContainer());
    return () => obs.disconnect();
  }, [carte]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!vue) return;
    const c = carte.getCenter();
    if (carte.getZoom() !== vue.zoom || Math.abs(c.lat - vue.centre[0]) > 1e-6 || Math.abs(c.lng - vue.centre[1]) > 1e-6)
      programme(() => carte.setView(vue.centre, vue.zoom, { animate: false }));
  }, [carte, vue]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// Les deux circuits d'une ligne double (_A / _B) sont légèrement écartés pour ne pas se superposer
function positions(l: LigneSituation, postes: Record<string, PosteSituation>): [number, number][] {
  const a = postes[l.depart], b = postes[l.arrivee];
  const sens = l.nom.endsWith("_A") ? 1 : l.nom.endsWith("_B") ? -1 : 0;
  const long = Math.hypot(b.lat - a.lat, b.lon - a.lon) || 1;
  const e = 0.005 * sens;
  const [dLat, dLon] = [(-(b.lon - a.lon) / long) * e, ((b.lat - a.lat) / long) * e];
  return [[a.lat + dLat, a.lon + dLon], [b.lat + dLat, b.lon + dLon]];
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
function stylePosteHta(p: PosteSituation, cible: string, voisins: Set<string>) {
  const contour = { color: C.texte, weight: 1.2 };
  if (p.nom === cible) return { rayon: 10, ...contour, fillColor: C.rouge, opacite: 1 };
  if (voisins.has(p.nom)) return { rayon: 7, color: C.secours, weight: 3, fillColor: "#fff", opacite: 1 };
  return { rayon: 4.5, ...contour, fillColor: "#fff", opacite: 0.4 };
}
const SOURCE = divIcon({ className: "source-secours", html: "⚡", iconSize: [26, 26], iconAnchor: [13, 13] });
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
  autre?: Situation | null;           // l'autre situation (comparaison) : ce qui est identique est estompé
  selection: Selection;
  onSelection: (s: Selection) => void;
  transits?: boolean;
  afficherEquipements?: boolean; afficherFond?: FondCarte; afficherRisques?: boolean;
  vue?: Vue; onVue?: (v: Vue) => void;
  hauteur: number;
  plan?: SolutionSecours | null;      // panneau Secours : la solution à dessiner par-dessus la situation
  discret?: boolean;                  // réseau APRÈS le plan : couleurs habituelles, le chemin de l'électricité en simple filet
  reprise?: RepriseHTA | null;        // reprise par le 20 kV : le réseau 90 kV passe au second plan, les liaisons 20 kV en avant
  onSecours?: (poste: string) => void; // bouton « chercher un secours » dans la fenêtre d'un poste coupé
  modeLignes?: ModeLignes; modePostes?: ModePostes; filtre?: FiltrePostes;
  grandeurs?: Grandeurs | null;       // valeurs calculées pour les modes autres que « État »
};

export default function CarteReseau({ situation, autre, selection, onSelection, transits = false, afficherEquipements = false, afficherFond = "contour", afficherRisques = true, vue, onVue, hauteur, plan, discret = false, reprise, onSecours, modeLignes = "etat", modePostes = "etat", filtre = FILTRE_VIDE, grandeurs = null }: Props) {
  const mode = !plan && !reprise;   // les modes ne s'appliquent pas aux cartes du panneau Secours
  const filtrer = mode && filtreActif(filtre);
  const postes = Object.fromEntries(situation.postes.map((p) => [p.nom, p]));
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
    <MapContainer bounds={cadre} boundsOptions={{ padding: [40, 40], maxZoom: 10.5 }}
      zoomSnap={0.25} scrollWheelZoom={false} style={{ height: hauteur }} className={`carte fond-${afficherFond}`}>
      {/* Contour de la Corse : fichier local, s'affiche sans connexion */}
      {afficherFond !== "blanc" && <FondCorse />}
      {/* Fond OpenStreetMap passé en gris clair (CSS .fond-carte) : il situe sans concurrencer les données */}
      {afficherFond === "osm" && <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" className="fond-carte" attribution="&copy; OpenStreetMap" />}
      <GestionVue cadre={cadre} vue={vue} onVue={onVue} />

      {lignes.map((l) => {
        const etape = plan?.origine?.chemin.find((c) => c.ligne === l.nom);
        // sur le chemin de secours, la ligne est dessinée dans le sens du courant (les tirets avancent avec lui)
        const pos = etape && etape.de === l.arrivee ? positions(l, postes).reverse() : positions(l, postes);
        const gl = grandeurs?.lignes[l.nom];
        const sm = mode && l.etat === "en_service" ? styleLigneMode(modeLignes, gl) : null;   // hors service : dessin d'état
        const fond = estompee(l) && !sm;
        const secours = reprise ? { style: styleLigne(l, false, false), opacite: 0.3 } : plan && !discret ? styleLigneSecours(l, plan) : null;
        const info = plan?.lignes[l.nom];
        const action = discret ? undefined : plan?.actions.find((a) => a.ligne === l.nom);
        return (
          <Fragment key={l.nom}>
            {choisi("ligne", l.nom) && <Polyline positions={pos} interactive={false} pathOptions={{ color: C.encre, weight: 12, opacity: 0.25 }} />}
            {action && <Polyline positions={pos} interactive={false} pathOptions={{ color: C.secours, weight: 14, opacity: 0.2 }} />}
            <Polyline positions={pos} interactive={false} pathOptions={secours ? { ...secours.style, opacity: secours.opacite } : { ...(sm ?? styleLigne(l, transits || (mode && modeLignes === "mesure"), afficherRisques && (!mode || modeLignes === "etat"))), opacity: fond ? 0.2 : filtrer ? 0.6 : 1 }} />
            {etape && discret && <Polyline positions={pos} interactive={false} pathOptions={{ color: C.secours, weight: 2, opacity: 0.9 }} />}
            {etape && <Marker position={[(pos[0][0] + pos[1][0]) / 2, (pos[0][1] + pos[1][1]) / 2]} icon={fleche(pos[0], pos[1], discret)} interactive={false} />}
            {action && <Marker position={[pos[0][0] * 0.3 + pos[1][0] * 0.7, pos[0][1] * 0.3 + pos[1][1] * 0.7]} icon={badge(`⏱ ${duree(action.fin_h)}`)} interactive={false} />}
            {/* La zone de clic porte la fenêtre : elle est au-dessus du trait visible. */}
            <Polyline positions={pos} pathOptions={{ opacity: 0, weight: 14 }}
              eventHandlers={{ click: () => onSelection({ type: "ligne", nom: l.nom }) }}>
              <Popup maxWidth={320}>
                <strong>{l.nom}</strong> — {action ? `à restituer (${duree(action.duree_h)} de travail, équipe ${action.equipe})` : LIBELLE_ETAT[l.etat]}
                <p>{l.depart} → {l.arrivee}</p>
                {etape && <p><strong>Chemin de secours : {etape.mw.toLocaleString("fr-FR")} MW de {etape.de} vers {etape.vers}</strong></p>}
                {info && <p>Avec ce plan : {Math.abs(info.p_mw).toLocaleString("fr-FR")} MW, charge {info.charge_pct.toLocaleString("fr-FR")} % de {info.s_max_mva} MVA{info.delta_mw ? ` (${info.delta_mw > 0 ? "+" : ""}${info.delta_mw.toLocaleString("fr-FR")} MW)` : ""}</p>}
                {l.transit_mw !== null && <p>Transit mesuré : {mw(l.transit_mw)}</p>}
                {!plan && texteLigne(gl).map((t) => <p key={t}>{t}</p>)}
                {l.ouverte_par && <p>Ouverte par {l.ouverte_par}</p>}
                {l.annotations?.length > 0 && <ListeNotes notes={l.annotations} />}
                {l.motif && <p>{l.motif}</p>}
                {l.contraintes?.length > 0 && <><strong>Contraintes actives</strong><ul>{l.contraintes.map((c, i) => <li key={i}>{c}</li>)}</ul></>}
                {l.critique && <p>Une perte supplémentaire de cette ligne déconnecterait : {l.postes_menaces.join(", ")}</p>}
                <p>Le détail de cette ligne est affiché sous la carte.</p>
              </Popup>
            </Polyline>
            {l.annotations?.length > 0 && (
              <Marker position={[(pos[0][0] + pos[1][0]) / 2, (pos[0][1] + pos[1][1]) / 2]} icon={BULLE} opacity={fond ? 0.3 : 1}
                title={`${l.nom} : ${l.annotations.length} annotation(s)`} keyboard
                eventHandlers={{ click: () => onSelection({ type: "ligne", nom: l.nom }) }}>
                <Popup maxWidth={320}><strong>{l.nom}</strong><ListeNotes notes={l.annotations} /></Popup>
              </Marker>
            )}
          </Fragment>
        );
      })}

      {/* Liaisons 20 kV : pointillé rond, épaisseur selon les MW repris, étiquette MW et délai */}
      {reprise?.liens.filter((l) => l.secours && postes[l.secours] && postes[reprise.poste]).map((l) => {
        const a = postes[l.secours!], b = postes[reprise.poste];
        return (
          <Fragment key={`hta:${l.secours}`}>
            <Polyline positions={[[a.lat, a.lon], [b.lat, b.lon]]} pathOptions={{ color: C.secours, weight: 3 + l.mw / 2, dashArray: "1 9", lineCap: "round" }}>
              <Popup>Reprise par le réseau 20 kV : <strong>{l.secours} vers {reprise.poste}</strong><p>{mw(l.mw)} en {l.delai_min} min ({l.telecommande ? "télécommandé" : "manœuvre sur place"}){l.limite ? ` · limité par : ${l.limite}` : ""}</p></Popup>
            </Polyline>
            <Marker position={[a.lat * 0.45 + b.lat * 0.55, a.lon * 0.45 + b.lon * 0.55]} icon={badge(`${mw(l.mw)} · ${l.delai_min} min`, "hta")} interactive={false} />
          </Fragment>
        );
      })}

      {situation.postes.map((p) => {
        const sp = reprise ? stylePosteHta(p, reprise.poste, voisins) : plan && !discret ? stylePosteSecours(p, plan) : null;
        const gp = grandeurs?.postes[p.nom];
        const sm = mode ? stylePosteMode(modePostes, gp) : null;
        const s = sp ?? sm ?? stylePoste(p, afficherRisques && (!mode || modePostes === "etat"));
        const hors = filtrer && !retenu(filtre, gp);
        const fond = sp ? sp.opacite < 1 : hors || (estompe(p) && !sm);
        const role = plan?.postes[p.nom]?.role;
        return (
          <Fragment key={p.nom}>
            {(reprise ? reprise.poste === p.nom : plan?.origine?.poste === p.nom) && (
              <CircleMarker center={[p.lat, p.lon]} radius={s.rayon + 5} interactive={false} pathOptions={{ color: C.secours, weight: 3, fill: false }} />
            )}
            {!reprise && plan?.origine?.source_principale === p.nom && (
              <Marker position={[p.lat, p.lon]} icon={SOURCE} title={`Source principale : ${plan.origine.sources[0].noms.join(", ") || p.nom}`} keyboard={false}
                eventHandlers={{ click: () => onSelection({ type: "poste", nom: p.nom }) }} />
            )}
            {choisi("poste", p.nom) && (
              <CircleMarker center={[p.lat, p.lon]} radius={s.rayon + 6} interactive={false} pathOptions={{ color: C.encre, weight: 2, fill: false }} />
            )}
            <CircleMarker center={[p.lat, p.lon]} radius={s.rayon}
              pathOptions={{ color: s.color, weight: s.weight, fillColor: s.fillColor, fillOpacity: sp ? sp.opacite : 1, opacity: sp ? sp.opacite : fond ? 0.25 : 1 }}
              eventHandlers={{ click: () => onSelection({ type: "poste", nom: p.nom }) }}>
              <Popup maxWidth={320}>
                <strong>{p.nom}</strong>
                <p>{p.statut === "inconnu" ? "Alimentation inconnue : date hors couverture des données." : p.statut === "sans_alimentation" ? "Poste sans alimentation" : p.menace ? "Poste alimenté, menacé (N-1)" : "Poste alimenté"}</p>
                {role && <p><strong>Avec ce plan : {{ reconnecte: "réalimenté par le 90 kV", securise: "sécurité N-1 rétablie", coupe: "reste coupé", menace: "reste vulnérable (N-1)" }[role]}</strong></p>}
                {plan?.postes[p.nom]?.u_kv && <p>Tension calculée : {plan.postes[p.nom].u_kv} kV</p>}
                {onSecours && !plan && p.statut === "sans_alimentation" && (
                  <button className="ouvrir-secours" onClick={() => onSecours(p.nom)}>Chercher comment réalimenter {p.nom}</button>
                )}
                {p.equipements_indisponibles.length > 0 && <p>Équipements indisponibles : {p.equipements_indisponibles.join(", ")}</p>}
                <p>Consommation : {mw(p.secours.conso_mw)} · secours : {mw(p.secours.reprise_mw)}</p>
                {!plan && textePoste(gp).map((t) => <p key={t}>{t}</p>)}
                {p.annotations?.length > 0 && <ListeNotes notes={p.annotations} />}
                <p>Le détail de ce poste est affiché sous la carte.</p>
              </Popup>
            </CircleMarker>
            {p.annotations?.length > 0 && (
              <Marker position={[p.lat, p.lon]} icon={BULLE_POSTE} opacity={fond ? 0.3 : 1}
                title={`${p.nom} : ${p.annotations.length} annotation(s)`} keyboard
                eventHandlers={{ click: () => onSelection({ type: "poste", nom: p.nom }) }}>
                <Popup maxWidth={320}><strong>{p.nom}</strong><ListeNotes notes={p.annotations} /></Popup>
              </Marker>
            )}
          </Fragment>
        );
      })}
      {afficherEquipements && (situation.equipements ?? []).map((e) => {
        const p = e.poste ? postes[e.poste] : null;
        if (!p) return null;
        const voisins = situation.equipements.filter((v) => v.poste === e.poste);
        const angle = (voisins.findIndex((v) => v.id === e.id) / Math.max(voisins.length, 1)) * 2 * Math.PI;
        const centre: [number, number] = [p.lat + Math.cos(angle) * 0.016, p.lon + Math.sin(angle) * 0.022];
        const couleur = e.etat === "panne" || e.etat === "perte" ? C.rouge : e.etat === "en_service" ? C.texte : e.etat === "inconnu" || e.etat === "hors_service" ? C.gris : e.etat === "degrade" ? C.sarcelle : C.bleu;
        return <CircleMarker key={`equip:${e.id}`} center={centre} radius={choisi("equipement", e.id) ? 7 : 4.5} pathOptions={{ color: couleur, weight: choisi("equipement", e.id) ? 3 : 1.5, fillColor: couleur, fillOpacity: e.etat === "en_service" ? 0.3 : 0.85 }} eventHandlers={{ click: () => onSelection({ type: "equipement", nom: e.id }) }}><Popup maxWidth={320}><strong>{e.libelle}</strong><p>{e.type.replaceAll("_", " ")} · {e.poste}</p><p>{LIBELLE_ETAT[e.etat]}</p><p>Le détail de cet équipement est affiché sous la carte.</p></Popup></CircleMarker>;
      })}
    </MapContainer>
  );
}

// Légende compacte, sous la carte
export function Legende({ comparaison, couvert }: { comparaison: boolean; couvert: boolean }) {
  const trait = (style: React.CSSProperties) => <i style={{ borderTopWidth: 3, borderTopStyle: "solid", ...style }} />;
  return (
    <div className="legende">
      {couvert ? <>
        <span>{trait({ borderColor: C.gris })}En service</span>
        <span>{trait({ borderColor: C.orange })}Critique (N-1)</span>
        <span><svg width="22" height="6" aria-hidden><line x1="0" y1="3" x2="22" y2="3" stroke={C.sarcelle} strokeWidth="3" strokeDasharray="10 4 2 4" /></svg>Dégradée</span>
      </> : <span>{trait({ borderColor: C.gris, borderTopStyle: "dashed" })}État inconnu (hors couverture)</span>}
      <span>{trait({ borderColor: C.bleu, borderTopStyle: "dashed" })}Consignée</span>
      <span>{trait({ borderColor: C.bleu, borderTopStyle: "dotted" })}Fictive</span>
      <span>{trait({ borderColor: C.rouge, borderTopStyle: "dotted" })}Perte simulée</span>
      <span>{trait({ borderColor: C.rouge })}Panne</span>
      <span>{trait({ borderColor: C.texte, borderTopStyle: "dashed" })}Hors service</span>
      {couvert && <>
        <span><b className="rond" style={{ background: C.orange }} />Poste menacé</span>
        <span><b className="rond grand" style={{ background: C.rouge }} />Sans alimentation</span>
      </>}
      <span><b className="bulle-legende">💬</b>Annotation</span>
      {comparaison && <span className="discret">Estompé = identique sur l'autre carte</span>}
    </div>
  );
}
