import { test } from "node:test";
import assert from "node:assert/strict";
import { cleRequete, creerLecturesPartagees } from "../src/lectures-partagees.ts";

function serveur() {
  const appels = [];
  const lire = creerLecturesPartagees((cle, signal) => {
    const attente = Promise.withResolvers();
    appels.push({ ...attente, cle, signal });
    return attente.promise;
  });
  return { lire, appels };
}

test("les paramètres ordonnés différemment désignent la même lecture, par route, scénario et révision", () => {
  const param = { nom: "A", instant: "2025-01-01" };
  const cle = cleRequete("/detail/poste", param, 1);
  assert.equal(cle, cleRequete("/detail/poste", { instant: param.instant, nom: param.nom }, 1));
  assert.notEqual(cle, cleRequete("/detail/ligne", param, 1));
  assert.notEqual(cle, cleRequete("/detail/poste", { ...param, nom: "B" }, 1));
  assert.notEqual(cle, cleRequete("/detail/poste", { ...param, instant: "2026-01-01" }, 1));
  assert.notEqual(cle, cleRequete("/detail/poste", param, 2));
});

test("la carte et la fiche partagent la requête ; un lecteur peut quitter sans interrompre l’autre", async () => {
  const { lire, appels } = serveur();
  const carte = lire("A"), fiche = lire("A");
  assert.equal(appels.length, 1);
  assert.equal(carte.reponse, fiche.reponse);
  fiche.quitter();
  fiche.quitter();
  assert.equal(fiche.signal.aborted, true);
  assert.equal(carte.signal.aborted, false);
  assert.equal(appels[0].signal.aborted, false);
  appels[0].resolve({ valeur: 42 });
  assert.deepEqual(await carte.reponse, { valeur: 42 });
  const retour = lire("A");
  assert.equal(appels.length, 2);
  carte.quitter();
  assert.equal(appels[1].signal.aborted, false);
  retour.quitter();
});

test("le dernier départ annule ; la réponse tardive ne supprime pas une nouvelle requête de même clé", async () => {
  const { lire, appels } = serveur();
  const premiere = lire("A"), autre = lire("B");
  premiere.quitter();
  assert.equal(appels[0].signal.aborted, true);
  assert.equal(appels[1].signal.aborted, false);
  const suivante = lire("A");
  appels[0].resolve("périmé");
  await premiere.reponse;
  const simultanee = lire("A");
  assert.equal(appels.length, 3);
  assert.equal(simultanee.reponse, suivante.reponse);
  suivante.quitter();
  simultanee.quitter();
  autre.quitter();
});

test("un échec partagé reste visible par chaque lecteur et autorise un nouvel essai", async () => {
  const { lire, appels } = serveur();
  const premier = lire("A"), second = lire("A");
  const erreurs = Promise.all([assert.rejects(premier.reponse, /indisponible/), assert.rejects(second.reponse, /indisponible/)]);
  appels[0].reject(new Error("indisponible"));
  await erreurs;
  const essai = lire("A");
  assert.equal(appels.length, 2);
  appels[1].resolve("rétabli");
  assert.equal(await essai.reponse, "rétabli");
});
