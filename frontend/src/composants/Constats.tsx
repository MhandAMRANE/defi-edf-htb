// Constats de réunion. Sous la synthèse de la carte :
//   - si un constat existe déjà pour CETTE situation (même ensemble d'ouvrages indisponibles, à cette date ou à
//     une autre), un bandeau le signale, avec « Lire » et « Comparer avec la date du constat » ;
//   - un bouton pour enregistrer le constat de la réunion sur la situation affichée (texte et/ou compte rendu joint).
import { useState } from "react";
import { API, envoyerFormulaire, lisible, parametres, rafraichir, scenarioDuConstat, useConstats, type Constat, type Scenario, type Situation } from "../api";

const AUTEUR = "htb-auteur";

type Props = {
  scenario: Scenario; situation: Situation;
  onComparer?: (s: Scenario) => void;   // ouvre la comparaison : date regardée / date du constat
};

export default function Constats({ scenario, situation, onComparer }: Props) {
  const tous = useConstats();
  const [ouvert, setOuvert] = useState(false);
  const [lu, setLu] = useState<number | null>(null);
  if (!situation.signature) return null;   // date hors couverture : situation inconnue
  const memes = tous.filter((c) => c.signature === situation.signature);
  const ici = (c: Constat) => c.scenario.instant.slice(0, 16) === scenario.instant;

  return (
    <div className="constats">
      {memes.length > 0 && (
        <div className="constat-bandeau" role="status">
          <strong>{memes.length > 1 ? `${memes.length} constats de réunion existent` : "Un constat de réunion existe"} pour cette situation</strong>
          <span className="discret"> (mêmes ouvrages indisponibles{memes.some((c) => !ici(c)) ? ", à une autre date" : ""})</span>
          <ul>
            {memes.slice(0, 3).map((c) => (
              <li key={c.id}>
                <b>{c.titre}</b> — {c.reunion ? `réunion du ${new Date(c.reunion).toLocaleDateString("fr-FR")}` : `enregistré le ${lisible(c.cree_le)}`}, {c.auteur}
                {" · "}situation du {lisible(c.instant)}
                <span className="constat-actions">
                  <button className="lien" onClick={() => setLu(lu === c.id ? null : c.id)}>{lu === c.id ? "Masquer" : "Voir le constat"}</button>
                  {onComparer && !ici(c) && <button onClick={() => onComparer(scenarioDuConstat(c))}>Comparer avec le {lisible(c.instant)}</button>}
                </span>
                {lu === c.id && <FicheConstat c={c} />}
              </li>
            ))}
          </ul>
          {memes.length > 3 && <p className="discret">et {memes.length - 3} autre(s).</p>}
        </div>
      )}
      {ouvert ? <Formulaire scenario={scenario} onFin={() => setOuvert(false)} />
        : <button className="bouton-constat" onClick={() => setOuvert(true)}>+ Enregistrer un constat de réunion sur cette situation</button>}
    </div>
  );
}

// Un constat : le lire, l'enregistrer sur son ordinateur, le modifier, le supprimer ;
// et, depuis la barre du temps, aller à sa date ou la comparer avec la date regardée.
export function FicheConstat({ c, onVoir, onComparer, regardee }: {
  c: Constat; onVoir?: () => void; onComparer?: () => void; regardee?: string;
}) {
  const [modif, setModif] = useState(false);
  const [erreur, setErreur] = useState("");
  async function supprimer() {
    if (!window.confirm(`Supprimer le constat « ${c.titre} » ? Cette action est définitive.`)) return;
    const r = await fetch(`${API}/constats/${c.id}`, { method: "DELETE" });
    if (!r.ok) setErreur("Suppression refusée");
    rafraichir();
  }
  if (modif) return <Formulaire constat={c} onFin={() => setModif(false)} />;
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
        <button onClick={() => setModif(true)}>Modifier</button>
        <button className="lien discret" onClick={supprimer}>Supprimer</button>
      </div>
      {erreur && <div className="erreur" role="alert">{erreur}</div>}
    </div>
  );
}

// Nouveau constat (scenario) ou modification d'un constat existant (constat)
function Formulaire({ scenario, constat, onFin }: { scenario?: Scenario; constat?: Constat; onFin: () => void }) {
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
      <strong>{constat ? `Modifier le constat « ${constat.titre} »` : `Constat de réunion sur la situation du ${lisible(scenario!.instant)}`}</strong>
      {!constat && <p className="discret">Il sera retrouvé à toute autre date qui présente les mêmes ouvrages indisponibles (repère sur la barre du temps).</p>}
      <label>Titre <input required maxLength={200} value={titre} onChange={(e) => setTitre(e.target.value)} placeholder="Ex. : consignation de la ligne … acceptée sous conditions" /></label>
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
      <div className="constat-boutons">
        <button type="submit" disabled={envoi || (!texte.trim() && !fichier && !(constat?.fichier_nom && !retirer))}>{envoi ? "Enregistrement…" : constat ? "Enregistrer les modifications" : "Enregistrer le constat"}</button>
        <button type="button" className="lien" onClick={onFin}>Annuler</button>
      </div>
    </form>
  );
}
