import type { Scenario, Selection } from "./api.ts";
import { debutSemaine, decalerJours } from "./planning.ts";
import { instantLocal } from "./scenario-url.ts";

export type OptionsDestinationRapport = { origine?: string; cote?: "a" | "b"; scenario?: Scenario; selection?: Selection; sections?: readonly string[] };
type PlanningRapport = { debut: string; fin: string; etat: string; recherche: string; ids: string; pret: boolean };
const ORIGINES: Record<string, string> = { "/": "reseau", "/comparaison": "comparaison", "/travaux": "travaux", "/parametres": "parametres" };

export function lireContexteRapport(url: URLSearchParams): { selection: Selection; focus: string | null; planning: PlanningRapport | null; origine: string } {
  const valeur = url.get("sel") ?? "";
  const correspondance = /^(poste|ligne|equipement):(.+)$/.exec(valeur);
  const selection: Selection = correspondance ? { type: correspondance[1] as "poste" | "ligne" | "equipement", nom: correspondance[2] } : null;
  const cote = url.get("rapport") === "b" && url.get("b") ? "b" : "a";
  const focus = selection && url.get("focus_sel") === valeur && url.get("focus_cote") === cote ? url.get("focus") : null;
  const origine = url.get("rapport_source") ?? "";
  let planning: PlanningRapport | null = null;
  if (origine === "travaux") {
    const debut = debutSemaine(url.get("semaine") || url.get("planning_debut") || url.get("a") || url.get("instant")?.slice(0, 16) || "");
    const fin = debut && decalerJours(debut, 7);
    if (debut && fin && instantLocal(debut) !== null && instantLocal(fin) !== null) {
      const etat = url.get("planning_etat") || "tous", recherche = url.get("planning_recherche") ?? "";
      const ids = url.get("planning_ids") ?? "";
      const cle = JSON.stringify([debut, fin, etat, recherche]);
      const idsValides = ids === "" || (/^\d+(,\d+)*$/.test(ids) && ids.split(",").length <= 500);
      planning = { debut, fin, etat, recherche, ids, pret: url.has("planning_ids") && idsValides && url.get("planning_cle") === cle && url.get("planning_debut") === debut && url.get("planning_fin") === fin };
    }
  }
  return { selection, focus: focus || null, planning, origine };
}

/** Destination unique : l’adresse effective inclut aussi le dernier pas de lecture. */
export function destinationRapport(url: URLSearchParams, options: OptionsDestinationRapport = {}) {
  const n = new URLSearchParams(url);
  const origine = options.origine && ORIGINES[options.origine];
  if (origine) n.set("rapport_source", origine);
  // La semaine importée est indépendante de la date du document. Au départ du
  // planning, figer la semaine réellement affichée invalide aussi un ancien instantané.
  if (origine === "travaux" && !n.get("semaine")) {
    const semaine = debutSemaine(n.get("a") || n.get("instant")?.slice(0, 16) || n.get("planning_debut") || "");
    if (semaine) n.set("semaine", semaine);
  }
  const focusActif = n.get("focus_sel") === n.get("sel") && n.has("focus");
  const coteFocus = options.origine === "/rapports" || !focusActif ? null : n.get("focus_cote") === "a" ? "a" : n.get("focus_cote") === "b" && n.get("b") ? "b" : null;
  const cote = options.cote ?? coteFocus ?? (n.get("rapport") === "b" && n.get("b") ? "b" : "a");
  n.set("rapport", cote);
  if (options.scenario) {
    const s = options.scenario;
    n.set(cote, s.instant);
    for (const [prefixe, valeur] of [["f", s.fictifs.join(",")], ["p", s.pertes.join(",")], ["c", s.consignations.length ? JSON.stringify(s.consignations) : ""], ["r", s.restitues?.join(",") ?? ""]]) {
      if (valeur) n.set(prefixe + cote, valeur); else n.delete(prefixe + cote);
    }
  }
  if (options.selection !== undefined) {
    if (options.selection) n.set("sel", `${options.selection.type}:${options.selection.nom}`); else n.delete("sel");
  }
  if (!lireContexteRapport(n).focus) {
    for (const cle of ["focus", "focus_sel", "focus_cote"]) n.delete(cle);
  }
  // Les préférences du document suivent la navigation. Un modèle réservé à une
  // ligne ou un poste doit cependant s’adapter quand un autre ouvrage est exporté.
  if (options.origine !== "/rapports") {
    const selection = lireContexteRapport(n).selection;
    const modele = n.get("modele_presentation");
    if ((modele === "ligne" && selection?.type !== "ligne")
      || (modele === "poste" && selection?.type !== "poste" && selection?.type !== "equipement")
      || (modele === "comparaison" && !n.get("b"))) n.delete("modele_presentation");
  }
  if (options.sections) n.set("sections", options.sections.join(","));
  return { pathname: "/rapports", search: n.size ? `?${n}` : "" };
}

/** Même contexte d’API pour l’aperçu, le plein écran et le fichier final. */
export function parametresContexteRapport(url: URLSearchParams): Record<string, string> {
  const { selection, focus, planning } = lireContexteRapport(url);
  const params: Record<string, string> = {};
  if (selection) params.sel = `${selection.type}:${selection.nom}`;
  if (focus) params.focus = focus;
  if (planning?.pret) {
    params.planning_debut = planning.debut;
    params.planning_fin = planning.fin;
    params.planning_etat = planning.etat;
    params.planning_recherche = planning.recherche;
    params.planning_ids = planning.ids;
  }
  return params;
}
