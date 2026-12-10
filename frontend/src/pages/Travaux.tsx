import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { instantParDefaut, LIBELLE_ETAT, lisible, useChargement, usePeriodeEtat, invaliderPeriode, rafraichir } from "../api";
import { useNomsPostes } from "../composants/noms-postes";
import Importer from "./Importer";
import { debutSemaine, decalerJours, positionCalendrier } from "../planning";
import "../work-reports.css";

type EtatEvenement = "en_service" | "travaux" | "panne" | "hors_service" | "degrade";
const ETATS_EVENEMENT: Record<EtatEvenement, string> = {
  en_service: LIBELLE_ETAT.en_service, travaux: LIBELLE_ETAT.consigne,
  panne: LIBELLE_ETAT.panne, hors_service: LIBELLE_ETAT.hors_service, degrade: LIBELLE_ETAT.degrade,
};
type Evenement = { id: number; ligne_id: number; nom: string; etat: EtatEvenement; debut: string; fin: string | null; source: string; motif: string | null };
type Conflit = { instant: string; score: number; niveau: string; message: string; chantiers_en_cause: { nom: string; motif: string }[] };

export default function Travaux() {
  const [url, setUrl] = useSearchParams();
  const id = useId();
  const noms = useNomsPostes();
  const { periode, erreur: erreurPeriode } = usePeriodeEtat();
  const recherche = url.get("planning_recherche") ?? "";
  const etatDemande = url.get("planning_etat") ?? "tous";
  const filtre = Object.hasOwn(ETATS_EVENEMENT, etatDemande) ? etatDemande : "tous";
  const [tousLesConflits, setTousLesConflits] = useState(false);
  const importer = url.get("onglet") === "import";
  const choix = url.get("semaine");
  const initial = url.get("a") || url.get("instant")?.slice(0, 16) || (periode ? instantParDefaut(periode) : "");
  const instant = choix || initial;
  const debut = debutSemaine(instant);
  const erreurDate = instant && !debut ? "La date du planning est invalide. Choisissez une date du calendrier." : "";
  const fin = debut ? decalerJours(debut, 7) : null;
  const params = !importer && debut && fin ? { debut, fin } : null;
  const evenements = useChargement<Evenement[]>("/evenements", params);
  const conflits = useChargement<Conflit[]>("/travaux/conflits", params);
  function mettre(cle: string, valeur: string | null) {
    setUrl(precedente => {
      const prochaine = new URLSearchParams(precedente);
      if (valeur) prochaine.set(cle, valeur); else prochaine.delete(cle);
      if (["semaine", "planning_etat", "planning_recherche", "onglet"].includes(cle)) {
        for (const champ of ["planning_cle", "planning_ids", "planning_debut", "planning_fin"]) prochaine.delete(champ);
      }
      return prochaine;
    }, { replace: cle.startsWith("planning_"), preventScrollReset: true });
  }
  function parcourirOnglets(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const cibleImport = event.key === "Home" ? false : event.key === "End" ? true : !importer;
    mettre("onglet", cibleImport ? "import" : null);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[cibleImport ? 1 : 0]?.focus();
  }
  function lienCarte(e: { instant: string; nom?: string }) {
    // Un événement enregistré s’examine dans sa situation de référence.
    // Le lien précédent reste dans l’historique, avec toutes ses simulations.
    const instant = debut && e.instant < debut ? debut : e.instant;
    const n = new URLSearchParams({ a: instant.slice(0, 16) });
    if (e.nom) n.set("sel", `ligne:${e.nom}`);
    return `/?${n}`;
  }
  const terme = recherche.trim().toLocaleLowerCase("fr");
  const lignes = (evenements.donnees ?? [])
    .map(e => ({ ...e, libelle: noms.texte(e.nom) }))
    .filter(e => (filtre === "tous" || e.etat === filtre)
      && `${e.nom} ${e.libelle} ${e.motif ?? ""}`.toLocaleLowerCase("fr").includes(terme));
  const clePlanning = JSON.stringify([debut, fin, filtre, recherche]);
  // Les identifiants reproduisent aussi les recherches par ville, dont le libellé
  // est enrichi côté interface. Aucune liste tronquée n’est présentée comme exacte.
  const idsPlanning = lignes.length <= 500 ? lignes.map(e => e.id).join(",") : null;
  useEffect(() => {
    const champs = ["planning_cle", "planning_ids", "planning_debut", "planning_fin"];
    const pret = !importer && !!debut && !!fin && evenements.donnees !== null
      && !evenements.chargement && !evenements.erreur && idsPlanning !== null;
    if (pret && url.get("planning_cle") === clePlanning && url.get("planning_ids") === idsPlanning
      && url.get("planning_debut") === debut && url.get("planning_fin") === fin) return;
    if (!pret && !champs.some(champ => url.has(champ))) return;
    setUrl(precedente => {
      const prochaine = new URLSearchParams(precedente);
      const instantCourant = prochaine.get("semaine") || prochaine.get("a") || prochaine.get("instant")?.slice(0, 16)
        || (periode ? instantParDefaut(periode) : "");
      const debutCourant = debutSemaine(instantCourant);
      const finCourante = debutCourant ? decalerJours(debutCourant, 7) : null;
      const etat = prochaine.get("planning_etat") ?? "tous";
      const filtreCourant = Object.hasOwn(ETATS_EVENEMENT, etat) ? etat : "tous";
      const cleCourante = JSON.stringify([debutCourant, finCourante, filtreCourant, prochaine.get("planning_recherche") ?? ""]);
      for (const champ of champs) prochaine.delete(champ);
      if (pret && cleCourante === clePlanning && prochaine.get("onglet") !== "import") {
        prochaine.set("planning_cle", clePlanning);
        prochaine.set("planning_ids", idsPlanning!);
        prochaine.set("planning_debut", debut!);
        prochaine.set("planning_fin", fin!);
        if (filtre === "tous") prochaine.delete("planning_etat");
      }
      return prochaine;
    }, { replace: true, preventScrollReset: true });
  }, [url, setUrl, importer, debut, fin, filtre, recherche, clePlanning, idsPlanning,
    evenements.donnees, evenements.chargement, evenements.erreur, periode]);
  const jours = debut ? Array.from({ length: 7 }, (_, i) => decalerJours(debut, i)!) : [];
  const dateCourte = (d: string) => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  const dernierJour = fin ? decalerJours(fin, -1) : null;
  const anneeDebut = debut ? new Date(debut).getFullYear() : null;
  const anneeFin = dernierJour ? new Date(dernierJour).getFullYear() : null;
  const libelleSemaine = debut && dernierJour ? `${dateCourte(debut)}${anneeDebut !== anneeFin ? ` ${anneeDebut}` : ""} — ${dateCourte(dernierJour)} ${anneeFin}` : erreurDate ? "Date à corriger" : "Chargement de la période…";
  return <section className="wr-page travaux-page">
    <header className="wr-heading"><div><p className="wr-eyebrow">PRÉPARATION DES INTERVENTIONS</p><h1>Planning des travaux</h1><p>Disponibilités, événements et coordination du programme.</p></div><button className="wr-primary" onClick={() => mettre("onglet", importer ? null : "import")}>{importer ? "Revenir au planning" : "Importer un programme"}</button></header>
    <div className="wr-tabs" role="tablist" aria-label="Planning des travaux" onKeyDown={parcourirOnglets}>
      <button role="tab" id={`${id}-programme-tab`} aria-controls={`${id}-programme-panel`} aria-selected={!importer} tabIndex={importer ? -1 : 0} onClick={() => mettre("onglet", null)}>Programme</button>
      <button role="tab" id={`${id}-import-tab`} aria-controls={`${id}-import-panel`} aria-selected={importer} tabIndex={importer ? 0 : -1} onClick={() => mettre("onglet", "import")}>Imports et contrôles</button>
    </div>
    <div className="wr-import" id={`${id}-import-panel`} role="tabpanel" aria-labelledby={`${id}-import-tab`} hidden={!importer}><Importer actif={importer} /></div>
    <div id={`${id}-programme-panel`} role="tabpanel" aria-labelledby={`${id}-programme-tab`} hidden={importer}>
      <div className="wr-toolbar">
        <div className="wr-week"><button aria-label="Semaine précédente" disabled={!debut} onClick={() => debut && mettre("semaine", decalerJours(debut, -7))}>←</button><strong>{libelleSemaine}</strong><button aria-label="Semaine suivante" disabled={!debut} onClick={() => debut && mettre("semaine", decalerJours(debut, 7))}>→</button></div>
        <label className="wr-inline-field">Semaine du<input type="date" value={debut?.slice(0, 10) ?? ""} onChange={e => e.target.value && mettre("semaine", `${e.target.value}T00:00`)} /></label>
        <label className="wr-inline-field">État<select value={filtre} onChange={e => mettre("planning_etat", e.target.value === "tous" ? null : e.target.value)}><option value="tous">Tous les événements</option>{Object.entries(ETATS_EVENEMENT).map(([v, libelle]) => <option key={v} value={v}>{libelle}</option>)}</select></label>
        <input aria-label="Rechercher dans le planning" placeholder="Ville, ligne ou motif…" value={recherche} onChange={e => mettre("planning_recherche", e.target.value || null)} />
      </div>
      {erreurDate && <p className="erreur" role="alert">{erreurDate}{periode && <button onClick={() => mettre("semaine", instantParDefaut(periode))}>Choisir une semaine couverte</button>}</p>}
      {(erreurPeriode || evenements.erreur) && <p className="erreur" role="alert">{erreurPeriode || evenements.erreur} <button onClick={() => { invaliderPeriode(); rafraichir(); }}>Réessayer</button></p>}
      {evenements.chargement && <p role="status">Chargement du programme…</p>}
      {evenements.donnees && <section className="wr-table-panel"><div className="wr-panel-title"><h2>Événements de la semaine</h2><span>{lignes.length} résultat{lignes.length > 1 ? "s" : ""}</span></div><div className="table-scroll"><table className="wr-table"><thead><tr><th>Ouvrage / intervention</th><th>Début</th><th>Fin</th><th>État</th><th>Source</th><th><span className="wr-sr-only">Consulter</span></th></tr></thead><tbody>{lignes.map(e => <tr key={e.id}><td><strong>{e.libelle}</strong><small>{e.motif || "Motif non renseigné"}</small></td><td>{lisible(e.debut)}</td><td>{e.fin ? lisible(e.fin) : "Fin non renseignée"}</td><td><span className={`wr-state state-${e.etat}`}>{ETATS_EVENEMENT[e.etat] ?? e.etat}</span></td><td>{e.source}</td><td><Link to={lienCarte({ instant: e.debut, nom: e.nom })} aria-label={`Examiner ${e.libelle} sur le réseau`}>Examiner →</Link></td></tr>)}</tbody></table></div>{!lignes.length && <p className="wr-empty">Aucun événement pour cette semaine et ces filtres.</p>}</section>}
      <section className="wr-conflict" aria-label="Contraintes de coordination"><div><h2>Points de vigilance N-1</h2>{conflits.chargement ? <p role="status">Analyse du planning…</p> : conflits.erreur ? <p className="erreur" role="alert">{conflits.erreur}</p> : conflits.donnees?.length ? <><p>{conflits.donnees.length} situation{conflits.donnees.length > 1 ? "s" : ""} à examiner sur cette semaine.</p><ul>{conflits.donnees.slice(0, tousLesConflits ? undefined : 5).map(c => <li key={c.instant}>
          <span className={`badge ${c.niveau}`}>{c.score}/100</span>{" "}
          <Link to={lienCarte({ instant: c.instant })}>{lisible(c.instant)}</Link> · {c.message}
          {c.chantiers_en_cause.length > 0 && <div className="wr-conflict-causes">Chantiers en cause {c.chantiers_en_cause.map((chantier, i) => <span key={chantier.nom}>{i > 0 && ", "}<Link to={lienCarte({ instant: c.instant, nom: chantier.nom })}>{chantier.nom}</Link></span>)}</div>}
        </li>)}</ul>{conflits.donnees.length > 5 && <button className="lien" onClick={() => setTousLesConflits(!tousLesConflits)}>{tousLesConflits ? "Afficher les 5 premiers contrôles" : `Afficher les ${conflits.donnees.length} contrôles de cette semaine`}</button>}</> : conflits.donnees && <p>Aucun conflit N-1 détecté sur cette semaine.</p>}</div></section>
      {evenements.donnees && debut && fin && <section className="wr-calendar"><div className="wr-panel-title"><h2>Répartition sur la semaine</h2><span>Bornes de fin exclusives</span></div><div className="table-scroll"><div className="wr-calendar-grid"><div className="wr-calendar-head"><span>Ouvrage</span>{jours.map(j => <span key={j}>{new Date(j).toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit" })}</span>)}</div>{lignes.map(e => {
        const position = positionCalendrier(e.debut, e.fin, debut, fin);
        if (!position) return null;
        return <div className="wr-calendar-row" key={e.id}><Link to={lienCarte({ instant: e.debut, nom: e.nom })} title={e.libelle}>{e.libelle}</Link><div className="wr-calendar-track"><Link className={`wr-calendar-bar state-${e.etat}`} to={lienCarte({ instant: e.debut, nom: e.nom })} style={{ left: `${position.left}%`, width: `${position.width}%` }} title={`${e.libelle} · ${lisible(e.debut)} — ${lisible(e.fin)}`} aria-label={`${e.libelle} : ${ETATS_EVENEMENT[e.etat]}, du ${lisible(e.debut)} au ${lisible(e.fin)}`} /></div></div>;
      })}</div></div>{!lignes.length && <p className="wr-empty">Aucune plage à afficher.</p>}</section>}
      <p className="wr-footnote">Le planning affiche les événements enregistrés. Pour tester une intervention, ouvrez la fiche de la ligne puis ses outils de préparation.</p>
    </div>
  </section>;
}
