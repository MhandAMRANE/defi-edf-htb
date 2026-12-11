import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lirePreferences, PREFERENCES_PAR_DEFAUT } from '../src/preferences-stockage.ts';

const stockage = (moderne, ancien) => ({ getItem: cle => cle === 'htb-preferences-v1' ? moderne : ancien });

test('la migration garde le fond historique même si la nouvelle sauvegarde est corrompue', () => {
  for (const valeur of ['{', 'null', '[]', '17', '"invalide"', '{"fond":"inconnu"}']) {
    assert.equal(lirePreferences(stockage(valeur, 'contour')).fond, 'contour');
  }
});

test('les préférences valides restent prioritaires et les types invalides ne cochent pas des couches', () => {
  assert.deepEqual(lirePreferences(stockage('{"fond":"blanc","transits":true,"equipements":true,"risques":false}', 'contour')), {
    fond: 'blanc', transits: true, equipements: true, risques: false, meteo: false,
  });
  assert.deepEqual(lirePreferences(stockage('{"fond":"__proto__","transits":"false","equipements":1,"risques":null}', null)), PREFERENCES_PAR_DEFAUT);
});

test('le blocage du stockage permet une session avec les valeurs par défaut', () => {
  assert.deepEqual(lirePreferences({ getItem: () => { throw new Error('Stockage bloqué'); } }), PREFERENCES_PAR_DEFAUT);
});
