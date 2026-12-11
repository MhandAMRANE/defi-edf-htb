import {test} from 'node:test';
import assert from 'node:assert/strict';
import {couleurTemperature, temperatureAuPoint, PALETTE_TEMPERATURE} from '../src/meteo.ts';
import {lirePreferences} from '../src/preferences-stockage.ts';

test('la palette météo utilise une échelle fixe en degrés Celsius',()=>{
  for(const [temperature,couleur] of PALETTE_TEMPERATURE) assert.deepEqual(couleurTemperature(temperature),couleur);
  assert.deepEqual(couleurTemperature(-90),PALETTE_TEMPERATURE[0][1]);
  assert.deepEqual(couleurTemperature(90),PALETTE_TEMPERATURE.at(-1)[1]);
  assert.notDeepEqual(couleurTemperature(10),couleurTemperature(20));
});
test('la température est interpolée entre les quatre points connus, avec zéro conservé',()=>{
  const grille={latitudes:[41,43],longitudes:[8,10],temperatures:[0,10,20,30],instant:100};
  assert.equal(temperatureAuPoint(grille,42,9),15);
  assert.equal(temperatureAuPoint(grille,41,8),0);
  assert.equal(temperatureAuPoint(grille,43,10),30);
  assert.equal(temperatureAuPoint(grille,40,9),null);
});
test('les cellules avec une mesure manquante restent sans couleur',()=>{
  const grille={latitudes:[41,43],longitudes:[8,10],temperatures:[0,null,20,30],instant:100};
  assert.equal(temperatureAuPoint(grille,42,9),null);
  assert.equal(temperatureAuPoint(grille,41,8),0);
});
test('la météo reste désactivée après migration et seules des préférences booléennes l’activent',()=>{
  const lire=value=>lirePreferences({getItem:cle=>cle==='htb-preferences-v1'?JSON.stringify(value):null});
  assert.equal(lire({}).meteo,false);
  assert.equal(lire({meteo:'true'}).meteo,false);
  assert.equal(lire({meteo:true}).meteo,true);
});
