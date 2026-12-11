import { COMMUNES_POSTES } from "./communes-postes.ts";
import { CORSE_BOUNDS } from "./limites-corse.ts";

// Repères de lecture de la carte. Coordonnées des mairies issues de l’API
// Découpage administratif (champ mairie), arrondies au centième de degré.
// https://geo.api.gouv.fr/decoupage-administratif/communes
const SECTEURS = [
  { nom: "Ajaccio", lat: 41.92, lon: 8.74 },
  { nom: "Bastia", lat: 42.70, lon: 9.45 },
  { nom: "Calvi", lat: 42.57, lon: 8.76 },
  { nom: "Corte", lat: 42.31, lon: 9.15 },
  { nom: "Porto-Vecchio", lat: 41.59, lon: 9.28 },
];

type PositionPoste = { nom: string; lat?: number | null; lon?: number | null };

function communeVerifiee(poste: PositionPoste): string | null {
  const reference = COMMUNES_POSTES.find(p => p.nom === poste.nom);
  return reference && typeof poste.lat === "number" && typeof poste.lon === "number"
    && Math.abs(reference.lat - poste.lat) < 1e-6 && Math.abs(reference.lon - poste.lon) < 1e-6 ? reference.commune : null;
}

function villeRepere({ lat, lon }: PositionPoste): string | null {
  const [[sud, ouest], [nord, est]] = CORSE_BOUNDS;
  if (typeof lat !== "number" || typeof lon !== "number" ||
      !(lat >= sud && lat <= nord && lon >= ouest && lon <= est)) return null;

  // Distance dans le plan tangent local, suffisante à l’échelle de l’île.
  const echelleLongitude = Math.cos(lat * Math.PI / 180);
  let secteur = SECTEURS[0];
  let minimum = Infinity;
  for (const candidat of SECTEURS) {
    const distance = (lat - candidat.lat) ** 2 + ((lon - candidat.lon) * echelleLongitude) ** 2;
    if (distance < minimum) {
      minimum = distance;
      secteur = candidat;
    }
  }
  return secteur.nom;
}

function complementVille(ville: string): string {
  return ville === "Ajaccio" ? "d’Ajaccio" : `de ${ville}`;
}

function etiquettePoste(nom: string, ville: string | null): string {
  return ville ? `Secteur ${complementVille(ville)} · ${nom}` : nom;
}

export function libellePoste(poste: PositionPoste): string {
  const commune = communeVerifiee(poste);
  return commune ? `${commune} · ${poste.nom}` : etiquettePoste(poste.nom, villeRepere(poste));
}

export function creerNomsPostes(postes: PositionPoste[], lignes: { nom: string }[] = []) {
  const villes = new Map(postes.map(p => [p.nom, communeVerifiee(p) ?? villeRepere(p)]));
  const libelles = new Map(postes.map(p => [p.nom, libellePoste(p)]));
  const annotations = new Map<string, string>();

  // Reconnaître d'abord les libellés complets protège leurs villes et les
  // références longues avant de substituer les noms encore sans annotation.
  const formes: string[] = [];
  for (const [nom, ville] of villes) {
    if (!nom) continue;
    formes.push(nom);
    if (!ville) continue;
    const complet = libelles.get(nom)!;
    const annote = complet.startsWith("Secteur ") ? `${nom} (secteur ${complementVille(ville)})` : complet;
    annotations.set(nom, annote);
    formes.push(annote, complet);
  }
  // Protéger les libellés complets de ligne évite de répéter leurs communes au second affichage.
  for (const ligne of lignes) {
    const depart = [...villes.keys()].sort((a, b) => b.length - a.length).find(nom => ligne.nom.startsWith(`${nom}-`));
    if (!depart) continue;
    const reste = ligne.nom.slice(depart.length + 1);
    const arrivee = [...villes.keys()].find(nom => reste === nom || /^_[AB]$/.test(reste.slice(nom.length)) && reste.startsWith(nom));
    if (!arrivee) continue;
    const circuit = reste.slice(arrivee.length).replace("_", "");
    const libelle = `${villes.get(depart) ?? depart} – ${villes.get(arrivee) ?? arrivee} · ${depart}–${arrivee}${circuit ? ` · circuit ${circuit}` : ""}`;
    annotations.set(ligne.nom, libelle);
    formes.push(ligne.nom, libelle);
  }
  formes.sort((a, b) => b.length - a.length);
  const echapper = (nom: string) => nom.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const references = formes.length
    ? new RegExp("(?<![\\p{L}\\p{N}\\p{M}])(?:" + formes.map(echapper).join("|") + ")(?![\\p{L}\\p{N}\\p{M}])", "gu") : null;

  return {
    ville: (nom: string) => villes.get(nom) ?? null,
    poste: (nom: string) => libelles.get(nom) ?? nom,
    texte: (libelle: string) => references
      ? libelle.replace(references, forme => annotations.get(forme) ?? forme)
      : libelle,
  };
}
