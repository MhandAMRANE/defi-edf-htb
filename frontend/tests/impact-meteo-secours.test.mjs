import test from "node:test";
import assert from "node:assert/strict";
import { comparerImpactMeteo } from "../src/impact-meteo-secours.ts";

test("chaque plan compare une baisse de risque avant et après en MW", () => {
  const impact = comparerImpactMeteo(0.125, 0.025, "open_meteo");
  assert.equal(impact.avant, "0,125 MW");
  assert.equal(impact.apres, "0,025 MW");
  assert.equal(impact.evolution, "baisse");
  assert.match(impact.explication, /Baisse de 0,1 MW/);
});

test("une hausse après réalimentation est présentée sans promettre une amélioration", () => {
  const impact = comparerImpactMeteo(0, 0.2, "open_meteo");
  assert.equal(impact.avant, "0 MW");
  assert.equal(impact.evolution, "hausse");
  assert.match(impact.explication, /Hausse de 0,2 MW/);
  assert.doesNotMatch(impact.explication, /réduit|baisse|%/i);
});

test("un vrai zéro connu et un risque stable restent distincts d’un inconnu", () => {
  const impact = comparerImpactMeteo(0, 0, "open_meteo");
  assert.equal(impact.avant, "0 MW");
  assert.equal(impact.apres, "0 MW");
  assert.equal(impact.evolution, "stable");
  assert.match(impact.explication, /inchangé/i);
});

test("un indicateur absent ou invalide ne devient jamais zéro ou gain", () => {
  for (const valeur of [null, undefined, NaN, Infinity, -0.1]) {
    const impact = comparerImpactMeteo(valeur, 0.2, "open_meteo");
    assert.equal(impact.avant, "Inconnu");
    assert.equal(impact.apres, "0,2 MW");
    assert.equal(impact.evolution, "inconnu");
    assert.match(impact.explication, /données insuffisantes/i);
    assert.equal(comparerImpactMeteo(0.2, valeur, "open_meteo").apres, "Inconnu");
  }
});

test("sans source de la carte les anciens zéros ne sont pas présentés comme une mesure", () => {
  for (const source of ["aucune", "climatologie", "observee", "", undefined]) {
    const impact = comparerImpactMeteo(0, 0, source);
    assert.equal(impact.avant, "Inconnu");
    assert.equal(impact.apres, "Inconnu");
    assert.equal(impact.evolution, "inconnu");
  }
});

test("une variation sous la précision affichée ne produit pas un faux gain nul", () => {
  const impact = comparerImpactMeteo(0.0004, 0.0003, "open_meteo");
  assert.equal(impact.avant, "< 0,001 MW");
  assert.equal(impact.apres, "< 0,001 MW");
  assert.equal(impact.evolution, "stable");
  assert.match(impact.explication, /inférieure à 0,001 MW/);
  assert.doesNotMatch(impact.explication, /Baisse de 0 MW/);
});

test("la météo de la carte fournit des comparaisons mais conserve les inconnus", () => {
  const impact = comparerImpactMeteo(0.125, 0.025, "open_meteo");
  assert.equal(impact.avant, "0,125 MW");
  assert.equal(impact.apres, "0,025 MW");
  assert.equal(impact.evolution, "baisse");
  assert.equal(comparerImpactMeteo(null, 0.025, "open_meteo").evolution, "inconnu");
  assert.equal(comparerImpactMeteo(0.125, null, "open_meteo").apres, "Inconnu");
});


test("l’archive Météo-France commune à la carte autorise la comparaison avant et après", () => {
  const impact = comparerImpactMeteo(0.125, 0.025, "meteo_france");
  assert.equal(impact.avant, "0,125 MW");
  assert.equal(impact.apres, "0,025 MW");
  assert.equal(impact.evolution, "baisse");
});
