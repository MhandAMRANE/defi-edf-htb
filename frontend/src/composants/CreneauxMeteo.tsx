import type { CSSProperties } from "react";
import { lisible } from "../api";
import { creneauMieuxClasse, indiceMeteoCreneau, type Creneau } from "../creneaux-meteo";
import Icone from "./Icone";
import "./creneaux-meteo.css";

const PHENOMENES: Record<string, string> = { rafales_fortes: "Fortes rafales", orage: "Orage", neige: "Neige", verglas: "Verglas", chaleur: "Chaleur" };
const POSES: Record<string, string> = { aerien: "Ligne aérienne", souterrain: "Ligne souterraine", aero_souterrain: "Ligne mixte" };
const DONNEES_INSUFFISANTES = "Données météo insuffisantes pour évaluer la ligne sur toute la durée.";
const mesure = (v: number | null | undefined, unite: string) => typeof v === "number" && Number.isFinite(v) ? `${v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ${unite}` : "Inconnu";

export function AttenteCreneaux() {
  return <div className="creneaux-attente" role="status"><Icone nom="meteo" /><div><strong>Comparaison des créneaux en cours</strong><span>Robustesse du réseau et météo horaire sur toute la durée.</span></div><span className="creneaux-attente-trait" aria-hidden="true" /></div>;
}

export default function CreneauxMeteo({ creneaux, onChoisir, action = "Voir cette date", desactive = false }: { creneaux: Creneau[]; onChoisir: (c: Creneau) => void; action?: string; desactive?: boolean }) {
  if (!creneaux.length) return <div className="creneaux-vide" role="status"><Icone nom="travaux" /><div><strong>Aucun créneau disponible</strong><p>Élargissez la période ou réduisez la durée de consignation.</p></div></div>;
  const sansMeteo = creneaux.every(({ meteo }) => !meteo || meteo.etat === "indisponible");
  const raisons = sansMeteo
    ? [...new Set(creneaux.map(({ meteo }) => meteo?.raison || DONNEES_INSUFFISANTES))]
    : [];

  return <div className="creneaux-resultats">
    <p className="creneaux-resultats-entete" role="status">{creneaux.length} créneau{creneaux.length > 1 ? "x" : ""} comparé{creneaux.length > 1 ? "s" : ""}</p>
    {sansMeteo && <div className="creneaux-meteo-indisponible" role="status">
      <Icone nom="meteo" />
      <div>
        <strong>Météo indisponible sur cette période</strong>
        <p>{raisons.join(" ")} Les créneaux sont classés par robustesse du réseau.</p>
      </div>
    </div>}
    <ol className="creneaux-liste">{creneaux.map((c, i) => {
      const m = c.meteo;
      const complet = m?.etat === "complete";
      const mieux = creneauMieuxClasse(c, i);
      return <li className="creneau-carte" data-mieux={mieux || undefined} key={`${c.debut}:${c.fin}`} style={{ "--creneau-rang": i } as CSSProperties}>
        <div className="creneau-entete"><span className="creneau-rang">{String(i + 1).padStart(2, "0")}</span><div className="creneau-dates"><time dateTime={c.debut}>{lisible(c.debut)}</time><span>jusqu’au {lisible(c.fin)}</span></div>{mieux && <span className="creneau-badge"><Icone nom="etat" />Premier du classement</span>}</div>
        <div className="creneau-indicateurs">
          <div><span><Icone nom="reseau" />Robustesse minimale</span><strong>{mesure(c.score_minimum, "/ 100")}</strong><span className="creneau-score-piste" aria-hidden="true"><span style={{ width: `${Number.isFinite(c.score_minimum) ? Math.min(100, Math.max(0, c.score_minimum)) : 0}%` }} /></span></div>
          <div><span><Icone nom="meteo" />Indice météo de la ligne</span><strong>{indiceMeteoCreneau(m)}</strong>{!sansMeteo && <small>{complet ? `${m.heures_evaluees} / ${m.heures_totales} h évaluées` : m?.etat === "partielle" ? `Couverture partielle · ${m.heures_evaluees} / ${m.heures_totales} h` : "Météo indisponible"}</small>}</div>
        </div>
        <div className="creneau-conditions">{typeof m?.temperature_max_c === "number" && Number.isFinite(m.temperature_max_c) && <span><Icone nom="temperature" />Max. {mesure(m.temperature_max_c, "°C")}</span>}{typeof m?.rafale_max_kmh === "number" && Number.isFinite(m.rafale_max_kmh) && <span><Icone nom="vent" />Rafales max. {mesure(m.rafale_max_kmh, "km/h")}</span>}{m?.pose && <span>{POSES[m.pose] ?? "Pose inconnue"}</span>}</div>
        {!!m?.phenomenes?.length && <div className="creneau-phenomenes">{m.phenomenes.map(p => <span key={p}>{PHENOMENES[p] ?? p}</span>)}</div>}
        {!complet && !sansMeteo && <p className="creneau-inconnu">{m?.raison || DONNEES_INSUFFISANTES}</p>}
        {!!m?.sources?.length && <p className="creneau-source">{m.sources.join(" · ")} · <a href={m.sources.some(source => source.includes("Météo-France")) ? "https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-horaires" : "https://open-meteo.com/"} target="_blank" rel="noreferrer">Voir la source</a></p>}
        <details className="creneau-details">
          <summary>{complet ? "Interprétation et diagnostic" : "Diagnostic réseau"}</summary>
          <p>{c.message}</p>
          {m?.heure_critique && <p>Pic météo le {lisible(m.heure_critique)}.</p>}
          {complet && <p>L’indice montre le taux journalier de fragilité modélisé à l’heure la plus exposée. La sécurité des intervenants et la probabilité réelle d’un incident pendant le chantier dépendent d’autres facteurs.</p>}
        </details>
        <div className="creneau-action"><button type="button" disabled={desactive} onClick={() => onChoisir(c)}>{action}<Icone nom="fleche" /></button></div>
      </li>;
    })}</ol>
  </div>;
}
