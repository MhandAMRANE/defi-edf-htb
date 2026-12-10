// Schéma unifilaire simplifié d'un poste : jeux de barres 90 kV (traits horizontaux), départs de lignes
// au-dessus avec leur disjoncteur (carré), transformateurs en dessous avec leur disjoncteur, et le couplage
// entre les deux jeux de barres. Chaque jeu de barres et chaque disjoncteur est cliquable pour le consigner.
import { C, type DetailPoste, type EtatOuvrage } from "../api";
import { ENTETE_POSTE, dispositionPoste } from "./geometrie-poste";
import { useNomsPostes } from "./noms-postes";

const COULEUR: Record<EtatOuvrage, string> = {
  en_service: C.encre, consigne: C.bleu, consigne_fictif: C.bleu, perte: C.rouge, ouverte: C.bleu, inconnu: C.gris, degrade: C.sarcelle, panne: C.rouge, hors_service: C.gris,
};
const TIRETS: Partial<Record<EtatOuvrage, string>> = { consigne: "6 4", consigne_fictif: "1.5 4", perte: "1.5 4", ouverte: "3 3", inconnu: "3 3" };

type Props = { schema: DetailPoste["schema"]; choisi: string | null; onOuvrage: (id: string) => void; integre?: boolean };

// Carré plein : fermé ; vide : ouvert ; gris pointillé : état inconnu.
function Disjoncteur({ id, etat, x, y, choisi, onOuvrage }: { id: string; etat: EtatOuvrage; x: number; y: number; choisi: string | null; onOuvrage: Props["onOuvrage"] }) {
  const noms = useNomsPostes();
  return (
    <g className="cliquable" role="button" tabIndex={0} aria-label={`Disjoncteur ${noms.texte(id)}`} onClick={() => onOuvrage(id)}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOuvrage(id); } }}>
      {choisi === id && <rect x={x - 12} y={y - 12} width={24} height={24} fill="none" stroke={C.encre} strokeOpacity={0.35} strokeWidth={4} rx={3} />}
      <rect x={x - 7} y={y - 7} width={14} height={14} rx={1.5} strokeWidth={2}
        stroke={COULEUR[etat]} strokeDasharray={etat === "inconnu" ? "2 2" : undefined} fill={etat === "en_service" ? COULEUR[etat] : "#fff"} />
    </g>
  );
}

export default function SchemaPoste({ schema, choisi, onOuvrage, integre = false }: Props) {
  const noms = useNomsPostes();
  const nbJdb = schema.jeux_de_barres.length;
  const { pas, gauche, largeur: L, hauteur: H, yJdb, yBas } = dispositionPoste(schema);

  if (nbJdb === 0) return <p className="discret">Aucun schéma de poste renseigné.</p>;

  return (
    <svg viewBox={`0 0 ${L} ${H}`} width={integre ? L : L * 1.15} height={integre ? H : undefined} className={integre ? "schema schema-integre" : "schema"} aria-label="Jeux de barres, disjoncteurs et transformateurs">
      {/* départs de lignes */}
      {schema.departs.map((d, i) => {
        const x = gauche + i * pas + pas / 2, y = yJdb(d.jeu_de_barres);
        const ville = noms.ville(d.vers);
        const circuit = d.ligne.match(/_([AB])$/)?.[1];
        const reference = [ville ? d.vers : null, circuit].filter(Boolean).join(" · ");
        const etatTrait: EtatOuvrage = d.etat_ligne === "en_service" ? "en_service" : d.etat_ligne;
        return (
          <g key={d.ligne}>
            <line x1={x} x2={x} y1={integre ? -ENTETE_POSTE : 14} y2={y} stroke={COULEUR[etatTrait]} strokeWidth={2} strokeDasharray={TIRETS[etatTrait]} />
            <circle cx={x} cy={y} r={3} fill={C.encre} />
            <g>
              <title>{`Vers ${noms.poste(d.vers)}${circuit ? ` · circuit ${circuit}` : ""}`}</title>
              <svg x={x - pas / 2 + 1} width={pas - 2} height={32} overflow="hidden" textAnchor="middle">
                <text x="50%" y={12} className="schema-texte schema-destination">{ville ?? d.vers}</text>
                {reference && <text x="50%" y={26} className="schema-petit schema-destination">{reference}</text>}
              </svg>
            </g>
            <Disjoncteur id={d.disjoncteur.id} etat={d.disjoncteur.etat} x={x} y={48} choisi={choisi} onOuvrage={onOuvrage} />
          </g>
        );
      })}

      {/* jeux de barres */}
      {schema.jeux_de_barres.map((j, k) => {
        const y = yJdb(j.id);
        return (
          <g key={j.id} className="cliquable" role="button" tabIndex={0} aria-label={noms.texte(j.libelle)} onClick={() => onOuvrage(j.id)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOuvrage(j.id); } }}>
            {choisi === j.id && <line x1={gauche - 6} x2={L - 14} y1={y} y2={y} stroke={C.encre} strokeOpacity={0.25} strokeWidth={12} />}
            <line x1={gauche} x2={L - 20} y1={y} y2={y} strokeWidth={5} strokeLinecap="round"
              stroke={j.etat !== "en_service" ? COULEUR[j.etat] : j.sous_tension ? C.encre : C.gris}
              strokeDasharray={TIRETS[j.etat] ?? (j.sous_tension ? undefined : "6 4")} />
            <text x={4} y={y + 4} className="schema-texte">JdB {k + 1}</text>
          </g>
        );
      })}

      {/* couplage entre les deux jeux de barres */}
      {schema.couplage && nbJdb === 2 && (
        <g>
          <line x1={gauche - 18} x2={gauche - 18} y1={yJdb(schema.jeux_de_barres[0].id)} y2={yBas}
            stroke={COULEUR[schema.couplage.etat]} strokeWidth={2} strokeDasharray={TIRETS[schema.couplage.etat]} />
          <line x1={gauche - 18} x2={gauche} y1={yJdb(schema.jeux_de_barres[0].id)} y2={yJdb(schema.jeux_de_barres[0].id)} stroke={C.encre} strokeWidth={2} />
          <line x1={gauche - 18} x2={gauche} y1={yBas} y2={yBas} stroke={C.encre} strokeWidth={2} />
          <Disjoncteur id={schema.couplage.id} etat={schema.couplage.etat} x={gauche - 18} y={(yJdb(schema.jeux_de_barres[0].id) + yBas) / 2} choisi={choisi} onOuvrage={onOuvrage} />
        </g>
      )}

      {/* transformateurs 90 kV / HTA */}
      {schema.transformateurs.map((t, i) => {
        const x = gauche + i * pas + pas / 2, y = yJdb(t.jeu_de_barres);
        const couleur = t.en_service ? C.encre : C.gris;
        return (
          <g key={t.id}>
            <line x1={x} x2={x} y1={y} y2={yBas + 58} stroke={couleur} strokeWidth={2} />
            <circle cx={x} cy={y} r={3} fill={C.encre} />
            <Disjoncteur id={t.disjoncteur.id} etat={t.disjoncteur.etat} x={x} y={yBas + 30} choisi={choisi} onOuvrage={onOuvrage} />
            <circle cx={x} cy={yBas + 66} r={9} fill="#fff" stroke={couleur} strokeWidth={2} />
            <circle cx={x} cy={yBas + 78} r={9} fill="none" stroke={couleur} strokeWidth={2} />
            <text x={x} y={yBas + 104} textAnchor="middle" className="schema-texte">TR{i + 1} · {t.puissance_mva} MVA</text>
            {t.en_service !== true && <text x={x} y={yBas + 116} textAnchor="middle" className="schema-petit">{t.en_service === null ? "état inconnu" : "hors service"}</text>}
          </g>
        );
      })}
    </svg>
  );
}
