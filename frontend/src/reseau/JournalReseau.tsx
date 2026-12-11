import { Activity, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { lisible, parametres, useChargement, type DetailLigne, type DetailPoste, type Scenario, type Selection } from "../api";
import Annotations from "../composants/Annotations";
import Constats from "../composants/Constats";
import type { Colonne } from "../composants/Details";
import "../network-journal.css";

type Onglet = "constats" | "annotations";
type Props = {
  colonnes: Colonne[];
  selection: Selection;
  titreSelection?: string;
  onComparerConstat: (regardee: Scenario, constat: Scenario) => void;
  actionsLaterales?: boolean;
  onEdition: () => void;
  demandeAnnotation?: { id: number; selection: string | null } | null;
};

// Le journal réunit les notes de situation et les notes de l'ouvrage sélectionné.
// En comparaison, chaque colonne garde sa date et ses propres annotations actives.
export default function JournalReseau({ colonnes, selection, titreSelection, onComparerConstat, onEdition, actionsLaterales = false, demandeAnnotation = null }: Props) {
  const id = useId();
  const [actif, setActif] = useState<Onglet>("constats");
  const [demandeLocale, setDemandeLocale] = useState(0);
  const derniereDemande = useRef(0);
  const selectionCle = selection ? `${selection.type}:${selection.nom}` : null;
  const posteParent = selection?.type === "equipement"
    ? colonnes.flatMap(c => c.situation?.equipements ?? []).find(e => e.id === selection.nom)?.poste ?? null
    : null;

  useEffect(() => {
    if (!actionsLaterales || !demandeAnnotation || demandeAnnotation.id === derniereDemande.current) return;
    derniereDemande.current = demandeAnnotation.id;
    setDemandeLocale(demandeAnnotation.id);
    setActif("annotations");
    const animation = requestAnimationFrame(() => {
      const panneau = document.getElementById(`${id}-annotations-panel`);
      panneau?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      if (!selection || (selection.type === "equipement" && !posteParent)) panneau?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(animation);
  }, [actionsLaterales, demandeAnnotation, id, selection, posteParent]);

  function parcourir(event: KeyboardEvent<HTMLDivElement>) {
    const ordre: Onglet[] = ["constats", "annotations"];
    const index = ordre.indexOf(actif);
    const destination = event.key === "ArrowRight" ? ordre[(index + 1) % ordre.length]
      : event.key === "ArrowLeft" ? ordre[(index - 1 + ordre.length) % ordre.length]
      : event.key === "Home" ? ordre[0] : event.key === "End" ? ordre[ordre.length - 1] : null;
    if (!destination) return;
    event.preventDefault();
    setActif(destination);
    document.getElementById(`${id}-${destination}-tab`)?.focus();
  }

  return <section className="network-journal" aria-label="Constats et annotations" data-network-journal>
    <h2 className="network-journal-title">Notes du réseau</h2>
    <div className="network-journal-tabs" role="tablist" aria-label="Type de notes" onKeyDown={parcourir}>
      {(["constats", "annotations"] as const).map(onglet => <button key={onglet} type="button" role="tab"
        id={`${id}-${onglet}-tab`} aria-controls={`${id}-${onglet}-panel`} aria-selected={actif === onglet}
        tabIndex={actif === onglet ? 0 : -1} onClick={() => setActif(onglet)}>
        {onglet === "constats" ? "Constats" : "Annotations"}
      </button>)}
    </div>
    <div id={`${id}-constats-panel`} role="tabpanel" aria-labelledby={`${id}-constats-tab`} tabIndex={0} hidden={actif !== "constats"}>
      {actif === "constats" && <div className={`network-journal-columns${colonnes.length > 1 ? " deux" : ""}`}>
        {colonnes.map(c => <section key={c.nom ?? "seul"} className="network-journal-column" aria-label={c.nom ? `Constats de la situation ${c.nom}` : "Constats de la situation"}>
          {c.nom && <h3><span className="lettre">{c.nom}</span> Situation du {lisible(c.scenario.instant)}</h3>}
          {c.erreur ? <p className="erreur" role="alert">{c.erreur}</p>
            : !c.situation ? <p className="discret" role="status">Chargement de la situation…</p>
            : !c.situation.signature ? <p className="discret">Date hors couverture : aucun constat ne peut être enregistré.</p>
            : <Constats scenario={c.scenario} situation={c.situation} onComparer={constat => onComparerConstat(c.scenario, constat)} afficherAjout={!actionsLaterales} onEdition={onEdition} />}
        </section>)}
      </div>}
    </div>
    <div id={`${id}-annotations-panel`} role="tabpanel" aria-labelledby={`${id}-annotations-tab`} tabIndex={0} hidden={actif !== "annotations"}>
      <Activity mode={actif === "annotations" ? "visible" : "hidden"}>
      {!selection ? <p className="network-journal-vide">Sélectionnez un poste ou une ligne sur la carte pour consulter ses annotations.</p>
        : selection.type === "equipement" && !posteParent ? <p className="network-journal-vide">{colonnes.some(c => !c.situation && !c.erreur) ? "Chargement du poste associé à cet équipement…" : "Aucun poste associé à cet équipement."}</p>
        : <div className={`network-journal-columns${colonnes.length > 1 ? " deux" : ""}`}>
          {colonnes.map(c => <JournalAnnotationsColonne key={`${c.nom ?? "seul"}:${selection.type}:${selection.nom}`} colonne={c}
            selection={selection} titreSelection={titreSelection} posteParent={posteParent}
            afficherAjout={!actionsLaterales} demandeOuverture={actionsLaterales && demandeAnnotation?.selection === selectionCle ? demandeLocale : 0}
            onDemandeTraitee={() => setDemandeLocale(0)} onEdition={onEdition} />)}
        </div>}
      </Activity>
    </div>
  </section>;
}

function JournalAnnotationsColonne({ colonne, selection, titreSelection, posteParent, afficherAjout, demandeOuverture, onDemandeTraitee, onEdition }: {
  colonne: Colonne; selection: Exclude<Selection, null>; titreSelection?: string; posteParent: string | null;
  afficherAjout: boolean; demandeOuverture: number; onDemandeTraitee: () => void; onEdition: () => void;
}) {
  const poste = selection.type === "poste" ? selection.nom : selection.type === "equipement" ? posteParent : null;
  const ligne = selection.type === "ligne" ? selection.nom : null;
  const detailPoste = useChargement<DetailPoste>("/detail/poste", poste ? { nom: poste, ...parametres(colonne.scenario) } : null);
  const detailLigne = useChargement<DetailLigne>("/detail/ligne", ligne ? { nom: ligne, ...parametres(colonne.scenario) } : null);
  const requete = poste ? detailPoste : detailLigne;
  const detail = poste ? detailPoste.donnees : detailLigne.donnees;
  const ouvrage = poste ? `P:${poste}` : detailLigne.donnees?.ouvrage ?? (ligne ? `L:${ligne}` : null);
  const contexte = selection.type === "equipement" ? `Poste parent ${poste}` : titreSelection ?? selection.nom;

  return <section className="network-journal-column" aria-label={colonne.nom ? `Annotations de la situation ${colonne.nom}` : "Annotations de l’ouvrage"}>
    {colonne.nom && <h3><span className="lettre">{colonne.nom}</span> Situation du {lisible(colonne.scenario.instant)}</h3>}
    <p className="network-journal-context">{contexte}</p>
    {ouvrage && <Annotations key={ouvrage} ouvrage={ouvrage} annotations={detail?.annotations ?? []} instant={colonne.scenario.instant}
      chargement={requete.chargement} erreurChargement={colonne.erreur || requete.erreur}
      afficherAjout={afficherAjout} demandeOuverture={demandeOuverture} onDemandeTraitee={onDemandeTraitee} onEdition={onEdition} />}
  </section>;
}
