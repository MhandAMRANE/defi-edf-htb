export type ValeurRisque = number | null | undefined;
export type ImpactMeteoSecours = {
  avant: string;
  apres: string;
  evolution: "baisse" | "hausse" | "stable" | "inconnu";
  explication: string;
};

function risqueConnu(valeur: ValeurRisque, source: string | undefined): valeur is number {
  return (source === "open_meteo" || source === "meteo_france") && typeof valeur === "number" && Number.isFinite(valeur) && valeur >= 0;
}

function afficher(valeur: number): string {
  if (valeur > 0 && valeur < 0.001) return "< 0,001 MW";
  return `${valeur.toLocaleString("fr-FR", { maximumFractionDigits: 3 })} MW`;
}

export function comparerImpactMeteo(avant: ValeurRisque, apres: ValeurRisque, source: string | undefined): ImpactMeteoSecours {
  const comparaison = {
    avant: risqueConnu(avant, source) ? afficher(avant) : "Inconnu",
    apres: risqueConnu(apres, source) ? afficher(apres) : "Inconnu",
  };
  if (!risqueConnu(avant, source) || !risqueConnu(apres, source)) {
    return { ...comparaison, evolution: "inconnu", explication: "Comparaison impossible : données insuffisantes pour une ou plusieurs lignes actives." };
  }
  const ecart = apres - avant;
  if (ecart === 0) return { ...comparaison, evolution: "stable", explication: "Risque inchangé à la précision du modèle." };
  if (Math.abs(ecart) < 0.001 - Number.EPSILON) {
    return { ...comparaison, evolution: "stable", explication: "Variation inférieure à 0,001 MW." };
  }
  return {
    ...comparaison,
    evolution: ecart < 0 ? "baisse" : "hausse",
    explication: `${ecart < 0 ? "Baisse" : "Hausse"} de ${afficher(Math.abs(ecart))}.${ecart > 0 ? " Réalimenter des postes peut augmenter la puissance exposée." : ""}`,
  };
}
