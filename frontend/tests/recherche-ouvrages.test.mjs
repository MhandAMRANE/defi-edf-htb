import test from "node:test";
import assert from "node:assert/strict";
import { repertorierOuvrages, filtrerOuvrages, resoudreOuvrage } from "../src/reseau/recherche-ouvrages.ts";

const noms = { poste: nom => `Secteur de Démo · ${nom}`, texte: texte => texte.replaceAll("PosteA", "PosteA (secteur de Démo)") };
const donnees = {
  postes: [{nom: "PosteA"}, {nom: "PosteAB"}],
  lignes: [{id: 42, nom: "PosteA-PosteAB", ouvrage: "L:PosteA-PosteAB", depart: "PosteA", arrivee: "PosteAB"}],
  equipements: [
    {id: "TR:A", type: "transformateur", libelle: "Transformateur alpha", poste: "PosteA"},
    {id: "DJ:1", type: "disjoncteur_ligne", libelle: "Disjoncteur commun", poste: "PosteA"},
    {id: "DJ:2", type: "disjoncteur_transfo", libelle: "Disjoncteur commun", poste: "PosteA"},
    {id: "DJ:3", type: "disjoncteur_couplage", libelle: "Couplage PosteA", poste: "PosteA"},
    {id: "JDB:1", type: "jeu_de_barres", libelle: "Jeu de barres", poste: "PosteAB"},
    {id: "AUTRE:1", type: "batterie_locale", libelle: "Batterie de démonstration", poste: null},
  ],
};
const groupes = repertorierOuvrages(donnees, noms);
const recherche = (type, saisie) => filtrerOuvrages(groupes, type, saisie);
const solution = (type, saisie) => resoudreOuvrage(recherche(type, saisie), saisie)?.selection;

test("la recherche commence par un type et n'affiche que les catégories présentes", () => {
  assert.deepEqual(repertorierOuvrages(null, noms), []);
  assert.deepEqual(repertorierOuvrages({ postes: [], lignes: [], equipements: [] }, noms), []);
  assert.deepEqual(recherche("", "PosteA"), []);
  assert.deepEqual(recherche("absent", ""), []);
  assert.deepEqual(groupes.map(g => g.libelle), ["Poste", "Ligne", "Transformateur", "Disjoncteur", "Jeu de barres", "Batterie locale"]);
});

test("le type regroupe les trois sortes de disjoncteurs et isole les résultats", () => {
  assert.equal(recherche("disjoncteur", "").length, 3);
  assert.deepEqual(recherche("transformateur", "DJ:2"), []);
  assert.deepEqual(solution("jeu_de_barres", "JDB:1"), { type: "equipement", nom: "JDB:1" });
  assert.deepEqual(solution("batterie_locale", "démonstration"), { type: "equipement", nom: "AUTRE:1" });
});

test("une recherche par secteur, mots, ou ancienne référence ouvre le même ouvrage", () => {
  for (const saisie of ["demo", "alpha transfo", "TR:A", "Équipement · Transformateur alpha"]) {
    assert.deepEqual(solution("transformateur", saisie), {type: "equipement", nom: "TR:A"});
  }
  for (const saisie of ["Ligne · PosteA-PosteAB", "L:PosteA-PosteAB", "42"]) {
    assert.deepEqual(solution("ligne", saisie), {type: "ligne", nom: "PosteA-PosteAB"});
  }
  assert.deepEqual(solution("poste", "Poste · PosteA"), {type: "poste", nom: "PosteA"});
});

test("une valeur ambiguë ou vide n’ouvre aucune fiche sans sélection explicite", () => {
  assert.equal(solution("transformateur", ""), undefined);
  assert.equal(solution("poste", "demo"), undefined);
  assert.equal(solution("disjoncteur", "Disjoncteur commun"), undefined);
  assert.equal(solution("poste", "aucun"), undefined);
  assert.deepEqual(solution("poste", "PosteA"), {type: "poste", nom: "PosteA"});
});
