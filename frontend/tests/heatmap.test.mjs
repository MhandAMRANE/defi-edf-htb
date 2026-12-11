import assert from "node:assert/strict";
import test from "node:test";
import { couleurHeatmap, intensiteHeatmap, MAX_CONSOMMATION_MW, pointsHeatmap, semaineSuivanteHeatmap } from "../src/heatmap.ts";

const poste = (nom, conso_mw, options = {}) => ({
  nom, lat: 42, lon: 9, statut: "alimente", menace: false,
  secours: { conso_mw }, ...options,
});
const situation = (postes, options = {}) => ({
  instant: "2025-01-01T00:00", donnees: { couvert: true }, postes, ...options,
});

test("les points conservent les MW et la position géographique de chaque poste", () => {
  assert.deepEqual(pointsHeatmap(situation([poste("Corte", 22)]), "consommation"), [
    { nom: "Corte", lat: 42, lon: 9, valeur: 22 },
  ]);
});

test("une consommation nulle reste connue, une consommation absente ou invalide est exclue", () => {
  const source = situation([
    poste("Zéro", 0), poste("Absente", null), poste("Négative", -1),
    poste("NaN", NaN), poste("Infinie", Infinity), poste("Non fournie", undefined),
  ]);
  assert.deepEqual(pointsHeatmap(source, "consommation").map(p => [p.nom, p.valeur]), [["Zéro", 0]]);
});

test("aucune couche ne représente une date hors couverture", () => {
  const source = situation([poste("Corte", 22, { menace: true })], { donnees: { couvert: false } });
  assert.deepEqual(pointsHeatmap(source, "consommation"), []);
  assert.deepEqual(pointsHeatmap(source, "risque"), []);
});

test("des coordonnées invalides ne produisent pas de point cartographique", () => {
  const source = situation([
    poste("Valide", 10), poste("Latitude absente", 10, { lat: null }),
    poste("Latitude infinie", 10, { lat: Infinity }), poste("Latitude hors globe", 10, { lat: 91 }),
    poste("Longitude invalide", 10, { lon: NaN }), poste("Longitude hors globe", 10, { lon: -181 }),
  ]);
  for (const metrique of ["consommation", "risque"]) {
    assert.deepEqual(pointsHeatmap(source, metrique).map(p => p.nom), ["Valide"]);
  }
});

test("le risque distingue stable, menacé et coupé avec des niveaux fixes", () => {
  const source = situation([
    poste("Stable", 10), poste("Menacé", 10, { menace: true }),
    poste("Coupé", 10, { statut: "sans_alimentation", menace: true }),
    poste("Inconnu", 10, { statut: "inconnu", menace: true }),
  ]);
  assert.deepEqual(pointsHeatmap(source, "risque").map(p => [p.nom, p.valeur]), [
    ["Stable", 0], ["Menacé", 0.55], ["Coupé", 1],
  ]);
});

test("une autre date affiche les nouvelles valeurs de consommation et de risque", () => {
  const avant = situation([poste("Corte", 20)]);
  const apres = situation([poste("Corte", 40, { menace: true })], { instant: "2025-01-08T00:00" });
  assert.deepEqual([pointsHeatmap(avant, "consommation")[0]?.valeur, pointsHeatmap(apres, "consommation")[0]?.valeur], [20, 40]);
  assert.deepEqual([pointsHeatmap(avant, "risque")[0]?.valeur, pointsHeatmap(apres, "risque")[0]?.valeur], [0, 0.55]);
});

test("l’échelle de consommation reste identique entre dates et cartes", () => {
  const sources = [
    situation([poste("Corte", 20), poste("Voisin", 25)]),
    situation([poste("Corte", 20), poste("Voisin", 80)], { instant: "2025-08-01T00:00" }),
  ];
  const intensites = sources.map(s => intensiteHeatmap(pointsHeatmap(s, "consommation")[0]?.valeur, "consommation"));
  assert.deepEqual(intensites, [20 / MAX_CONSOMMATION_MW, 20 / MAX_CONSOMMATION_MW]);
});

test("les intensités sont bornées et les valeurs non numériques restent froides", () => {
  assert.equal(intensiteHeatmap(-10, "consommation"), 0);
  assert.equal(intensiteHeatmap(2 * MAX_CONSOMMATION_MW, "consommation"), 1);
  assert.equal(intensiteHeatmap(NaN, "consommation"), 0);
  assert.equal(intensiteHeatmap(0.55, "risque"), 0.55);
  assert.equal(intensiteHeatmap(2, "risque"), 1);
});

test("la palette parcourt bleu, cyan, jaune, orange et rouge", () => {
  const [bleu, cyan, jaune, orange, rouge] = [0, 0.25, 0.5, 0.75, 1].map(couleurHeatmap);
  assert.ok(bleu[2] > bleu[0] && bleu[2] > bleu[1]);
  assert.ok(cyan[1] > cyan[0] && cyan[2] > cyan[0]);
  assert.ok(jaune[0] > jaune[2] && jaune[1] > jaune[2]);
  assert.ok(orange[0] > orange[1] && orange[1] > orange[2]);
  assert.ok(rouge[0] > 2 * rouge[1] && rouge[0] > 2 * rouge[2]);
});

test("la palette interpole sans rupture et borne toutes les composantes RGB", () => {
  for (const seuil of [0.25, 0.5, 0.75]) {
    const avant = couleurHeatmap(seuil - 0.0001), apres = couleurHeatmap(seuil + 0.0001);
    assert.ok(avant.every((canal, i) => Math.abs(canal - apres[i]) <= 1));
  }
  for (let i = 0; i <= 100; i++) {
    assert.ok(couleurHeatmap(i / 100).every(canal => Number.isInteger(canal) && canal >= 0 && canal <= 255));
  }
  assert.deepEqual(couleurHeatmap(-1), couleurHeatmap(0));
  assert.deepEqual(couleurHeatmap(2), couleurHeatmap(1));
  assert.deepEqual(couleurHeatmap(NaN), couleurHeatmap(0));
});

test("la création des points préserve la situation fournie par le scénario", () => {
  const source = situation([poste("Corte", 22)]), copie = structuredClone(source);
  pointsHeatmap(source, "consommation");
  pointsHeatmap(source, "risque");
  assert.deepEqual(source, copie);
});

test("la récupération de la semaine 53 ouvre le lundi suivant avec sa propre date", () => {
  const periode = { prevision: { debut: "2027-01-01T00:00", fin: "2028-01-01T00:00" } };
  assert.equal(semaineSuivanteHeatmap("2027-01-01T00:00", periode), "2027-01-04T00:00");
  assert.equal(semaineSuivanteHeatmap("2027-01-03T23:00", periode), "2027-01-04T00:00");
  assert.equal(semaineSuivanteHeatmap("2027-01-04T08:00", periode), "2027-01-11T00:00");
  assert.equal(semaineSuivanteHeatmap("2027-12-31T08:00", periode), null);
  assert.equal(semaineSuivanteHeatmap("invalide", periode), null);
  assert.equal(semaineSuivanteHeatmap("2027-01-01T00:00", null), null);
});
