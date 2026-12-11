import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinationRapport, lireContexteRapport, parametresContexteRapport } from '../src/rapport-contexte.ts';

test('exporter B conserve les deux simulations et la sélection issue de la carte', () => {
  const url = new URLSearchParams('a=2027-01-04T10:00&b=2027-01-11T10:00&fa=TR01&pa=L:A&ra=DJ01&sel=poste:Poste15');
  const scenario = {instant:'2027-01-12T12:00',fictifs:['JDB:B:1'],pertes:['L:B'],consignations:[{id:'DJ:B',debut:'2027-01-12T11:00',fin:'2027-01-12T15:00'}],restitues:['TR:B']};
  const dest = destinationRapport(url,{origine:'/comparaison',cote:'b',scenario});
  const p = new URLSearchParams(dest.search);
  assert.equal(dest.pathname,'/rapports');
  for(const key of ['a','fa','pa','ra','sel']) assert.equal(p.get(key),url.get(key));
  assert.equal(p.get('b'),scenario.instant);
  assert.equal(p.get('fb'),'JDB:B:1');
  assert.equal(p.get('pb'),'L:B');
  assert.deepEqual(JSON.parse(p.get('cb')),scenario.consignations);
  assert.equal(p.get('rb'),'TR:B');
  assert.equal(p.get('rapport'),'b');
  assert.equal(p.get('rapport_source'),'comparaison');
});

test('le contexte garde les identifiants contenant des deux-points et le choix interne du schéma', () => {
  const url = new URLSearchParams('a=2027-01-04T10:00&sel=poste:Poste15&focus=DJL:Poste15:A&focus_sel=poste:Poste15&focus_cote=a');
  const p = new URLSearchParams(destinationRapport(url,{origine:'/'}).search);
  assert.deepEqual(lireContexteRapport(p).selection,{type:'poste',nom:'Poste15'});
  assert.equal(lireContexteRapport(p).focus,'DJL:Poste15:A');
  assert.deepEqual(parametresContexteRapport(p),{sel:'poste:Poste15',focus:'DJL:Poste15:A'});
  assert.deepEqual(lireContexteRapport(new URLSearchParams('sel=equipement:DJTR:Poste15:1')).selection,{type:'equipement',nom:'DJTR:Poste15:1'});
});

test('un ancien choix de schéma ne fuit ni vers un autre ouvrage ni vers l’autre situation', () => {
  const p = new URLSearchParams('a=2027-01-04T10:00&b=2027-01-11T10:00&sel=poste:Poste16&focus=DJL:Poste15:A&focus_sel=poste:Poste15&focus_cote=a');
  assert.equal(lireContexteRapport(p).focus,null);
  p.set('sel','poste:Poste15'); p.set('rapport','b');
  assert.equal(lireContexteRapport(p).focus,null);
});

test('le planning exporte la semaine et les identifiants exacts du filtre affiché', () => {
  const p = new URLSearchParams({a:'2027-01-04T10:00',semaine:'2027-01-11T00:00',planning_debut:'2027-01-11T00:00',planning_fin:'2027-01-18T00:00',planning_etat:'travaux',planning_recherche:'Calvi',planning_ids:'4,8'});
  p.set('planning_cle',JSON.stringify(['2027-01-11T00:00','2027-01-18T00:00','travaux','Calvi']));
  const q = new URLSearchParams(destinationRapport(p,{origine:'/travaux'}).search);
  assert.equal(lireContexteRapport(q).planning.pret,true);
  assert.deepEqual(parametresContexteRapport(q),{planning_debut:'2027-01-11T00:00',planning_fin:'2027-01-18T00:00',planning_etat:'travaux',planning_recherche:'Calvi',planning_ids:'4,8'});
  q.set('planning_recherche','Bastia');
  assert.equal(lireContexteRapport(q).planning.pret,false);
});

test('un planning vide reste une sélection vide et ne devient pas toute la semaine', () => {
  const p = new URLSearchParams({rapport_source:'travaux',semaine:'2027-01-11T00:00',planning_debut:'2027-01-11T00:00',planning_fin:'2027-01-18T00:00',planning_ids:'',planning_cle:JSON.stringify(['2027-01-11T00:00','2027-01-18T00:00','tous',''])});
  assert.equal(lireContexteRapport(p).planning.pret,true);
  assert.equal(parametresContexteRapport(p).planning_ids,'');
});

test('les hypothèses ouvrent la composition et préservent les rubriques explicites', () => {
  const p = new URLSearchParams(destinationRapport(new URLSearchParams('a=2027-01-04T10:00'),{origine:'/parametres',sections:['hypotheses']}).search);
  assert.equal(p.get('rapport_source'),'parametres');
  assert.equal(p.get('sections'),'hypotheses');
});

test('un clic dans le schéma A prend la priorité sur un ancien rapport B', () => {
  const url = new URLSearchParams('a=2027-01-04T10:00&b=2027-01-11T10:00&rapport=b&sel=poste:Poste15&focus=JDB:Poste15:1&focus_sel=poste:Poste15&focus_cote=a');
  const p = new URLSearchParams(destinationRapport(url,{origine:'/comparaison'}).search);
  assert.equal(p.get('rapport'),'a');
  assert.equal(parametresContexteRapport(p).focus,'JDB:Poste15:1');
});

test('un ancien lien instant avec secondes conserve le planning réellement affiché', () => {
  const url = new URLSearchParams({instant:'2027-01-04T10:00:00Z',rapport_source:'travaux',planning_debut:'2027-01-04T00:00',planning_fin:'2027-01-11T00:00',planning_ids:'1',planning_cle:JSON.stringify(['2027-01-04T00:00','2027-01-11T00:00','tous',''])});
  assert.equal(lireContexteRapport(url).planning?.pret,true);
});

test('dans le composeur un choix de situation reste prioritaire sur le focus de départ', () => {
  const url = new URLSearchParams('a=2027-01-04T10:00&b=2027-01-11T10:00&rapport=a&sel=poste:Poste15&focus=JDB:Poste15:1&focus_sel=poste:Poste15&focus_cote=b');
  const p = new URLSearchParams(destinationRapport(url,{origine:'/rapports'}).search);
  assert.equal(p.get('rapport'),'a');
});

test('la date du document ne remplace pas la semaine du planning importé', () => {
  const url = new URLSearchParams({a:'2025-01-08T00:00',rapport_source:'travaux',planning_debut:'2024-12-30T00:00',planning_fin:'2025-01-06T00:00',planning_ids:'32,130',planning_cle:JSON.stringify(['2024-12-30T00:00','2025-01-06T00:00','tous',''])});
  assert.equal(lireContexteRapport(url).planning?.pret,true);
  assert.equal(parametresContexteRapport(url).planning_debut,'2024-12-30T00:00');
  assert.equal(parametresContexteRapport(url).planning_ids,'32,130');
});

test('un départ depuis Travaux fige sa semaine et refuse un ancien instantané', () => {
  const url = new URLSearchParams({a:'2025-01-08T00:00',planning_debut:'2024-12-30T00:00',planning_fin:'2025-01-06T00:00',planning_ids:'32,130',planning_cle:JSON.stringify(['2024-12-30T00:00','2025-01-06T00:00','tous',''])});
  const suivant = new URLSearchParams(destinationRapport(url,{origine:'/travaux'}).search);
  assert.equal(suivant.get('semaine'),'2025-01-06T00:00');
  assert.equal(lireContexteRapport(suivant).planning?.pret,false);
});

test('un nouvel export adapte un ancien modèle de présentation à la sélection courante', () => {
  for (const [modele,selection] of [['ligne','poste:Poste17'],['poste','ligne:Poste17-Poste19'],['comparaison','poste:Poste17']]) {
    const url = new URLSearchParams({a:'2025-01-01T00:00',support:'presentation',modele_presentation:modele,sel:selection,sections:'fiche_selection'});
    const suivant = new URLSearchParams(destinationRapport(url,{origine:'/'}).search);
    assert.equal(suivant.has('modele_presentation'),false);
    assert.equal(suivant.get('support'),'presentation');
    assert.equal(suivant.get('sections'),'fiche_selection');
  }
  const compatible = new URLSearchParams('a=2025-01-01T00:00&sel=poste:Poste17&modele_presentation=poste');
  assert.equal(new URLSearchParams(destinationRapport(compatible,{origine:'/'}).search).get('modele_presentation'),'poste');
});
