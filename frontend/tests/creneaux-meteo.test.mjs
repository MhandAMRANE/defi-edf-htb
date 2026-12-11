import test from "node:test";
import assert from "node:assert/strict";
import { plageRechercheCreneaux, indiceMeteoCreneau, creneauMieuxClasse } from "../src/creneaux-meteo.ts";
const meteo={etat:"complete",sources:["Archive ICON-EU · DWD"],heures_evaluees:8,heures_totales:8,pose:"aerien",temperature_max_c:18,rafale_max_kmh:45,phenomenes:[],indice:0.012,raison:null,heure_critique:"2025-03-30T12:00"};
const creneau={debut:"2025-03-30T07:00",fin:"2025-03-30T15:00",score_minimum:90,niveau:"vert",message:"",meteo};
test("la recherche couvre sept jours civils depuis minuit, même au changement d’heure et d’année",()=>{
  assert.deepEqual(plageRechercheCreneaux("2025-03-30T19:00"),{debut:"2025-03-30T00:00",fin:"2025-04-06T00:00"});
  assert.deepEqual(plageRechercheCreneaux("2026-12-29T19:00"),{debut:"2026-12-29T00:00",fin:"2027-01-05T00:00"});
});
test("seul le premier rang entièrement évalué porte le badge mieux classé",()=>{
  assert.equal(creneauMieuxClasse(creneau,0),true);
  assert.equal(creneauMieuxClasse(creneau,1),false);
  for(const etat of ["partielle","indisponible"]) assert.equal(creneauMieuxClasse({...creneau,meteo:{...meteo,etat}},0),false);
  assert.equal(creneauMieuxClasse({...creneau,score_minimum:NaN},0),false);
  assert.equal(creneauMieuxClasse({...creneau,meteo:{...meteo,indice:null}},0),false);
});
test("l’indice absent ou partiel reste inconnu et une petite valeur ne devient pas un faux zéro",()=>{
  assert.equal(indiceMeteoCreneau(meteo),"0,012 %");
  assert.equal(indiceMeteoCreneau({...meteo,indice:0}),"0 %");
  assert.equal(indiceMeteoCreneau({...meteo,indice:0.0001}),"< 0,001 %");
  for(const m of [undefined,{...meteo,etat:"partielle"},{...meteo,indice:null},{...meteo,indice:NaN}]) assert.equal(indiceMeteoCreneau(m),"Inconnu");
});
