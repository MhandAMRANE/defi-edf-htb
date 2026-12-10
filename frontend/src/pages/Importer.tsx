// ÉCRAN 4 — Importer un programme de travaux (CSV ou Excel), en deux temps :
//   1. l'aperçu : l'API vérifie le fichier SANS rien enregistrer et dit ce qui va ou ne va pas ;
//   2. l'import : on enregistre les chantiers valides.
// En bas : les conflits du planning et le journal des imports.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useNomsPostes } from "../composants/noms-postes";
import {
  API,
  decaler,
  invaliderPeriode,
  erreurAPI,
  rafraichir as rafraichirDonnees,
  useChargement,
  lisible,
  maintenant,
  usePeriodeEtat,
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
type ResultatImport = Apercu & { import_id: number; nb_importees: number; nb_doublons?: number };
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
async function envoyer(chemin: string, fichier: File, signal?: AbortSignal) {
  const formulaire = new FormData();
  formulaire.append("fichier", fichier);
  const r = await fetch(`${API}${chemin}`, {
    method: "POST",
    body: formulaire,
    signal,
  });
  if (!r.ok) throw new Error(await erreurAPI(r));
  return r.json();
}

export default function Importer({ actif = true }: { actif?: boolean }) {
  const noms = useNomsPostes();
  const [fichier, setFichier] = useState<File | null>(null);
  const [apercu, setApercu] = useState<Apercu | null>(null);
  const [resultatImport, setResultatImport] = useState<ResultatImport | null>(null);
  const champFichier = useRef<HTMLInputElement>(null);
  const [survol, setSurvol] = useState(false); // vrai quand on glisse un fichier au-dessus de la zone
  const [remplacer, setRemplacer] = useState(false);
  const [message, setMessage] = useState("");
  const [erreur, setErreur] = useState("");
  const [lecture, setLecture] = useState(false);
  const [enregistrement, setEnregistrement] = useState(false);
  const lectureCourante = useRef<AbortController | null>(null);
  const importEnCours = useRef(false);
  const [toutVoir, setToutVoir] = useState(false);

  // Les hooks annulent les lectures devenues obsolètes et se rafraîchissent après import.
  const { periode, erreur: erreurPeriode } = usePeriodeEtat();
  const d = periode?.prevision?.debut.slice(0, 16) ?? maintenant();
  const f = periode?.prevision?.fin.slice(0, 16) ?? decaler(d, 24 * 120);
  const controle = useChargement<Conflit[]>("/travaux/conflits", actif && periode ? { debut: d, fin: f } : null);
  const imports = useChargement<Import[]>("/imports", actif ? {} : null);
  const conflits = controle.donnees ?? [];
  const journal = imports.donnees ?? [];
  useEffect(() => () => lectureCourante.current?.abort(), []);

  // Étape 1 : dès qu'on choisit un fichier, on demande l'aperçu
  async function choisir(f: File | undefined) {
    if (!f || importEnCours.current) return;
    lectureCourante.current?.abort();
    const controleur = new AbortController();
    lectureCourante.current = controleur;
    setLecture(true);
    setFichier(f);
    setApercu(null);
    setResultatImport(null);
    setMessage("");
    setErreur("");
    try {
      const resultat = await envoyer("/travaux/apercu", f, controleur.signal);
      if (!controleur.signal.aborted) setApercu(resultat);
    } catch (e) {
      if (!controleur.signal.aborted) setErreur((e as Error).message);
    } finally {
      if (!controleur.signal.aborted) setLecture(false);
    }
  }

  // Étape 2 : on enregistre
  async function importer() {
    if (!fichier || !apercu || importEnCours.current || lecture) return;
    importEnCours.current = true;
    setEnregistrement(true);
    setErreur("");
    try {
      const r: ResultatImport = await envoyer(
        `/travaux/importer?remplacer_planning=${remplacer}`,
        fichier,
      );
      const doublons = r.nb_doublons ? ` ${r.nb_doublons} doublon(s) déjà présent(s).` : "";
      const rejets = r.nb_erreurs ? ` ${r.nb_erreurs} ligne(s) rejetée(s), à corriger dans le fichier.` : "";
      setMessage(`${r.nb_importees} chantier(s) importé(s).${doublons}${rejets}`);
      setResultatImport(r);
      setApercu(null);
      setFichier(null);
      invaliderPeriode();
      rafraichirDonnees();
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      importEnCours.current = false;
      setEnregistrement(false);
    }
  }

  const aImporter = apercu ? apercu.nb_ok + apercu.nb_avertissements : 0;
  const rapport = apercu ?? resultatImport;

  return (
    <>
      {/* ---------- La zone de dépôt ---------- */}
      <label
        className={`depot ${survol ? "survol" : ""}`}
        role="button"
        aria-disabled={enregistrement}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (!enregistrement) champFichier.current?.click();
          }
        }}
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
          ref={champFichier}
          type="file"
          aria-label="Programme de travaux CSV ou Excel"
          accept=".csv,.xlsx"
          disabled={enregistrement}
          hidden
          onChange={(e) => {
            choisir(e.target.files?.[0]);
            e.currentTarget.value = "";
          }}
        />
        <strong>Déposez ici le programme de travaux</strong>
        <span>
          ou cliquez pour choisir un fichier (CSV ou Excel, colonnes : Ligne,
          Début, Fin, Type de travaux)
        </span>
        {fichier && <em>{fichier.name}</em>}
      </label>

      {erreur && <div className="erreur" role="alert">{erreur}</div>}
      {lecture && <p role="status">Vérification du fichier…</p>}
      {enregistrement && <p role="status">Enregistrement du programme…</p>}
      {message && <div className={`alerte ${resultatImport?.nb_erreurs ? "orange" : "vert"}`} role="status">{message}</div>}

      {/* ---------- L'aperçu ---------- */}
      {rapport && (
        <div className="carte-blanche">
          <h3>
            {apercu ? "Aperçu" : "Résultat de l’import"} de « {rapport.fichier} » · {rapport.nb_lignes} ligne(s)
          </h3>
          <div className="compteurs">
            <span>{rapport.nb_ok} valide(s)</span>
            <span>{rapport.nb_avertissements} avertissement(s)</span>
            <span>
              {rapport.nb_erreurs} {apercu ? "erreur(s), exclues de l’import" : "ligne(s) rejetée(s)"}
            </span>
          </div>
          <div className="table-scroll"><table>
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
              {rapport.lignes.map((l) => (
                <tr key={l.numero} className={l.statut}>
                  <td>{ICONES[l.statut]}</td>
                  <td>{l.numero}</td>
                  <td>{l.ligne}</td>
                  <td>{l.nom_reconnu ? noms.texte(l.nom_reconnu) : "—"}</td>
                  <td>{lisible(l.debut)}</td>
                  <td>{lisible(l.fin)}</td>
                  <td>{l.motif ?? "—"}</td>
                  <td>{l.messages.join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {apercu && <div className="actions">
            <label>
              <input
                type="checkbox"
                checked={remplacer}
                disabled={enregistrement}
                onChange={(e) => setRemplacer(e.target.checked)}
              />
              Remplacer les travaux prévus qui n’ont pas encore commencé
            </label>
            <button
              className="bouton"
              disabled={aImporter === 0 || enregistrement || lecture}
              onClick={importer}
            >
              {enregistrement ? "Import en cours…" : `Importer les ${aImporter} chantier(s) valides`}
            </button>
          </div>}
        </div>
      )}

      {/* ---------- Les conflits du planning ---------- */}
      <div className="carte-blanche">
        <h3>Moments où le planning fragilise le réseau (risque N-1)</h3>
        {(erreurPeriode || controle.erreur) && <p className="erreur" role="alert">{erreurPeriode || controle.erreur}</p>}
        {(controle.chargement || (!periode && !erreurPeriode)) && <p role="status">Analyse des conflits du programme…</p>}
        {controle.donnees && conflits.length === 0 && <p>Aucun conflit détecté.</p>}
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
        {imports.erreur && <p className="erreur" role="alert">{imports.erreur}</p>}
        {imports.chargement && <p role="status">Chargement du journal…</p>}
        {imports.donnees && journal.length === 0 && <p>Aucun import enregistré.</p>}
        <div className="table-scroll"><table>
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
        </table></div>
      </div>
    </>
  );
}
