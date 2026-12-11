import type { Situation } from './api';

export function configurationLignes(situation: Pick<Situation, 'lignes' | 'donnees'>) {
  const lignes = [...new Map(situation.lignes.map((l,i) => [l.ouvrage || l.nom || String(i), l])).values()];
  const etats = lignes.map(l => l.etat);
  const connu = situation.donnees.couvert && etats.length > 0 && etats.every(e => ['en_service','degrade','panne','perte','consigne','consigne_fictif','travaux','ouverte','hors_service'].includes(e));
  const k = connu ? etats.filter(e => !['en_service','degrade'].includes(e)).length : null;
  return { k, notation: k === null ? 'Indéterminée' : k === 0 ? 'N' : `N−${k}`, total: lignes.length, pannes: etats.filter(e => ['panne','perte'].includes(e)).length, consignations: etats.filter(e => ['consigne','consigne_fictif','travaux'].includes(e)).length, suivante: k !== null && k < lignes.length ? `N−${k+1}` : null };
}
