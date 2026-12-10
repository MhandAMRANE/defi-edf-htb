import { useEffect, useState } from "react";

// Tout ce que les 4 écrans partagent : l'adresse de l'API, la forme des données, les couleurs.

export const API = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

// ---------- Appels à l'API ----------
// get("/etat", { instant }) -> appelle http://localhost:8000/etat?instant=...
export async function get<T>(
  chemin: string,
  params: Record<string, string | number> = {},
): Promise<T> {
  const query = new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)]),
  );
  const reponse = await fetch(
    `${API}${chemin}${query.size ? "?" + query : ""}`,
  );
  if (!reponse.ok) throw new Error(await erreurAPI(reponse));
  return reponse.json();
}

// ---------- La forme des données renvoyées par l'API ----------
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

// ---------- Les dates couvertes par les données (ex. EDF : historique 2025, prévisionnel 2027) ----------
type Bornes = { debut: string; fin: string };
export type Periode = {
  debut: string;
  fin: string;
  historique?: Bornes;
  prevision?: Bornes;
};

// On ne la demande qu'une fois à l'API, puis on la garde en mémoire pour tous les écrans
let periodeEnCache: Promise<Periode> | null = null;
export function usePeriode(): Periode | null {
  const [periode, setPeriode] = useState<Periode | null>(null);
  useEffect(() => {
    let actif = true;
    function charger() {
      periodeEnCache ??= get<Periode>("/periode");
      periodeEnCache
        .then((p) => {
          if (actif) setPeriode(p);
        })
        .catch(() => {
          periodeEnCache = null;
        });
    }
    charger();
    window.addEventListener("htb-periode", charger);
    return () => {
      actif = false;
      window.removeEventListener("htb-periode", charger);
    };
  }, []);
  return periode;
}

export function invaliderPeriode() {
  periodeEnCache = null;
  window.dispatchEvent(new Event("htb-periode"));
}

// Un instant "parlant" par défaut : le début du prévisionnel s'il existe, sinon celui de l'historique
export function instantParDefaut(p: Periode): string {
  const d = p.prevision?.debut ?? p.historique?.debut ?? p.debut;
  return d ? versTexte(new Date(d)).slice(0, 11) + "10:00" : maintenant();
}

// ---------- Dates ----------
// Date JavaScript -> "AAAA-MM-JJTHH:MM", le format attendu par l'API (et par <input type="datetime-local">)
export function versTexte(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// L'heure actuelle arrondie à l'heure pile
export function maintenant(): string {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  return versTexte(d);
}

// Ajoute des heures à un instant texte
export function decaler(instant: string, heures: number): string {
  // on compte en millisecondes, ce qui marche aussi pour des fractions d'heure (1/60 = 1 minute)
  return versTexte(new Date(new Date(instant).getTime() + heures * 3_600_000));
}

// "2026-12-20T07:00:00" -> "20/12/2026 07:00" (lisible pour un humain)
export function lisible(instant: string | null): string {
  if (!instant) return "—";
  return new Date(instant).toLocaleString("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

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

export async function erreurAPI(r: Response): Promise<string> {
  const e = await r.json().catch(() => null);
  return typeof e?.detail === "string"
    ? e.detail
    : `Requête refusée (${r.status}). Vérifiez les données saisies.`;
}
