import { lireContexteRapport } from "./rapport-contexte.ts";

export const GROUPES_RAPPORT = ["Vue d’ensemble", "Analyse et secours", "Données détaillées", "Données de votre sélection"] as const;
export const RUBRIQUES = [
  { id: "synthese", titre: "Synthèse et indicateurs", description: "Situation, points d’attention et chiffres clés.", groupe: 0 },
  { id: "carte", titre: "Carte du réseau", description: "État des lignes et localisation des postes.", groupe: 0 },
  { id: "indispo", titre: "Ouvrages indisponibles", description: "État, origine et fin prévue des indisponibilités.", groupe: 0 },
  { id: "coupes", titre: "Postes sans alimentation", description: "Consommation et capacité de reprise des postes coupés.", groupe: 1 },
  { id: "alertes", titre: "Perte supplémentaire", description: "Effets d’une perte supplémentaire sur les postes.", groupe: 1 },
  { id: "contraintes", titre: "Contraintes et annotations", description: "Contraintes actives et notes sur les lignes.", groupe: 1 },
  { id: "lignes", titre: "État détaillé des lignes", description: "Départs, arrivées, ouvertures et transits.", groupe: 2 },
  { id: "equipements", titre: "Équipements des postes", description: "État des équipements des postes concernés.", groupe: 2 },
  { id: "chemins", titre: "Chemins restants", description: "Chemins de connectivité des postes concernés.", groupe: 1 },
  { id: "options", titre: "Alternatives de secours", description: "Reprises fictives et déficits résiduels à valider.", groupe: 1 },
  { id: "schemas", titre: "Sous-schémas des postes", description: "Schémas des postes concernés et hypothèses.", groupe: 2 },
  { id: "transits", titre: "Transits historiques", description: "Puissances mesurées, selon la couverture historique.", groupe: 2 },
] as const;
export const RUBRIQUES_CONTEXTUELLES = [
  { id: "fiche_selection", titre: "Fiche de l’ouvrage sélectionné", description: "Identité, état, contraintes et équipement choisi dans le schéma.", groupe: 3 },
  { id: "consommation_selection", titre: "Consommation du poste", description: "Profil hebdomadaire de référence et limites de secours été/hiver.", groupe: 3 },
  { id: "transit_selection", titre: "Courbe de transit de la ligne", description: "Mesures autour de la date choisie, sur trois jours de part et d’autre.", groupe: 3 },
  { id: "disponibilite_selection", titre: "Disponibilité de la ligne", description: "Disponibilité mensuelle de référence, hors simulation.", groupe: 3 },
  { id: "historique_selection", titre: "Historique de la ligne", description: "Événements enregistrés et prévisions, hors simulation.", groupe: 3 },
  { id: "planning", titre: "Planning filtré", description: "Événements de la semaine, avec la recherche et le filtre d’état affichés.", groupe: 3 },
  { id: "hypotheses", titre: "Hypothèses actives", description: "Paramètres du modèle chargés sur le serveur.", groupe: 3 },
] as const;
export type RubriqueRapport = typeof RUBRIQUES[number]["id"] | typeof RUBRIQUES_CONTEXTUELLES[number]["id"];
export type RubriqueDisponible = typeof RUBRIQUES[number] | typeof RUBRIQUES_CONTEXTUELLES[number];

export function rubriquesDisponibles(url: URLSearchParams): RubriqueDisponible[] {
  const { selection, planning, origine } = lireContexteRapport(url);
  return [...RUBRIQUES, ...RUBRIQUES_CONTEXTUELLES.filter(r =>
    r.id === "fiche_selection" ? !!selection
      : r.id === "consommation_selection" ? selection?.type === "poste"
        : ["transit_selection", "disponibilite_selection", "historique_selection"].includes(r.id) ? selection?.type === "ligne"
          : r.id === "planning" ? !!planning?.pret
            : r.id === "hypotheses" && origine === "parametres"
  )];
}

export const RUBRIQUES_SCHEMA_RAPPORT: readonly RubriqueRapport[] = ["carte", "contraintes", "schemas"];

export const MODELES_RAPPORT: { id: string; titre: string; description: string; rubriques: readonly RubriqueRapport[] }[] = [
  { id: "essentiel", titre: "Essentiel", description: "La situation et les alertes", rubriques: ["synthese", "carte", "indispo", "coupes", "alertes"] },
  { id: "schemas_contraintes", titre: "Carte et schémas", description: "Carte, contraintes et sous-schémas associés", rubriques: RUBRIQUES_SCHEMA_RAPPORT },
  { id: "analyse", titre: "Analyse", description: "Les contraintes et les secours", rubriques: ["synthese", "carte", "indispo", "coupes", "alertes", "contraintes", "chemins", "options"] },
  { id: "complet", titre: "Complet", description: "Toutes les données disponibles", rubriques: RUBRIQUES.map(r => r.id) },
];

function ordonner(selection: readonly string[]): RubriqueRapport[] {
  return [...RUBRIQUES, ...RUBRIQUES_CONTEXTUELLES].filter(r => selection.includes(r.id)).map(r => r.id);
}

export function lireRubriques(url: URLSearchParams): RubriqueRapport[] {
  const valeur = url.get("sections");
  if (valeur === null) return [...MODELES_RAPPORT[0].rubriques];
  if (!valeur.trim()) return [];
  const disponibles = rubriquesDisponibles(url).map(r => r.id);
  const reconnues = ordonner(valeur.split(",").map(v => v.trim())).filter(id => disponibles.includes(id));
  return reconnues.length ? reconnues : [...MODELES_RAPPORT[0].rubriques];
}

export function modifierRubriques(url: URLSearchParams, selection: readonly string[]): URLSearchParams {
  const suivant = new URLSearchParams(url);
  suivant.set("sections", ordonner(selection).join(","));
  return suivant;
}

export function optionsExportRapport(selection: readonly string[], format: "html" | "docx"): Record<string, string> {
  return { sections: ordonner(selection).join(","), format };
}
