// Les annotations d'une ligne ou d'un poste : la liste, et un formulaire pour en ajouter.
// Une annotation est une note libre (« isolateur fissuré à surveiller »), éventuellement limitée dans le temps.
// Sur une ligne, la case « dégradée » la signale dans un style à part sur la carte ; elle reste en service.
import { useState } from "react";
import { envoyer, lisible, rafraichir, type Annotation } from "../api";
import { EtiquetteEtat, RepereTexte } from "./ReperesMetier";

const AUTEUR = "htb-auteur"; // l'auteur est retenu dans le navigateur pour les notes suivantes

type Props = { ouvrage: string; annotations: Annotation[]; instant: string };

export default function Annotations({ ouvrage, annotations, instant }: Props) {
  const ligne = ouvrage.startsWith("L:");
  const [ouvert, setOuvert] = useState(false);
  const [texte, setTexte] = useState("");
  const [auteur, setAuteur] = useState(() => localStorage.getItem(AUTEUR) ?? "");
  const [degrade, setDegrade] = useState(false);
  const [debut, setDebut] = useState("");
  const [fin, setFin] = useState("");
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);

  async function ajouter(e: React.FormEvent) {
    e.preventDefault();
    setErreur("");
    setEnvoi(true);
    try {
      await envoyer("POST", "/annotations", { ouvrage, texte, auteur, degrade, debut: debut || null, fin: fin || null });
      localStorage.setItem(AUTEUR, auteur);
      setTexte(""); setDegrade(false); setDebut(""); setFin(""); setOuvert(false);
      rafraichir();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : String(err));
    } finally {
      setEnvoi(false);
    }
  }

  async function supprimer(a: Annotation) {
    if (!window.confirm(`Supprimer l'annotation « ${a.texte} » ?`)) return;
    try {
      await envoyer("DELETE", `/annotations/${a.id}`);
      rafraichir();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : String(err));
    }
  }

  const periode = (a: Annotation) => !a.debut && !a.fin ? "permanente"
    : `${a.debut ? `du ${lisible(a.debut)}` : "jusqu'"}${a.fin ? ` au ${lisible(a.fin)}` : " sans fin"}`;

  return (
    <div className="annotations">
      <h4>Annotations ({annotations.length})</h4>
      {annotations.length === 0 && <p className="discret">Aucune note sur cet ouvrage.</p>}
      <ul>
        {annotations.map((a) => (
          <li key={a.id ?? `cfg-${a.texte}`}>
            <RepereTexte nature="annotation" inactif={a.active === false}>
              {a.degrade && <EtiquetteEtat etat="degrade">Dégradée</EtiquetteEtat>} {a.texte}
            </RepereTexte>
            <div className="discret">
              {a.auteur}{a.cree_le && <> · le {lisible(a.cree_le)}</>} · {periode(a)}
              {a.active === false && " · ne s'applique pas à la date affichée"}
              {a.id !== null && <button className="lien" onClick={() => supprimer(a)} aria-label={`Supprimer l'annotation ${a.texte}`}>Supprimer</button>}
            </div>
          </li>
        ))}
      </ul>
      {!ouvert ? <button onClick={() => { setOuvert(true); setDebut(""); }}>+ Ajouter une note</button> : (
        <form className="formulaire-note" onSubmit={ajouter}>
          <label>Note<textarea required maxLength={1000} rows={2} value={texte} onChange={(e) => setTexte(e.target.value)}
            placeholder="Ex. : défaut d'isolement à surveiller, capacité réduite…" /></label>
          <label>Auteur<input required maxLength={100} value={auteur} onChange={(e) => setAuteur(e.target.value)} /></label>
          <div className="deux">
            <label>À partir du (facultatif)<input type="datetime-local" value={debut} onChange={(e) => setDebut(e.target.value)} /></label>
            <label>Jusqu'au (facultatif)<input type="datetime-local" value={fin} min={debut || undefined} onChange={(e) => setFin(e.target.value)} /></label>
          </div>
          <button type="button" className="lien" onClick={() => setDebut(instant)}>Commencer à la date affichée</button>
          {ligne && (
            <label className="case">
              <input type="checkbox" checked={degrade} onChange={(e) => setDegrade(e.target.checked)} />
              <span>Ligne <EtiquetteEtat etat="degrade">dégradée</EtiquetteEtat> (reste en service, signalée sur la carte)</span>
            </label>
          )}
          {erreur && <p className="erreur" role="alert">{erreur}</p>}
          <div className="actions-ouvrage">
            <button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</button>
            <button type="button" onClick={() => { setOuvert(false); setErreur(""); }}>Annuler</button>
          </div>
        </form>
      )}
      {!ouvert && erreur && <p className="erreur" role="alert">{erreur}</p>}
    </div>
  );
}
