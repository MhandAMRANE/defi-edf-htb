export type ModelePresentation = "reseau" | "comparaison" | "ligne" | "poste";

export type Diapositive = {
  id: string;
  section: string;
  type: "couverture" | "indicateurs" | "tableau" | "graphique" | "images" | "texte";
  titre: string;
  sous_titre: string;
  source: string;
  notes: string[];
  textes?: string[];
  indicateurs?: { libelle: string; a: string; b?: string; delta?: string }[];
  colonnes?: string[];
  lignes?: string[][];
  largeurs?: number[];
  etiquettes?: string[];
  series?: { nom: string; valeurs: (number | null)[] }[];
  unite?: string;
  seuils?: { libelle: string; valeur: number }[];
  images?: { donnees: string; legende: string }[];
};

export type Presentation = {
  modele: ModelePresentation;
  titre: string;
  fichier: string;
  slides: Diapositive[];
};

/** Conserve jour, année et heure sur trois lignes pour les axes compacts. */
export function etiquettesPresentation(etiquettes: readonly string[]): string[] {
  return etiquettes.map(label => label.replace(/^(\d{2}\/\d{2})\/(\d{4}) (\d{2}:\d{2})$/, "$1\n$2\n$3"));
}
