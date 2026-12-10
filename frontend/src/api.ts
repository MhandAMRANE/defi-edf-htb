import { useEffect, useState } from "react";

// Ce que tous les écrans partagent : l'adresse de l'API, la forme des données, les couleurs, les dates.

export const API = "http://localhost:8000";

// ---------- Appels à l'API ----------
// get("/situation", { instant }) -> appelle http://localhost:8000/situation?instant=...
export async function get<T>(chemin: string, params: Record<string, string | number> = {}): Promise<T> {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const reponse = await fetch(`${API}${chemin}${query.size ? "?" + query : ""}`);
  if (!reponse.ok) throw new Error(`Erreur ${reponse.status} sur ${chemin}`);
  return reponse.json();
}

// ---------- Un scénario : une date + des consignations fictives + des pertes simulées ----------
export type Scenario = { instant: string; fictifs: string[]; pertes: string[] };

// Les paramètres d'API d'un scénario (les listes vides ne sont pas envoyées)
export function parametres(s: Scenario): Record<string, string> {
  const p: Record<string, string> = { instant: s.instant };
  if (s.fictifs.length) p.fictifs = s.fictifs.join(",");
  if (s.pertes.length) p.pertes = s.pertes.join(",");
  return p;
}

// Adresse complète d'un export (rapport, carte) pour un scénario
export function lienExport(chemin: string, s: Scenario, extra: Record<string, string> = {}): string {
  return `${API}${chemin}?${new URLSearchParams({ ...parametres(s), ...extra })}`;
}

// ---------- La forme des données renvoyées par /situation ----------
export type EtatOuvrage = "en_service" | "consigne" | "consigne_fictif" | "perte" | "ouverte";
export type Secours = {
  poste: string; conso_mw: number | null; reprise_mw: number | null; deficit_mw: number | null;
  statut: "total" | "partiel" | "aucun" | "inconnu" | "sans_charge"; texte: string;
};
export type LigneSituation = {
  id: number; ouvrage: string; nom: string; depart: string; arrivee: string; etat: EtatOuvrage;
  ouverte_par: string | null; transit_mw: number | null; critique: boolean; postes_menaces: string[];
  fragile_par_construction: boolean;
};
export type PosteSituation = {
  nom: string; lat: number; lon: number; statut: "alimente" | "sans_alimentation"; menace: boolean;
  fragile_par_construction: boolean; equipements_indisponibles: string[]; secours: Secours;
};
export type Indisponible = {
  id: string; type: string; libelle: string; poste: string | null; ligne: string | null; etat: EtatOuvrage;
  origine: string; motif: string | null; fin: string | null; contraintes: string[];
};
export type Risque = {
  ouvrage: string; libelle: string; court: string; type: string; postes: Secours[];
  nb_postes: number; conso_mw: number; deficit_mw: number;
};
export type Niveau = "vert" | "orange" | "rouge";
export type Situation = {
  instant: string; semaine: number; saison: "hiver" | "ete";
  donnees: { source: string | null; libelle: string; couvert: boolean };
  fictifs: string[]; pertes: string[];
  kpis: { ouvrages_indisponibles: number; postes_sans_alimentation: number; postes_menaces: number; deficit_max_mw: number; ouvrages_critiques: number };
  message: { niveau: Niveau; situation: string; probleme: string; action: string };
  indisponibles: Indisponible[]; lignes: LigneSituation[]; postes: PosteSituation[]; coupes: Secours[]; risques: Risque[];
};

export type Segment = { debut: string; fin: string; niveau: Niveau; indisponibles: number; postes_sans_alimentation: number; postes_menaces: number };

export type Etape = { poste?: string; ouvrage?: string; ligne?: string };
export type DetailPoste = {
  nom: string; alimente: boolean; semaine: number; saison: string; reprise: Secours;
  consommation_annuelle: { semaine: number; mw: number }[]; limites_reprise: { hiver: number | null; ete: number | null } | null;
  chemins: { nombre: number; chemins: Etape[][] };
  menaces: { ouvrage: string; libelle: string; court: string; nouveau: boolean }[];
  schema: {
    jeux_de_barres: { id: string; libelle: string; etat: EtatOuvrage; sous_tension: boolean }[];
    couplage: { id: string; etat: EtatOuvrage } | null;
    departs: { ligne: string; vers: string; jeu_de_barres: string; disjoncteur: { id: string; etat: EtatOuvrage }; etat_ligne: EtatOuvrage }[];
    transformateurs: { id: string; puissance_mva: number; jeu_de_barres: string; disjoncteur: { id: string; etat: EtatOuvrage }; en_service: boolean }[];
  };
  hypothese: string;
};
export type Periode_ = { debut: string; fin: string | null; source: string; motif: string | null };
export type DetailLigne = {
  nom: string; ouvrage: string; depart: string; arrivee: string; etat: EtatOuvrage; ouverte_par: string | null;
  longueur_km: number; transit_mw: number | null; courbe_transit: { instant: string; mw: number }[]; contraintes: string[];
  si_perte: { postes: Secours[]; nouveau: boolean };
  consignations: { precedente: Periode_ | null; en_cours: Periode_ | null; suivante: Periode_ | null; nombre_total: number };
};

// Ce qui est sélectionné (clic sur la carte ou dans une liste)
export type Selection = { type: "poste" | "ligne"; nom: string } | null;

// Charge la situation d'un scénario (et la recharge quand il change)
export function useSituation(s: Scenario | null): { situation: Situation | null; erreur: string } {
  const [situation, setSituation] = useState<Situation | null>(null);
  const [erreur, setErreur] = useState("");
  const cle = s ? JSON.stringify(s) : "";
  useEffect(() => {
    if (!s) { setSituation(null); return; }
    let actif = true;                                    // ignore une réponse arrivée après un changement de date
    get<Situation>("/situation", parametres(s))
      .then((r) => { if (actif) { setSituation(r); setErreur(""); } })
      .catch((e) => actif && setErreur(String(e.message ?? e)));
    return () => { actif = false; };
  }, [cle]); // eslint-disable-line react-hooks/exhaustive-deps
  return { situation, erreur };
}

// ---------- Codage visuel (règle : gris pour le normal, la couleur est réservée à ce qui demande l'attention) ----------
export const C = {
  encre: "#2B2B2A", texte: "#5F5E5A", gris: "#A3A39E", grisClair: "#E4E4E0",
  bleu: "#1F5FBF", orange: "#D9822B", rouge: "#C62828",
};
export const LIBELLE_ETAT: Record<EtatOuvrage, string> = {
  en_service: "En service", consigne: "Consigné (travaux)", consigne_fictif: "Consignation fictive",
  perte: "Perte simulée", ouverte: "Ouverte (disjoncteur ou jeu de barres)",
};
export const COULEUR_NIVEAU: Record<Niveau, string> = { vert: C.gris, orange: C.orange, rouge: C.rouge };

// ---------- Les dates couvertes par les données (EDF : historique 2025, prévisionnel 2027) ----------
type Bornes = { debut: string; fin: string };
export type Periode = { debut: string; fin: string; historique?: Bornes; prevision?: Bornes };

let periodeEnCache: Promise<Periode> | null = null;
export function usePeriode(): Periode | null {
  const [periode, setPeriode] = useState<Periode | null>(null);
  useEffect(() => {
    periodeEnCache ??= get<Periode>("/periode");
    periodeEnCache.then(setPeriode).catch(() => {});
  }, []);
  return periode;
}

// Un instant « parlant » par défaut : le premier chantier du prévisionnel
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
export function maintenant(): string {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  return versTexte(d);
}
export function decaler(instant: string, heures: number): string {
  return versTexte(new Date(new Date(instant).getTime() + heures * 3_600_000));
}
// "2027-03-01T08:00:00" -> "01/03/2027 08:00"
export function lisible(instant: string | null): string {
  if (!instant) return "—";
  return new Date(instant).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}
// Nombre en MW lisible (1 décimale), « — » si absent
export function mw(v: number | null | undefined): string {
  return v === null || v === undefined ? "—" : `${v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} MW`;
}
