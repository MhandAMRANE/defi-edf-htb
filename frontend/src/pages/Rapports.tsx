import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { erreurAPI, instantParDefaut, invaliderPeriode, lienExport, lisible, usePeriodeEtat } from "../api";
import Icone from "../composants/Icone";
import { useNomsPostes } from "../composants/noms-postes";
import { lireContexteRapport, parametresContexteRapport } from "../rapport-contexte";
import { lireScenarioUrl } from "../scenario-url";
import { GROUPES_RAPPORT, MODELES_RAPPORT, rubriquesDisponibles, lireRubriques, modifierRubriques, optionsExportRapport, type RubriqueRapport } from "../rapport-options";
import "../work-reports.css";
import "../rapports.css";

type Format = "docx" | "html" | "pdf";

export default function Rapports() {
  const [url, setUrl] = useSearchParams();
  const { periode, erreur: erreurPeriode } = usePeriodeEtat();
  const [format, setFormat] = useState<Format>("docx");
  const [revision, setRevision] = useState(0);
  const [rubriquesOuvertes, setRubriquesOuvertes] = useState(false);
  const [resultat, setResultat] = useState<{ cle: string; html: string; erreur: string } | null>(null);
  const noms = useNomsPostes();
  const contexte = lireContexteRapport(url);
  const disponibles = rubriquesDisponibles(url);
  const rubriques = lireRubriques(url);
  const selection = disponibles.filter(r => rubriques.includes(r.id));
  const vide = !selection.length;
  const modele = MODELES_RAPPORT.find(m => {
    const contenu = m.id === "complet" ? disponibles.map(r => r.id) : m.rubriques;
    return contenu.length === rubriques.length && contenu.every(id => rubriques.includes(id));
  });
  const cote = url.get("rapport") === "b" && url.get("b") ? "b" : "a";
  const { scenario, erreur } = lireScenarioUrl(url, cote, periode ? instantParDefaut(periode) : "");

  useEffect(() => {
    if (!scenario || url.get(cote) || (cote === "a" && url.get("instant"))) return;
    const n = new URLSearchParams(url);
    n.set(cote, scenario.instant);
    setUrl(n, { replace: true });
  }, [scenario, cote, url, setUrl]);

  const adresse = scenario && !vide ? lienExport("/rapport", scenario, { ...optionsExportRapport(rubriques, "html"), ...parametresContexteRapport(url) }) : "";
  const cle = `${adresse}|${revision}`;
  const actuel = resultat?.cle === cle ? resultat : null;
  useEffect(() => {
    if (!adresse) return;
    const controleur = new AbortController();
    let delai: ReturnType<typeof setTimeout>;
    // Les clics rapprochés composent un seul document, sans laisser un ancien résultat remplacer le nouveau.
    const depart = setTimeout(async () => {
      delai = setTimeout(() => {
        controleur.abort();
        setResultat({ cle, html: "", erreur: "La préparation prend trop de temps. Réessayez ou choisissez moins de rubriques." });
      }, 30000);
      try {
        const r = await fetch(adresse, { signal: controleur.signal });
        if (!r.ok) throw new Error(await erreurAPI(r));
        const html = await r.text();
        if (!controleur.signal.aborted) setResultat({ cle, html, erreur: "" });
      } catch (e) {
        if (!controleur.signal.aborted) setResultat({ cle, html: "", erreur: e instanceof Error ? e.message : "Impossible de préparer le rapport." });
      } finally {
        clearTimeout(delai);
      }
    }, 200);
    return () => { clearTimeout(depart); clearTimeout(delai); controleur.abort(); };
  }, [adresse, cle]);

  function changer(nom: string, valeur: string) {
    const n = new URLSearchParams(url);
    n.set(nom, valeur);
    setUrl(n, { replace: true });
  }
  function choisir(choix: readonly RubriqueRapport[]) {
    setUrl(modifierRubriques(url, choix), { replace: true });
  }
  function cocher(id: RubriqueRapport) {
    choisir(rubriques.includes(id) ? rubriques.filter(r => r !== id) : [...rubriques, id]);
  }
  const simulation = scenario && (scenario.fictifs.length + scenario.pertes.length + scenario.consignations.length + (scenario.restitues?.length ?? 0));
  const exporter = scenario && !vide ? lienExport("/rapport", scenario, { ...optionsExportRapport(rubriques, format === "docx" ? "docx" : "html"), ...parametresContexteRapport(url) }) : "";
  const exportReference = scenario ? lienExport("/export/etat", { ...scenario, fictifs: [], pertes: [], consignations: [], restitues: [] }) : "";
  const erreurAffichee = erreur || (!scenario ? erreurPeriode : "") || actuel?.erreur;
  const enPreparation = !vide && !erreurAffichee && !actuel?.html;

  return <section className="reports-workspace" aria-labelledby="rapports-titre">
    <header className="reports-toolbar">
      <div className="reports-title"><h1 id="rapports-titre">Rapports</h1><span>Réseau HTB Corse</span></div>
      <div className="reports-export-controls">
        <label>Format<select aria-label="Format du document" value={format} onChange={e => setFormat(e.target.value as Format)}><option value="docx">Word (.docx)</option><option value="pdf">PDF · impression</option><option value="html">HTML</option></select></label>
        {exporter && !erreurAffichee ? <a className="reports-download" href={exporter} target={format === "docx" ? undefined : "_blank"} rel="noreferrer"><Icone nom="export" />{format === "docx" ? "Exporter Word" : format === "pdf" ? "Imprimer / PDF" : "Exporter HTML"}</a> : <button className="reports-download" disabled>Exporter</button>}
      </div>
    </header>
    <div className="reports-situation">
      <label>Situation<select value={cote} onChange={e => changer("rapport", e.target.value)}><option value="a">A · {url.has("b") ? "réseau principal" : "situation courante"}</option>{url.has("b") && <option value="b">B · comparaison</option>}</select></label>
      <label>Date et heure<input type="datetime-local" value={scenario?.instant ?? ""} onChange={e => e.target.value && changer(cote, e.target.value)} /></label>
      <span className="reports-scenario">{simulation ? `${simulation} modification(s) simulée(s)` : "Référence · sans simulation"}</span>
      {scenario && <Link to={`${url.get("b") ? "/comparaison" : "/"}?${url}`}>Voir sur le réseau ↗</Link>}
    </div>
    {(contexte.selection || contexte.origine === "travaux" || contexte.origine === "parametres") && <div className="reports-imported" aria-label="Contexte du rapport">
      <strong>Sélection reprise</strong>
      {contexte.selection && <span>{contexte.selection.type === "poste" ? noms.poste(contexte.selection.nom) : noms.texte(contexte.selection.nom)}{contexte.focus && ` · équipement ${contexte.focus}`}</span>}
      {contexte.planning?.pret && <span>Planning du {lisible(contexte.planning.debut)} · {contexte.planning.ids ? contexte.planning.ids.split(",").length : 0} événement(s){contexte.planning.recherche && ` · recherche « ${contexte.planning.recherche} »`}</span>}
      {contexte.origine === "travaux" && !contexte.planning?.pret && <span>Le planning n’est pas prêt à être inséré. Revenez au planning et attendez son chargement ; au-delà de 500 événements, affinez les filtres.</span>}
      {contexte.origine === "parametres" && <span>Hypothèses du modèle</span>}
      <span className="reports-imported-help">Cochez les données à insérer dans les rubriques.</span>
    </div>}
    {format === "pdf" && <p className="reports-pdf-note">Dans le document ouvert : Ctrl/Cmd + P, puis « Enregistrer au format PDF ».</p>}

    <div className="reports-layout">
      <aside className={`reports-composer${rubriquesOuvertes ? " is-open" : ""}`} aria-label="Composer le rapport">
        <div className="reports-composer-title"><h2>Rubriques</h2><span>{selection.length} / {disponibles.length}</span><button type="button" className="reports-mobile-toggle" aria-expanded={rubriquesOuvertes} aria-controls="rubriques-rapport" onClick={() => setRubriquesOuvertes(v => !v)}>{rubriquesOuvertes ? "Fermer" : "Modifier"}</button></div>
        <div className="reports-composer-body" id="rubriques-rapport">
          <label className="reports-model">Modèle<select value={modele?.id ?? "personnalise"} onChange={e => { const m = MODELES_RAPPORT.find(m => m.id === e.target.value); if (m) choisir(m.id === "complet" ? disponibles.map(r => r.id) : m.rubriques); }}><option value="personnalise" disabled>Personnalisé</option>{MODELES_RAPPORT.map(m => <option key={m.id} value={m.id}>{m.titre} · {m.id === "complet" ? disponibles.length : m.rubriques.length} rubriques</option>)}</select></label>
          <div className="reports-selection-actions"><span>Inclure dans le document</span><button type="button" onClick={() => choisir(disponibles.map(r => r.id))}>Tout</button><button type="button" onClick={() => choisir([])}>Aucun</button></div>
          <div className="reports-checklists">{[3, 0, 1, 2].filter(i => disponibles.some(r => r.groupe === i)).map(i => <fieldset key={i}><legend>{GROUPES_RAPPORT[i]}</legend>{disponibles.filter(r => r.groupe === i).map(r => <label key={r.id} className="reports-choice" title={r.description}>
            <input type="checkbox" checked={rubriques.includes(r.id)} onChange={() => cocher(r.id)} aria-describedby={`aide-${r.id}`} />
            <span>{r.titre}</span><small className="wr-sr-only" id={`aide-${r.id}`}>{r.description}</small>
          </label>)}</fieldset>)}</div>
          <p className="reports-required">Date, provenance et limites de validité sont incluses dans chaque document.</p>
          <details className="reports-other"><summary>Exports de données</summary>{scenario && <div><a href={lienExport("/export/carte", scenario, { format: "svg" })}>Carte SVG</a><a href={lienExport("/export/carte", scenario, { format: "png" })}>Carte PNG</a><a href={exportReference}>État de référence CSV</a><small>CSV hors simulation.</small></div>}</details>
        </div>
      </aside>

      <section className="reports-preview" aria-labelledby="apercu-titre">
        <header className="reports-preview-toolbar"><h2 id="apercu-titre">Aperçu du rapport</h2><span role="status" aria-live="polite">{vide ? "Aucune rubrique" : erreurAffichee ? "Indisponible" : enPreparation ? "Mise à jour…" : `${selection.length} rubrique${selection.length > 1 ? "s" : ""} · À jour`}</span><button type="button" disabled={!adresse} onClick={() => setRevision(r => r + 1)}>Actualiser</button>{adresse && <a href={adresse} target="_blank" rel="noreferrer">Ouvrir ↗</a>}</header>
        <div className="reports-canvas" aria-busy={enPreparation}>
          {erreurAffichee ? <div className="reports-state reports-error" role="alert"><h3>Rapport indisponible</h3><p>{erreurAffichee}</p>{erreur ? <Link to={`${url.get("b") ? "/comparaison" : "/"}?${url}`}>Corriger le scénario →</Link> : <button type="button" onClick={() => { invaliderPeriode(); setRevision(r => r + 1); }}>Réessayer</button>}</div>
            : vide ? <div className="reports-state"><h3>Aucune rubrique sélectionnée</h3><p>Cochez les données à inclure dans le rapport.</p><button type="button" onClick={() => { choisir(MODELES_RAPPORT[0].rubriques); setRubriquesOuvertes(true); }}>Charger le modèle essentiel</button></div>
              : !actuel?.html ? <div className="reports-state" role="status"><h3>Préparation du rapport…</h3><p>{selection.length} rubriques sélectionnées.</p></div>
                : <iframe key={cle} title={`Aperçu du rapport de la situation ${cote.toUpperCase()}`} sandbox="allow-popups" srcDoc={actuel.html} />}
        </div>
      </section>
    </div>
  </section>;
}
