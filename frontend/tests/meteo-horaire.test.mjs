import test from "node:test";
import assert from "node:assert/strict";
import { grillePourInstant } from "../src/meteo.ts";
const jour = {jour:"2025-03-16",disponible:true,source:"Archive ERA5",raison:null,grille:{latitudes:[41,42],longitudes:[8,9],heures:[{instant:1742104800,local:"2025-03-16T07:00"},{instant:1742144400,local:"2025-03-16T18:00"}],temperatures:[[0,1,2,3],[10,11,12,13]]}};
test("la relecture prend la température de la bonne heure, y compris les valeurs nulles et zéro",()=>{
  assert.deepEqual(grillePourInstant(jour,"2025-03-16T07:30").temperatures,[0,1,2,3]);
  assert.deepEqual(grillePourInstant(jour,"2025-03-16T18:00").temperatures,[10,11,12,13]);
});
test("une ancienne grille ne reste jamais visible pour un autre jour ou une heure absente",()=>{
  assert.equal(grillePourInstant(jour,"2025-03-17T07:00"),null);
  assert.equal(grillePourInstant(jour,"2025-03-16T08:00"),null);
  assert.equal(grillePourInstant(null,"2025-03-16T07:00"),null);
  assert.equal(grillePourInstant({...jour,disponible:false},"2025-03-16T07:00"),null);
});
test("une grille incomplète ou entièrement inconnue n'est pas dessinée",()=>{
  for(const temperatures of [[[1]],[[null,null,null,null]]]) {
    assert.equal(grillePourInstant({...jour,grille:{...jour.grille,temperatures}},"2025-03-16T07:00"),null);
  }
});
