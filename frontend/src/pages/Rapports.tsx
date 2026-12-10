import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { erreurAPI, instantParDefaut, invaliderPeriode, lienExport, lisible, usePeriodeEtat } from "../api";
import { lireScenarioUrl } from "../scenario-url";
import "../work-reports.css";

type Format = "docx" | "html" | "pdf";
export default function Rapports() {
  const [url, setUrl] = useSearchParams();
  const { periode, erreur: erreurPeriode } = usePeriodeEtat();
  const [format, setFormat] = useState<Format>("docx");
  const [revision, setRevision] = useState(0);
  const [resultat, setResultat] = useState<{ cle: string; html: string; erreur: string } | null>(null);
  const cote = url.get("rapport") === "b" && url.get("b") ? "b" : "a";
  const { scenario, erreur } = lireScenarioUrl(url, cote, periode ? instantParDefaut(periode) : "");
  useEffect(() => {
    if (!scenario || url.get(cote) || (cote === "a" && url.get("instant"))) return;
    const n = new URLSearchParams(url);
    n.set(cote, scenario.instant);
    setUrl(n, { replace: true });
  }, [scenario, cote, url, setUrl]);
  const adresse = scenario ? lienExport("/rapport", scenario) : "";
  const cle = `${adresse}|${revision}`;
  const actuel = resultat?.cle === cle ? resultat : null;
  useEffect(() => {
    if (!adresse) return;
    const controleur = new AbortController();
    fetch(adresse, { signal: controleur.signal }).then(async r => {
      if (!r.ok) throw new Error(await erreurAPI(r));
      const html = await r.text();
      if (!controleur.signal.aborted) setResultat({ cle, html, erreur: "" });
    }).catch(e => {
      if (!controleur.signal.aborted) setResultat({ cle, html: "", erreur: e instanceof Error ? e.message : "Impossible de préparer le rapport." });
    });
    return () => controleur.abort();
  }, [adresse, cle]);
  function changer(cle: string, valeur: string) {
    const n = new URLSearchParams(url);
    n.set(cle, valeur);
    setUrl(n, { replace: true });
  }
  const simulation = scenario && (scenario.fictifs.length + scenario.pertes.length + scenario.consignations.length + (scenario.restitues?.length ?? 0));
  const exporter = scenario ? lienExport("/rapport", scenario, { format: format === "docx" ? "docx" : "html" }) : "";
  const exportReference = scenario ? lienExport("/export/etat", { ...scenario, fictifs: [], pertes: [], consignations: [], restitues: [] }) : "";
  const erreurAffichee = erreur || (!scenario ? erreurPeriode : "") || actuel?.erreur;
  return <section className="wr-report-page">
    <div className="wr-report-stage">
      <header className="wr-report-toolbar"><div><p className="wr-eyebrow">DOSSIER DE SITUATION</p><h1>Rapports et exports</h1></div><span>{scenario ? lisible(scenario.instant) : "Chargement…"}</span><div className="wr-report-actions">{scenario && <a href={adresse} target="_blank" rel="noreferrer">Ouvrir en plein écran ↗</a>}<button onClick={() => setRevision(r => r + 1)} disabled={!scenario}>Actualiser</button></div></header>
      {erreurAffichee ? <div className="wr-report-status erreur" role="alert">{erreurAffichee}{erreur ? <Link to={`${url.get("b") ? "/comparaison" : "/"}?${url}`}>Corriger le scénario dans le réseau →</Link> : <button onClick={() => { invaliderPeriode(); setRevision(r => r + 1); }}>Réessayer</button>}</div> : !actuel?.html ? <p className="wr-report-status" role="status">Préparation du rapport à partir de la situation sélectionnée…</p> : <div className="wr-report-paper"><iframe key={cle} title={`Aperçu du rapport de la situation ${cote.toUpperCase()}`} sandbox="allow-popups" srcDoc={actuel.html} /></div>}
    </div>
    <aside className="wr-report-options">
      <h2>Composer le dossier</h2><p className="wr-subtle">Carte, contraintes, bilans et sous-schémas du scénario choisi.</p>
      <label className="wr-field">Situation<select value={cote} onChange={e => changer("rapport", e.target.value)}><option value="a">Situation A{url.has("b") ? " · réseau principal" : " · situation courante"}</option>{url.has("b") && <option value="b">Situation B · comparaison</option>}</select></label>
      <label className="wr-field">Date et heure<input type="datetime-local" value={scenario?.instant ?? ""} onChange={e => e.target.value && changer(cote, e.target.value)} /></label>
      <p className="wr-scenario-note">{simulation ? `${simulation} modification(s) de simulation incluse(s).` : "Situation de référence, sans modification simulée."} <Link to={`${url.get("b") ? "/comparaison" : "/"}?${url}`}>{url.get("b") ? `Voir la situation ${cote.toUpperCase()} en comparaison →` : "Consulter sur le réseau →"}</Link></p>
      <fieldset className="wr-formats"><legend>Format du document</legend>{([['docx', 'Word'], ['pdf', 'PDF'], ['html', 'HTML']] as const).map(([valeur, texte]) => <label key={valeur}><input type="radio" name="format-rapport" checked={format === valeur} onChange={() => setFormat(valeur)} />{texte}</label>)}</fieldset>
      <section className="wr-report-inclusions"><h3>Contenu du dossier</h3><ul><li>Carte et état des ouvrages</li><li>Contraintes et alertes N-1</li><li>Bilans de secours</li><li>Sous-schémas des postes concernés</li></ul></section>
      {scenario ? <a className="wr-primary wr-download" href={exporter} target={format === "docx" ? undefined : "_blank"} rel="noreferrer">{format === "docx" ? "Télécharger le document Word" : format === "pdf" ? "Ouvrir pour imprimer en PDF" : "Ouvrir le rapport HTML"}</a> : <button className="wr-primary" disabled>Document en préparation</button>}
      {format === "pdf" && <p className="wr-subtle">Dans le rapport ouvert : Ctrl/Cmd + P, puis « Enregistrer au format PDF ».</p>}
      <section className="wr-report-other"><h3>Carte seule</h3><div>{scenario && <><a href={lienExport("/export/carte", scenario, { format: "svg" })}>Télécharger SVG</a><a href={lienExport("/export/carte", scenario, { format: "png" })}>Télécharger PNG</a></>}</div></section>
      <section className="wr-report-other"><h3>Données de référence</h3>{scenario && <a href={exportReference}>Exporter l’état en CSV</a>}<p className="wr-subtle">Le CSV reprend les données enregistrées à cette date, hors simulation.</p></section>
    </aside>
  </section>;
}
