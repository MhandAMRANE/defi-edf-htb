// Constats de réunion, réunis avec les annotations dans le journal du dossier :
//   - si un constat existe déjà pour CETTE situation (même ensemble d'ouvrages indisponibles, à cette date ou à
//     une autre), un bandeau le signale, avec « Lire » et « Comparer avec la date du constat » ;
//   - un bouton pour enregistrer le constat de la réunion sur la situation affichée (texte et/ou compte rendu joint).
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icone from "./Icone";
import { API, envoyerFormulaire, lisible, parametres, rafraichir, scenarioDuConstat, useConstats, type Constat, type Scenario, type Situation } from "../api";
import "../constats-dialogue.css";

const AUTEUR = "htb-auteur";

type Props = {
  scenario: Scenario; situation: Situation;
  onComparer?: (s: Scenario) => void;   // ouvre la comparaison : date regardée / date du constat
  onEdition?: () => void;
  afficherAjout?: boolean;
};

export default function Constats({ scenario, situation, onComparer, onEdition, afficherAjout = true }: Props) {
  const { constats: tous, erreur: erreurConstats, chargement } = useConstats();
  const [ouvert, setOuvert] = useState(false);
  const [lu, setLu] = useState<number | null>(null);
  if (!situation.signature) return null;   // date hors couverture : situation inconnue
  const memes = tous.filter((c) => c.signature === situation.signature);
  const ici = (c: Constat) => c.scenario.instant.slice(0, 16) === scenario.instant;

  return (
    <div className="constats">
      {erreurConstats && <p className="erreur" role="alert">Constats : {erreurConstats}</p>}
      {chargement && <p className="discret" role="status">Chargement des constats…</p>}
      {!chargement && !erreurConstats && memes.length === 0 && <p className="discret">Aucun constat enregistré pour cette situation.</p>}
      {memes.length > 0 && (
        <details className="constat-bandeau">
          <summary><Icone nom="annotations" /><strong>{memes.length} constat{memes.length > 1 ? "s" : ""} de réunion</strong><span>Situation déjà analysée</span></summary>
          <ul>
            {memes.slice(0, 3).map((c) => (
              <li key={c.id}>
                <b>{c.titre}</b> — {c.reunion ? `réunion du ${new Date(c.reunion).toLocaleDateString("fr-FR")}` : `enregistré le ${lisible(c.cree_le)}`}, {c.auteur}
                {" · "}situation du {lisible(c.instant)}
                <span className="constat-actions">
                  <button className="lien" onClick={() => setLu(lu === c.id ? null : c.id)}>{lu === c.id ? "Masquer" : "Voir le constat"}</button>
                  {onComparer && !ici(c) && <button onClick={() => onComparer(scenarioDuConstat(c))}>Comparer avec le {lisible(c.instant)}</button>}
                </span>
                {lu === c.id && <FicheConstat c={c} onEdition={onEdition} />}
              </li>
            ))}
          </ul>
          {memes.length > 3 && <p className="discret">et {memes.length - 3} autre(s).</p>}
        </details>
      )}
      {afficherAjout && <button className="bouton-constat" aria-label="Enregistrer un constat de réunion sur cette situation" onClick={() => { onEdition?.(); setOuvert(true); }}><Icone nom="annotations" />Enregistrer un constat</button>}
      {ouvert && <DialogueConstat scenario={scenario} onFin={() => setOuvert(false)} />}
    </div>
  );
}

// Un constat : le lire, l'enregistrer sur son ordinateur, le modifier, le supprimer ;
// et, depuis la barre du temps, aller à sa date ou la comparer avec la date regardée.
export function FicheConstat({ c, onVoir, onComparer, regardee, onEdition }: {
  c: Constat; onVoir?: () => void; onComparer?: () => void; regardee?: string; onEdition?: () => void;
}) {
  const [modif, setModif] = useState(false);
  const [erreur, setErreur] = useState("");
  async function supprimer() {
    onEdition?.();
    if (!window.confirm(`Supprimer le constat « ${c.titre} » ? Cette action est définitive.`)) return;
    const r = await fetch(`${API}/constats/${c.id}`, { method: "DELETE" });
    if (!r.ok) setErreur("Suppression refusée");
    rafraichir();
  }
  return (
    <div className="constat-fiche">
      <div className="constat-meta">
        {c.reunion ? `Réunion du ${new Date(c.reunion).toLocaleDateString("fr-FR")}` : `Enregistré le ${lisible(c.cree_le)}`} · {c.auteur} · situation du {lisible(c.instant)}
      </div>
      {c.texte ? <div className="constat-texte">{c.texte}</div> : <p className="discret">Pas de texte : voir le compte rendu joint.</p>}
      {c.fichier_nom && (
        <p className="constat-joint">Compte rendu joint : <a href={`${API}/constats/${c.id}/fichier`}>{c.fichier_nom}</a> ({Math.max(1, Math.round((c.fichier_octets ?? 0) / 1024))} Ko)</p>
      )}
      <div className="constat-boutons">
        {onVoir && <button onClick={onVoir}>Visualiser cette date</button>}
        {onComparer && <button onClick={onComparer}>Comparer avec le {regardee ? lisible(regardee) : "date regardée"}</button>}
        <a className="bouton" href={`${API}/constats/${c.id}/export`}>Enregistrer sur l'ordinateur</a>
        <button onClick={() => { onEdition?.(); setModif(true); }}>Modifier</button>
        <button className="lien discret" onClick={supprimer}>Supprimer</button>
      </div>
      {erreur && <div className="erreur" role="alert">{erreur}</div>}
      {modif && <DialogueConstat constat={c} onFin={() => setModif(false)} />}
    </div>
  );
}

type EditionConstat = { scenario?: Scenario; constat?: Constat; onFin: () => void };

export function DialogueConstat(props: EditionConstat) {
  const dialogue = useRef<HTMLDialogElement>(null);
  const titreId = useId();
  const [edition] = useState(() => ({ scenario: props.scenario, constat: props.constat }));

  useEffect(() => {
    const element = dialogue.current!;
    const origine = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const corps = document.body;
    const defilement = corps.style.overflow;
    const marge = corps.style.paddingRight;
    const largeurBarre = window.innerWidth - document.documentElement.clientWidth;
    const margeCalculee = Number.parseFloat(window.getComputedStyle(corps).paddingRight) || 0;
    corps.style.overflow = "hidden";
    if (largeurBarre > 0) corps.style.paddingRight = `${margeCalculee + largeurBarre}px`;
    element.showModal();
    element.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    return () => {
      element.close();
      corps.style.overflow = defilement;
      corps.style.paddingRight = marge;
      if (origine?.isConnected) origine.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <dialog ref={dialogue} className="constat-dialogue" aria-labelledby={titreId}
      onCancel={event => { event.preventDefault(); props.onFin(); }}>
      <Formulaire {...edition} onFin={props.onFin} titreId={titreId} />
    </dialog>,
    document.body,
  );
}

// Nouveau constat (scenario) ou modification d'un constat existant (constat)
function Formulaire({ scenario, constat, onFin, titreId }: EditionConstat & { titreId: string }) {
  const [titre, setTitre] = useState(constat?.titre ?? "");
  const [texte, setTexte] = useState(constat?.texte ?? "");
  const [auteur, setAuteur] = useState(() => constat?.auteur ?? localStorage.getItem(AUTEUR) ?? "");
  const [reunion, setReunion] = useState(() => constat ? constat.reunion ?? "" : new Date().toISOString().slice(0, 10));
  const [fichier, setFichier] = useState<File | null>(null);
  const [retirer, setRetirer] = useState(false);
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    setErreur("");
    setEnvoi(true);
    const f = new FormData();
    if (scenario && !constat) for (const [k, v] of Object.entries(parametres(scenario))) f.append(k, v);
    f.append("titre", titre); f.append("texte", texte); f.append("auteur", auteur);
    if (reunion) f.append("reunion", reunion);
    if (fichier) f.append("fichier", fichier);
    if (retirer) f.append("retirer_fichier", "true");
    try {
      await envoyerFormulaire(constat ? `/constats/${constat.id}` : "/constats", f, constat ? "PUT" : "POST");
      localStorage.setItem(AUTEUR, auteur);
      rafraichir();
      onFin();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : String(err));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <form className="constat-formulaire" onSubmit={enregistrer}>
      <header className="constat-dialogue-entete"><div><h2 id={titreId}>{constat ? "Modifier le constat" : "Nouveau constat"}</h2><p>Situation du {lisible(constat?.instant ?? scenario!.instant)}</p></div><button type="button" className="constat-dialogue-fermer" onClick={onFin} aria-label="Fermer le formulaire de constat"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></header>
      <div className="constat-dialogue-contenu">
      <label>Titre <input required maxLength={200} value={titre} onChange={(e) => setTitre(e.target.value)} /></label>
      <label>Ce qui a été dit / décidé <textarea rows={4} maxLength={20000} value={texte} onChange={(e) => setTexte(e.target.value)} /></label>
      <div className="constat-ligne">
        <label>Auteur <input required maxLength={100} value={auteur} onChange={(e) => setAuteur(e.target.value)} /></label>
        <label>Date de la réunion <input type="date" value={reunion} onChange={(e) => setReunion(e.target.value)} /></label>
      </div>
      <label>{constat?.fichier_nom ? `Remplacer le compte rendu joint (${constat.fichier_nom})` : "Compte rendu joint (facultatif : PDF, Word, OpenDocument, texte ; 10 Mo au plus)"}
        <input type="file" accept=".pdf,.docx,.odt,.txt,.md" onChange={(e) => setFichier(e.target.files?.[0] ?? null)} /></label>
      {constat?.fichier_nom && !fichier && (
        <label className="constat-case"><input type="checkbox" checked={retirer} onChange={(e) => setRetirer(e.target.checked)} /> Retirer le compte rendu joint</label>
      )}
      {erreur && <div className="erreur" role="alert">{erreur}</div>}
      </div>
      <footer className="constat-boutons">
        <button type="submit" disabled={envoi || (!texte.trim() && !fichier && !(constat?.fichier_nom && !retirer))}>{envoi ? "Enregistrement…" : constat ? "Enregistrer les modifications" : "Enregistrer le constat"}</button>
        <button type="button" className="lien" onClick={onFin}>Annuler</button>
      </footer>
    </form>
  );
}
