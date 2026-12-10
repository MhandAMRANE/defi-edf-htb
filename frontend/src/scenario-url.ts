import type { ConsignationDatee, Scenario } from "./api";

const listes = (value: string | null) => value?.split(",").filter(Boolean) ?? [];

// Les API attendent une heure locale sans fuseau. La validation calendaire évite
// que Date transforme silencieusement le 31 février en une journée de mars.
export function instantLocal(value: string): number | null {
  const parties = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?$/.exec(value);
  if (!parties) return null;
  const [, an, mois, jour, heure, minute, seconde = "0"] = parties;
  const y = Number(an), m = Number(mois), d = Number(jour), h = Number(heure), min = Number(minute), sec = Number(seconde);
  const limite = new Date(0);
  limite.setUTCFullYear(y, m, 0);
  const jours = limite.getUTCDate();
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > jours || h > 23 || min > 59 || sec > 59) return null;
  return Date.parse(`${value}Z`);
}

/** Relit les liens du réseau sans les modifier ni mélanger les scénarios A/B. */
export function lireScenarioUrl(url: URLSearchParams, cote: "a" | "b", defaut = ""): { scenario: Scenario | null; erreur: string } {
  const instant = url.get(cote) || (cote === "a" ? url.get("instant")?.slice(0, 16) || defaut : "");
  if (!instant) return { scenario: null, erreur: "" };
  if (instantLocal(instant) === null) return { scenario: null, erreur: "La date du scénario est invalide. Utilisez une date et heure locale sans décalage UTC." };
  let consignations: ConsignationDatee[];
  try {
    const valeurs: unknown = JSON.parse(url.get(`c${cote}`) || "[]");
    if (!Array.isArray(valeurs)) throw new Error();
    consignations = valeurs.map(c => {
      if (!c || typeof c.id !== "string" || !c.id.trim() || typeof c.debut !== "string" || typeof c.fin !== "string") throw new Error();
      const debut = instantLocal(c.debut), fin = instantLocal(c.fin);
      if (debut === null || fin === null || fin <= debut) throw new Error();
      return { id: c.id, debut: c.debut, fin: c.fin };
    });
  } catch {
    return { scenario: null, erreur: "Les consignations datées du lien sont invalides. Corrigez le scénario dans la vue réseau." };
  }
  return {
    scenario: { instant, fictifs: listes(url.get(`f${cote}`)), pertes: listes(url.get(`p${cote}`)), consignations, restitues: listes(url.get(`r${cote}`)) },
    erreur: "",
  };
}

/** Les dates du planning sont des heures civiles sans décalage UTC. */
export function decalerHeures(instant: string, heures: number): string {
  return new Date(Date.parse(`${instant}Z`) + heures * 3_600_000).toISOString().slice(0, 16);
}

export function anneePrecedente(instant: string): string {
  const date = new Date(`${instant}Z`);
  const mois = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() - 1);
  if (date.getUTCMonth() !== mois) date.setUTCDate(0);
  return date.toISOString().slice(0, 16);
}

export function consignationActive(c: ConsignationDatee, id: string, instant: string): boolean {
  if (c.id !== id) return false;
  const t = Date.parse(`${instant}Z`);
  return Date.parse(`${c.debut}Z`) <= t && t < Date.parse(`${c.fin}Z`);
}

export function annulerSimulationCourante(s: Scenario, id: string): Scenario {
  return {
    ...s,
    fictifs: s.fictifs.filter(ouvrage => ouvrage !== id),
    pertes: s.pertes.filter(ouvrage => ouvrage !== id),
    consignations: s.consignations.filter(c => !consignationActive(c, id, s.instant)),
  };
}

/** Ajoute B à un lien de comparaison en reprenant les modifications de A. */
export function initialiserComparaison(url: URLSearchParams, jours = 7): URLSearchParams {
  const resultat = new URLSearchParams(url);
  if (resultat.get("b")) return resultat;
  const { scenario } = lireScenarioUrl(url, "a");
  if (!scenario) return resultat;

  resultat.set("a", scenario.instant);
  resultat.set("b", decalerHeures(scenario.instant, jours * 24));
  for (const prefixe of ["f", "p", "c", "r"]) {
    const valeur = resultat.get(`${prefixe}a`);
    if (valeur) resultat.set(`${prefixe}b`, valeur);
    else resultat.delete(`${prefixe}b`);
  }
  resultat.delete("instant");
  resultat.delete("comparer");
  return resultat;
}
