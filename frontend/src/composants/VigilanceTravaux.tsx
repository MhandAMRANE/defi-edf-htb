import { useState } from 'react';
import Icone from './Icone';
import { Link } from 'react-router-dom';
import { lisible, rafraichir, useChargement } from '../api';

type Conflit = { instant: string; score: number; niveau: string; message: string; chantiers_en_cause: { nom: string; motif: string }[] };
type Controle = { couverture: 'complete' | 'partielle' | 'absente'; instants_evalues: number; non_evalue: { debut: string; fin: string }[]; conflits: Conflit[] };
export default function VigilanceTravaux({ actif, debut, fin, lienCarte, nomLigne, filtresActifs = false }: { actif: boolean; debut: string | null; fin: string | null; lienCarte: (e: {instant: string; nom?: string}) => string; nomLigne: (nom: string) => string; filtresActifs?: boolean }) {
  const [developpee, setDeveloppee] = useState(false);
  const controle = useChargement<Controle>('/travaux/controle', actif && debut && fin ? {debut,fin} : null);
  const d = controle.donnees;
  const conflits = d?.conflits ?? [];
  return <section className={`wr-conflict${d && !conflits.length && d.couverture === 'complete' ? ' wr-vigilance-sans-alerte' : ''}`} aria-label="Vigilance du planning"><h2>Vigilance du réseau</h2>
    <p>Contrôle du réseau de référence sur la semaine entière{filtresActifs ? ', indépendamment des filtres de la liste' : ''}. Les simulations A/B ne sont pas incluses.</p>
    {controle.chargement && <p role="status">Analyse du planning…</p>}
    {controle.erreur && <p className="erreur" role="alert">{controle.erreur} <button type="button" onClick={rafraichir}>Réessayer l’analyse</button></p>}
    {d && <>
      {d.couverture !== 'complete' && <p className="wr-coverage" role="status">{d.couverture === 'absente' ? 'Semaine hors couverture : aucune conclusion possible sur la vigilance.' : 'Semaine partiellement couverte : les périodes sans données ne sont pas évaluées.'}</p>}
      {d.non_evalue.length > 0 && <details><summary>Plages non évaluées ({d.non_evalue.length})</summary><ul>{d.non_evalue.map(p=><li key={p.debut}>{lisible(p.debut)} — {lisible(p.fin)}</li>)}</ul></details>}
      {conflits.length > 0 ? <><p>{conflits.length} situation(s) à examiner pendant des travaux.</p><ul>{conflits.slice(0, developpee ? undefined : 5).map(c=><li key={c.instant}>
        <span className={`badge ${c.niveau}`} title="Score de robustesse topologique">{c.score}/100</span>{' '}<Link to={lienCarte({instant:c.instant})}>{lisible(c.instant)}</Link> · {c.message}
        {!!c.chantiers_en_cause.length && <div className="wr-conflict-causes">Travaux présents à cet instant : {c.chantiers_en_cause.map((x,i)=><span key={x.nom}>{i>0 && ', '}<Link to={lienCarte({instant:c.instant,nom:x.nom})}>{nomLigne(x.nom)}</Link></span>)}</div>}
      </li>)}</ul>{conflits.length>5 && <button className="lien" type="button" onClick={()=>setDeveloppee(!developpee)}>{developpee ? 'Afficher les 5 premiers contrôles' : `Afficher les ${conflits.length} contrôles`}</button>}</> : d.couverture !== 'absente' && <p>Aucune vigilance détectée pendant des travaux sur les dates évaluées.</p>}
      <details className="wr-vigilance-aide"><summary className="aide-icone" aria-label="Comprendre le contrôle et le score" title="Aide : contrôle du planning et score"><Icone nom="aide" /></summary><p>N−k désigne k lignes indisponibles. Le contrôle teste la perte d’un ouvrage supplémentaire à partir de chaque état du planning.</p><p>Robustesse topologique : 100 = aucune coupure ni exposition détectée ; 75 = postes exposés à une perte supplémentaire ; 0 = au moins un poste déjà isolé. Le contrôle inclut les fragilités structurelles déjà présentes sans travaux. Sur la carte, « Exposés en plus » compte les expositions ajoutées par la situation. Ce contrôle ne vérifie pas les surcharges électriques.</p><p>{d.instants_evalues} état(s) évalué(s), aux changements du programme. La liste des travaux présents ne démontre pas à elle seule quel chantier provoque le problème.</p></details>
    </>}
  </section>;
}
