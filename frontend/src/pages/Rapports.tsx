import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { API, erreurAPI, instantParDefaut, invaliderPeriode, lienExport, lisible, usePeriodeEtat } from "../api";
import Icone from "../composants/Icone";
import { useNomsPostes } from "../composants/noms-postes";
import { lireContexteRapport, parametresContexteRapport } from "../rapport-contexte";
import { lireScenarioUrl } from "../scenario-url";
import { GROUPES_RAPPORT, MODELES_RAPPORT, RUBRIQUES_SCHEMA_RAPPORT, rubriquesDisponibles, lireRubriques, modifierRubriques, optionsExportRapport, type RubriqueRapport } from "../rapport-options";
import {changerSupport, modelesPresentation, preparerPresentation} from "../presentation-options";
import type {Presentation} from "../presentation-types";
import ApercuPresentation from "../composants/ApercuPresentation";
import "../presentations.css";
import "../work-reports.css";
import "../rapports.css";

type Format = "docx" | "html" | "pdf";
const modifications = (nombre: number) => `${nombre} modification${nombre > 1 ? "s" : ""}`;

export default function Rapports() {
  const [url, setUrl] = useSearchParams();
  const { periode, erreur: erreurPeriode } = usePeriodeEtat();
  const [format, setFormat] = useState<Format>("docx");
  const [revision, setRevision] = useState(0);
  const [rubriquesOuvertes, setRubriquesOuvertes] = useState(false);
  const [resultat, setResultat] = useState<{ cle: string; html: string; erreur: string } | null>(null);
  const [diaporama, setDiaporama] = useState<{cle:string; presentation:Presentation | null; erreur:string} | null>(null);
  const [exportEnCours, setExportEnCours] = useState(false);
  const [erreurExport, setErreurExport] = useState<{cle:string; texte:string} | null>(null);
  const estPresentation = url.get("support") === "presentation";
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

  const adresse = !estPresentation && scenario && !vide ? lienExport("/rapport", scenario, { ...optionsExportRapport(rubriques, "html"), ...parametresContexteRapport(url) }) : "";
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
        setResultat({ cle, html: "", erreur: "Délai de génération du rapport dépassé." });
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

  const preparation = preparerPresentation(url, periode ? instantParDefaut(periode) : "");
  const corps = estPresentation && !vide && preparation.requete ? JSON.stringify(preparation.requete) : "";
  const clePresentation = `${corps}|${revision}`;
  const presentationActuelle = diaporama?.cle === clePresentation ? diaporama : null;
  const modeles = modelesPresentation(url, periode ? instantParDefaut(periode) : "");
  const modelePresentation = preparation.requete?.modele ?? url.get("modele_presentation") ?? (contexte.origine === "comparaison" && url.has("b") ? "comparaison" : contexte.selection?.type === "ligne" ? "ligne" : contexte.selection ? "poste" : "reseau");
  const comparaisonPresentation = estPresentation && modelePresentation === "comparaison";
  useEffect(() => {
    if (!corps) return;
    const controleur = new AbortController();
    let delai: ReturnType<typeof setTimeout>;
    const depart = setTimeout(async () => {
      delai = setTimeout(() => {
        controleur.abort();
        setDiaporama({cle:clePresentation,presentation:null,erreur:"Délai de génération de la présentation dépassé."});
      }, 30000);
      try {
        const reponse = await fetch(`${API}/presentation`, {method:"POST", headers:{"Content-Type":"application/json"}, body:corps, signal:controleur.signal});
        if (!reponse.ok) throw new Error(await erreurAPI(reponse));
        const presentation = await reponse.json() as Presentation;
        if (!controleur.signal.aborted) setDiaporama({cle:clePresentation,presentation,erreur:""});
      } catch (e) {
        if (!controleur.signal.aborted) setDiaporama({cle:clePresentation,presentation:null,erreur:e instanceof Error ? e.message : "Impossible de préparer la présentation."});
      } finally { clearTimeout(delai); }
    }, 200);
    return () => {clearTimeout(depart); clearTimeout(delai); controleur.abort();};
  }, [corps, clePresentation]);

  async function exporterPowerPoint() {
    if (!presentationActuelle?.presentation || exportEnCours) return;
    setExportEnCours(true); setErreurExport(null);
    try {
      const {exporterPresentation} = await import("../presentation-pptx");
      await exporterPresentation(presentationActuelle.presentation);
    } catch (e) {setErreurExport({cle:clePresentation,texte:e instanceof Error ? e.message : "L’export PowerPoint a échoué."});}
    finally {setExportEnCours(false);}
  }

  async function imprimerRapport() {
    if (!actuel?.html || exportEnCours) return;
    // Ouvrir pendant le clic conserve l’autorisation du navigateur. Le document
    // déjà généré porte exactement les mêmes rubriques et la même situation que l’aperçu.
    const fenetre = window.open("", "_blank");
    if (!fenetre) {
      setErreurExport({ cle, texte: "La fenêtre d’impression a été bloquée. Autorisez les fenêtres de cette application, puis réessayez." });
      return;
    }
    setExportEnCours(true); setErreurExport(null);
    try {
      fenetre.opener = null;
      fenetre.document.open();
      fenetre.document.write(actuel.html);
      fenetre.document.close();
      await Promise.allSettled(Array.from(fenetre.document.images, image => image.decode()));
      await fenetre.document.fonts.ready;
      if (!fenetre.closed) { fenetre.focus(); fenetre.print(); }
    } catch (e) {
      setErreurExport({ cle, texte: e instanceof Error ? e.message : "L’impression du rapport a échoué." });
    } finally { setExportEnCours(false); }
  }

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
  function titreRubrique(id: RubriqueRapport, titre: string) {
    if (!estPresentation || !["poste","ligne"].includes(modelePresentation)) return titre;
    return ({schemas:"Schémas des postes",equipements:"Équipements",chemins:"Chemins",options:"Secours"} as Partial<Record<RubriqueRapport,string>>)[id] ?? titre;
  }
  const simulation = scenario && (scenario.fictifs.length + scenario.pertes.length + scenario.consignations.length + (scenario.restitues?.length ?? 0));
  const exporter = scenario && !vide ? lienExport("/rapport", scenario, { ...optionsExportRapport(rubriques, format === "docx" ? "docx" : "html"), ...parametresContexteRapport(url) }) : "";
  const exportSchemaWord = scenario ? lienExport("/rapport", scenario, { ...optionsExportRapport(RUBRIQUES_SCHEMA_RAPPORT, "docx"), ...parametresContexteRapport(url) }) : "";
  const exportReference = scenario ? lienExport("/export/etat", { ...scenario, fictifs: [], pertes: [], consignations: [], restitues: [] }) : "";
  const erreurAffichee = estPresentation ? preparation.erreur || presentationActuelle?.erreur || (!scenario ? erreurPeriode : "") : erreur || (!scenario ? erreurPeriode : "") || actuel?.erreur;
  const enPreparation = !vide && !erreurAffichee && (estPresentation ? !presentationActuelle?.presentation : !actuel?.html);

  return <section className={`reports-workspace${estPresentation ? " is-presentation" : ""}`} aria-labelledby="rapports-titre">
    <header className="reports-toolbar">
      <div className="reports-title"><h1 id="rapports-titre">Rapports</h1><div className="reports-support" role="group" aria-label="Type de document"><button type="button" aria-pressed={!estPresentation} onClick={() => setUrl(changerSupport(url,"rapport"),{replace:true})}>Rapport</button><button type="button" aria-pressed={estPresentation} onClick={() => setUrl(changerSupport(url,"presentation"),{replace:true})}>Présentation</button></div></div>
      <div className="reports-export-controls">{estPresentation ? <button className="reports-download" onClick={exporterPowerPoint} disabled={!presentationActuelle?.presentation || !!erreurAffichee || exportEnCours}><Icone nom="export" />{exportEnCours ? "Export en cours…" : "Exporter PowerPoint"}</button> : <>
        <label>Format<select aria-label="Format du document" value={format} onChange={e => setFormat(e.target.value as Format)}><option value="docx">Word (.docx)</option><option value="pdf">PDF · impression</option><option value="html">HTML</option></select></label>
        {format === "pdf" ? <button className="reports-download" onClick={imprimerRapport} disabled={!actuel?.html || !!erreurAffichee || exportEnCours}><Icone nom="export" />{exportEnCours ? "Préparation…" : "Imprimer / PDF"}</button>
          : exporter && !erreurAffichee ? <a className="reports-download" href={exporter} target={format === "html" ? "_blank" : undefined} rel="noreferrer"><Icone nom="export" />{format === "docx" ? "Exporter Word" : "Exporter HTML"}</a> : <button className="reports-download" disabled>Exporter</button>}
      </>} </div>
    </header>
    <div className="reports-situation">
      {!comparaisonPresentation && <label>Situation<select value={cote} onChange={e => changer("rapport", e.target.value)}><option value="a">A · {url.has("b") ? "réseau principal" : "situation courante"}</option>{url.has("b") && <option value="b">B · comparaison</option>}</select></label>}
      {comparaisonPresentation ? <><label>Situation A<input type="datetime-local" value={url.get("a") ?? ""} onChange={e => e.target.value && changer("a",e.target.value)} /></label><label>Situation B<input type="datetime-local" value={url.get("b") ?? ""} onChange={e => e.target.value && changer("b",e.target.value)} /></label></> : <label>Date<input type="datetime-local" value={scenario?.instant ?? ""} onChange={e => e.target.value && changer(cote, e.target.value)} /></label>}
      <span className="reports-scenario">{comparaisonPresentation ? ["a","b"].map(c => {const scenario=preparation.requete?.[c as "a"|"b"];const n=scenario ? scenario.fictifs.length+scenario.pertes.length+scenario.consignations.length+(scenario.restitues?.length ?? 0):0;return `${c.toUpperCase()} : ${n ? modifications(n) : "référence"}`;}).join(" · ") : simulation ? `${modifications(simulation)} simulée${simulation > 1 ? "s" : ""}` : "Référence"}</span>
      {scenario && <Link to={`${url.get("b") ? "/comparaison" : "/"}?${url}`} aria-label="Voir cette situation sur le réseau">Réseau ↗</Link>}
    </div>
    {erreurExport?.cle === (estPresentation ? clePresentation : cle) && <p className="reports-export-error" role="alert">{erreurExport.texte}</p>}
    {(contexte.selection || contexte.origine === "travaux" || contexte.origine === "parametres") && <div className="reports-imported" aria-label="Contexte du rapport">
      <strong>Contexte</strong>
      {contexte.selection && <span>{contexte.selection.type === "poste" ? noms.poste(contexte.selection.nom) : noms.texte(contexte.selection.nom)}{contexte.focus && ` · équipement ${contexte.focus}`}</span>}
      {contexte.planning?.pret && <span>Planning du {lisible(contexte.planning.debut)} · {contexte.planning.ids ? contexte.planning.ids.split(",").length : 0} événement(s){contexte.planning.recherche && ` · recherche « ${contexte.planning.recherche} »`}</span>}
      {contexte.origine === "travaux" && !contexte.planning?.pret && <span>Planning indisponible pour le rapport · chargement incomplet ou limite de 500 événements.</span>}
      {contexte.origine === "parametres" && <span>Hypothèses du modèle</span>}
    </div>}

    <div className="reports-layout">
      <aside className={`reports-composer${rubriquesOuvertes ? " is-open" : ""}`} aria-label={estPresentation ? "Composer la présentation" : "Composer le rapport"}>
        <div className="reports-composer-title"><h2>Rubriques</h2><span>{selection.length} / {disponibles.length}</span><button type="button" className="reports-mobile-toggle" aria-expanded={rubriquesOuvertes} aria-controls="rubriques-rapport" onClick={() => setRubriquesOuvertes(v => !v)}>{rubriquesOuvertes ? "Fermer" : "Modifier"}</button></div>
        <div className="reports-composer-body" id="rubriques-rapport">
          {estPresentation && <div className="reports-slide-model"><label className="reports-model">Modèle<select aria-label="Modèle de présentation" value={modelePresentation} onChange={e => changer("modele_presentation", e.target.value)}>{modeles.map(m => <option key={m.id} value={m.id} disabled={!m.disponible}>{m.titre}{!m.disponible ? ` — ${m.raison}` : ""}</option>)}</select></label><p title={modeles.find(m => m.id === modelePresentation)?.description}>{modeles.find(m => m.id === modelePresentation)?.description}</p><button type="button" disabled={!modeles.find(m => m.id === modelePresentation)?.disponible} onClick={() => {const m=modeles.find(m => m.id === modelePresentation); if(m) choisir(m.rubriques.filter(id => disponibles.some(r => r.id === id)));}}>Appliquer le modèle</button></div>}
          <label className="reports-model">Données<select value={modele?.id ?? "personnalise"} onChange={e => { const m = MODELES_RAPPORT.find(m => m.id === e.target.value); if (m) choisir(m.id === "complet" ? disponibles.map(r => r.id) : m.rubriques); }}><option value="personnalise" disabled>Personnalisé</option>{MODELES_RAPPORT.map(m => <option key={m.id} value={m.id}>{m.titre} · {m.id === "complet" ? disponibles.length : m.rubriques.length} rubriques</option>)}</select></label>
          <details className="reports-other" open><summary>Exporter le schéma</summary>{scenario && <div>
            <a href={lienExport("/export/carte", scenario, { format: "svg" })}>SVG · vectoriel</a>
            <a href={lienExport("/export/carte", scenario, { format: "png" })}>PNG · image</a>
            <a href={exportSchemaWord}>Word · carte et schémas</a>
            <small>Le document Word inclut la carte, les contraintes et les sous-schémas des postes concernés, à la date choisie.</small>
          </div>}</details>
          <div className="reports-selection-actions"><button type="button" onClick={() => choisir(disponibles.map(r => r.id))}>Tout</button><button type="button" onClick={() => choisir([])}>Aucun</button></div>
          <div className="reports-checklists">{[3, 0, 1, 2].filter(i => disponibles.some(r => r.groupe === i)).map(i => <fieldset key={i}><legend>{GROUPES_RAPPORT[i]}</legend>{disponibles.filter(r => r.groupe === i).map(r => <label key={r.id} className="reports-choice" title={r.description}>
            <input type="checkbox" checked={rubriques.includes(r.id)} onChange={() => cocher(r.id)} aria-describedby={`aide-${r.id}`} />
            <span>{titreRubrique(r.id,r.titre)}</span><small className="wr-sr-only" id={`aide-${r.id}`}>{r.description}</small>
          </label>)}</fieldset>)}</div>
          <details className="reports-other"><summary>Exports de données</summary>{scenario && <div><a href={exportReference}>État de référence CSV</a><small>CSV hors simulation.</small></div>}</details>
        </div>
      </aside>

      <section className="reports-preview" aria-labelledby="apercu-titre">
        <header className="reports-preview-toolbar"><h2 id="apercu-titre">Aperçu</h2><span role="status" aria-live="polite">{vide ? "Aucune rubrique" : erreurAffichee ? "Indisponible" : enPreparation ? "Mise à jour…" : estPresentation ? `${presentationActuelle?.presentation?.slides.length ?? 0} diapositives` : `${selection.length} rubrique${selection.length > 1 ? "s" : ""} · À jour`}</span><button type="button" disabled={estPresentation ? !corps : !adresse} onClick={() => setRevision(r => r + 1)}>Actualiser</button>{adresse && <a href={adresse} target="_blank" rel="noreferrer">Ouvrir ↗</a>}</header>
        <div className="reports-canvas" aria-busy={enPreparation}>
          {erreurAffichee ? <div className="reports-state reports-error" role="alert"><h3>{estPresentation ? "Présentation indisponible" : "Rapport indisponible"}</h3><p>{erreurAffichee}</p>{erreur ? <Link to={`${url.get("b") ? "/comparaison" : "/"}?${url}`}>Corriger le scénario →</Link> : <button type="button" onClick={() => { invaliderPeriode(); setRevision(r => r + 1); }}>Réessayer</button>}</div>
            : vide ? <div className="reports-state"><h3>Aucune rubrique sélectionnée</h3><button type="button" onClick={() => { choisir(MODELES_RAPPORT[0].rubriques); setRubriquesOuvertes(true); }}>Charger le modèle essentiel</button></div>
              : estPresentation ? presentationActuelle?.presentation ? <ApercuPresentation key={clePresentation} presentation={presentationActuelle.presentation} /> : <div className="reports-state" role="status"><h3>Préparation des diapositives…</h3><p>{selection.length} rubriques sélectionnées.</p></div>
              : !actuel?.html ? <div className="reports-state" role="status"><h3>Préparation du rapport…</h3><p>{selection.length} rubriques sélectionnées.</p></div>
                : <iframe key={cle} title={`Aperçu du rapport de la situation ${cote.toUpperCase()}`} sandbox="allow-popups" srcDoc={actuel.html} />}
        </div>
      </section>
    </div>
  </section>;
}
