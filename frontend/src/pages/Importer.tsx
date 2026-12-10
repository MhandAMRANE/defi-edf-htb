// ÉCRAN 4 — Importer un programme de travaux (CSV ou Excel), en deux temps :
//   1. l'aperçu : l'API vérifie le fichier SANS rien enregistrer et dit ce qui va ou ne va pas ;
//   2. l'import : on enregistre les chantiers valides.
// En bas : les conflits du planning et le journal des imports.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  API,
  decaler,
  invaliderPeriode,
  get,
  lisible,
  maintenant,
  usePeriode,
} from "../api";

type LigneApercu = {
  numero: number;
  ligne: string;
  nom_reconnu: string | null;
  debut: string | null;
  fin: string | null;
  motif: string | null;
  statut: "ok" | "avertissement" | "erreur";
  messages: string[];
};
type Apercu = {
  fichier: string;
  nb_lignes: number;
  nb_ok: number;
  nb_avertissements: number;
  nb_erreurs: number;
  lignes: LigneApercu[];
};
type Conflit = {
  instant: string;
  score: number;
  niveau: string;
  message: string;
  chantiers_en_cause: { nom: string; motif: string }[];
};
type Import = {
  id: number;
  fichier: string;
  source: string;
  nb_lignes: number;
  nb_erreurs: number;
  importe_le: string;
};

const ICONES = { ok: "Valide", avertissement: "Avertissement", erreur: "Erreur" };

// Envoie le fichier à l'API (formulaire "multipart", comme un formulaire web avec pièce jointe)
async function envoyer(chemin: string, fichier: File) {
  const formulaire = new FormData();
  formulaire.append("fichier", fichier);
  const r = await fetch(`${API}${chemin}`, {
    method: "POST",
    body: formulaire,
  });
  const json = await r.json();
  if (!r.ok) throw new Error(json.detail ?? "Erreur de l'API");
  return json;
}

export default function Importer() {
  const [fichier, setFichier] = useState<File | null>(null);
  const [apercu, setApercu] = useState<Apercu | null>(null);
  const [survol, setSurvol] = useState(false); // vrai quand on glisse un fichier au-dessus de la zone
  const [remplacer, setRemplacer] = useState(false);
  const [message, setMessage] = useState("");
  const [erreur, setErreur] = useState("");
  const [conflits, setConflits] = useState<Conflit[]>([]);
  const [journal, setJournal] = useState<Import[]>([]);
  const [toutVoir, setToutVoir] = useState(false);

  // Conflits sur les 4 prochains mois + journal des imports (rechargés après chaque import)
  const periode = usePeriode();
  function rafraichir() {
    // toute la période du prévisionnel (EDF : mars à novembre 2027), sinon les 4 prochains mois
    const d = periode?.prevision?.debut.slice(0, 16) ?? maintenant();
    const f = periode?.prevision?.fin.slice(0, 16) ?? decaler(d, 24 * 120);
    get<Conflit[]>("/travaux/conflits", { debut: d, fin: f })
      .then(setConflits)
      .catch((e: Error) => setErreur(e.message));
    get<Import[]>("/imports")
      .then(setJournal)
      .catch((e: Error) => setErreur(e.message));
  }
  useEffect(rafraichir, [periode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Étape 1 : dès qu'on choisit un fichier, on demande l'aperçu
  async function choisir(f: File | undefined) {
    if (!f) return;
    setFichier(f);
    setApercu(null);
    setMessage("");
    setErreur("");
    try {
      setApercu(await envoyer("/travaux/apercu", f));
    } catch (e) {
      setErreur((e as Error).message);
    }
  }

  // Étape 2 : on enregistre
  async function importer() {
    if (!fichier) return;
    try {
      const r = await envoyer(
        `/travaux/importer?remplacer_planning=${remplacer}`,
        fichier,
      );
      setMessage(
        `${r.nb_importees} chantier(s) importé(s). Ils apparaissent maintenant dans la vue réseau.`,
      );
      setApercu(null);
      setFichier(null);
      invaliderPeriode();
      rafraichir();
    } catch (e) {
      setErreur((e as Error).message);
    }
  }

  const aImporter = apercu ? apercu.nb_ok + apercu.nb_avertissements : 0;

  return (
    <>
      {/* ---------- La zone de dépôt ---------- */}
      <label
        className={`depot ${survol ? "survol" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setSurvol(true);
        }} // preventDefault : sinon le navigateur ouvre le fichier
        onDragLeave={() => setSurvol(false)}
        onDrop={(e) => {
          e.preventDefault();
          setSurvol(false);
          choisir(e.dataTransfer.files[0]);
        }}
      >
        <input
          type="file"
          accept=".csv,.xlsx"
          hidden
          onChange={(e) => choisir(e.target.files?.[0])}
        />
        <strong>Déposez ici le programme de travaux</strong>
        <span>
          ou cliquez pour choisir un fichier (CSV ou Excel, colonnes : Ligne,
          Début, Fin, Type de travaux)
        </span>
        {fichier && <em>{fichier.name}</em>}
      </label>

      {erreur && <div className="erreur">{erreur}</div>}
      {message && <div className="alerte vert">{message}</div>}

      {/* ---------- L'aperçu ---------- */}
      {apercu && (
        <div className="carte-blanche">
          <h3>
            Aperçu de « {apercu.fichier} » : {apercu.nb_lignes} chantier(s)
          </h3>
          <div className="compteurs">
            <span>{apercu.nb_ok} valide(s)</span>
            <span>{apercu.nb_avertissements} avertissement(s)</span>
            <span>
              {apercu.nb_erreurs} erreur(s) (ne seront pas importées)
            </span>
          </div>
          <table>
            <thead>
              <tr>
                <th></th>
                <th>N°</th>
                <th>Ligne dans le fichier</th>
                <th>Ligne reconnue</th>
                <th>Début</th>
                <th>Fin</th>
                <th>Travaux</th>
                <th>Remarques</th>
              </tr>
            </thead>
            <tbody>
              {apercu.lignes.map((l) => (
                <tr key={l.numero} className={l.statut}>
                  <td>{ICONES[l.statut]}</td>
                  <td>{l.numero}</td>
                  <td>{l.ligne}</td>
                  <td>{l.nom_reconnu ?? "—"}</td>
                  <td>{lisible(l.debut)}</td>
                  <td>{lisible(l.fin)}</td>
                  <td>{l.motif ?? "—"}</td>
                  <td>{l.messages.join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="actions">
            <label>
              <input
                type="checkbox"
                checked={remplacer}
                onChange={(e) => setRemplacer(e.target.checked)}
              />
              Remplacer les travaux prévus qui n’ont pas encore commencé
            </label>
            <button
              className="bouton"
              disabled={aImporter === 0}
              onClick={importer}
            >
              Importer les {aImporter} chantier(s) valides
            </button>
          </div>
        </div>
      )}

      {/* ---------- Les conflits du planning ---------- */}
      <div className="carte-blanche">
        <h3>Moments où le planning fragilise le réseau (risque N-1)</h3>
        {conflits.length === 0 && <p>Aucun conflit détecté.</p>}
        <ul className="conflits">
          {/* les plus graves d'abord (score le plus bas), et seulement 5 sauf si on demande tout */}
          {[...conflits]
            .sort((a, b) => a.score - b.score)
            .slice(0, toutVoir ? undefined : 5)
            .map((c) => (
              <li key={c.instant}>
                <span className={`badge ${c.niveau}`}>{c.score}/100</span>
                <strong>{lisible(c.instant)}</strong> : {c.message}
                <div className="sous">
                  Chantiers en cause :{" "}
                  {c.chantiers_en_cause.map((x) => x.nom).join(", ")}
                </div>
                <Link to={`/?instant=${c.instant.slice(0, 16)}`}>
                  Voir sur la carte →
                </Link>
              </li>
            ))}
        </ul>
        {conflits.length > 5 && (
          <button onClick={() => setToutVoir(!toutVoir)}>
            {toutVoir
              ? "Afficher seulement les 5 plus graves"
              : `Tout afficher (${conflits.length})`}
          </button>
        )}
      </div>

      {/* ---------- Le journal des imports ---------- */}
      <div className="carte-blanche">
        <h3>Journal des imports</h3>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Fichier</th>
              <th>Type</th>
              <th>Lignes</th>
              <th>Erreurs</th>
            </tr>
          </thead>
          <tbody>
            {journal.map((j) => (
              <tr key={j.id}>
                <td>{lisible(j.importe_le)}</td>
                <td>{j.fichier}</td>
                <td>{j.source}</td>
                <td>{j.nb_lignes}</td>
                <td>{j.nb_erreurs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
