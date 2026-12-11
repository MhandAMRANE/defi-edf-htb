import test from 'node:test';
import assert from 'node:assert/strict';
import { selectionCausale, couvertureCausale, appliquerRecours } from '../src/causal-scenario.ts';

test('la contribution d’un équipement ouvre cet équipement', () => {
  assert.deepEqual(selectionCausale('DJ:AJACCIO:1'), {type: 'equipement', nom: 'DJ:AJACCIO:1'});
});
test('expliquer B valide reste possible quand A est hors couverture', () => {
  assert.equal(couvertureCausale('B', false, true), true);
});
test('un contraste exige les deux situations couvertes', () => {
  assert.equal(couvertureCausale('AB', true, false), false);
});
test('un recours conserve les pannes et enlève la seule simulation de chantier visée', () => {
  const s = {instant: '2027-03-01T10:00', fictifs: ['L:A', 'L:B'], pertes: ['L:P'], consignations: [], restitues: ['L:R']};
  const r = appliquerRecours(s, ['L:A']);
  assert.deepEqual(r.fictifs, ['L:B']);
  assert.deepEqual(r.pertes, ['L:P']);
  assert.deepEqual(r.restitues, ['L:R', 'L:A']);
});

test('un chantier observé doublonné par une simulation est également restitué', () => {
  const s = {instant: '2027-03-01T10:00', fictifs: ['L:A'], pertes: [], consignations: [{id:'L:A', debut:'2027-01-01T08:00',fin:'2027-01-01T18:00'}], restitues: []};
  const r = appliquerRecours(s, ['L:A']);
  assert.deepEqual(r.restitues, ['L:A']);
  assert.deepEqual(r.consignations, []);
});

test('la consommation du contraste ne désigne aucun ouvrage sélectionnable', () => {
  assert.equal(selectionCausale('consommation'), null);
});
