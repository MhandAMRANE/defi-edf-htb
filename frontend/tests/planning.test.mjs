import { test } from 'node:test';
import assert from 'node:assert/strict';
import { debutSemaine, decalerJours, positionCalendrier } from '../src/planning.ts';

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
