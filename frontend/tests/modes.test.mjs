import test from 'node:test';
import assert from 'node:assert/strict';
import { styleLigneMode, retenu } from '../src/modes.ts';
import { C } from '../src/couleurs.ts';
const ligne = {en_service:true,p_mw:20,charge_pct:100,courant_a:150,type_pose:'aerien'};
test('la charge exactement admissible ne se présente pas comme une surcharge', () => {
  assert.equal(styleLigneMode('charge', ligne).color, C.orange);
  assert.equal(styleLigneMode('charge', {...ligne,charge_pct:100.1}).color, C.rouge);
});
test('une grandeur absente ne reçoit pas une couleur de valeur connue', () => {
  assert.equal(styleLigneMode('courant', {...ligne,courant_a:null}), null);
});
test('une ligne hors service garde son style d’état', () => {
  assert.equal(styleLigneMode('charge', {...ligne,en_service:false}), null);
});
test('les critères de filtre des postes se cumulent', () => {
  assert.equal(retenu({producteurs:true,couplage:true,transfos3:true}, {producteur:true,couplage:true,transformateurs:2}), false);
  assert.equal(retenu({producteurs:true,couplage:true,transfos3:true}, {producteur:true,couplage:true,transformateurs:3}), true);
});
