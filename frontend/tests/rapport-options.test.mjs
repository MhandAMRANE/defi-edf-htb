import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RUBRIQUES, MODELES_RAPPORT, lireRubriques, modifierRubriques, optionsExportRapport } from '../src/rapport-options.ts';

test('un nouveau rapport commence par une sélection essentielle explicite', () => {
  assert.deepEqual(lireRubriques(new URLSearchParams()), MODELES_RAPPORT[0].rubriques);
  assert.ok(lireRubriques(new URLSearchParams()).length < RUBRIQUES.length);
});

test('les choix suivent l’ordre du document et ignorent les doublons', () => {
  const url = new URLSearchParams('sections=schemas,carte,schemas,lignes');
  assert.deepEqual(lireRubriques(url), ['carte', 'lignes', 'schemas']);
});

test('tout décocher reste vide après rechargement et préserve les deux simulations', () => {
  const url = new URLSearchParams('a=2027-01-04T10:00&b=2027-01-05T10:00&fa=DJTR03&rapport=b');
  const suivant = modifierRubriques(url, []);
  assert.equal(suivant.get('sections'), '');
  assert.deepEqual(lireRubriques(suivant), []);
  for (const [cle, valeur] of url) assert.equal(suivant.get(cle), valeur);
  assert.equal(url.has('sections'), false);
});

test('aperçu HTML et téléchargement Word partagent exactement les rubriques cochées', () => {
  const selection = ['options', 'contraintes', 'carte'];
  assert.deepEqual(optionsExportRapport(selection, 'html'), { sections: 'carte,contraintes,options', format: 'html' });
  assert.deepEqual(optionsExportRapport(selection, 'docx'), { sections: 'carte,contraintes,options', format: 'docx' });
});

test('un lien contenant une rubrique obsolète conserve les choix reconnus', () => {
  assert.deepEqual(lireRubriques(new URLSearchParams('sections=inconnue,lignes')), ['lignes']);
  assert.deepEqual(lireRubriques(new URLSearchParams('sections=inconnue')), MODELES_RAPPORT[0].rubriques);
});

test('la composition propose les graphiques compatibles avec l’ouvrage sélectionné', async () => {
  const { rubriquesDisponibles } = await import('../src/rapport-options.ts');
  const poste = rubriquesDisponibles(new URLSearchParams('sel=poste:Poste15')).map(r => r.id);
  assert.ok(poste.includes('fiche_selection'));
  assert.ok(poste.includes('consommation_selection'));
  assert.equal(poste.includes('transit_selection'), false);
  const ligne = rubriquesDisponibles(new URLSearchParams('sel=ligne:Poste15-Poste23')).map(r => r.id);
  for(const id of ['fiche_selection','transit_selection','disponibilite_selection','historique_selection']) assert.ok(ligne.includes(id));
  assert.equal(ligne.includes('consommation_selection'), false);
});

test('un changement d’ouvrage écarte les anciennes rubriques incompatibles sans perdre les choix valides', () => {
  const url = new URLSearchParams('sel=ligne:Poste15-Poste23&sections=carte,fiche_selection,consommation_selection,transit_selection');
  assert.deepEqual(lireRubriques(url),['carte','fiche_selection','transit_selection']);
});

test('les choix contextuels passent dans chaque format d’export', () => {
  for(const format of ['html','docx']) assert.deepEqual(optionsExportRapport(['historique_selection','fiche_selection','carte'],format),{sections:'carte,fiche_selection,historique_selection',format});
});

test('le modèle schémas contient les trois éléments demandés et conserve le scénario B', () => {
  const modele = MODELES_RAPPORT.find(m => m.id === 'schemas_contraintes');
  assert.ok(modele, 'le modèle carte, contraintes et sous-schémas doit être proposé');
  assert.deepEqual(modele.rubriques, ['carte', 'contraintes', 'schemas']);
  const url = new URLSearchParams('a=2027-01-04T10:00&b=2027-03-01T08:00&rapport=b&fb=L:B&sel=poste:Poste15');
  const suivant = modifierRubriques(url, modele.rubriques);
  for (const [cle, valeur] of url) assert.equal(suivant.get(cle), valeur);
  assert.deepEqual(optionsExportRapport(lireRubriques(suivant), 'docx'), {sections:'carte,contraintes,schemas',format:'docx'});
});
