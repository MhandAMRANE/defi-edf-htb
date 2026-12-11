import { C } from "./couleurs";
import { cleRequete, creerLecturesPartagees } from "./lectures-partagees";
import { useEffect, useState } from "react";

// Ce que tous les écrans partagent : l'adresse de l'API, la forme des données, les couleurs, les dates.

export const API = (import.meta.env.VITE_API_URL ?? "http://localhost:8000").replace(/\/$/, "");

// ---------- Appels à l'API ----------
// get("/visualisation", { instant }) -> appelle l'API avec le scénario choisi.
export async function get<T>(chemin: string, params: Record<string, string | number> = {}, signal?: AbortSignal): Promise<T> {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  let reponse: Response;
  try {
    reponse = await fetch(`${API}${chemin}${query.size ? "?" + query : ""}`, { signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new Error("L’API est injoignable. Vérifiez que le serveur est démarré, puis réessayez.");
  }
  if (!reponse.ok) throw new Error(await erreurAPI(reponse));
  return reponse.json();
}

// Envoi (POST / DELETE) : création ou suppression d'une annotation…
export async function envoyer<T>(methode: "POST" | "DELETE", chemin: string, corps?: unknown): Promise<T | null> {
  let reponse: Response;
  try {
    reponse = await fetch(`${API}${chemin}`, {
      method: methode, headers: corps ? { "Content-Type": "application/json" } : undefined,
      body: corps ? JSON.stringify(corps) : undefined,
    });
  } catch {
    throw new Error("L’API est injoignable. Vérifiez que le serveur est démarré, puis réessayez.");
  }
  if (!reponse.ok) throw new Error(await erreurAPI(reponse));
  return reponse.status === 204 ? null : reponse.json();
}

// Envoi d'un formulaire avec fichier (multipart) : constat de réunion
export async function envoyerFormulaire<T>(chemin: string, donnees: FormData, methode: "POST" | "PUT" = "POST"): Promise<T> {
  let reponse: Response;
  try {
    reponse = await fetch(`${API}${chemin}`, { method: methode, body: donnees });
  } catch {
    throw new Error("L’API est injoignable. Vérifiez que le serveur est démarré, puis réessayez.");
  }
  if (!reponse.ok) throw new Error(await erreurAPI(reponse));
  return reponse.json();
}

// ---------- Constats de réunion ----------
// Ce que l'équipe a conclu sur une situation. Rattaché à l'empreinte de la situation : toute date au même
// schéma de réseau le retrouve.
export type Constat = {
  id: number; instant: string; signature: string; indisponibles: number | null;
  scenario: { instant: string; fictifs: string[]; pertes: string[]; consignations: ConsignationDatee[]; restitues: string[] };
  titre: string; texte: string; auteur: string; reunion: string | null;
  fichier_nom: string | null; fichier_octets: number | null; cree_le: string;
};
export function useConstats() {
  const { donnees, erreur, chargement } = useChargement<Constat[]>("/constats", {});
  return { constats: donnees ?? [], erreur, chargement };
}
export function scenarioDuConstat(c: Constat): Scenario {
  return { instant: c.scenario.instant.slice(0, 16), fictifs: c.scenario.fictifs ?? [], pertes: c.scenario.pertes ?? [],
    consignations: c.scenario.consignations ?? [], restitues: c.scenario.restitues ?? [] };
}

// Quand une donnée change (annotation ajoutée…), tous les écrans rechargent ce qu'ils affichent.
let revision = 0;
export function rafraichir() {
  revision += 1;
  window.dispatchEvent(new Event("htb-donnees"));
}
function useRevision(): number {
  const [r, setR] = useState(revision);
  useEffect(() => {
    const maj = () => setR(revision);
    window.addEventListener("htb-donnees", maj);
    return () => window.removeEventListener("htb-donnees", maj);
  }, []);
  return r;
}

export async function erreurAPI(reponse: Response): Promise<string> {
  const corps = await reponse.json().catch(() => null);
  if (typeof corps?.detail === "string") return corps.detail;
  if (Array.isArray(corps?.detail)) {
    return corps.detail.map((e: { msg?: string }) => e.msg ?? "Valeur invalide").join(" · ");
  }
  return `Requête refusée (${reponse.status}). Vérifiez les données saisies.`;
}

// Une réponse n'est rendue que pour les paramètres qui l'ont produite.
// Cela masque immédiatement l'ancien scénario et annule les requêtes devenues inutiles.
type ReponsePreparee<T> = { cle: string; donnees: T };
const lireEnCours = creerLecturesPartagees((cle, signal) => {
  const [route, valeurs] = JSON.parse(cle) as [string, Record<string, string | number>, number];
  return get<unknown>(route, valeurs, signal);
});
export function useChargement<T>(chemin: string, params: Record<string, string | number> | null,
  reserve?: readonly ReponsePreparee<T>[]) {
  const rev = useRevision();
  const cle = params === null ? "" : cleRequete(chemin, params, rev);
  const preparee = reserve?.find(reponse => reponse.cle === cle)?.donnees ?? null;
  const [resultat, setResultat] = useState<{ cle: string; signal: AbortSignal; donnees: T | null; erreur: string } | null>(null);
  useEffect(() => {
    if (!cle || preparee !== null) return;
    const { reponse, signal, quitter } = lireEnCours(cle);
    reponse
      .then((donnees) => { if (!signal.aborted) setResultat({ cle, signal, donnees: donnees as T, erreur: "" }); })
      .catch((e) => { if (!signal.aborted) setResultat({ cle, signal, donnees: null, erreur: e instanceof Error ? e.message : String(e) }); });
    return quitter;
  }, [cle, preparee]);
  const actuel = cle && resultat?.cle === cle && !resultat.signal.aborted ? resultat : null;
  const donnees = preparee ?? actuel?.donnees ?? null;
  return { donnees, erreur: actuel?.erreur ?? "", chargement: Boolean(cle && donnees === null && !actuel?.erreur) };
}

// ---------- Un scénario : une date + des consignations fictives + des pertes simulées ----------
export type ConsignationDatee = { id: string; debut: string; fin: string };
// restitues : ouvrages en travaux remis en service par un plan de secours appliqué
export type Scenario = { instant: string; fictifs: string[]; pertes: string[]; consignations: ConsignationDatee[]; restitues?: string[] };
export type Ouvrage = { id: string; type: string; libelle: string; poste: string | null; ligne: string | null };

// Les paramètres d'API d'un scénario (les listes vides ne sont pas envoyées)
export function parametres(s: Scenario): Record<string, string> {
  const p: Record<string, string> = { instant: s.instant };
  if (s.fictifs.length) p.fictifs = s.fictifs.join(",");
  if (s.pertes.length) p.pertes = s.pertes.join(",");
  if (s.consignations.length) p.consignations = JSON.stringify(s.consignations);
  if (s.restitues?.length) p.restitues = s.restitues.join(",");
  return p;
}

// Adresse complète d'un export (rapport, carte) pour un scénario
export function lienExport(chemin: string, s: Scenario, extra: Record<string, string> = {}): string {
  return `${API}${chemin}?${new URLSearchParams({ ...parametres(s), ...extra })}`;
}

// ---------- La forme des données renvoyées par /visualisation ----------
export type EtatOuvrage = "en_service" | "consigne" | "consigne_fictif" | "perte" | "ouverte" | "inconnu" | "degrade" | "panne" | "hors_service";
export type Secours = {
  poste: string; conso_mw: number | null; reprise_mw: number | null; deficit_mw: number | null;
  statut: "total" | "partiel" | "aucun" | "inconnu" | "sans_charge"; texte: string;
  options?: { id: string; libelle: string; reprise_mw: number | null; deficit_mw: number | null }[];
};
// Une note sur une ligne ("L:<nom>") ou un poste ("P:<nom>") ; « degrade » : ligne dégradée.
// id null : annotation venant de la configuration (non modifiable depuis l'interface).
export type Annotation = {
  id: number | null; ouvrage: string; texte: string; degrade: boolean; debut: string | null; fin: string | null;
  auteur: string; cree_le: string | null; active?: boolean;
};
export type LigneSituation = {
  id: number; ouvrage: string; nom: string; depart: string; arrivee: string; etat: EtatOuvrage;
  ouverte_par: string | null; transit_mw: number | null; critique: boolean; postes_menaces: string[];
  fragile_par_construction: boolean;
  annotation: string | null; annotations: Annotation[];
  contraintes: string[]; motif: string | null;
};
export type PosteSituation = {
  nom: string; lat: number; lon: number; statut: "alimente" | "sans_alimentation" | "inconnu"; menace: boolean;
  fragile_par_construction: boolean; equipements_indisponibles: string[]; annotations: Annotation[]; secours: Secours;
};
export type Indisponible = {
  id: string; type: string; libelle: string; poste: string | null; ligne: string | null; etat: EtatOuvrage;
  origine: string; motif: string | null; fin: string | null; contraintes: string[];
};
export type Risque = {
  ouvrage: string; libelle: string; court: string; type: string; postes: Secours[];
  nb_postes: number; conso_mw: number | null; deficit_mw: number | null;
};
export type Niveau = "vert" | "orange" | "rouge";
export type Situation = {
  instant: string; semaine: number; saison: "hiver" | "ete";
  donnees: { source: string | null; libelle: string; couvert: boolean };
  avertissements: string[];
  conclusion?: string;
  fictifs: string[]; pertes: string[];
  signature?: string | null;   // empreinte de la situation (ensemble des ouvrages indisponibles)
  kpis: { ouvrages_indisponibles: number; postes_sans_alimentation: number | null; postes_menaces: number | null; deficit_max_mw: number | null; ouvrages_critiques: number | null };
  message: { niveau: Niveau; situation: string; probleme: string; action: string };
  indisponibles: Indisponible[]; lignes: LigneSituation[]; postes: PosteSituation[]; coupes: Secours[]; risques: Risque[];
  equipements: { id: string; libelle: string; type: string; poste: string | null; etat: EtatOuvrage }[];
  annotations: Annotation[];
  robustesse?: { score: number | null; niveau: Niveau; message: string; conclusion: string };
  bilan_postes?: (Secours & { isole: boolean })[];
};

export type Segment = { debut: string; fin: string; niveau: Niveau; couvert?: boolean; signature?: string | null; indisponibles: number; postes_sans_alimentation: number | null; postes_menaces: number | null };

export type Etape = { poste?: string; ouvrage?: string; ligne?: string };
export type DetailPoste = {
  nom: string; code?: string | null; tension_kv?: number; lat?: number; lon?: number; couvert: boolean; alimente: boolean | null; semaine: number; saison: string; reprise: Secours;
  avertissements: string[];
  consommation_annuelle: { semaine: number; mw: number }[]; limites_reprise: { hiver: number | null; ete: number | null } | null;
  chemins: { nombre: number | null; chemins: Etape[][] };
  menaces: { ouvrage: string; libelle: string; court: string; nouveau: boolean }[];
  schema: {
    jeux_de_barres: { id: string; libelle: string; etat: EtatOuvrage; sous_tension: boolean | null }[];
    couplage: { id: string; etat: EtatOuvrage } | null;
    departs: { ligne: string; vers: string; jeu_de_barres: string; disjoncteur: { id: string; etat: EtatOuvrage }; etat_ligne: EtatOuvrage }[];
    transformateurs: { id: string; puissance_mva: number; jeu_de_barres: string; disjoncteur: { id: string; etat: EtatOuvrage }; en_service: boolean | null }[];
  };
  annotations: Annotation[];
  hypothese: string;
};
export type Periode_ = { debut: string; fin: string | null; source: string; motif: string | null };
export type DetailLigne = {
  id: number; nom: string; code?: string | null; tension_kv?: number; ouvrage: string; depart: string; arrivee: string; couvert: boolean; etat: EtatOuvrage; ouverte_par: string | null;
  avertissements: string[]; annotation: string | null; annotations: Annotation[];
  longueur_km: number; transit_mw: number | null; courbe_transit: { instant: string; mw: number }[]; contraintes: string[];
  si_perte: { postes: Secours[]; nouveau: boolean | null };
  consignations: { precedente: Periode_ | null; en_cours: Periode_ | null; suivante: Periode_ | null; nombre_total: number };
};

// Ce qui est sélectionné (clic sur la carte ou dans une liste)
export type Selection = { type: "poste" | "ligne" | "equipement"; nom: string } | null;

// Charge la situation d'un scénario (et la recharge quand il change)
// Le scénario « après le plan de secours » : les ouvrages fictifs ou consignés que le plan restitue sont retirés
// de la simulation, les travaux réels qu'il restitue sont marqués « restitués »
export function scenarioApres(s: Scenario, sol: SolutionSecours): Scenario {
  const ids = sol.actions.map((a) => a.ouvrage);
  const reels = ids.filter((i) => !s.fictifs.includes(i) && !s.consignations.some((c) => c.id === i));
  return { ...s, fictifs: s.fictifs.filter((f) => !ids.includes(f)), consignations: s.consignations.filter((c) => !ids.includes(c.id)),
    restitues: [...new Set([...(s.restitues ?? []), ...reels])] };
}

export function useSituation(s: Scenario | null) {
  // Deux places par panneau : la situation affichée et celle du prochain pas.
  const [reserve, setReserve] = useState<ReponsePreparee<Situation>[]>([]);
  const { donnees: situation, erreur } = useChargement<Situation>("/visualisation", s ? parametres(s) : null, reserve);
  async function preparer(prochain: Scenario, signal: AbortSignal) {
    const params = parametres(prochain);
    const rev = revision;
    const cle = cleRequete("/visualisation", params, rev);
    const affichee = s && cleRequete("/visualisation", parametres(s), rev);
    const donnees = await get<Situation>("/visualisation", params, signal);
    if (signal.aborted) return;
    if (revision !== rev) throw new Error("Les données ont été actualisées. Relancez la lecture.");
    setReserve(actuelles => [...actuelles.filter(reponse => reponse.cle === affichee && reponse.cle !== cle), { cle, donnees }]);
  }
  return { situation, erreur, preparer };
}

// Fond de carte au choix : blanc et contour sont locaux (marchent hors connexion), OSM demande Internet
export type FondCarte = "blanc" | "contour" | "osm";
export const FONDS: { valeur: FondCarte; libelle: string }[] = [
  { valeur: "blanc", libelle: "Blanc" },
  { valeur: "contour", libelle: "Contour de la Corse" },
  { valeur: "osm", libelle: "OpenStreetMap (Internet)" },
];

// ---------- Codage visuel (règle : gris pour le normal, la couleur est réservée à ce qui demande l'attention) ----------
export { C };
export const LIBELLE_ETAT: Record<EtatOuvrage, string> = {
  en_service: "En service", consigne: "Consigné (travaux)", consigne_fictif: "Consignation simulée",
  perte: "Perte simulée", ouverte: "Ouverte (disjoncteur ou jeu de barres)",
  inconnu: "État inconnu (hors couverture)",
  degrade: "Dégradée (signalée par un utilisateur)",
  panne: "Panne", hors_service: "Hors service",
};
export const COULEUR_NIVEAU: Record<Niveau, string> = { vert: C.gris, orange: C.orange, rouge: C.rouge };

// ---------- Les dates couvertes par les données (EDF : historique 2025, prévisionnel 2027) ----------
type Bornes = { debut: string; fin: string };
export type Periode = { debut: string | null; fin: string | null; historique?: Bornes; prevision?: Bornes; jeu_fictif?: boolean; instant_conseille?: string | null };

let periodeEnCache: Promise<Periode> | null = null;
export function usePeriode(): Periode | null {
  return usePeriodeEtat().periode;
}

export function usePeriodeEtat() {
  const [etat, setEtat] = useState<{ periode: Periode | null; erreur: string }>({ periode: null, erreur: "" });
  useEffect(() => {
    let demande = 0;
    let actif = true;
    function charger() {
      const numero = ++demande;
      setEtat({ periode: null, erreur: "" });
      const requete = periodeEnCache ??= get<Periode>("/periode");
      requete.then((periode) => {
        if (actif && numero === demande) setEtat({ periode, erreur: "" });
      }).catch((e) => {
        if (periodeEnCache === requete) periodeEnCache = null;
        if (actif && numero === demande) setEtat({ periode: null, erreur: e instanceof Error ? e.message : String(e) });
      });
    }
    charger();
    window.addEventListener("htb-periode", charger);
    return () => { actif = false; window.removeEventListener("htb-periode", charger); };
  }, []);
  return etat;
}

export function invaliderPeriode() {
  periodeEnCache = null;
  window.dispatchEvent(new Event("htb-periode"));
}

// Un instant « parlant » par défaut : le premier chantier du prévisionnel
export function instantParDefaut(p: Periode): string {
  const conseille = p.instant_conseille;
  if (conseille && p.prevision) {
    const date = new Date(conseille);
    if (Number.isFinite(date.getTime()) && versTexte(date) === conseille.slice(0, 16)
      && date >= new Date(p.prevision.debut) && date < new Date(p.prevision.fin)) return versTexte(date);
  }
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
export { decalerHeures as decaler } from "./scenario-url";
// "2027-03-01T08:00:00" -> "01/03/2027 08:00"
export function lisible(instant: string | null): string {
  if (!instant) return "—";
  const locale = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(instant);
  if (locale) return `${locale[3]}/${locale[2]}/${locale[1]} ${locale[4]}:${locale[5]}`;
  return new Date(instant).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}
// Nombre en MW lisible (1 décimale), « — » si absent
export function mw(v: number | null | undefined): string {
  return v === null || v === undefined ? "—" : `${v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} MW`;
}

// ---------- Solutions de secours (/secours) ----------
export type ActionSecours = { ouvrage: string; libelle: string; type: string; ligne: string | null; equipe: number; debut_h: number; fin_h: number; duree_h: number };
export type EtapeSecours = { t_h: number; type: "depart" | "hta" | "restitution" | "fin"; texte: string };
// Reprise d'un poste coupé par le réseau 20 kV (HTA) de ses voisins
export type RepriseHTA = {
  poste: string; conso_mw: number | null; reprise_mw: number | null; deficit_mw: number | null; part_pct?: number | null;
  delai_min?: number | null; fin_min?: number | null; texte: string; paliers?: boolean;
  liens: { secours: string | null; mw: number; capacite_mw?: number; delai_min: number; telecommande: boolean | null; distance_km?: number | null; limite: string | null }[];
  etapes?: { t_min: number; mw: number; cumul_mw: number }[];
  propositions?: { type: "delestage" | "groupes"; texte: string }[];
};
export type PlanHTA = {
  postes: RepriseHTA[]; conso_mw: number; reprise_mw: number; deficit_mw: number;
  limitations: { ligne: string; charge_pct: number }[]; hypothese: string;
};
export type SolutionSecours = {
  rang: number; id: string; actions: ActionSecours[]; delai_h: number; nb_actions: number; complete: boolean; resume: string;
  reconnectes: string[]; securises: string[]; restent_coupes: string[]; restent_menaces: string[];
  risque_mw: number | null; proba_coupure: number | null; charge_max_pct: number | null; tension_min_pu: number | null; pertes_mw: number | null;
  surcharges: { ligne: string; charge_pct: number }[]; n1_flux: { ligne: string; perte: string; charge_pct: number }[];
  tensions: { poste: string; u_pu: number; u_kv: number }[]; transfos: { poste: string; charge_pct: number }[];
  lignes: Record<string, { p_mw: number; s_mva: number; charge_pct: number; s_max_mva: number; delta_mw: number; role: "restituee" | "report" | null }>;
  postes: Record<string, { u_pu?: number; u_kv?: number; role: "reconnecte" | "securise" | "coupe" | "menace" | null }>;
  hta: RepriseHTA[]; etapes: EtapeSecours[]; avertissements: string[];
  etat_cible: "sur" | "fragile" | "coupe" | null; origine: Origine | null;
};
// D'où vient l'électricité d'un poste (partage proportionnel des flux) et le chemin principal qu'elle prend
export type Origine = {
  poste: string; conso_mw: number; source_principale: string; km: number; complet: boolean; pourquoi: string;
  sources: { poste: string; noms: string[]; part_pct: number; mw: number; production_mw: number }[];
  chemin: { ligne: string; de: string; vers: string; mw: number; charge_pct: number; km: number }[];
};
export type ReponseSecours = {
  poste: string | null; origine_actuelle?: Origine | null;
  instant: string; saison: string; tempete: boolean; equipes: number; texte: string;
  meteo: {
    source: "open_meteo" | "meteo_france" | "aucune"; texte: string; modele?: string | null; jour?: string; heure?: string | null;
    couverture?: { lignes_renseignees: number; lignes_total: number };
    conditions?: { temperature_c?: number | null; rafale_kmh?: number | null; orage?: boolean | null; neige?: boolean | null; verglas?: boolean | null };
  };
  origine_caracteristiques: string;
  probleme: {
    cible: { poste: string; statut: "coupe" | "menace" | "mode_commun" | "ok"; conso_mw: number | null; par: string[] } | null;
    a_traiter: boolean; coupes: { poste: string; conso_mw: number | null }[];
    menaces: { poste: string; par: string[] }[]; mode_commun: { poste: string; par: string[] }[];
    surcharges: { ligne: string; charge_pct: number }[]; tensions: { poste: string; u_kv: number }[]; risque_mw: number | null; proba_coupure: number | null;
  };
  restituables: { ouvrage: string; libelle: string; delai_h: number }[];
  non_restituables: { ouvrage: string; libelle: string; raison: string }[];
  solutions: SolutionSecours[]; ecartees: { actions: string[]; raisons: string[] }[]; limites: string[];
  attente_hta?: RepriseHTA[]; hta?: PlanHTA;
};
// Les réglages du panneau Secours (gardés dans l'adresse de la page)
export type OptionsSecours = { bloques: string[]; delais: Record<string, number>; choix: number };
// "2.5" h -> "2 h 30"
export function duree(h: number): string {
  const total = Math.round(h * 60);
  const heures = Math.floor(total / 60), minutes = total % 60;
  return heures === 0 ? `${minutes} min` : minutes ? `${heures} h ${String(minutes).padStart(2, "0")}` : `${heures} h`;
}

// ---------- Grandeurs électriques calculées (modes d'affichage de la carte) ----------
export type GrandeurLigne = {
  en_service: boolean; p_mw: number | null; s_mva: number | null; charge_pct: number | null;
  courant_a: number | null; courant_max_a: number; s_max_mva: number; type_pose: string; longueur_km: number;
};
export type GrandeurPoste = {
  u_kv: number | null; u_pu: number | null; conso_mw: number | null; production_mw: number;
  producteur: boolean; noms_production: string[]; transformateurs: number; puissance_transfo_mva: number;
  jeux_de_barres: number; couplage: boolean;
};
export type Grandeurs = {
  saison: string; semaine: number; converge: boolean;
  lignes: Record<string, GrandeurLigne>; postes: Record<string, GrandeurPoste>;
  resume: { production_mw: number; conso_mw: number; pertes_mw: number; tension_min_kv: number | null; tension_max_kv: number | null; charge_max_pct: number | null };
  avertissements: string[]; source: string;
};
