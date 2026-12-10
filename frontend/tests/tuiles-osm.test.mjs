import assert from "node:assert/strict";
import test from "node:test";
import { activerTuilesOsm } from "../src/composants/tuiles-osm.ts";

test("revenir à OpenStreetMap conserve les images et suspend les mises à jour sur un fond local", () => {
  let montages = 0, actualisations = 0, attributions = 0;
  let couche = null;
  const ecouteurs = new Map();
  const carte = {
    hasLayer: (candidate) => couche === candidate,
    on(type, fn, cible) {
      const liste = ecouteurs.get(type) ?? [];
      liste.push({ fn, cible });
      ecouteurs.set(type, liste);
    },
    off(type, fn, cible) {
      ecouteurs.set(type, ecouteurs.get(type).filter(e => e.fn !== fn || e.cible !== cible));
    },
    fire(type) {
      for (const { fn, cible } of ecouteurs.get(type) ?? []) fn.call(cible);
    },
    attributionControl: {
      addAttribution() { attributions++; },
      removeAttribution() { attributions--; },
    },
  };
  const actualiser = () => { actualisations++; };
  const tuiles = {
    getEvents: () => ({ viewreset: actualiser, moveend: actualiser }),
    addTo(map) {
      montages++;
      couche = this;
      for (const [type, fn] of Object.entries(this.getEvents())) map.on(type, fn, this);
    },
  };

  let masquer = activerTuilesOsm(carte, tuiles);
  for (let retour = 1; retour <= 3; retour++) {
    masquer();
    carte.fire("moveend");
    carte.fire("viewreset");
    assert.equal(actualisations, retour - 1);
    assert.equal(attributions, 0);
    masquer = activerTuilesOsm(carte, tuiles);
    assert.equal(actualisations, retour);
    assert.equal(attributions, 1);
    assert.equal(montages, 1);
  }
  masquer();
});
