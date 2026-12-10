import type { ConsignationDatee, Scenario } from "./api";

const listes = (value: string | null) => value?.split(",").filter(Boolean) ?? [];

// Les API attendent une heure locale sans fuseau. La validation calendaire évite
// que Date transforme silencieusement le 31 février en une journée de mars.
function instantLocal(value: string): number | null {
  const parties = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?$/.exec(value);
  if (!parties) return null;
  const [, an, mois, jour, heure, minute, seconde = "0", fraction = "0"] = parties;
  const y = Number(an), m = Number(mois), d = Number(jour), h = Number(heure), min = Number(minute), sec = Number(seconde);
  const jours = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > jours || h > 23 || min > 59 || sec > 59) return null;
  return Date.UTC(y, m - 1, d, h, min, sec, Number(fraction.padEnd(3, "0").slice(0, 3)));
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

/** Ajoute B à un lien de comparaison en reprenant les modifications de A. */
export function initialiserComparaison(url: URLSearchParams, jours = 7): URLSearchParams {
  const resultat = new URLSearchParams(url);
  if (resultat.has("b")) return resultat;
  const { scenario } = lireScenarioUrl(url, "a");
  if (!scenario) return resultat;

  // On décale le jour du calendrier tout en conservant l’heure locale du scénario.
  const date = new Date(`${scenario.instant}Z`);
  date.setUTCDate(date.getUTCDate() + jours);
  resultat.set("a", scenario.instant);
  resultat.set("b", date.toISOString().slice(0, 16));
  for (const prefixe of ["f", "p", "c", "r"]) {
    const valeur = resultat.get(`${prefixe}a`);
    if (valeur) resultat.set(`${prefixe}b`, valeur);
    else resultat.delete(`${prefixe}b`);
  }
  resultat.delete("instant");
  resultat.delete("comparer");
  return resultat;
}
