import { test } from 'node:test';
import assert from 'node:assert/strict';
import { couverturePlanning, debutSemaine, decalerJours, lienSituationPlanning, positionCalendrier } from '../src/planning.ts';

test('une date impossible dans un lien de planning ne devient pas silencieusement une autre semaine', () => {
  for (const date of ['2027-02-31T10:00', '2027-13-01', '2027-01-04T25:00', 'invalide']) assert.equal(debutSemaine(date), null);
  assert.equal(debutSemaine('2027-03-28T10:00'), '2027-03-22T00:00');
  assert.equal(decalerJours('2027-03-22T10:00', 7), '2027-03-29T10:00');
});

test('les colonnes du calendrier gardent une largeur égale au passage à l’heure d’été', () => {
  const position = positionCalendrier('2027-03-28T00:00', '2027-03-29T00:00', '2027-03-22T00:00', '2027-03-29T00:00');
  assert.ok(Math.abs(position.left - 600 / 7) < 1e-10);
  assert.ok(Math.abs(position.width - 100 / 7) < 1e-10);
});

test('un événement continu se limite à la semaine et sa fin reste exclusive', () => {
  const debut = '2027-03-22T00:00', fin = '2027-03-29T00:00';
  assert.deepEqual(positionCalendrier('2027-03-01T10:00', null, debut, fin), {left:0,width:100});
  assert.equal(positionCalendrier('2027-03-21T08:00', debut, debut, fin), null);
  assert.equal(positionCalendrier(fin, null, debut, fin), null);
});


test('examiner un événement conserve la semaine et les filtres sans transporter les simulations', () => {
  const origine = new URLSearchParams('a=2027-01-01T10:00&b=2027-01-08T10:00&fa=L:simulation&planning_recherche=Calvi&planning_etat=travaux&planning_ids=1,2');
  const lien = lienSituationPlanning(origine, { instant: '2025-01-01T04:00', nom: 'Poste15-Poste23' }, '2024-12-30T00:00');
  const url = new URL(lien, 'http://localhost');
  assert.equal(url.searchParams.get('a'), '2025-01-01T04:00');
  assert.equal(url.searchParams.get('semaine'), '2024-12-30T00:00');
  assert.equal(url.searchParams.get('planning_recherche'), 'Calvi');
  assert.equal(url.searchParams.get('planning_etat'), 'travaux');
  assert.equal(url.searchParams.get('sel'), 'ligne:Poste15-Poste23');
  for (const cle of ['fa', 'b', 'planning_ids']) assert.equal(url.searchParams.has(cle), false);
  assert.equal(new URL(lienSituationPlanning(origine, { instant: '2024-12-01T00:00' }, '2024-12-30T00:00'), 'http://localhost').searchParams.get('a'), '2024-12-30T00:00');
});

test('le planning distingue une semaine sans données, une limite de couverture et une semaine complète', () => {
  const periode = { debut: '2025-01-01T00:00', fin: '2028-01-01T00:00', historique: { debut: '2025-01-01T00:00', fin: '2026-01-01T00:00' }, prevision: { debut: '2027-01-01T00:00', fin: '2028-01-01T00:00' } };
  assert.equal(couverturePlanning(periode, '2026-03-30T00:00', '2026-04-06T00:00'), 'absente');
  assert.equal(couverturePlanning(periode, '2024-12-30T00:00', '2025-01-06T00:00'), 'partielle');
  assert.equal(couverturePlanning(periode, '2025-01-06T00:00', '2025-01-13T00:00'), 'complete');
  assert.equal(couverturePlanning(periode, '2026-01-01T00:00', '2026-01-08T00:00'), 'absente');
  assert.equal(couverturePlanning({ debut: '2025-01-01T00:00', fin: '2025-01-15T00:00' }, '2025-01-06T00:00', '2025-01-13T00:00'), 'complete');
});

test('la mesure de couverture fusionne les plages adjacentes et chevauchantes', () => {
  const periode = { debut: null, fin: null, historique: { debut: '2027-01-04T00:00', fin: '2027-01-08T00:00' }, prevision: { debut: '2027-01-07T00:00', fin: '2027-01-11T00:00' } };
  assert.equal(couverturePlanning(periode, '2027-01-04T00:00', '2027-01-11T00:00'), 'complete');
  periode.prevision.debut = '2027-01-08T00:00';
  assert.equal(couverturePlanning(periode, '2027-01-04T00:00', '2027-01-11T00:00'), 'complete');
  periode.prevision.debut = '2027-01-09T00:00';
  assert.equal(couverturePlanning(periode, '2027-01-04T00:00', '2027-01-11T00:00'), 'partielle');
});
