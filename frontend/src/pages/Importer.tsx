// ÉCRAN 4 — Importer un programme de travaux (CSV ou Excel), en deux temps :
//   1. l'aperçu : l'API vérifie le fichier SANS rien enregistrer et dit ce qui va ou ne va pas ;
//   2. l'import : on enregistre les chantiers valides.
// En bas : les conflits du planning et le journal des imports.
import { useEffect, useRef, useState } from "react";
import VigilanceTravaux from "../composants/VigilanceTravaux";
import { erreurFichierTravaux, MODELE_TRAVAUX_CSV } from "../imports-travaux";
import { lienSituationPlanning } from "../planning";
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

export default function Importer({ actif = true, debut, fin, onVoirPlanning }: { actif?: boolean; debut?: string | null; fin?: string | null; onVoirPlanning?: (debut: string) => void }) {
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

  // Les hooks annulent les lectures devenues obsolètes et se rafraîchissent après import.
  const { periode } = usePeriodeEtat();
  const d = debut ?? periode?.prevision?.debut.slice(0, 16) ?? maintenant();
  const f = fin ?? decaler(d, 24 * 7);
  const imports = useChargement<Import[]>("/imports", actif ? {} : null);
  const journal = imports.donnees ?? [];
  useEffect(() => () => lectureCourante.current?.abort(), []);

  // Étape 1 : dès qu'on choisit un fichier, on demande l'aperçu
  async function choisir(f: File | undefined) {
    if (!f || importEnCours.current) return;
    lectureCourante.current?.abort();
    const controleur = new AbortController();
    lectureCourante.current = controleur;
    setLecture(true);
    setRemplacer(false);
    setFichier(f);
    setApercu(null);
    setResultatImport(null);
    setMessage("");
    setErreur("");
    const erreurFichier = erreurFichierTravaux(f);
    if (erreurFichier) {setErreur(erreurFichier); setLecture(false); return;}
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
      const rejets = r.nb_erreurs ? ` ${r.nb_erreurs} ligne(s) rejetée(s).` : "";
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
      <div className="wr-import-instructions"><h2>Importer un programme en deux étapes</h2><p><strong>1. Vérifier</strong> le fichier sans enregistrer. <strong>2. Importer</strong> les chantiers sans erreur ; les avertissements restent à examiner.</p><a href={MODELE_TRAVAUX_CSV} download="modele_travaux.csv">Télécharger le modèle CSV à compléter</a><details><summary>Format attendu et règles d’import</summary><p>CSV séparé par des points-virgules ou des virgules, ou première feuille d’un XLSX. Maximum : 20 Mo et 2 000 chantiers.</p><p><strong>Ligne</strong> : nom ou code exact du référentiel, par exemple Poste16-Poste25_A. <strong>Début / Fin</strong> : dates locales Europe/Paris, par exemple 2027-03-01 08:00. La fin doit suivre le début. <strong>Motif</strong> est facultatif.</p><p>L’ajout complète le planning et ignore les doublons identiques. Le remplacement supprime tous les travaux prévisionnels non commencés, même hors des dates du fichier ; il conserve les pannes et les travaux déjà commencés.</p></details></div>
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
        <strong>Programme de travaux</strong>
        <span>CSV ou XLSX · Colonnes requises : Ligne, Début, Fin · Motif facultatif</span>
        {fichier && <em>{fichier.name}</em>}
      </label>

      {erreur && <div className="erreur" role="alert">{erreur}</div>}
      {lecture && <p role="status">Vérification du fichier…</p>}
      {enregistrement && <p role="status">Enregistrement du programme…</p>}
      {message && <div className={`alerte ${resultatImport?.nb_erreurs ? "orange" : "vert"}`} role="status">{message}{onVoirPlanning && resultatImport?.lignes.find(l=>l.statut !== "erreur" && l.debut) && <button type="button" onClick={()=>onVoirPlanning(resultatImport.lignes.find(l=>l.statut !== "erreur" && l.debut)!.debut!)}>Voir les travaux dans le planning</button>}</div>}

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
                <th>Ligne source</th>
                <th>Ouvrage reconnu</th>
                <th>Début</th>
                <th>Fin</th>
                <th>Travaux</th>
                <th>Contrôle</th>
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
              Remplacer tous les travaux prévisionnels non commencés
            </label>
            {remplacer && <p className="wr-coverage">Les travaux prévisionnels futurs existants seront supprimés sur l’ensemble du planning, puis remplacés par les lignes valides du fichier. Les avertissements de l’aperçu sont calculés avant remplacement.</p>}
            <button
              className="bouton"
              disabled={aImporter === 0 || enregistrement || lecture}
              onClick={importer}
            >
              {enregistrement ? "Import en cours…" : `Importer les ${aImporter} chantier(s) importables`}
            </button>
          </div>}
        </div>
      )}

      <VigilanceTravaux actif={actif} debut={d} fin={f} lienCarte={e=>lienSituationPlanning(new URLSearchParams(),e,d)} nomLigne={noms.texte} />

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
