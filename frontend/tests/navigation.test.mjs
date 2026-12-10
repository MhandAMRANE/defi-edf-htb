import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ancienneDestination, cibleNavigation } from '../src/navigation.ts';

const contexte = new URLSearchParams({a:'2027-01-04T10:00',pa:'L:Poste01-Poste02_B',ra:'L:Poste01-Poste02_A',sel:'poste:Poste03',secours:'Poste03',sb:'DJTR03'});

test('la navigation vers Comparer ouvre B et conserve la simulation A après un plan de secours', () => {
  const destination = cibleNavigation('/comparaison', contexte.toString());
  const p = new URLSearchParams(destination.search);
  assert.equal(destination.pathname, '/comparaison');
  assert.equal(p.get('a'), contexte.get('a'));
  assert.equal(p.get('b'), '2027-01-11T10:00');
  assert.equal(p.get('pb'), contexte.get('pa'));
  assert.equal(p.get('rb'), contexte.get('ra'));
  assert.equal(p.get('sel'), contexte.get('sel'));
  assert.equal(p.has('secours'), false);
  assert.equal(contexte.get('secours'), 'Poste03');
});

test('les rapports et les travaux conservent les deux scénarios complets', () => {
  const p = new URLSearchParams(contexte);
  p.set('b', '2027-01-04T19:00');
  p.set('fb', 'DJTR03');
  for (const path of ['/travaux','/rapports','/parametres']) {
    assert.equal(new URLSearchParams(cibleNavigation(path, p.toString()).search).toString(), p.toString());
  }
});

test('les anciens liens de ligne, import et comparaison restent utilisables', () => {
  const ligne = ancienneDestination('/outils/ligne/12', contexte.toString());
  assert.equal(ligne.pathname, '/');
  assert.equal(new URLSearchParams(ligne.search).get('ligne_id'), '12');
  assert.equal(new URLSearchParams(ligne.search).get('historique'), '1');
  const importer = ancienneDestination('/importer', contexte.toString());
  assert.equal(importer.pathname, '/travaux');
  assert.equal(new URLSearchParams(importer.search).get('onglet'), 'import');
  assert.deepEqual(ancienneDestination('/outils/importer/', contexte.toString()), importer);
  const explicite = ancienneDestination('/comparer', 't1=2025-01-04T10%3A00&t2=2025-01-04T13%3A00&pa=L%3Ax');
  assert.equal(new URLSearchParams(explicite.search).get('b'), '2025-01-04T13:00');
  const implicite = ancienneDestination('/outils/comparer', 't1=2025-01-04T10%3A00&pa=L%3Ax');
  assert.equal(new URLSearchParams(implicite.search).get('b'), '2025-01-05T10:00');
  assert.equal(new URLSearchParams(implicite.search).get('pb'), 'L:x');
});
