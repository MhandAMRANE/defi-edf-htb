import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Selection, Situation } from "../api";
import { useNomsPostes } from "../composants/noms-postes";
import { filtrerOuvrages, repertorierOuvrages, resoudreOuvrage, type Proposition } from "./recherche-ouvrages";

type Props = { situation: Situation | null; erreur: string; onConsulter: (selection: Exclude<Selection, null>) => void };

export default function RechercheOuvrage({ situation, erreur, onConsulter }: Props) {
  const noms = useNomsPostes();
  const groupes = useMemo(() => repertorierOuvrages(situation, noms), [situation, noms]);
  const [type, setType] = useState("");
  const [saisie, setSaisie] = useState("");
  const [ouvert, setOuvert] = useState(false);
  const [choixClavier, setChoixClavier] = useState<string | null>(null);
  const id = useId();
  const liste = useRef<HTMLUListElement>(null);
  const groupe = groupes.find(g => g.type === type);
  const resultats = filtrerOuvrages(groupes, type, saisie);
  const indexActif = resultats.findIndex(o => o.selection.nom === choixClavier);
  const affiche = !!groupe && ouvert;
  const resultat = (affiche ? resultats[indexActif] : undefined) ?? resoudreOuvrage(resultats, saisie);

  useEffect(() => {
    if (affiche && indexActif >= 0) liste.current?.children[indexActif]?.scrollIntoView({ block: "nearest" });
  }, [affiche, indexActif]);

  function fermer() {
    setOuvert(false);
    setChoixClavier(null);
  }

  function consulter(ouvrage: Proposition) {
    fermer();
    setSaisie("");
    onConsulter(ouvrage.selection);
  }

  function naviguer(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      fermer();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOuvert(true);
      if (!resultats.length) return;
      const suivant = event.key === "ArrowDown" ? Math.min(indexActif + 1, resultats.length - 1)
        : indexActif < 0 ? resultats.length - 1 : Math.max(0, indexActif - 1);
      setChoixClavier(resultats[suivant].selection.nom);
    }
  }

  return <form className="network-search" role="search" aria-label="Recherche d’ouvrages"
    onSubmit={event => { event.preventDefault(); if (resultat) consulter(resultat); }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) fermer(); }}>
    <label className="network-search-type">
      <span>Type d’ouvrage</span>
      <select id="type-recherche-ouvrage" value={groupe?.type ?? ""} disabled={!groupes.length}
        onFocus={fermer} onChange={event => { setType(event.target.value); setSaisie(""); fermer(); }}>
        <option value="">Choisir un type</option>
        {groupes.map(g => <option key={g.type} value={g.type}>{g.libelle}</option>)}
      </select>
    </label>
    <div className="network-search-field">
      <label htmlFor="recherche-ouvrage">Rechercher un ouvrage</label>
      <input id="recherche-ouvrage" role="combobox" autoComplete="off" disabled={!groupe}
        placeholder={groupe ? "Nom, secteur ou référence…" : "Choisissez d’abord un type"}
        value={saisie} aria-autocomplete="list" aria-expanded={affiche}
        aria-controls={affiche ? id : undefined} aria-activedescendant={affiche && indexActif >= 0 ? `${id}-${indexActif}` : undefined}
        onFocus={() => setOuvert(true)} onClick={() => setOuvert(true)} onKeyDown={naviguer}
        onChange={event => { setSaisie(event.target.value); setChoixClavier(null); setOuvert(true); }} />
      {affiche && <div className="network-search-results">
        <ul ref={liste} id={id} role="listbox" aria-label="Ouvrages proposés">
          {resultats.map((o, index) => <li key={o.selection.nom} id={`${id}-${index}`} role="option"
            aria-selected={index === indexActif} onMouseDown={event => event.preventDefault()} onClick={() => consulter(o)}>
            <span>{o.libelle}</span>{o.selection.type === "equipement" && o.libelle !== o.selection.nom && <small>{o.selection.nom}</small>}
          </li>)}
        </ul>
        {!resultats.length && <p className="network-search-status" role="status">Aucun ouvrage de ce type ne correspond à la recherche.</p>}
      </div>}
      {!situation && <span className="network-search-status" role="status">{erreur ? "Recherche indisponible." : "Chargement des ouvrages…"}</span>}
      {situation && !groupes.length && <span className="network-search-status" role="status">Aucun ouvrage disponible.</span>}
    </div>
    <button className="network-search-submit" type="submit" disabled={!resultat}>Consulter</button>
  </form>;
}
