import assert from "node:assert/strict";
import test from "node:test";
import { creerNomsPostes, libellePoste } from "../src/composants/libelles-postes.ts";

test("le libellé conserve la référence de chaque poste d’un même secteur", () => {
  const positionFictive = { lat: 42.31, lon: 9.15 };
  for (const nom of ["Exemple A", "Exemple B"]) {
    assert.equal(libellePoste({ ...positionFictive, nom }), `Secteur de Corte · ${nom}`);
  }
});

test("une position absente, invalide ou hors du territoire conserve uniquement le nom fourni", () => {
  for (const position of [{}, { lat: null, lon: 9 }, { lat: NaN, lon: 9 }, { lat: 45, lon: 2 }]) {
    assert.equal(libellePoste({ nom: "Exemple", ...position }), "Exemple");
  }
});

const aCorte = { lat: 42.31, lon: 9.15 };
const aAjaccio = { lat: 41.92, lon: 8.74 };

test("les formes autonomes et intégrées peuvent être réaffichées sans répéter le secteur", () => {
  const noms = creerNomsPostes([{ nom: "Exemple 1", ...aCorte }, { nom: "Exemple 2", ...aAjaccio }]);
  assert.equal(noms.ville("Exemple 1"), "Corte");
  assert.equal(noms.poste("Exemple 2"), "Secteur d’Ajaccio · Exemple 2");
  const source = `${noms.poste("Exemple 1")} et Exemple 2`;
  const attendu = "Secteur de Corte · Exemple 1 et Exemple 2 (secteur d’Ajaccio)";
  assert.equal(noms.texte(source), attendu);
  assert.equal(noms.texte(attendu), attendu);
  assert.equal(noms.texte(noms.poste("Exemple 2")), noms.poste("Exemple 2"));
});

test("les références proches ou ponctuées sont reconnues entièrement et littéralement", () => {
  const nomSpecial = "Test.[a]+(b)?{4}";
  const noms = creerNomsPostes([{ nom: "Ex1", ...aCorte }, { nom: "Ex10", ...aAjaccio }, { nom: nomSpecial, ...aCorte }]);
  const source = `L:Ex1-Ex10_A · XEx1 · Ex100 · ${nomSpecial} · Testzabbbb`;
  const attendu = `L:Ex1 (secteur de Corte)-Ex10 (secteur d’Ajaccio)_A · XEx1 · Ex100 · ${nomSpecial} (secteur de Corte) · Testzabbbb`;
  assert.equal(noms.texte(source), attendu);
  assert.equal(noms.texte(attendu), attendu);
});

test("les noms absents ou sans coordonnées restent utilisables", () => {
  const noms = creerNomsPostes([{ nom: "Exemple A", ...aCorte }, { nom: "Exemple A étendu" }]);
  for (const nom of ["Exemple A étendu", "Inconnu"]) {
    assert.equal(noms.ville(nom), null);
    assert.equal(noms.poste(nom), nom);
    assert.equal(noms.texte(nom), nom);
  }
  assert.equal(creerNomsPostes([]).texte("Exemple A"), "Exemple A");
});

test("un nom qui est aussi une ville ne réécrit pas le secteur d’un autre poste", () => {
  const noms = creerNomsPostes([{ nom: "Corte", ...aCorte }, { nom: "Exemple B", ...aCorte }]);
  const texte = noms.texte("Corte et Exemple B");
  assert.equal(noms.texte(texte), texte);
  assert.equal(noms.texte(noms.poste("Exemple B")), noms.poste("Exemple B"));
});
