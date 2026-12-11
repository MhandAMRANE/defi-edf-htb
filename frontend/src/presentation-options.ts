import type {Scenario} from './api.ts';
import {lireContexteRapport, parametresContexteRapport} from './rapport-contexte.ts';
import {lireRubriques, type RubriqueRapport} from './rapport-options.ts';
import {lireScenarioUrl} from './scenario-url.ts';

export type ModelePresentation = 'reseau' | 'comparaison' | 'ligne' | 'poste';
export type DemandePresentation = {
  modele: ModelePresentation; sections: RubriqueRapport[]; cote: 'a' | 'b';
  a: Scenario | null; b: Scenario | null;
} & Record<string, unknown>;

const MODELES: {id:ModelePresentation; titre:string; description:string; rubriques:RubriqueRapport[]}[] = [
  {id:'reseau',titre:'Situation du réseau',description:'Synthèse, carte et points d’attention',rubriques:['synthese','carte','indispo','coupes','alertes']},
  {id:'comparaison',titre:'Comparaison A / B',description:'Indicateurs, cartes et évolutions entre deux situations',rubriques:['synthese','carte','indispo','lignes','alertes']},
  {id:'ligne',titre:'Étude d’une ligne',description:'Fiche, transit, disponibilité et historique',rubriques:['fiche_selection','transit_selection','disponibilite_selection','historique_selection','carte']},
  {id:'poste',titre:'Étude d’un poste',description:'Fiche, consommation, schéma et secours',rubriques:['fiche_selection','consommation_selection','schemas','chemins','options']},
];

export function changerSupport(url: URLSearchParams, support: 'rapport' | 'presentation') {
  const suivant = new URLSearchParams(url);
  suivant.set('support', support);
  return suivant;
}

export function modelesPresentation(url:URLSearchParams, defaut='') {
  const {selection}=lireContexteRapport(url);
  const a=lireScenarioUrl(url,'a',defaut), b=lireScenarioUrl(url,'b');
  return MODELES.map(modele=>{
    const raison=modele.id==='comparaison' && (!a.scenario || !b.scenario) ? 'Deux situations valides requises'
      :modele.id==='ligne' && selection?.type!=='ligne' ? 'Sélectionnez une ligne sur le réseau'
        :modele.id==='poste' && !['poste','equipement'].includes(selection?.type ?? '') ? 'Sélectionnez un poste sur le réseau' : '';
    return {...modele,disponible:!raison,raison};
  });
}

export function preparerPresentation(url:URLSearchParams, defaut=''): {requete:DemandePresentation|null; erreur:string} {
  const modeles=modelesPresentation(url,defaut);
  const {selection,origine}=lireContexteRapport(url);
  const propose=origine==='comparaison' && url.has('b') ? 'comparaison'
    :selection?.type==='ligne' ? 'ligne' :selection ? 'poste' : 'reseau';
  const id=url.get('modele_presentation') ?? propose;
  const modele=modeles.find(m=>m.id===id);
  if(!modele) return {requete:null,erreur:'Modèle de présentation inconnu.'};
  if(!modele.disponible) return {requete:null,erreur:modele.raison};
  const cote=url.get('rapport')==='b' && url.has('b') ? 'b':'a';
  const a=lireScenarioUrl(url,'a',defaut), b=lireScenarioUrl(url,'b');
  for(const [nom,scenario] of modele.id==='comparaison' ? [['A',a],['B',b]] as const : [[cote.toUpperCase(),cote==='a'?a:b]] as const) {
    if(!scenario.scenario) return {requete:null,erreur:`Situation ${nom} : ${scenario.erreur || 'date et heure requises.'}`};
  }
  return {requete:{modele:modele.id,sections:lireRubriques(url),cote,a:a.scenario,b:b.scenario,...parametresContexteRapport(url)},erreur:''};
}
