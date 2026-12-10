import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialiserComparaison, lireScenarioUrl, anneePrecedente, decalerHeures, annulerSimulationCourante } from '../src/scenario-url.ts';

// Forme d'un lien sauvegardé par l'ancien espace Réseau : les deux scénarios,
// les simulations datées et le plan de secours cohabitent dans la même URL.
const ancienLien = '/app/?a=2027-01-04T10%3A00&b=2027-01-04T19%3A00&fa=L%3APoste01-Poste02_A%2CDJTR03&pa=L%3APoste01-Poste02_B&ca=%5B%7B%22id%22%3A%22L%3APoste03-Poste05%22%2C%22debut%22%3A%222027-01-04T08%3A00%22%2C%22fin%22%3A%222027-01-04T12%3A00%22%7D%5D&ra=L%3APoste02-Poste03&fb=L%3APoste03-Poste04&pb=DJTR05&cb=%5B%7B%22id%22%3A%22DJTR03%22%2C%22debut%22%3A%222027-01-04T18%3A00%22%2C%22fin%22%3A%222027-01-05T06%3A00%22%7D%5D&rb=L%3APoste01-Poste02_A%2CL%3APoste01-Poste02_B&sel=poste%3APoste03&secours=Poste03&sb=DJTR03';

const attenduA = {
  instant: '2027-01-04T10:00',
  fictifs: ['L:Poste01-Poste02_A', 'DJTR03'],
  pertes: ['L:Poste01-Poste02_B'],
  consignations: [{ id: 'L:Poste03-Poste05', debut: '2027-01-04T08:00', fin: '2027-01-04T12:00' }],
  restitues: ['L:Poste02-Poste03'],
};
const attenduB = {
  instant: '2027-01-04T19:00',
  fictifs: ['L:Poste03-Poste04'],
  pertes: ['DJTR05'],
  consignations: [{ id: 'DJTR03', debut: '2027-01-04T18:00', fin: '2027-01-05T06:00' }],
  restitues: ['L:Poste01-Poste02_A', 'L:Poste01-Poste02_B'],
};

test('un ancien lien conserve les deux scénarios complets et leurs restitutions', () => {
  const url = new URL(ancienLien, 'http://localhost:8026').searchParams;
  const avant = url.toString();
  assert.deepEqual(lireScenarioUrl(url, 'a', '2028-01-01T10:00'), { scenario: attenduA, erreur: '' });
  assert.deepEqual(lireScenarioUrl(url, 'b', '2028-01-01T10:00'), { scenario: attenduB, erreur: '' });
  assert.equal(url.toString(), avant, 'consulter le rapport A ne doit pas supprimer B ni les options de secours');
});

test('l’ancien paramètre instant reste utilisable et a reste prioritaire', () => {
  const url = new URLSearchParams('instant=2025-01-04T08%3A00%3A00&pa=L%3APoste03-Poste05');
  assert.equal(lireScenarioUrl(url, 'a', '2027-01-04T10:00').scenario.instant, '2025-01-04T08:00');
  assert.deepEqual(lireScenarioUrl(url, 'a', '').scenario.pertes, ['L:Poste03-Poste05']);
  url.set('a', '2027-01-04T19:00');
  assert.equal(lireScenarioUrl(url, 'a', '').scenario.instant, '2027-01-04T19:00');
});

test('le défaut initialise seulement A, sans inventer une comparaison B', () => {
  const url = new URLSearchParams();
  assert.equal(lireScenarioUrl(url, 'a', '2027-01-04T10:00').scenario.instant, '2027-01-04T10:00');
  assert.deepEqual(lireScenarioUrl(url, 'b', '2027-01-04T10:00'), { scenario: null, erreur: '' });
  assert.deepEqual(lireScenarioUrl(url, 'a', ''), { scenario: null, erreur: '' });
});

test('une date de scénario invalide est signalée sans lancer un autre scénario', () => {
  for (const date of ['pas-une-date', '2027-13-04T10:00', '2027-01-04T25:00', '2027-02-31T10:00']) {
    const resultat = lireScenarioUrl(new URLSearchParams({ a: date }), 'a', '2027-01-04T10:00');
    assert.equal(resultat.scenario, null, date);
    assert.ok(resultat.erreur, date);
  }
});

test('les consignations mal formées ou à dates impossibles ne sont pas supprimées silencieusement', () => {
  for (const ca of ['[', '{}', '[null]', '[{"id":"DJTR03"}]',
    '[{"id":"DJTR03","debut":"inconnu","fin":"2027-01-04T12:00"}]',
    '[{"id":"DJTR03","debut":"2027-01-04T12:00","fin":"2027-01-04T08:00"}]']) {
    const url = new URLSearchParams({ a: '2027-01-04T10:00', ca });
    const avant = url.toString();
    const resultat = lireScenarioUrl(url, 'a', '');
    assert.equal(resultat.scenario, null, ca);
    assert.ok(resultat.erreur, ca);
    assert.equal(url.toString(), avant);
  }
});

test('une liste invalide de A ne compromet pas B dans le lien', () => {
  const url = new URL(ancienLien, 'http://localhost:8026').searchParams;
  url.set('ca', 'liste invalide');
  assert.equal(lireScenarioUrl(url, 'a', '').scenario, null);
  assert.deepEqual(lireScenarioUrl(url, 'b', '').scenario, attenduB);
});


test('la comparaison part à la même heure une semaine plus tard et reprend les simulations de A', () => {
  const original = new URL(ancienLien, 'http://localhost:8020').searchParams;
  const comparaisonEnCours = original.toString();
  assert.equal(initialiserComparaison(original).toString(), comparaisonEnCours, 'B explicite reste prioritaire');
  original.delete('b');
  original.set('a', '2027-03-22T10:00');
  const comparaison = initialiserComparaison(original);
  assert.deepEqual(lireScenarioUrl(comparaison, 'b').scenario, { ...attenduA, instant: '2027-03-29T10:00' });
  assert.equal(initialiserComparaison(original, 1).get('b'), '2027-03-23T10:00');
  assert.equal(original.get('b'), null);
});

test('les raccourcis conservent l’heure civile aux deux changements d’heure et en année bissextile', () => {
  assert.equal(decalerHeures('2026-03-28T08:00', 24), '2026-03-29T08:00');
  assert.equal(decalerHeures('2026-10-24T08:00', 168), '2026-10-31T08:00');
  assert.equal(anneePrecedente('2024-02-29T08:00'), '2023-02-28T08:00');
  assert.equal(anneePrecedente('2024-03-01T08:00'), '2023-03-01T08:00');
  assert.equal(initialiserComparaison(new URLSearchParams({a:'2024-03-01T08:00', b:''})).get('b'), '2024-03-08T08:00');
});

test('annuler une simulation conserve les autres périodes, ouvrages et restitutions', () => {
  const periode = (jour, id = 'L:A') => ({ id, debut: `2027-01-0${jour}T10:00`, fin: `2027-01-0${jour + 1}T10:00` });
  const passe = periode(1), actuelle = periode(2), future = periode(3), autre = periode(2, 'L:B');
  const scenario = {instant: actuelle.debut, fictifs: ['L:A', 'L:B'], pertes:['L:A'], consignations:[passe, actuelle, future, autre], restitues:['L:C']};
  const corrige = annulerSimulationCourante(scenario, 'L:A');
  assert.deepEqual(corrige, {...scenario, fictifs:['L:B'], pertes:[], consignations:[passe, future, autre]});
  assert.equal(scenario.consignations.length, 4);
});
