import type { DetailPoste } from "../api";

export type SchemaElectrique = DetailPoste["schema"];
export type PointSchema = { x: number; y: number };
export const ENTETE_POSTE = 32;

/** Une seule disposition pour la fiche et les bornes du poste déployé sur la carte. */
export function dispositionPoste(schema: SchemaElectrique) {
  const pas = 74, gauche = 70;
  const colonnes = Math.max(schema.departs.length, schema.transformateurs.length, 2);
  const largeur = gauche + colonnes * pas + 20;
  const yJdb = (id: string) => 92 + schema.jeux_de_barres.findIndex(j => j.id === id) * 44;
  const yBas = 92 + Math.max(0, schema.jeux_de_barres.length - 1) * 44;
  return { pas, gauche, largeur, hauteur: yBas + 120, yJdb, yBas,
    // Les raccords extérieurs rejoignent le bord supérieur du nœud déployé.
    bornes: Object.fromEntries(schema.departs.map((d, i) => [d.ligne, { x: gauche + i * pas + pas / 2, y: -ENTETE_POSTE }])) as Record<string, PointSchema>,
  };
}

/** Le raccord reste hors de l'emprise du poste, même si le voisin est au sud. */
export function raccordPoste(port: PointSchema, voisin: PointSchema, cadre: { x: number; y: number; largeur: number; hauteur: number }): PointSchema[] {
  const haut = cadre.y - 16;
  if (voisin.y < cadre.y) return [port, { x: port.x, y: haut }, voisin];
  const cote = voisin.x < cadre.x + cadre.largeur / 2 ? cadre.x - 18 : cadre.x + cadre.largeur + 18;
  return [port, { x: port.x, y: haut }, { x: cote, y: haut }, { x: cote, y: Math.min(voisin.y, cadre.y + cadre.hauteur + 18) }, voisin];
}

/** Repère une flèche ou une annotation sur le tracé réel, même avec des coudes. */
export function pointSurParcours(points: PointSchema[], fraction: number) {
  const longueurs = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  const total = longueurs.reduce((somme, longueur) => somme + longueur, 0);
  let restant = total * Math.max(0, Math.min(1, fraction));
  for (let i = 0; i < longueurs.length; i++) {
    if (restant <= longueurs[i] || i === longueurs.length - 1) {
      const debut = points[i], fin = points[i + 1], ratio = longueurs[i] ? restant / longueurs[i] : 0;
      return { point: { x: debut.x + (fin.x - debut.x) * ratio, y: debut.y + (fin.y - debut.y) * ratio }, debut, fin };
    }
    restant -= longueurs[i];
  }
  return { point: points[0], debut: points[0], fin: points[0] };
}
