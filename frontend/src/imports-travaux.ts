export function erreurFichierTravaux(fichier: {name: string; size: number}): string {
  if (!/\.(csv|xlsx)$/i.test(fichier.name)) return 'Choisissez un fichier CSV ou XLSX.';
  if (fichier.size === 0) return 'Le fichier est vide. Complétez le modèle avant de le vérifier.';
  if (fichier.size > 20 * 1024 * 1024) return 'Le fichier dépasse la limite de 20 Mo.';
  return '';
}
export const MODELE_TRAVAUX_CSV = 'data:text/csv;charset=utf-8,' + encodeURIComponent('\ufeffligne;debut;fin;motif\r\n');
