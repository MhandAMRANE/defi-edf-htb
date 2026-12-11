import type { Periode } from "../api";
import { instantDeConsultation, plageDeConsultation } from "../periodes-reseau";
import Icone from "./Icone";

const typesPeriode = [
  { type: "historique", titre: "Historique", icone: "historique" },
  { type: "prevision", titre: "Prévisionnel", icone: "travaux" },
] as const;

type Props = {
  periode: Periode | null;
  instant: string;
  onInstant: (instant: string) => void;
  compact?: boolean;
};

export default function PeriodesReseau({ periode, instant, onInstant, compact = false }: Props) {
  const cartes = typesPeriode.flatMap(type => {
    const bornes = periode?.[type.type];
    const plage = plageDeConsultation(bornes, instant);
    const cible = instantDeConsultation(bornes, type.type === "prevision" ? periode?.instant_conseille : null);
    return bornes && plage && cible ? [{ ...type, ...plage, debut: bornes.debut, cible }] : [];
  });
  // Comme la source de l’API, privilégier l’historique si les plages se recoupent.
  const active = cartes.find(carte => carte.active)?.type;

  return (
    <div className={`network-period-cards${compact ? " network-period-cards-compact" : ""}`} role="group" aria-label="Période de consultation">
      {cartes.map(carte => (
        <button key={carte.type} type="button" className="network-period-card"
          aria-pressed={carte.type === active} aria-description={carte.precision}
          title={carte.precision} onClick={() => onInstant(carte.cible)}>
          <Icone nom={carte.icone} />
          <span className="network-period-text"><strong>{carte.titre}</strong><small>{compact ? carte.debut.slice(0, 4) : carte.jours}</small></span>
        </button>
      ))}
      {!cartes.length && <span className="network-period-message" role="status">
        {periode ? "Aucune période disponible." : "Chargement des périodes…"}
      </span>}
    </div>
  );
}
