import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { destinationRapport } from "../rapport-contexte";
import { FONDS, invaliderPeriode, lisible, rafraichir, useChargement, usePeriodeEtat } from "../api";
import { PREFERENCES_PAR_DEFAUT, usePreferences, type Preferences } from "../preferences";

type Hypotheses = {
  alimentation?: { sources?: string[] };
  saisons?: { mois_hiver?: number[] };
  modele_postes?: { nb_lignes_pour_double_jeu_de_barres?: number; transformateurs_par_poste?: number; puissances_transformateurs_mva?: number[] };
  analyse_n1?: { types_ouvrages?: string[] };
  configuration?: { jeu_fictif?: boolean; sources?: string[]; [cle: string]: unknown };
};
const SECTIONS = [["affichage", "Affichage"], ["donnees", "Données"], ["modele", "Modélisation"], ["identite", "Sources"]] as const;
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
  const sources = hypotheses?.alimentation?.sources ?? [];
  const moisHiver = hypotheses?.saisons?.mois_hiver ?? [];
  return <section className="settings-page">
    <header className="section-heading"><div><h1>Réglages</h1></div><button onClick={() => { rafraichir(); invaliderPeriode(); setMessage("Relecture des données demandée."); }}>Actualiser</button></header>
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Sections des réglages">{SECTIONS.map(([id,texte]) => <button key={id} aria-current={section === id ? "page" : undefined} onClick={() => setSection(id)}>{texte}</button>)}</nav>
      <div className="settings-body">
        {message && <p className="settings-feedback" role="status">{message} {!stockageDisponible && "Préférences non persistées : stockage local indisponible."}</p>}
        {section === "affichage" && <>
          <h2>Affichage du réseau</h2>
          <label className="settings-row"><span><strong>Fond de carte</strong><small>Contour hors ligne · OpenStreetMap en ligne</small></span><select value={preferences.fond} onChange={e => modifier({fond:e.target.value as Preferences["fond"]})}>{FONDS.map(f => <option key={f.valeur} value={f.valeur}>{f.libelle}</option>)}</select></label>
          {([ ["equipements", "Équipements internes"], ["transits", "Transits historiques"], ["risques", "Perte supplémentaire"], ["meteo", "Carte météo des températures (Internet)"] ] as const).map(([cle,titre]) => <label className="settings-row" key={cle}><span><strong>{titre}</strong></span><input type="checkbox" checked={preferences[cle]} onChange={e => modifier({[cle]:e.target.checked})} /></label>)}
          <div className="settings-footer"><button onClick={() => modifier({...PREFERENCES_PAR_DEFAUT})}>Réinitialiser l’affichage</button></div>
        </>}
        {section === "donnees" && <>
          <h2>Couverture des données</h2>
          {erreurPeriode ? <p className="erreur" role="alert">{erreurPeriode}</p> : !periode ? <p role="status">Chargement de la couverture…</p> : <dl className="settings-values"><dt>Jeu de données</dt><dd>{periode.jeu_fictif ? "Démonstration fictive" : "Référentiel importé"}</dd><dt>Historique</dt><dd>{periode.historique ? `${lisible(periode.historique.debut)} — ${lisible(periode.historique.fin)}` : "Aucune période historique déclarée"}</dd><dt>Prévisionnel</dt><dd>{periode.prevision ? `${lisible(periode.prevision.debut)} — ${lisible(periode.prevision.fin)}` : "Aucune période prévisionnelle déclarée"}</dd></dl>}
          <p className="settings-note">Hors couverture : état et risques indéterminés.</p>
        </>}
        {section === "modele" && <>
          <h2>Hypothèses actives</h2>
          {erreur && <p className="erreur" role="alert">{erreur}</p>}{chargement && <p role="status">Chargement des hypothèses…</p>}
          {hypotheses && <><dl className="settings-values"><dt>Sources d’alimentation</dt><dd>{sources.length ? sources.join(", ") : "Sans source explicite : analyse de connectivité uniquement"}</dd><dt>Mois d’hiver</dt><dd>{moisHiver.length ? moisHiver.map(m => MOIS[m-1] ?? m).join(", ") : "Non renseignés"}</dd><dt>Ouvrages testés en perte supplémentaire</dt><dd>{hypotheses.analyse_n1?.types_ouvrages?.map(t => TYPES[t] ?? t).join(", ") || "Non renseignées"}</dd><dt>Double jeu de barres</dt><dd>À partir de {hypotheses.modele_postes?.nb_lignes_pour_double_jeu_de_barres ?? "—"} lignes</dd><dt>Transformateurs par défaut</dt><dd>{hypotheses.modele_postes?.transformateurs_par_poste ?? "—"}</dd><dt>Gamme de puissance</dt><dd>{hypotheses.modele_postes?.puissances_transformateurs_mva?.join(" / ") ?? "—"} MVA</dd></dl><Link to={destinationRapport(url, { origine: "/parametres", sections: ["hypotheses"] })}>Exporter les hypothèses</Link><details className="settings-json"><summary>Configuration JSON</summary><pre>{JSON.stringify(hypotheses,null,2)}</pre></details></>}
          <p className="settings-note">Caractéristiques électriques et secours complétés par hypothèse.</p>
        </>}
        {section === "identite" && <>
          <h2>Identité & sources</h2>
          <div className="settings-palette"><span style={{background:"#001A70"}}>Bleu EDF<br />#001A70</span><span style={{background:"#FE5815",color:"#172333"}}>Orange EDF<br />#FE5815</span><span style={{background:"#F3F5F7",color:"#172333"}}>Fond<br />#F3F5F7</span></div>
          <p>Police : Work Sans. Référence : <a href="https://dalkiapolska.com/system/files/2021/2025_edf_graphic-guidelines-2.pdf" target="_blank" rel="noreferrer">guide graphique EDF</a>.</p>
          <p>Contour : IGN / data.gouv.fr (ODbL). Cartes en ligne : OpenStreetMap.</p>
        </>}
      </div>
    </div>
  </section>;
}
