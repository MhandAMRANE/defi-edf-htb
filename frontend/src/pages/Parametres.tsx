import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FONDS, invaliderPeriode, lisible, rafraichir, useChargement, usePeriodeEtat } from "../api";
import { PREFERENCES_PAR_DEFAUT, usePreferences, type Preferences } from "../preferences";

type Hypotheses = {
  alimentation?: { sources?: string[] };
  saisons?: { mois_hiver?: number[] };
  modele_postes?: { nb_lignes_pour_double_jeu_de_barres?: number; transformateurs_par_poste?: number; puissances_transformateurs_mva?: number[] };
  analyse_n1?: { types_ouvrages?: string[] };
  configuration?: { jeu_fictif?: boolean; sources?: string[]; [cle: string]: unknown };
};
const SECTIONS = [["affichage", "Affichage"], ["donnees", "Données & couverture"], ["modele", "Modélisation"], ["identite", "Identité & sources"]] as const;
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const TYPES: Record<string,string> = { ligne: "Lignes", disjoncteur_ligne: "Disjoncteurs de ligne", transformateur: "Transformateurs", disjoncteur_transfo: "Disjoncteurs de transformateur", jeu_de_barres: "Jeux de barres", disjoncteur_couplage: "Disjoncteurs de couplage" };

export default function Parametres() {
  const [url, setUrl] = useSearchParams();
  const section = SECTIONS.some(([id]) => id === url.get("reglage")) ? url.get("reglage")! : "affichage";
  function setSection(section: string) {
    const prochaine = new URLSearchParams(url);
    prochaine.set("reglage", section);
    setUrl(prochaine);
    setMessage("");
  }
  const [message, setMessage] = useState("");
  const { preferences, setPreferences, stockageDisponible } = usePreferences();
  const { donnees: hypotheses, erreur, chargement } = useChargement<Hypotheses>("/parametres", {});
  const { periode, erreur: erreurPeriode } = usePeriodeEtat();
  function modifier(valeurs: Partial<Preferences>) {
    setPreferences(valeurs);
    setMessage("Préférences appliquées.");
  }
  function exporter() {
    if (!hypotheses) return;
    const adresse = URL.createObjectURL(new Blob([JSON.stringify(hypotheses, null, 2)], {type:"application/json"}));
    const lien = document.createElement("a"); lien.href = adresse; lien.download = "hypotheses-htb-actives.json"; lien.click();
    setTimeout(() => URL.revokeObjectURL(adresse), 1000);
  }
  const sources = hypotheses?.alimentation?.sources ?? [];
  const moisHiver = hypotheses?.saisons?.mois_hiver ?? [];
  return <section className="settings-page">
    <header className="section-heading"><div><p className="section-eyebrow">ESPACE DE TRAVAIL</p><h1>Réglages</h1><p>Votre affichage et les hypothèses du réseau chargé.</p></div><button onClick={() => { rafraichir(); invaliderPeriode(); setMessage("Relecture des données demandée."); }}>Actualiser les données</button></header>
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Sections des réglages">{SECTIONS.map(([id,texte]) => <button key={id} aria-current={section === id ? "page" : undefined} onClick={() => setSection(id)}>{texte}</button>)}</nav>
      <div className="settings-body">
        {message && <p className="settings-feedback" role="status">{message} {stockageDisponible ? "Enregistrement local disponible." : "Le stockage du navigateur est indisponible : les préférences restent actives pour cette session."}</p>}
        {section === "affichage" && <>
          <h2>Affichage du réseau</h2><p className="settings-intro">Ces préférences s’appliquent aux cartes Réseau et Comparaison, et sont conservées sur ce navigateur.</p>
          <label className="settings-row"><span><strong>Fond de carte</strong><small>Le contour local fonctionne sans connexion ; OpenStreetMap utilise des tuiles en ligne.</small></span><select value={preferences.fond} onChange={e => modifier({fond:e.target.value as Preferences["fond"]})}>{FONDS.map(f => <option key={f.valeur} value={f.valeur}>{f.libelle}</option>)}</select></label>
          {([ ["equipements", "Équipements internes", "Afficher les jeux de barres, disjoncteurs et transformateurs."], ["transits", "Transits historiques", "Faire varier l’épaisseur des lignes selon les mesures disponibles."], ["risques", "Alertes N−1", "Faire ressortir les ouvrages vulnérables et les postes menacés."] ] as const).map(([cle,titre,aide]) => <label className="settings-row" key={cle}><span><strong>{titre}</strong><small>{aide}</small></span><input type="checkbox" checked={preferences[cle]} onChange={e => modifier({[cle]:e.target.checked})} /></label>)}
          <div className="settings-footer"><button onClick={() => modifier({...PREFERENCES_PAR_DEFAUT})}>Rétablir l’affichage par défaut</button><span>Application immédiate</span></div>
        </>}
        {section === "donnees" && <>
          <h2>Données & couverture temporelle</h2><p className="settings-intro">Les périodes disponibles sont celles du jeu chargé sur le serveur.</p>
          {erreurPeriode ? <p className="erreur" role="alert">{erreurPeriode}</p> : !periode ? <p role="status">Chargement de la couverture…</p> : <dl className="settings-values"><dt>Jeu de données</dt><dd>{periode.jeu_fictif ? "Démonstration fictive" : "Référentiel importé"}</dd><dt>Historique</dt><dd>{periode.historique ? `${lisible(periode.historique.debut)} — ${lisible(periode.historique.fin)}` : "Aucune période historique déclarée"}</dd><dt>Prévisionnel</dt><dd>{periode.prevision ? `${lisible(periode.prevision.debut)} — ${lisible(periode.prevision.fin)}` : "Aucune période prévisionnelle déclarée"}</dd></dl>}
          <p className="settings-note">Hors de ces périodes, l’état du réseau et les risques ne sont pas démontrés. Les valeurs absentes restent inconnues.</p>
        </>}
        {section === "modele" && <>
          <h2>Hypothèses actives</h2><p className="settings-intro">Valeurs effectives du serveur. Elles sont configurées par les fichiers JSON du projet et rechargées après modification.</p>
          {erreur && <p className="erreur" role="alert">{erreur}</p>}{chargement && <p role="status">Chargement des hypothèses…</p>}
          {hypotheses && <><dl className="settings-values"><dt>Sources d’alimentation</dt><dd>{sources.length ? sources.join(", ") : "Sans source explicite : analyse de connectivité uniquement"}</dd><dt>Mois d’hiver</dt><dd>{moisHiver.length ? moisHiver.map(m => MOIS[m-1] ?? m).join(", ") : "Non renseignés"}</dd><dt>Pertes supplémentaires N−1</dt><dd>{hypotheses.analyse_n1?.types_ouvrages?.map(t => TYPES[t] ?? t).join(", ") || "Non renseignées"}</dd><dt>Double jeu de barres</dt><dd>À partir de {hypotheses.modele_postes?.nb_lignes_pour_double_jeu_de_barres ?? "—"} lignes</dd><dt>Transformateurs par défaut</dt><dd>{hypotheses.modele_postes?.transformateurs_par_poste ?? "—"}</dd><dt>Gamme de puissance</dt><dd>{hypotheses.modele_postes?.puissances_transformateurs_mva?.join(" / ") ?? "—"} MVA</dd></dl><button onClick={exporter}>Télécharger les hypothèses actives (JSON)</button><details className="settings-json"><summary>Consulter la configuration complète</summary><pre>{JSON.stringify(hypotheses,null,2)}</pre></details></>}
          <p className="settings-note">Les caractéristiques électriques et les secours ajoutés au référentiel sont des hypothèses documentées. Les résultats servent à l’étude du prototype.</p>
        </>}
        {section === "identite" && <>
          <h2>Identité & sources</h2><p className="settings-intro">Une interface consacrée au réseau HTB de Corse.</p>
          <div className="settings-palette"><span style={{background:"#001A70"}}>Bleu EDF<br />#001A70</span><span style={{background:"#FE5815",color:"#172333"}}>Orange EDF<br />#FE5815</span><span style={{background:"#F3F5F7",color:"#172333"}}>Fond<br />#F3F5F7</span></div>
          <p>Work Sans est utilisée comme police de substitution. Le logo et les couleurs suivent le <a href="https://dalkiapolska.com/system/files/2021/2025_edf_graphic-guidelines-2.pdf" target="_blank" rel="noreferrer">guide graphique EDF</a>.</p>
          <p>Le contour local de Corse provient d’IGN / data.gouv.fr sous ODbL. Les cartes en ligne sont attribuées à OpenStreetMap. Les sources météo et les hypothèses électriques restent décrites dans les données et le plan de secours.</p>
          <p className="settings-note">Les couleurs d’exploitation distinguent les états du réseau : consignation, perte simulée, coupure, état dégradé et vulnérabilité N−1.</p>
        </>}
      </div>
    </div>
  </section>;
}
