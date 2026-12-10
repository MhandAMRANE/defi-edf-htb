import type { ReactNode } from "react";
import { LIBELLE_ETAT, type EtatOuvrage, type PosteSituation } from "../api";
import "../reperes-metier.css";

/** Le texte reste explicite, y compris pour un état absent ou non reconnu. */
export function EtiquetteEtat({ etat, children }: { etat?: string | null; children?: ReactNode }) {
  const valeur = etat === "travaux" ? "consigne" : etat;
  const libelle = valeur && Object.hasOwn(LIBELLE_ETAT, valeur) ? LIBELLE_ETAT[valeur as EtatOuvrage] : valeur || "Absent";
  return <span className="repere-etat" data-etat={valeur || "absent"}>{children ?? libelle}</span>;
}

export function EtiquettePoste({ statut, menace }: { statut?: PosteSituation["statut"] | null; menace?: boolean }) {
  const valeur = !statut || statut === "inconnu" ? "inconnu" : statut === "sans_alimentation" ? "sans_alimentation" : menace ? "menace" : "alimente";
  const libelles = {
    inconnu: "Alimentation inconnue",
    sans_alimentation: "Sans alimentation",
    menace: "Alimenté, exposé à une perte supplémentaire",
    alimente: "Alimenté",
  };
  return <span className="repere-etat" data-etat={valeur}>{libelles[valeur]}</span>;
}

/** Un motif décrit une cause ; une annotation reste une note, sans niveau d'alarme inventé. */
export function RepereTexte({ nature, children, inactif }: {
  nature: "motif" | "annotation"; children: ReactNode; inactif?: boolean;
}) {
  return <span className="repere-texte" data-nature={nature} data-inactif={inactif || undefined}>
    <span className="repere-texte-libelle">{nature === "motif" ? "Motif" : "Annotation"}{inactif && " · hors période"}</span>
    <span className="repere-texte-contenu">{children}</span>
  </span>;
}
