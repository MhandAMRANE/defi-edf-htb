// Contrat des outils initiaux ; adresse, dates et période partagées avec le réseau.
import { API, erreurAPI } from "../api";
export {
  API, get, erreurAPI, instantParDefaut, usePeriode, invaliderPeriode,
  versTexte, maintenant, decaler, lisible,
} from "../api";

export type Feature = {
  geometry: { type: "Point" | "LineString"; coordinates: any };
  properties: {
    id: number;
    nom: string;
    objet: "poste" | "ligne";
    tension_kv: number;
  };
};
export type EtatLigne = {
  ligne_id: number;
  nom: string;
  etat: string;
  source: string | null;
  motif: string | null;
  fin: string | null;
  connectee?: boolean;
  contraintes_actives?: string[];
  annotation?: string;
  transit_mw?: number | null;
};
export type Etat = {
  instant: string;
  periode: string;
  nb_lignes: number;
  nb_lignes_coupees: number;
  lignes: EtatLigne[];
};
export type Analyse = {
  score: number;
  niveau: "vert" | "orange" | "rouge";
  message: string;
  postes_isoles: string[];
  postes_a_risque: string[];
  lignes_critiques: {
    ligne_id: number;
    nom: string;
    postes_qui_seraient_coupes: string[];
  }[];
};
export type Ligne = {
  id: number;
  code: string;
  nom: string;
  tension_kv: number;
  poste_depart: string;
  poste_arrivee: string;
};
export type Evenement = {
  etat: string;
  debut: string;
  fin: string | null;
  source: string;
  motif: string | null;
};

// ---------- Couleurs et libellés des états ----------
export const COULEURS: Record<string, string> = {
  inconnu: "#8492a5",
  degrade: "#9254ad",
  en_service: "#1D9E75",
  travaux: "#EF9F27",
  panne: "#E24B4A",
  hors_service: "#888780",
};
export const LIBELLES: Record<string, string> = {
  inconnu: "Inconnu",
  degrade: "Dégradée",
  en_service: "En service",
  travaux: "Consignée",
  panne: "Panne",
  hors_service: "Hors service",
};

export type Equipement = {
  id: string;
  nom: string;
  type: string;
  poste: string;
  etat: string;
  motif?: string;
  simule?: boolean;
};
export type Consignation = {
  type: "ligne" | "equipement";
  id: string;
  debut?: string;
  fin?: string;
  motif?: string;
};
export type Contingence = {
  ouvrage: { type: "ligne" | "equipement"; id: string; nom: string };
  postes_perdus: string[];
  description: string;
};
export type Situation = {
  instant: string;
  simulation: boolean;
  couvert: boolean;
  avertissements: string[];
  limites: string[];
  semaine: number;
  saison: string;
  postes: {
    id: number;
    nom: string;
    latitude: number;
    longitude: number;
    tension_kv: number;
  }[];
  lignes: (EtatLigne & {
    id: number;
    poste_depart_id: number;
    poste_arrivee_id: number;
    connectee: boolean;
    contraintes: string[];
    contraintes_actives: string[];
    annotation?: string;
    transit_mw: number | null;
  })[];
  equipements: Equipement[];
  analyse: Analyse & { contingences: Contingence[]; conclusion: string };
  chemins: {
    poste: string;
    alimente: boolean;
    postes: string[];
    lignes: number[];
  }[];
  secours: {
    poste: string;
    consommation_mw: number | null;
    capacite_mw: number | null;
    deficit_mw: number | null;
    statut: string;
    scenario: string;
  }[];
};

export async function post<T>(chemin: string, donnees: unknown): Promise<T> {
  const r = await fetch(`${API}${chemin}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(donnees),
  });
  if (!r.ok) throw new Error(await erreurAPI(r));
  return r.json();
}
