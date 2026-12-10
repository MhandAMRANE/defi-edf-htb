import { useEffect, useState } from "react";

// Tout ce que les 4 écrans partagent : l'adresse de l'API, la forme des données, les couleurs.

export const API = "http://localhost:8000";

// ---------- Appels à l'API ----------
// get("/etat", { instant }) -> appelle http://localhost:8000/etat?instant=...
export async function get<T>(chemin: string, params: Record<string, string | number> = {}): Promise<T> {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const reponse = await fetch(`${API}${chemin}${query.size ? "?" + query : ""}`);
  if (!reponse.ok) throw new Error(`Erreur ${reponse.status} sur ${chemin}`);
  return reponse.json();
}

// ---------- La forme des données renvoyées par l'API ----------
export type Feature = {
  geometry: { type: "Point" | "LineString"; coordinates: any };
  properties: { id: number; nom: string; objet: "poste" | "ligne"; tension_kv: number };
};
export type EtatLigne = { ligne_id: number; nom: string; etat: string; source: string | null; motif: string | null; fin: string | null };
export type Etat = { instant: string; periode: string; nb_lignes: number; nb_lignes_coupees: number; lignes: EtatLigne[] };
export type Analyse = {
  score: number; niveau: "vert" | "orange" | "rouge"; message: string;
  postes_isoles: string[]; postes_a_risque: string[]; lignes_critiques: string[];
};
export type Ligne = { id: number; code: string; nom: string; tension_kv: number; poste_depart: string; poste_arrivee: string };
export type Evenement = { etat: string; debut: string; fin: string | null; source: string; motif: string | null };

// ---------- Couleurs et libellés des états ----------
export const COULEURS: Record<string, string> = {
  en_service: "#1D9E75", travaux: "#EF9F27", panne: "#E24B4A", hors_service: "#888780",
};
export const LIBELLES: Record<string, string> = {
  en_service: "En service", travaux: "Consignée", panne: "Panne", hors_service: "Hors service",
};

// ---------- Les dates couvertes par les données (ex. EDF : historique 2025, prévisionnel 2027) ----------
type Bornes = { debut: string; fin: string };
export type Periode = { debut: string; fin: string; historique?: Bornes; prevision?: Bornes };

// On ne la demande qu'une fois à l'API, puis on la garde en mémoire pour tous les écrans
let periodeEnCache: Promise<Periode> | null = null;
export function usePeriode(): Periode | null {
  const [periode, setPeriode] = useState<Periode | null>(null);
  useEffect(() => {
    periodeEnCache ??= get<Periode>("/periode");
    periodeEnCache.then(setPeriode).catch(() => {});
  }, []);
  return periode;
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
  return new Date(instant).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}
