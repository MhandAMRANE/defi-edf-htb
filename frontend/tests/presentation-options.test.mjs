import {test} from 'node:test';
import assert from 'node:assert/strict';
import {changerSupport, modelesPresentation, preparerPresentation} from '../src/presentation-options.ts';

test('passer en présentation conserve les cases et les scénarios', () => {
  const url = new URLSearchParams('a=2027-01-04T10:00&sections=fiche_selection,transit_selection&sel=ligne:A&fa=L:A');
  const suivant = changerSupport(url, 'presentation');
  assert.equal(suivant.get('sections'),url.get('sections'));
  assert.equal(suivant.get('fa'),'L:A');
  assert.equal(url.has('support'),false);
});

test('le modèle propose le contexte ligne, poste et comparaison', () => {
  for (const [selection,modele] of [['ligne:A','ligne'],['poste:P1','poste'],['equipement:DJ:P1:1','poste']]) {
    const url=new URLSearchParams({a:'2027-01-04T10:00',sel:selection});
    assert.equal(preparerPresentation(url).requete.modele,modele);
  }
  assert.equal(preparerPresentation(new URLSearchParams('a=2027-01-04T10:00&b=2027-01-11T10:00&rapport_source=comparaison')).requete.modele,'comparaison');
});

test('la comparaison transmet les deux simulations complètes et le focus', () => {
  const url=new URLSearchParams({a:'2027-01-04T10:00',b:'2027-01-11T10:00',fa:'JDB:P1:1',pb:'L:P1-P2',ra:'DJ:P1',rb:'DJ:P2',cb:JSON.stringify([{id:'TR:P2',debut:'2027-01-11T09:00',fin:'2027-01-11T12:00'}]),sel:'poste:P1',focus:'DJ:P1',focus_sel:'poste:P1',focus_cote:'a',modele_presentation:'comparaison',sections:'synthese,fiche_selection'});
  const {requete,erreur}=preparerPresentation(url);
  assert.equal(erreur,'');
  assert.deepEqual(requete.a.restitues,['DJ:P1']);
  assert.deepEqual(requete.b.restitues,['DJ:P2']);
  assert.equal(requete.b.consignations[0].id,'TR:P2');
  assert.equal(requete.focus,'DJ:P1');
  assert.deepEqual(requete.sections,['synthese','fiche_selection']);
});

test('un modèle incompatible ou une comparaison invalide ne produit aucune requête', () => {
  for(const params of ['a=2027-01-04T10:00&modele_presentation=ligne','a=2027-01-04T10:00&b=2027-02-31T10:00&modele_presentation=comparaison','a=2027-01-04T10:00&modele_presentation=inconnu']) {
    const resultat=preparerPresentation(new URLSearchParams(params));
    assert.equal(resultat.requete,null);
    assert.ok(resultat.erreur);
  }
  assert.equal(modelesPresentation(new URLSearchParams('a=2027-01-04T10:00')).find(m=>m.id==='ligne').disponible,false);
});

test('une présentation B seule ne dépend pas de la validité de A', () => {
  const {requete,erreur}=preparerPresentation(new URLSearchParams('a=incorrect&b=2027-01-11T10:00&rapport=b&modele_presentation=reseau'));
  assert.equal(erreur,'');
  assert.equal(requete.cote,'b');
  assert.equal(requete.a,null);
  assert.equal(requete.b.instant,'2027-01-11T10:00');
});
