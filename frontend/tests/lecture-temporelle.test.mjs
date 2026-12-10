import { test } from "node:test";
import assert from "node:assert/strict";
import { arretIntermediaire, prochainInstantLecture, programmerLecture } from "../src/lecture-temporelle.ts";

const historique = { debut: "2025-01-01T00:00", fin: "2026-01-01T00:00" };
const prevision = { debut: "2027-01-01T00:00", fin: "2028-01-01T00:00" };
const periode = { debut: historique.debut, fin: prevision.fin, historique, prevision };

test("la lecture respecte les six heures civiles et affiche un changement intermédiaire", () => {
  assert.equal(prochainInstantLecture("2025-03-30T00:00", periode), "2025-03-30T06:00");
  assert.equal(arretIntermediaire(prochainInstantLecture("2025-03-30T00:00", periode), Date.parse("2025-03-30T02:45Z")), "2025-03-30T02:45");
});

test("la lecture montre le dernier créneau et s’arrête aux lacunes de couverture", () => {
  assert.equal(prochainInstantLecture("2025-12-31T21:00", periode), "2025-12-31T23:00");
  assert.equal(prochainInstantLecture("2025-12-31T23:00", periode), null);
  assert.equal(prochainInstantLecture("2026-06-05T00:00", periode), null);
  assert.equal(prochainInstantLecture("2027-01-01T00:00", periode), "2027-01-01T06:00");
  assert.equal(prochainInstantLecture("2028-01-01T00:00", periode), null);
  assert.equal(prochainInstantLecture("2025-01-01T00:00", null), null);
});

test("la lecture traverse deux couvertures contiguës", () => {
  const contigue = { ...periode, prevision: { debut: historique.fin, fin: prevision.fin } };
  assert.equal(prochainInstantLecture("2025-12-31T23:00", contigue), "2026-01-01T05:00");
});

test("un chargement lent conserve la date et ne lance pas un second pas", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const attente = Promise.withResolvers();
  let requetes = 0, publications = 0, signaux = 0;
  const annuler = programmerLecture(() => { requetes++; return attente.promise; }, () => publications++, assert.fail, () => signaux++);
  t.mock.timers.tick(1000);
  t.mock.timers.tick(1199);
  assert.equal(signaux, 0);
  t.mock.timers.tick(8000);
  assert.deepEqual([requetes, publications, signaux], [1, 0, 1]);
  attente.resolve();
  await Promise.resolve();
  assert.deepEqual([requetes, publications], [1, 1]);
  annuler();
});

test("Pause annule le réveil ou la requête en vol et ignore une réponse tardive", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const attente = Promise.withResolvers();
  let signal;
  const annulerAvant = programmerLecture(assert.fail, assert.fail, assert.fail);
  annulerAvant();
  t.mock.timers.tick(1200);
  const annulerPendant = programmerLecture(s => { signal = s; return attente.promise; }, assert.fail, assert.fail);
  t.mock.timers.tick(1000);
  assert.equal(signal.aborted, false);
  annulerPendant();
  assert.equal(signal.aborted, true);
  attente.resolve();
  await Promise.resolve();
});

test("un échec garde la situation affichée et ne programme pas de nouveau pas", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const cause = new Error("Indisponible");
  let erreurs = 0;
  const annuler = programmerLecture(() => Promise.reject(cause), assert.fail, e => { erreurs++; assert.equal(e, cause); });
  t.mock.timers.tick(1000);
  await Promise.resolve();
  t.mock.timers.tick(5000);
  assert.equal(erreurs, 1);
  annuler();
});

test("une réponse suspendue s’interrompt à 15 secondes, puis une reprise ignore l’ancienne réponse", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const attente = Promise.withResolvers();
  let signal, erreurs = 0, publications = 0, attentes = 0;
  const annuler = programmerLecture(s => { signal = s; return attente.promise; }, assert.fail, erreur => {
    erreurs++;
    assert.match(erreur.message, /15 secondes/);
  }, () => attentes++);
  t.mock.timers.tick(1000);
  t.mock.timers.tick(14_999);
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(1);
  assert.deepEqual([signal.aborted, erreurs, attentes], [true, 1, 1]);
  const annulerReprise = programmerLecture(() => Promise.resolve(), () => publications++, assert.fail, assert.fail);
  t.mock.timers.tick(1000);
  await Promise.resolve();
  attente.resolve();
  await Promise.resolve();
  t.mock.timers.tick(30_000);
  assert.deepEqual([erreurs, publications, attentes], [1, 1, 1]);
  annuler();
  annulerReprise();
});

test("une pause avant le seuil de lenteur annule aussi les deux notifications", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const attente = Promise.withResolvers();
  const annuler = programmerLecture(() => attente.promise, assert.fail, assert.fail, assert.fail);
  t.mock.timers.tick(1000);
  t.mock.timers.tick(1199);
  annuler();
  t.mock.timers.tick(60_000);
  attente.reject(new Error("réponse périmée"));
  await Promise.resolve();
});
