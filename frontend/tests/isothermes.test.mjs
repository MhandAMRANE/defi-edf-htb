import test from "node:test";
import assert from "node:assert/strict";
import {isothermes} from "../src/isothermes.ts";
import {temperatureAuPoint} from "../src/meteo.ts";
test("une isotherme traverse la cellule au vrai seuil",()=>{
 assert.deepEqual(isothermes([10,20,10,20],2,2,[15])[0].segments,[[.5,0,.5,1]]);
 assert.equal(isothermes([10,10,10,10],2,2,[15])[0].segments.length,0);
});
test("une donnée inconnue ne crée aucune isotherme",()=>{
 assert.equal(isothermes([10,NaN,10,20],2,2,[15])[0].segments.length,0);
});
test("le maillage resserré sur la Corse conserve une interpolation géographique correcte",()=>{
 const g={latitudes:[40,41,43],longitudes:[7,8,10],temperatures:[0,10,30,10,20,40,30,40,60],instant:0};
 assert.equal(temperatureAuPoint(g,42,9),40);
 assert.equal(temperatureAuPoint(g,40.5,7.5),10);
});
