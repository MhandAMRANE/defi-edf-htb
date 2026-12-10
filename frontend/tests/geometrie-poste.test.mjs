import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dispositionPoste, raccordPoste, pointSurParcours, ENTETE_POSTE } from '../src/composants/geometrie-poste.ts';

const schema = {
  jeux_de_barres: [{id:'JDB:P:1'}, {id:'JDB:P:2'}],
  departs: [{ligne:'P-Q_A'}, {ligne:'P-Q_B'}, {ligne:'P-R'}],
  transformateurs: [{id:'TR:P:1'}, {id:'TR:P:2'}],
};

test('chaque circuit parallèle rejoint sa propre borne du schéma partagé', () => {
  const d = dispositionPoste(schema);
  assert.notDeepEqual(d.bornes['P-Q_A'], d.bornes['P-Q_B']);
  for (const borne of Object.values(d.bornes)) {
    assert.ok(borne.x > d.gauche && borne.x < d.largeur);
    assert.ok(borne.y < d.yJdb('JDB:P:1'));
  }
  assert.equal(d.yJdb('JDB:P:2') - d.yJdb('JDB:P:1'), 44);
  assert.ok(d.hauteur > d.yJdb('JDB:P:2') + 100);
});

test('un raccord vers le sud contourne le poste au lieu de traverser ses équipements', () => {
  const port = {x:200,y:40};
  const voisin = {x:100,y:500};
  const cadre = {x:0,y:0,largeur:400,hauteur:300};
  const parcours = raccordPoste(port, voisin, cadre);
  assert.deepEqual(parcours[0], port);
  assert.deepEqual(parcours.at(-1), voisin);
  assert.ok(parcours[1].y < cadre.y);
  assert.ok(parcours[2].x < cadre.x);
  assert.ok(parcours[3].x < cadre.x && parcours[3].y > cadre.hauteur);
});

test('un raccord vers le nord conserve la borne et le voisin exacts', () => {
  const port = {x:200,y:40}, voisin = {x:240,y:-200};
  const p = raccordPoste(port, voisin, {x:0,y:0,largeur:400,hauteur:300});
  assert.deepEqual(p, [port, {x:200,y:-16}, voisin]);
});


test('la flèche suit le segment réel du circuit coudé, pas sa diagonale', () => {
  const route = raccordPoste({x:200,y:40}, {x:100,y:500}, {x:0,y:0,largeur:400,hauteur:300});
  const repere = pointSurParcours(route, .5);
  assert.equal(repere.point.x, -18);
  assert.equal(repere.debut.x, repere.fin.x);
  assert.ok(repere.fin.y > repere.debut.y);
});


test('les circuits extérieurs arrivent au bord visible du poste, sans tronçon masqué par son fond', () => {
  const disposition = dispositionPoste(schema);
  for (const borne of Object.values(disposition.bornes)) {
    assert.equal(borne.y + ENTETE_POSTE, 0, 'le terminal extérieur est sur le bord supérieur du nœud');
    const port = { x: borne.x, y: borne.y + ENTETE_POSTE };
    const parcours = raccordPoste(port, { x: 200, y: -200 }, { x: 0, y: 0, largeur: disposition.largeur, hauteur: disposition.hauteur + ENTETE_POSTE });
    assert.deepEqual(parcours[0], port);
    assert.ok(parcours[1].y < 0, 'le premier tronçon reste hors du fond opaque du poste');
  }
});
