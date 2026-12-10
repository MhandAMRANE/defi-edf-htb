import assert from "node:assert/strict";
import test from "node:test";
import { libellePoste } from "../src/composants/libelles-postes.ts";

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
