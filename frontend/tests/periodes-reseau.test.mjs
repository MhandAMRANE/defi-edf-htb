import { test } from "node:test";
import assert from "node:assert/strict";
import { instantDeConsultation, plageDeConsultation } from "../src/periodes-reseau.ts";

const historique = { debut: "2025-01-01T00:00:00", fin: "2026-01-01T00:00:00" };

test("l’instant initial est inclus et la fin est exclue, même entre deux plages contiguës", () => {
  const suite = { debut: historique.fin, fin: "2027-01-01T00:00" };
  assert.equal(plageDeConsultation(historique, "2024-12-31T23:59").active, false);
  assert.equal(plageDeConsultation(historique, "2025-01-01T00:00").active, true);
  assert.equal(plageDeConsultation(historique, "2025-12-31T23:59:59.999999").active, true);
  assert.equal(plageDeConsultation(historique, "2026-01-01T00:00").active, false);
  assert.equal(plageDeConsultation(suite, "2026-01-01T00:00").active, true);
  assert.match(plageDeConsultation(historique, historique.debut).jours, /31 déc/);
  assert.doesNotMatch(plageDeConsultation(historique, historique.debut).jours, /2026/);
});

test("une plage absente, inversée, vide ou invalide ne crée pas de bouton", () => {
  for (const plage of [undefined, { ...historique, fin: historique.debut }, { ...historique, fin: "2024-11-01T10:00" }, { ...historique, debut: "2025-02-29T00:00" }]) {
    assert.equal(plageDeConsultation(plage, "2025-01-01T00:00"), null);
  }
  assert.equal(plageDeConsultation(historique, "date invalide").active, false);
});

test("les jours bissextiles et les heures civiles au changement d’heure gardent leurs dates", () => {
  const bissextile = { debut: "2024-02-29T00:00", fin: "2024-03-01T00:00" };
  const printemps = { debut: "2025-03-30T02:00", fin: "2025-03-30T03:00" };
  assert.match(plageDeConsultation(bissextile, bissextile.debut).jours, /29 févr/);
  const plage = plageDeConsultation(printemps, "2025-03-30T02:30");
  assert.equal(plage.active, true);
  assert.match(plage.precision, /02:00/);
  assert.match(plage.precision, /03:00/);
});

test("une fin après minuit couvre aussi ce jour, jusqu’à la fraction de seconde exclue", () => {
  const plage = { debut: "2025-05-01T23:59:59.999999", fin: "2025-05-02T00:00:00.000001" };
  assert.equal(plageDeConsultation(plage, "2025-05-01T23:59:59.999998").active, false);
  assert.equal(plageDeConsultation(plage, "2025-05-02T00:00").active, true);
  assert.equal(plageDeConsultation(plage, plage.fin).active, false);
  assert.match(plageDeConsultation(plage, plage.fin).jours, /2 mai/);
});

test("le prévisionnel reprend le conseil disponible plutôt que sa première semaine sans consommation", () => {
  const prevision = { debut: "2027-01-01T00:00:00", fin: "2028-01-01T00:00:00" };
  assert.equal(instantDeConsultation(prevision, "2027-03-01T08:00:00"), "2027-03-01T08:00");
  assert.equal(instantDeConsultation(historique), "2025-01-01T00:00");
});

test("un conseil invalide ou hors plage conserve exactement le début couvert", () => {
  const courte = { debut: "2027-03-01T13:00", fin: "2027-03-01T15:00" };
  for (const conseil of [null, "invalide", "2027-03-01T10:00", courte.fin]) {
    assert.equal(instantDeConsultation(courte, conseil), courte.debut);
  }
  assert.equal(instantDeConsultation(undefined, "2027-03-01T14:00"), null);
});
