import type { Situation } from '../api';
import { configurationLignes } from '../configuration-reseau';
import '../configuration-reseau.css';

export default function ConfigurationReseau({ situation }: { situation: Situation }) {
  const c = configurationLignes(situation);
  return <details className="configuration-reseau"><summary>Configuration des lignes <strong>{c.notation}</strong>{c.k !== null && <span> · {c.k} indisponible{c.k > 1 ? 's' : ''}</span>}</summary>
    <p><strong>N</strong> : toutes les lignes sont disponibles. <strong>N−k</strong> : k lignes sont indisponibles, sur {c.total} lignes du réseau.</p>
    {c.k === null ? <p>Les données ne permettent pas de compter toutes les lignes indisponibles.</p> : <p>{c.pannes} panne(s) ou perte(s) simulée(s), {c.consignations} consignation(s) ; les autres indisponibilités correspondent aux lignes ouvertes ou hors service.</p>}
    <p>Le contrôle de perte supplémentaire teste un ouvrage encore disponible. {c.suivante && <>Si une autre ligne tombe, la configuration passe à <strong>{c.suivante}</strong>. </>}Un disjoncteur ou un autre équipement peut affecter plusieurs lignes.</p>
  </details>;
}
