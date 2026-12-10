import type { ReactNode } from "react";
import Icone from "./Icone";
import "../dossier-kpis.css";

type IndicateurProps = {
  titre: string;
  valeur: ReactNode;
  icone: string;
  couleur?: string;
  compact?: boolean;
};

export default function IndicateurDossier({ titre, valeur, icone, couleur, compact }: IndicateurProps) {
  return (
    <div className="dossier-kpi" data-compact={compact || undefined}>
      <dt><span className="dossier-kpi-icone"><Icone nom={icone} /></span>{titre}</dt>
      <dd style={couleur ? { color: couleur } : undefined}>{valeur}</dd>
    </div>
  );
}

type BlocProps = {
  titre: string;
  icone: string;
  children: ReactNode;
  className?: string;
};

export function BlocDossier({ titre, icone, children, className }: BlocProps) {
  return (
    <section className={className ? `dossier-bloc ${className}` : "dossier-bloc"}>
      <header className="dossier-bloc-entete"><Icone nom={icone} /><h3>{titre}</h3></header>
      <div className="dossier-bloc-contenu">{children}</div>
    </section>
  );
}
