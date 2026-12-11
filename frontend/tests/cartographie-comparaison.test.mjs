import test from "node:test";
import assert from "node:assert/strict";
import { lireTypeCarteComparaison, couchesTypeCarte } from "../src/cartographie-comparaison.ts";

test("les anciens liens héritent des préférences sans imposer de fond", () => {
  const url = new URLSearchParams();
  assert.equal(lireTypeCarteComparaison(url, "a", {fond:"osm",meteo:false}), "osm");
  assert.equal(lireTypeCarteComparaison(url, "b", {fond:"blanc",meteo:true}), "meteo");
});
test("chaque côté conserve son choix et les scénarios du lien restent inchangés", () => {
  const url = new URLSearchParams("a=2025-08-13T07:00&b=2025-08-13T17:00&carte_a=meteo&carte_b=osm");
  const avant = url.toString();
  assert.equal(lireTypeCarteComparaison(url,"a",{fond:"blanc",meteo:false}),"meteo");
  assert.equal(lireTypeCarteComparaison(url,"b",{fond:"blanc",meteo:true}),"osm");
  assert.equal(url.toString(),avant);
  assert.equal(lireTypeCarteComparaison(new URLSearchParams("carte_a=invalide"),"a",{fond:"contour",meteo:false}),"contour");
});
test("quitter la météo la désactive réellement, y compris vers le fond blanc", () => {
  assert.deepEqual(couchesTypeCarte("meteo"),{fond:"contour",meteo:true});
  for(const fond of ["osm","blanc","contour"]) assert.deepEqual(couchesTypeCarte(fond),{fond,meteo:false});
});
