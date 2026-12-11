import {test} from 'node:test';
import assert from 'node:assert/strict';
import {configurationLignes} from '../src/configuration-reseau.ts';
const situation=etats=>({donnees:{couvert:true},lignes:etats.map((etat,i)=>({nom:String(i),ouvrage:`L:${i}`,etat}))});
test('N−k compte les lignes indisponibles, sans confondre risque, panne et travaux',()=>{
  const c=configurationLignes(situation(['en_service','degrade','panne','consigne','perte','ouverte']));
  assert.deepEqual(c,{k:4,notation:'N−4',total:6,pannes:2,consignations:1,suivante:'N−5'});
});
test('la configuration N et les données inconnues sont distinctes',()=>{
  assert.equal(configurationLignes(situation(['en_service'])).notation,'N');
  assert.equal(configurationLignes(situation(['inconnu'])).k,null);
  const s=situation(['en_service']);s.donnees.couvert=false;
  assert.equal(configurationLignes(s).notation,'Indéterminée');
});
test('une ligne physique ne compte qu’une fois et une restitution modifie k',()=>{
  const s=situation(['consigne']);s.lignes.push({...s.lignes[0]});
  assert.equal(configurationLignes(s).k,1);
  s.lignes.forEach(l=>{l.etat='en_service';});
  assert.equal(configurationLignes(s).k,0);
});
