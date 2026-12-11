// Les modes d'affichage de la carte. Par défaut, la carte montre l'état du réseau (consignations, pannes, N-1) ;
// les autres modes colorent les lignes ou les postes selon une grandeur électrique calculée (route /grandeurs).
// Les lignes hors service gardent toujours leur dessin d'état (bleu tireté pour une consignation, etc.) :
// on voit donc toujours ce qui est consigné, quelle que soit la grandeur affichée.
//
// Couleurs : une seule teinte, du clair au foncé, pour une grandeur (charge, transit, courant) ; l'épaisseur
// suit aussi la valeur, pour ne pas dépendre de la couleur seule. Orange puis rouge au-delà de 80 et 100 %
// de charge (les couleurs d'alerte de la carte). Tension : deux teintes de part et d'autre de 90 kV, gris au centre.
import type { GrandeurLigne, GrandeurPoste } from "./api";
import { C } from "./couleurs.ts";

export type ModeLignes = "etat" | "charge" | "transit" | "courant" | "pose" | "mesure";
export type ModePostes = "etat" | "tension" | "conso" | "production";
export type FiltrePostes = { producteurs: boolean; couplage: boolean; transfos3: boolean };
export const FILTRE_VIDE: FiltrePostes = { producteurs: false, couplage: false, transfos3: false };

export const MODES_LIGNES: { valeur: ModeLignes; libelle: string }[] = [
  { valeur: "etat", libelle: "État et consignations" },
  { valeur: "charge", libelle: "Charge (% de la capacité)" },
  { valeur: "transit", libelle: "Transit calculé (MW)" },
  { valeur: "courant", libelle: "Courant (A)" },
  { valeur: "pose", libelle: "Aérien / souterrain" },
];
export const MODES_POSTES: { valeur: ModePostes; libelle: string }[] = [
  { valeur: "etat", libelle: "Alimentation et exposition" },
  { valeur: "tension", libelle: "Tension (kV)" },
  { valeur: "conso", libelle: "Consommation (MW)" },
  { valeur: "production", libelle: "Production (MW)" },
];

// rampe bleue (du clair au foncé), puis les couleurs d'alerte
const RAMPE = ["#84b9f3", "#338ced", "#1b64be", "#0e3d7e"];
type Palier = { max: number; couleur: string; libelle: string };
const paliers = (bornes: number[], unite: string): Palier[] => bornes.map((b, i) => ({
  max: b, couleur: RAMPE[i], libelle: i === 0 ? `< ${b} ${unite}` : `${bornes[i - 1]}–${b} ${unite}`,
}));
export const ECHELLES: Record<"charge" | "transit" | "courant", Palier[]> = {
  charge: [...paliers([20, 40, 60, 80], "%"), { max: 100, couleur: C.orange, libelle: "80–100 %" }, { max: Infinity, couleur: C.rouge, libelle: "> 100 % (surcharge)" }],
  transit: [...paliers([10, 20, 35], "MW"), { max: Infinity, couleur: RAMPE[3], libelle: "> 35 MW" }],
  courant: [...paliers([100, 200, 350], "A"), { max: Infinity, couleur: RAMPE[3], libelle: "> 350 A" }],
};
const palier = (echelle: Palier[], v: number) => echelle.find((p) => v < p.max) ?? echelle[echelle.length - 1];

export const POSE: Record<string, { couleur: string; libelle: string; tirets?: string }> = {
  aerien: { couleur: C.texte, libelle: "Aérienne" },
  souterrain: { couleur: "#257de0", libelle: "Souterraine" },
  aero_souterrain: { couleur: "#6a4ce2", libelle: "Aéro-souterraine" },   // pas de tirets : réservés aux consignations
};

// Style d'une ligne en service dans un mode de grandeur (null : garder le style d'état)
export function styleLigneMode(mode: ModeLignes, g: GrandeurLigne | undefined) {
  if (mode === "etat" || mode === "mesure" || !g) return null;
  if (mode === "pose") {
    const p = POSE[g.type_pose] ?? POSE.aerien;
    return { color: p.couleur, weight: 3, dashArray: p.tirets };
  }
  if (!g.en_service || g.p_mw === null) return null;
  const v = mode === "charge" ? g.charge_pct! : mode === "transit" ? Math.abs(g.p_mw) : g.courant_a!;
  if (v === null || !Number.isFinite(v)) return null;
  const echelle = ECHELLES[mode];
  const choix = mode === "charge" && v === 100 ? echelle.find(p => p.max === 100)! : palier(echelle, v);
  const rang = echelle.indexOf(choix);
  return { color: choix.couleur, weight: 2 + rang * 1.3 };
}

// Tension : bleu en dessous de 90 kV, rouge au-dessus, gris autour de la tension nominale
export const TENSION: Palier[] = [
  { max: 86, couleur: "#1b64be", libelle: "< 86 kV" },
  { max: 88.5, couleur: "#84b9f3", libelle: "86–88,5 kV" },
  { max: 91.5, couleur: C.gris, libelle: "88,5–91,5 kV" },
  { max: 93, couleur: "#f0a0a0", libelle: "91,5–93 kV" },
  { max: Infinity, couleur: C.rouge, libelle: "> 93 kV" },
];
export const CONSO = "#1b64be", PROD = "#0a8a5a";
export const rayonMw = (mw: number) => 4 + Math.sqrt(Math.max(mw, 0)) * 1.3;

export function stylePosteMode(mode: ModePostes, g: GrandeurPoste | undefined) {
  if (mode === "etat" || !g) return null;
  if (mode === "tension") {
    if (g.u_kv === null) return { rayon: 5, color: C.texte, weight: 1.2, fillColor: C.grisClair };
    return { rayon: 7, color: C.encre, weight: 1, fillColor: palier(TENSION, g.u_kv).couleur };
  }
  const mw = mode === "conso" ? g.conso_mw ?? 0 : g.production_mw;
  if (mw <= 0.05) return { rayon: 3.5, color: C.gris, weight: 1, fillColor: "#fff" };
  return { rayon: rayonMw(mw), color: "#fff", weight: 1.5, fillColor: mode === "conso" ? CONSO : PROD };
}

export const filtreActif = (f: FiltrePostes) => f.producteurs || f.couplage || f.transfos3;
export function retenu(f: FiltrePostes, g: GrandeurPoste | undefined): boolean {
  if (!g) return false;
  return (!f.producteurs || g.producteur) && (!f.couplage || g.couplage) && (!f.transfos3 || g.transformateurs >= 3);
}

export const nombre = (v: number) => v.toLocaleString("fr-FR");
export function texteLigne(g: GrandeurLigne | undefined): string[] {
  if (!g) return [];
  const t = [`${POSE[g.type_pose]?.libelle ?? g.type_pose}, ${nombre(g.longueur_km)} km, ${nombre(g.s_max_mva)} MVA admissibles`];
  if (g.en_service && g.p_mw !== null)
    t.unshift(`Calculé : ${nombre(Math.abs(g.p_mw))} MW, ${nombre(g.courant_a!)} A sur ${nombre(g.courant_max_a)} A, charge ${nombre(g.charge_pct!)} %`);
  return t;
}
export function textePoste(g: GrandeurPoste | undefined): string[] {
  if (!g) return [];
  const t = [];
  if (g.u_kv !== null) t.push(`Tension calculée : ${nombre(g.u_kv)} kV`);
  if (g.production_mw > 0) t.push(`Production : ${nombre(g.production_mw)} MW${g.noms_production.length ? ` (${g.noms_production.join(", ")})` : ""}`);
  t.push(`${g.transformateurs} transformateur(s), ${nombre(g.puissance_transfo_mva)} MVA · ${g.jeux_de_barres} jeu(x) de barres${g.couplage ? " (couplage)" : ""}`);
  return t;
}
