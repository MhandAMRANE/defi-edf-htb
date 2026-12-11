import {test} from 'node:test';
import assert from 'node:assert/strict';
import {erreurFichierTravaux,MODELE_TRAVAUX_CSV} from '../src/imports-travaux.ts';
test('l’import refuse les fichiers vides, incompatibles et trop volumineux avant envoi',()=>{
  assert.match(erreurFichierTravaux({name:'travaux.csv',size:0}),/vide/);
  assert.match(erreurFichierTravaux({name:'travaux.pdf',size:30}),/CSV ou XLSX/);
  assert.match(erreurFichierTravaux({name:'travaux.xlsx',size:20*1024*1024+1}),/20 Mo/);
  assert.equal(erreurFichierTravaux({name:'TRAVAUX.CSV',size:20*1024*1024}),'');
  assert.equal(erreurFichierTravaux({name:'travaux.xlsx',size:30}),'');
});
test('le modèle propose uniquement les colonnes attendues sans créer un faux chantier',()=>{
  assert.equal(decodeURIComponent(MODELE_TRAVAUX_CSV.split(',')[1]),'\ufeffligne;debut;fin;motif\r\n');
});
