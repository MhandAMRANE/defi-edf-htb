import assert from "node:assert/strict";
import test from "node:test";
import { memeParcours, memePoint, memeStyle } from "../src/composants/valeurs-trace.ts";

test("deux réponses temporelles ayant le même tracé ne le déplacent ni ne le recolorent", () => {
  const trajet = [[41.5, 9.1], [41.6, 9.2]];
  const options = { color: "#345", weight: 3, opacity: 0.8 };
  assert.ok(memePoint(trajet[0], [...trajet[0]]));
  assert.ok(memeParcours(trajet, structuredClone(trajet)));
  assert.ok(memeStyle(options, { opacity: 0.8, weight: 3, color: "#345" }));
});

test("une nouvelle borne, un changement de trajet ou de style imposent une mise à jour", () => {
  const trajet = [[41.5, 9.1], [41.6, 9.2]];
  assert.equal(memePoint(trajet[0], [41.5, 9.2]), false);
  assert.equal(memeParcours(trajet, trajet.toReversed()), false);
  assert.equal(memeParcours(trajet, [...trajet, [41.6, 9.21]]), false);
  assert.equal(memeStyle({ color: "#345" }, { color: "#abc" }), false);
  assert.equal(memeStyle({ weight: 3, dashArray: "2 4" }, { weight: 3 }), false);
  assert.equal(memeStyle({ opacity: undefined }, { weight: undefined }), false);
});
