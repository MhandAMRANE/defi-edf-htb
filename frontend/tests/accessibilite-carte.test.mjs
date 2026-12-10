import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clavierOuvrage } from '../src/composants/accessibilite-carte.ts';

test('les ouvrages SVG sont atteignables par Tab avec un nom accessible', () => {
  const attributs = new Map();
  const element = { setAttribute: (nom, valeur) => attributs.set(nom, valeur) };
  const handlers = clavierOuvrage('Déployer le poste Poste15');
  handlers.add({ target: { getElement: () => element } });
  assert.equal(attributs.get('tabindex'), '0');
  assert.equal(attributs.get('role'), 'button');
  assert.equal(attributs.get('aria-label'), 'Déployer le poste Poste15');
  assert.doesNotThrow(() => handlers.add({ target: { getElement: () => undefined } }));
});

test('Entrée et Espace utilisent le clic existant et laissent les flèches à la carte', () => {
  for (const key of ['Enter', ' ', 'ArrowRight', 'Escape']) {
    const actions = [];
    const handlers = clavierOuvrage('Poste15');
    handlers.keydown({ target: { fire: type => actions.push(type) }, originalEvent: {
      key, preventDefault: () => actions.push('preventDefault'), stopPropagation: () => actions.push('stopPropagation'),
    } });
    assert.deepEqual(actions, ['Enter', ' '].includes(key)
      ? ['preventDefault', 'stopPropagation', 'click'] : []);
  }
});
