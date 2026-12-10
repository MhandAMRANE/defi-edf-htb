import type { Selection, Situation } from "../api";
import type { creerNomsPostes } from "../composants/libelles-postes";

type Noms = Pick<ReturnType<typeof creerNomsPostes>, "poste" | "texte">;
type Choix = Exclude<Selection, null>;
export type Proposition = { libelle: string; selection: Choix; alias: string[]; index: string };
export type Groupe = { type: string; libelle: string; ouvrages: Proposition[] };

const FAMILLES = ["poste", "ligne", "transformateur", "disjoncteur", "jeu_de_barres"];
const LIBELLES: Record<string, string> = {
  poste: "Poste", ligne: "Ligne", transformateur: "Transformateur",
  disjoncteur: "Disjoncteur", jeu_de_barres: "Jeu de barres",
};

function normaliser(texte: string) {
  return texte.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[’'():·/_-]+/g, " ").trim().replace(/\s+/g, " ");
}

function familleEquipement(type: string) {
  if (type === "disjoncteur" || type.startsWith("disjoncteur_")) return "disjoncteur";
  if (type === "jeu_barres") return "jeu_de_barres";
  return type || "autre";
}

export function repertorierOuvrages(situation: Situation | null, noms: Noms): Groupe[] {
  if (!situation) return [];
  const groupes = new Map<string, Groupe>();

  function ajouter(type: string, selection: Choix, libelle: string, historiques: string[], reperes: string[] = []) {
    let groupe = groupes.get(type);
    if (!groupe) {
      const libelleType = LIBELLES[type] ?? (type === "autre" ? "Autre équipement" : type[0].toLocaleUpperCase("fr") + type.slice(1).replaceAll("_", " "));
      groupe = { type, libelle: libelleType, ouvrages: [] };
      groupes.set(type, groupe);
    }
    const alias = [selection.nom, libelle, ...historiques].map(normaliser);
    groupe.ouvrages.push({ libelle, selection, alias, index: [...alias, ...reperes.map(normaliser)].join(" ") });
  }

  for (const p of situation.postes) {
    ajouter("poste", { type: "poste", nom: p.nom }, noms.poste(p.nom), [`Poste · ${p.nom}`]);
  }
  for (const ligne of situation.lignes) {
    const libelle = noms.texte(ligne.nom);
    ajouter("ligne", { type: "ligne", nom: ligne.nom }, libelle,
      [ligne.ouvrage, String(ligne.id), `Ligne · ${ligne.nom}`, `Ligne · ${libelle}`], [noms.poste(ligne.depart), noms.poste(ligne.arrivee)]);
  }
  for (const e of situation.equipements ?? []) {
    const libelle = noms.texte(e.libelle);
    ajouter(familleEquipement(e.type), { type: "equipement", nom: e.id }, libelle,
      [e.libelle, `Équipement · ${e.libelle}`, `Équipement · ${libelle}`], e.poste ? [noms.poste(e.poste)] : []);
  }

  const ordre = (type: string) => FAMILLES.includes(type) ? FAMILLES.indexOf(type) : FAMILLES.length;
  return [...groupes.values()].sort((a, b) => ordre(a.type) - ordre(b.type) || a.libelle.localeCompare(b.libelle, "fr"));
}

export function filtrerOuvrages(groupes: Groupe[], type: string, saisie: string): Proposition[] {
  const ouvrages = groupes.find(groupe => groupe.type === type)?.ouvrages ?? [];
  const terme = normaliser(saisie);
  if (!terme) return ouvrages;
  const mots = terme.split(" ");
  return ouvrages.filter(o => mots.every(mot => o.index.includes(mot)));
}

export function resoudreOuvrage(resultats: Proposition[], saisie: string): Proposition | undefined {
  const terme = normaliser(saisie);
  if (!terme) return undefined;
  if (resultats.length === 1) return resultats[0];
  const exacts = resultats.filter(o => o.alias.includes(terme));
  return exacts.length === 1 ? exacts[0] : undefined;
}
